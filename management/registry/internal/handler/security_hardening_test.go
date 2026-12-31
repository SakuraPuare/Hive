package handler

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"hive/registry/internal/config"
)

func expectedGatewaySecret(key, mac string) string {
	h := hmac.New(sha256.New, []byte(key))
	h.Write([]byte("hive-mihomo-secret:v2:" + strings.ToLower(mac)))
	return hex.EncodeToString(h.Sum(nil))
}

func TestGatewaySecretPrefersDedicatedKey(t *testing.T) {
	mac := "AA:BB:CC:DD:EE:FF"
	h := &Handler{Config: &config.Config{
		AdminSessionSecret: "session-secret-one",
		GatewaySecretKey:   "gateway-key-one",
	}}

	want := expectedGatewaySecret("gateway-key-one", mac)
	if got := h.gatewaySecret(mac); got != want {
		t.Fatalf("gatewaySecret = %q, want %q", got, want)
	}

	// Rotating the session secret must not change already-shipped node secrets.
	h.Config.AdminSessionSecret = "session-secret-two"
	if got := h.gatewaySecret(mac); got != want {
		t.Fatalf("gatewaySecret after session rotation = %q, want unchanged %q", got, want)
	}

	// Case-insensitive MAC normalization is preserved.
	if got := h.gatewaySecret(strings.ToLower(mac)); got != want {
		t.Fatalf("gatewaySecret on lowercase MAC = %q, want %q", got, want)
	}
}

func TestGatewaySecretFallsBackToAdminSessionSecret(t *testing.T) {
	mac := "11:22:33:44:55:66"
	h := &Handler{Config: &config.Config{AdminSessionSecret: "legacy-session-secret"}}

	want := expectedGatewaySecret("legacy-session-secret", mac)
	if got := h.gatewaySecret(mac); got != want {
		t.Fatalf("gatewaySecret fallback = %q, want %q", got, want)
	}
}

func TestHashPasswordUsesConfiguredCost(t *testing.T) {
	if defaultPasswordCost != 12 {
		t.Fatalf("defaultPasswordCost = %d, want 12", defaultPasswordCost)
	}
	oldCost := passwordCost
	passwordCost = 6
	defer func() { passwordCost = oldCost }()

	const pw = "correct horse battery staple"
	hash, err := hashPassword(pw)
	if err != nil {
		t.Fatalf("hashPassword: %v", err)
	}
	cost, err := bcrypt.Cost([]byte(hash))
	if err != nil {
		t.Fatalf("bcrypt.Cost: %v", err)
	}
	if cost != passwordCost {
		t.Fatalf("cost = %d, want %d", cost, passwordCost)
	}
	if needsRehash(hash) {
		t.Fatal("hash at current cost should not need rehash")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)); err != nil {
		t.Fatalf("hash does not verify: %v", err)
	}
	legacyHash, err := bcrypt.GenerateFromPassword([]byte(pw), 5)
	if err != nil {
		t.Fatalf("generate legacy hash: %v", err)
	}
	if !needsRehash(string(legacyHash)) {
		t.Fatal("cost-5 hash should need rehash")
	}
	if needsRehash("not-a-bcrypt-hash") {
		t.Fatal("invalid hash should not be flagged for rehash")
	}
}

