package handler

import (
	"fmt"
	"net/http"
	"testing"
)

func loginAdminCookie(t *testing.T, username, password string) *http.Cookie {
	t.Helper()
	resp := doJSON("POST", "/admin/login", map[string]string{
		"username": username,
		"password": password,
	}, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("admin login %s: status = %d; body = %s", username, resp.StatusCode, readBody(resp))
	}
	var out *http.Cookie
	for _, c := range resp.Cookies() {
		if c.Name == testCfg.AdminCookieName {
			out = c
		}
	}
	resp.Body.Close()
	if out == nil {
		t.Fatalf("admin login %s: no session cookie", username)
	}
	return out
}

func loginPortalCookie(t *testing.T, email, password string) *http.Cookie {
	t.Helper()
	resp := doJSON("POST", "/portal/login", map[string]string{
		"email":    email,
		"password": password,
	}, nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("portal login %s: status = %d; body = %s", email, resp.StatusCode, readBody(resp))
	}
	var out *http.Cookie
	for _, c := range resp.Cookies() {
		if c.Name == "hive_customer_session" {
			out = c
		}
	}
	resp.Body.Close()
	if out == nil {
		t.Fatalf("portal login %s: no session cookie", email)
	}
	return out
}

func TestAdminLogoutRevokesCookie(t *testing.T) {
	resetDB(t)

	cookie := loginAdminCookie(t, "admin", testCfg.AdminPass)

	resp := doJSON("GET", "/admin/me", nil, cookie)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	resp = doJSON("POST", "/admin/logout", nil, cookie)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	resp = doJSON("GET", "/admin/me", nil, cookie)
	assertStatus(t, resp, http.StatusUnauthorized)
	resp.Body.Close()

	var revoked int64
	testDB.Raw("SELECT COUNT(*) FROM auth_sessions WHERE subject_type='admin' AND revoked_at IS NOT NULL").Scan(&revoked)
	if revoked == 0 {
		t.Fatal("expected logout to mark admin session revoked")
	}
}

func TestPortalLogoutRevokesCookie(t *testing.T) {
	resetDB(t)
	insertTestCustomer(t, "logout@example.com")

	cookie := loginPortalCookie(t, "logout@example.com", "test123")

	resp := doJSON("GET", "/portal/me", nil, cookie)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	resp = doJSON("POST", "/portal/logout", nil, cookie)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	resp = doJSON("GET", "/portal/me", nil, cookie)
	assertStatus(t, resp, http.StatusUnauthorized)
	resp.Body.Close()

	var revoked int64
	testDB.Raw("SELECT COUNT(*) FROM auth_sessions WHERE subject_type='customer' AND revoked_at IS NOT NULL").Scan(&revoked)
	if revoked == 0 {
		t.Fatal("expected portal logout to mark customer session revoked")
	}
}

func TestMultipleSessionsIndependent(t *testing.T) {
	resetDB(t)

	c1 := loginAdminCookie(t, "admin", testCfg.AdminPass)
	c2 := loginAdminCookie(t, "admin", testCfg.AdminPass)

	resp := doJSON("POST", "/admin/logout", nil, c1)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	resp = doJSON("GET", "/admin/me", nil, c1)
	assertStatus(t, resp, http.StatusUnauthorized)
	resp.Body.Close()

	resp = doJSON("GET", "/admin/me", nil, c2)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
}

func TestPasswordChangeRevokesAllSessions(t *testing.T) {
	resetDB(t)
	uid := createTestUser(t, "sesspw", "oldpass123", "admin")

	c1 := loginAdminCookie(t, "sesspw", "oldpass123")
	c2 := loginAdminCookie(t, "sesspw", "oldpass123")

	resp := doJSON("POST", fmt.Sprintf("/admin/users/%d/password", uid), map[string]string{
		"password": "newpass123",
	}, c1)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	for _, c := range []*http.Cookie{c1, c2} {
		resp = doJSON("GET", "/admin/me", nil, c)
		assertStatus(t, resp, http.StatusUnauthorized)
		resp.Body.Close()
	}
}
