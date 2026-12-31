package middleware

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"

	"hive/registry/internal/config"
	"hive/registry/internal/store"
)

// Auth holds authentication state and provides middleware.
type Auth struct {
	Config *config.Config
	DB     *gorm.DB
}

// hmacKey derives a domain-separated signing key from the configured secret.
// Admin and customer cookies are signed with distinct keys so a token minted
// for one audience can never be replayed against the other, even if the two
// payload formats were ever to align.
func (a *Auth) hmacKey(domain string) []byte {
	return []byte(a.Config.AdminSessionSecret + "\x00" + domain)
}

// sessionIDBytes is the entropy of a server-side session identifier (64 hex chars).
const sessionIDBytes = 32

// newSessionID returns a random 64-hex session identifier.
func newSessionID() (string, error) {
	buf := make([]byte, sessionIDBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

// validSessionID reports whether s is a 64-char lowercase hex session identifier.
func validSessionID(s string) bool {
	if len(s) != sessionIDBytes*2 {
		return false
	}
	for i := range len(s) {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}

// signSession appends an HMAC signature to payload for the given audience domain.
func (a *Auth) signSession(domain, payload string) string {
	mac := hmac.New(sha256.New, a.hmacKey(domain))
	_, _ = mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// verifySessionSignature splits the trailing signature, checks it in constant
// time, and returns the payload when the signature is valid.
func (a *Auth) verifySessionSignature(domain, value string) (string, bool) {
	lastDot := strings.LastIndex(value, ".")
	if lastDot < 0 {
		return "", false
	}
	payload := value[:lastDot]
	gotSig := value[lastDot+1:]
	mac := hmac.New(sha256.New, a.hmacKey(domain))
	_, _ = mac.Write([]byte(payload))
	wantSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if subtle.ConstantTimeCompare([]byte(gotSig), []byte(wantSig)) != 1 {
		return "", false
	}
	return payload, true
}

// adminIdentity returns the account id and current session epoch for username.
// Bumping the epoch revokes every cookie minted before the password changed.
func (a *Auth) adminIdentity(username string) (uid uint, epoch uint64) {
	if a.DB == nil {
		return 0, 0
	}
	var row struct {
		ID    uint
		Epoch uint64
	}
	a.DB.Raw("SELECT id, session_epoch AS epoch FROM users WHERE username = ?", username).Scan(&row)
	return row.ID, row.Epoch
}

// sessionActive reports whether the server-side session row exists, belongs to
// the subject, is unrevoked, and has not expired.
func (a *Auth) sessionActive(sid, subjectType string, subjectID uint) bool {
	if a.DB == nil {
		return true
	}
	var row struct {
		Cnt int64
	}
	err := a.DB.Raw(
		"SELECT COUNT(*) AS cnt FROM auth_sessions WHERE id = ? AND subject_type = ? AND subject_id = ? AND revoked_at IS NULL AND expires_at > NOW()",
		sid, subjectType, subjectID,
	).Scan(&row).Error
	return err == nil && row.Cnt > 0
}

// insertSession records a new server-side session row and prunes expired or
// revoked rows older than a week. Prune errors are ignored.
func (a *Auth) insertSession(sid, subjectType string, subjectID uint, exp int64) error {
	if err := a.DB.Exec(
		"INSERT INTO auth_sessions (id, subject_type, subject_id, expires_at, created_at) VALUES (?, ?, ?, ?, NOW())",
		sid, subjectType, subjectID, time.Unix(exp, 0).UTC(),
	).Error; err != nil {
		return err
	}
	a.DB.Exec("DELETE FROM auth_sessions WHERE expires_at < NOW() - INTERVAL 7 DAY OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL 7 DAY)")
	return nil
}

// CreateAdminSession mints a signed admin cookie value and records the session
// server-side so it can be revoked on logout.
func (a *Auth) CreateAdminSession(exp int64, username, role string) (string, error) {
	if a.DB == nil {
		return "", fmt.Errorf("database unavailable")
	}
	uid, epoch := a.adminIdentity(username)
	if uid == 0 {
		return "", fmt.Errorf("user not found")
	}
	sid, err := newSessionID()
	if err != nil {
		return "", err
	}
	if err := a.insertSession(sid, "admin", uid, exp); err != nil {
		return "", err
	}
	payload := strconv.FormatInt(exp, 10) + "." + username + "." + role + "." + strconv.FormatUint(epoch, 10) + "." + sid
	return a.signSession("admin", payload), nil
}

// ParseSession parses and validates the session cookie, returns (username, role, valid).
func (a *Auth) ParseSession(r *http.Request) (username, role string, valid bool) {
	if a.Config.AdminSessionSecret == "" {
		return "", "", false
	}
	c, err := r.Cookie(a.Config.AdminCookieName)
	if err != nil {
		return "", "", false
	}
	payload, ok := a.verifySessionSignature("admin", c.Value)
	if !ok {
		return "", "", false
	}

	// {expUnix}.{username}.{role}.{epoch}.{sid}; the username may itself contain dots.
	parts := strings.Split(payload, ".")
	if len(parts) < 5 {
		return "", "", false
	}
	sid := parts[len(parts)-1]
	if !validSessionID(sid) {
		return "", "", false
	}
	epochUnix, err := strconv.ParseUint(parts[len(parts)-2], 10, 64)
	if err != nil {
		return "", "", false
	}
	role = parts[len(parts)-3]
	username = strings.Join(parts[1:len(parts)-3], ".")
	expUnix, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || time.Now().Unix() > expUnix {
		return "", "", false
	}
	if a.DB != nil {
		uid, epoch := a.adminIdentity(username)
		// A password change bumps the stored epoch, so cookies minted earlier stop
		// authenticating even though their signature and expiry are still valid.
		if uid == 0 || epoch != epochUnix {
			return "", "", false
		}
		if !a.sessionActive(sid, "admin", uid) {
			return "", "", false
		}
	}
	return username, role, true
}

// RevokeAdminSession revokes the server-side session referenced by the request's
// admin cookie. Missing cookie, bad signature, or nil DB are silent no-ops.
func (a *Auth) RevokeAdminSession(r *http.Request) {
	a.revokeSessionFromCookie(r, a.Config.AdminCookieName, "admin")
}

// RevokeAllAdminSessions deletes every server-side session for username.
func (a *Auth) RevokeAllAdminSessions(username string) error {
	if a.DB == nil {
		return fmt.Errorf("database unavailable")
	}
	uid, _ := a.adminIdentity(username)
	if uid == 0 {
		return nil
	}
	return a.DB.Exec("DELETE FROM auth_sessions WHERE subject_type = ? AND subject_id = ?", "admin", uid).Error
}

// automationContextKey marks a request that RequirePerm admitted through the
// server-only automation credential instead of an admin session cookie.
type automationContextKey struct{}

// IsAutomationRequest reports whether the current request was authenticated by
// the automation credential (ADMIN_API_SECRET) rather than a browser session.
// Handlers use it to allow operator automation to reach exports that are
// otherwise scoped to a single paid customer subscription.
func IsAutomationRequest(r *http.Request) bool {
	automation, _ := r.Context().Value(automationContextKey{}).(bool)
	return automation
}

// WriteJSONError writes a JSON error envelope with the given status code. Every
// middleware-level auth failure uses this so clients always receive
// application/json instead of http.Error's text/plain body.
func WriteJSONError(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	fmt.Fprintf(w, "{\"error\":%q}\n", msg)
}

// RequirePerm returns middleware that checks the user has the given permission.
func (a *Auth) RequirePerm(perm string) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if a.checkAPISecret(r) {
				next(w, r.WithContext(context.WithValue(r.Context(), automationContextKey{}, true)))
				return
			}
			username, _, ok := a.ParseSession(r)
			if !ok {
				WriteJSONError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			var uid uint
			a.DB.Raw("SELECT id FROM users WHERE username = ?", username).Scan(&uid)
			if uid == 0 {
				WriteJSONError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			perms := store.GetUserPermissions(a.DB, uid)
			for _, p := range perms {
				if p == perm {
					next(w, r)
					return
				}
			}
			WriteJSONError(w, http.StatusForbidden, "forbidden")
		}
	}
}

// customerIdentity returns the account id and current session epoch for a
// customer. A missing customer yields (0, 0). The id is the existence check:
// session_epoch defaults to 0 for fresh accounts, so epoch 0 is valid.
func (a *Auth) customerIdentity(customerID uint) (id uint, epoch uint64) {
	if a.DB == nil || customerID == 0 {
		return 0, 0
	}
	var row struct {
		ID    uint
		Epoch uint64
	}
	a.DB.Raw("SELECT id, session_epoch AS epoch FROM customers WHERE id = ?", customerID).Scan(&row)
	return row.ID, row.Epoch
}

// CreateCustomerSession mints a signed customer cookie value and records the
// session server-side so it can be revoked on logout.
func (a *Auth) CreateCustomerSession(exp int64, customerID uint) (string, error) {
	if a.DB == nil {
		return "", fmt.Errorf("database unavailable")
	}
	id, epoch := a.customerIdentity(customerID)
	if id == 0 {
		return "", fmt.Errorf("customer not found")
	}
	sid, err := newSessionID()
	if err != nil {
		return "", err
	}
	if err := a.insertSession(sid, "customer", customerID, exp); err != nil {
		return "", err
	}
	payload := strconv.FormatInt(exp, 10) + "." + strconv.FormatUint(uint64(customerID), 10) + "." + strconv.FormatUint(epoch, 10) + "." + sid
	return a.signSession("customer", payload), nil
}

// ParseCustomerSession parses and validates the customer session cookie, returns (customerID, valid).
func (a *Auth) ParseCustomerSession(r *http.Request) (customerID uint, valid bool) {
	if a.Config.AdminSessionSecret == "" {
		return 0, false
	}
	c, err := r.Cookie("hive_customer_session")
	if err != nil {
		return 0, false
	}
	payload, ok := a.verifySessionSignature("customer", c.Value)
	if !ok {
		return 0, false
	}

	parts := strings.Split(payload, ".")
	if len(parts) != 4 {
		return 0, false
	}
	expUnix, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || time.Now().Unix() > expUnix {
		return 0, false
	}
	cid, err := strconv.ParseUint(parts[1], 10, 64)
	if err != nil || cid == 0 {
		return 0, false
	}
	epoch, err := strconv.ParseUint(parts[2], 10, 64)
	if err != nil {
		return 0, false
	}
	sid := parts[3]
	if !validSessionID(sid) {
		return 0, false
	}
	if a.DB != nil {
		if id, curEpoch := a.customerIdentity(uint(cid)); id == 0 || curEpoch != epoch {
			return 0, false
		}
		if !a.sessionActive(sid, "customer", uint(cid)) {
			return 0, false
		}
	}
	return uint(cid), true
}

// RevokeCustomerSession revokes the server-side session referenced by the
// request's customer cookie. Missing cookie, bad signature, or nil DB are
// silent no-ops.
func (a *Auth) RevokeCustomerSession(r *http.Request) {
	a.revokeSessionFromCookie(r, "hive_customer_session", "customer")
}

// RevokeAllCustomerSessions deletes every server-side session for customerID.
func (a *Auth) RevokeAllCustomerSessions(customerID uint) error {
	if a.DB == nil {
		return fmt.Errorf("database unavailable")
	}
	return a.DB.Exec("DELETE FROM auth_sessions WHERE subject_type = ? AND subject_id = ?", "customer", customerID).Error
}

// revokeSessionFromCookie marks the session referenced by the named cookie as
// revoked. Only the HMAC signature is required to be valid; the payload may be
// expired because logout should still revoke a stale cookie's session row.
func (a *Auth) revokeSessionFromCookie(r *http.Request, cookieName, subjectType string) {
	if a.DB == nil || a.Config.AdminSessionSecret == "" {
		return
	}
	c, err := r.Cookie(cookieName)
	if err != nil {
		return
	}
	payload, ok := a.verifySessionSignature(subjectType, c.Value)
	if !ok {
		return
	}
	parts := strings.Split(payload, ".")
	if len(parts) < 2 {
		return
	}
	sid := parts[len(parts)-1]
	if !validSessionID(sid) {
		return
	}
	a.DB.Exec("UPDATE auth_sessions SET revoked_at = NOW() WHERE id = ? AND subject_type = ? AND revoked_at IS NULL", sid, subjectType)
}

// RequireDeviceAuth verifies a per-device credential and binds it to the MAC.
// Body-based routes supply the decoded MAC explicitly. Shared image secrets are
// deliberately never accepted here.
func (a *Auth) RequireDeviceAuth(w http.ResponseWriter, r *http.Request, bodyMAC ...string) bool {
	mac := r.PathValue("mac")
	if len(bodyMAC) > 0 {
		mac = bodyMAC[0]
	}
	mac = strings.ToLower(mac)
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if ok && token != "" && mac != "" && a.DB != nil {
		sum := sha256.Sum256([]byte(token))
		var stored string
		err := a.DB.Raw("SELECT token_hash FROM device_credentials WHERE mac = ?", mac).Scan(&stored).Error
		if err == nil && stored != "" && subtle.ConstantTimeCompare([]byte(stored), []byte(hex.EncodeToString(sum[:]))) == 1 {
			return true
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusUnauthorized)
	w.Write([]byte(`{"error":"invalid device credential"}`))
	return false
}

// queryTokenPaths are the only routes where the automation credential may be
// passed as ?token= instead of an Authorization header. Clients that embed a
// subscription URL (mihomo proxy-providers, browsers, pasted links) cannot set
// headers, so those two exports accept it; everything else stays header-only so
// operator automation does not start leaking secrets through query strings.
var queryTokenPaths = map[string]bool{
	"/subscription":       true,
	"/subscription/clash": true,
}

// automationCredentials lists the secrets accepted as operator automation on
// this request.
//
// ADMIN_API_SECRET is a server-only credential and works on every perm-gated
// route. The legacy shared API_SECRET is still baked into deployed firmware
// images and older mihomo configs, so it keeps working on the export routes
// only; admitting it everywhere would hand a widely distributed secret full
// admin API access.
func (a *Auth) automationCredentials(r *http.Request) []string {
	var out []string
	admin, legacy := a.Config.AdminAPISecret, a.Config.APISecret
	if admin != "" && admin != legacy {
		out = append(out, admin)
	}
	if legacy != "" && queryTokenPaths[r.URL.Path] {
		out = append(out, legacy)
	}
	return out
}

// groupExportCredentialValid reports whether token is one of the stored group
// tokens. It is consulted only when the credential arrived as ?token= on an
// export route, so a group link can never be replayed as a Bearer credential on
// management endpoints.
func (a *Auth) groupExportCredentialValid(token string) bool {
	if token == "" || a.DB == nil {
		return false
	}
	var groupTokens []string
	if err := a.DB.Raw("SELECT token FROM subscription_groups").Scan(&groupTokens).Error; err != nil {
		return false
	}
	for _, gt := range groupTokens {
		if gt != "" && subtle.ConstantTimeCompare([]byte(token), []byte(gt)) == 1 {
			return true
		}
	}
	return false
}

func (a *Auth) checkAPISecret(r *http.Request) bool {
	credentials := a.automationCredentials(r)

	token, hasHeader := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	usedQuery := false
	if !hasHeader || token == "" {
		if !queryTokenPaths[r.URL.Path] {
			return false
		}
		token = r.URL.Query().Get("token")
		usedQuery = true
	}
	if token == "" {
		return false
	}

	ok := false
	for _, c := range credentials {
		if subtle.ConstantTimeCompare([]byte(token), []byte(c)) == 1 {
			ok = true
		}
	}
	// Group tokens are accepted like the master secret on the subscription
	// export routes, so a group link keeps the historical
	// /subscription/clash?token=<group token> shape.
	if !ok && usedQuery {
		ok = a.groupExportCredentialValid(token)
	}
	return ok
}