func TestPasswordLengthLimit(t *testing.T) {
	if !isValidPassword(strings.Repeat("a", 72)) {
		t.Fatal("72-byte password should be valid")
	}
	if isValidPassword(strings.Repeat("a", 73)) {
		t.Fatal("73-byte password should be rejected")
	}
	// bcrypt's limit is bytes, not runes: 24 CJK chars = 72 bytes, 25 = 75.
	if !isValidPassword(strings.Repeat("密", 24)) {
		t.Fatal("24 CJK chars (72 bytes) should be valid")
	}
	if isValidPassword(strings.Repeat("密", 25)) {
		t.Fatal("25 CJK chars (75 bytes) should be rejected")
	}

	resetDB(t)
	long := strings.Repeat("a", 73)

	resp := doJSON("POST", "/portal/register", map[string]string{
		"email":    "toolong@example.com",
		"password": long,
	}, nil)
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()
	if n := scalar(t, "SELECT COUNT(*) FROM customers WHERE email = 'toolong@example.com'"); n != 0 {
		t.Fatalf("overlong password created %d customers", n)
	}

	uid := createTestUser(t, "pwlimituser", "validpass123", "viewer")
	resp = doJSON("POST", "/admin/users/"+strconv.Itoa(int(uid))+"/password", map[string]string{
		"password": long,
	}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()

	resp = doJSON("POST", "/admin/users", map[string]string{
		"username": "pwlimitnew",
		"password": long,
		"role":     "viewer",
	}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()
}

func TestAdminLoginRehashesLegacyCost(t *testing.T) {
	resetDB(t)
	const username, password = "legacyadmin", "legacy-pass-9"
	uid := createTestUser(t, username, password, "viewer")

	var before struct {
		PasswordHash string
		SessionEpoch uint64
	}
	testDB.Raw("SELECT password_hash, session_epoch FROM users WHERE id = ?", uid).Scan(&before)
	if cost, _ := bcrypt.Cost([]byte(before.PasswordHash)); cost != bcrypt.MinCost {
		t.Fatalf("seed cost = %d, want %d", cost, bcrypt.MinCost)
	}
	oldCost := passwordCost
	passwordCost = 5
	defer func() { passwordCost = oldCost }()

	resp := doJSON("POST", "/admin/login", map[string]string{
		"username": username,
		"password": password,
	}, nil)
	assertStatus(t, resp, http.StatusOK)
	cookies := resp.Cookies()
	resp.Body.Close()

	var after struct {
		PasswordHash string
		SessionEpoch uint64
	}
	testDB.Raw("SELECT password_hash, session_epoch FROM users WHERE id = ?", uid).Scan(&after)
	if cost, err := bcrypt.Cost([]byte(after.PasswordHash)); err != nil || cost != passwordCost {
		t.Fatalf("post-login cost = %d (err %v), want %d", cost, err, passwordCost)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(after.PasswordHash), []byte(password)); err != nil {
		t.Fatalf("upgraded hash does not verify: %v", err)
	}
	if after.SessionEpoch != before.SessionEpoch {
		t.Fatalf("session_epoch changed %d -> %d on rehash login", before.SessionEpoch, after.SessionEpoch)
	}

	var session *http.Cookie
	for _, c := range cookies {
		if c.Name == testCfg.AdminCookieName {
			session = c
		}
	}
	if session == nil {
		t.Fatal("login did not set session cookie")
	}
	me := doJSON("GET", "/admin/me", nil, session)
	assertStatus(t, me, http.StatusOK)
	me.Body.Close()
}

func TestPortalLoginRehashesLegacyCost(t *testing.T) {
	resetDB(t)
	const email, password = "rehash@example.com", "test123"
	cid := insertTestCustomer(t, email)

	var before struct {
		PasswordHash string
		SessionEpoch uint64
	}
	testDB.Raw("SELECT password_hash, session_epoch FROM customers WHERE id = ?", cid).Scan(&before)
	if cost, _ := bcrypt.Cost([]byte(before.PasswordHash)); cost != bcrypt.MinCost {
		t.Fatalf("seed cost = %d, want %d", cost, bcrypt.MinCost)
	}
	oldCost := passwordCost
	passwordCost = 5
	defer func() { passwordCost = oldCost }()

	resp := doJSON("POST", "/portal/login", map[string]string{
		"email":    email,
		"password": password,
	}, nil)
	assertStatus(t, resp, http.StatusOK)
	cookies := resp.Cookies()
	resp.Body.Close()

	var after struct {
		PasswordHash string
		SessionEpoch uint64
	}
	testDB.Raw("SELECT password_hash, session_epoch FROM customers WHERE id = ?", cid).Scan(&after)
	if cost, err := bcrypt.Cost([]byte(after.PasswordHash)); err != nil || cost != passwordCost {
		t.Fatalf("post-login cost = %d (err %v), want %d", cost, err, passwordCost)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(after.PasswordHash), []byte(password)); err != nil {
		t.Fatalf("upgraded hash does not verify: %v", err)
	}
	if after.SessionEpoch != before.SessionEpoch {
		t.Fatalf("session_epoch changed %d -> %d on rehash login", before.SessionEpoch, after.SessionEpoch)
	}

	var session *http.Cookie
	for _, c := range cookies {
		if c.Name == "hive_customer_session" {
			session = c
		}
	}
	if session == nil {
		t.Fatal("login did not set customer session cookie")
	}
	me := doJSON("GET", "/portal/me", nil, session)
	assertStatus(t, me, http.StatusOK)
	me.Body.Close()
}
