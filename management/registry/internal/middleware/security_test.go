package middleware

import (
	"fmt"
	"github.com/prometheus/client_golang/prometheus"
	"hive/registry/internal/config"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestMetricsHaveBoundedLabels(t *testing.T) {
	HttpRequestsTotal.Reset()
	HttpRequestDuration.Reset()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /nodes/{mac}", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
	handler := WithMetrics(mux)
	for i := 0; i < 100; i++ {
		handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(fmt.Sprintf("UNKNOWN%d", i), fmt.Sprintf("/random/%d", i), nil))
		handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", fmt.Sprintf("/nodes/%d", i), nil))
	}
	families, err := prometheus.DefaultGatherer.Gather()
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range families {
		if f.GetName() == "hive_http_requests_total" || f.GetName() == "hive_http_request_duration_seconds" {
			if len(f.Metric) != 2 {
				t.Fatalf("%s created %d series, want 2", f.GetName(), len(f.Metric))
			}
		}
	}
}

const testSessionID = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func newTestAuth() *Auth {
	return &Auth{Config: &config.Config{AdminSessionSecret: "secret", AdminCookieName: "admin"}}
}

// adminToken signs an admin cookie payload directly for parser tests that run without a DB.
func adminToken(a *Auth, exp int64, username, role, epoch, sid string) string {
	return a.signSession("admin", fmt.Sprintf("%d.%s.%s.%s.%s", exp, username, role, epoch, sid))
}

// customerToken signs a customer cookie payload directly for parser tests that run without a DB.
func customerToken(a *Auth, exp int64, cid, epoch, sid string) string {
	return a.signSession("customer", fmt.Sprintf("%d.%s.%s.%s", exp, cid, epoch, sid))
}

func adminRequest(a *Auth, token string) *http.Request {
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: "admin", Value: token})
	return req
}

func TestSessionPreservesDottedUsername(t *testing.T) {
	auth := newTestAuth()
	req := adminRequest(auth, adminToken(auth, time.Now().Add(time.Hour).Unix(), "admin.example", "viewer", "0", testSessionID))
	user, role, ok := auth.ParseSession(req)
	if !ok || user != "admin.example" || role != "viewer" {
		t.Fatalf("parsed as %q %q %v", user, role, ok)
	}
}

func TestSessionRejectsLegacyTokenWithoutSID(t *testing.T) {
	auth := newTestAuth()
	exp := time.Now().Add(time.Hour).Unix()
	legacy := auth.signSession("admin", fmt.Sprintf("%d.admin.example.viewer.0", exp))
	if _, _, ok := auth.ParseSession(adminRequest(auth, legacy)); ok {
		t.Fatal("legacy admin token without sid accepted")
	}
	legacyCustomer := auth.signSession("customer", fmt.Sprintf("%d.7.0", exp))
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: "hive_customer_session", Value: legacyCustomer})
	if _, ok := auth.ParseCustomerSession(req); ok {
		t.Fatal("legacy customer token without sid accepted")
	}
}

func TestSessionRejectsMalformedSID(t *testing.T) {
	auth := newTestAuth()
	exp := time.Now().Add(time.Hour).Unix()
	for _, sid := range []string{
		strings.Repeat("a", 63),
		strings.Repeat("a", 65),
		strings.Repeat("g", 64),
		strings.ToUpper(strings.Repeat("a", 64)),
	} {
		req := adminRequest(auth, adminToken(auth, exp, "admin", "superadmin", "0", sid))
		if _, _, ok := auth.ParseSession(req); ok {
			t.Fatalf("admin token with bad sid %q accepted", sid)
		}
		creq := httptest.NewRequest("GET", "/", nil)
		creq.AddCookie(&http.Cookie{Name: "hive_customer_session", Value: customerToken(auth, exp, "7", "0", sid)})
		if _, ok := auth.ParseCustomerSession(creq); ok {
			t.Fatalf("customer token with bad sid %q accepted", sid)
		}
	}
}

func TestSessionRejectsBadSignatureAndExpiry(t *testing.T) {
	auth := newTestAuth()
	exp := time.Now().Add(time.Hour).Unix()
	valid := adminToken(auth, exp, "admin", "superadmin", "0", testSessionID)
	tampered := valid[:len(valid)-1] + "x"
	if tampered == valid {
		tampered = valid[:len(valid)-1] + "y"
	}
	if _, _, ok := auth.ParseSession(adminRequest(auth, tampered)); ok {
		t.Fatal("tampered admin signature accepted")
	}
	other := &Auth{Config: &config.Config{AdminSessionSecret: "other-secret", AdminCookieName: "admin"}}
	if _, _, ok := other.ParseSession(adminRequest(other, valid)); ok {
		t.Fatal("admin token signed with another secret accepted")
	}
	expired := adminToken(auth, time.Now().Add(-time.Hour).Unix(), "admin", "superadmin", "0", testSessionID)
	if _, _, ok := auth.ParseSession(adminRequest(auth, expired)); ok {
		t.Fatal("expired admin token accepted")
	}
	// customer signature domain must not validate the same payload as admin.
	if _, _, ok := auth.ParseSession(adminRequest(auth, customerToken(auth, exp, "1", "0", testSessionID))); ok {
		t.Fatal("customer-signed payload accepted as admin session")
	}
	customer := customerToken(auth, exp, "7", "0", testSessionID)
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: "hive_customer_session", Value: customer})
	if cid, ok := auth.ParseCustomerSession(req); !ok || cid != 7 {
		t.Fatalf("valid customer token parsed as cid=%d ok=%v", cid, ok)
	}
	badCustomer := customer[:len(customer)-1] + "x"
	badReq := httptest.NewRequest("GET", "/", nil)
	badReq.AddCookie(&http.Cookie{Name: "hive_customer_session", Value: badCustomer})
	if _, ok := auth.ParseCustomerSession(badReq); ok {
		t.Fatal("tampered customer signature accepted")
	}
}

func TestSessionCreationRequiresDatabase(t *testing.T) {
	auth := newTestAuth()
	if _, err := auth.CreateAdminSession(time.Now().Add(time.Hour).Unix(), "admin", "superadmin"); err == nil {
		t.Fatal("CreateAdminSession succeeded with nil DB")
	}
	if _, err := auth.CreateCustomerSession(time.Now().Add(time.Hour).Unix(), 7); err == nil {
		t.Fatal("CreateCustomerSession succeeded with nil DB")
	}
	// Revoke paths must be silent no-ops with nil DB.
	auth.RevokeAdminSession(adminRequest(auth, adminToken(auth, time.Now().Add(time.Hour).Unix(), "admin", "superadmin", "0", testSessionID)))
	auth.RevokeCustomerSession(httptest.NewRequest("GET", "/", nil))
}
