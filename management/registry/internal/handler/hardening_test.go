package handler

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

// doRawRequest sends a request with an explicit Content-Type and optional
// extra headers, bypassing doJSON's JSON content type.
func doRawRequest(t *testing.T, method, path, contentType string, body []byte, headers map[string]string) *http.Response {
	t.Helper()
	req, err := http.NewRequest(method, testServer.URL+path, bytes.NewReader(body))
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	return resp
}

func assertJSONError(t *testing.T, resp *http.Response, wantStatus int, wantMsg string) {
	t.Helper()
	if resp.StatusCode != wantStatus {
		t.Fatalf("status = %d, want %d", resp.StatusCode, wantStatus)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
	body := parseJSON(resp)
	if body["error"] != wantMsg {
		t.Fatalf("error = %v, want %q", body["error"], wantMsg)
	}
}

func TestAuthPostRequiresJSONContentType(t *testing.T) {
	resetDB(t)

	payload, _ := json.Marshal(map[string]string{
		"username": testCfg.AdminUser,
		"password": testCfg.AdminPass,
	})
	resp := doRawRequest(t, "POST", "/admin/login", "text/plain", payload, nil)
	assertJSONError(t, resp, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
	if cookies := resp.Cookies(); len(cookies) != 0 {
		t.Fatalf("415 response set cookies: %v", cookies)
	}
	if n := scalar(t, "SELECT COUNT(*) FROM audit_logs WHERE action = 'login_success'"); n != 0 {
		t.Fatalf("login_success audit rows = %d, want 0", n)
	}

	portalPayload, _ := json.Marshal(map[string]string{
		"email":    "ct@example.com",
		"password": "test123",
	})
	resp = doRawRequest(t, "POST", "/portal/login", "text/plain", portalPayload, nil)
	assertJSONError(t, resp, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
	if cookies := resp.Cookies(); len(cookies) != 0 {
		t.Fatalf("415 response set cookies: %v", cookies)
	}

	// Missing Content-Type must also be rejected.
	resp = doRawRequest(t, "POST", "/portal/register", "", portalPayload, nil)
	assertJSONError(t, resp, http.StatusUnsupportedMediaType, "Content-Type must be application/json")

	// Parameters on the media type are accepted.
	resp = doRawRequest(t, "POST", "/portal/register", "application/json; charset=utf-8", portalPayload, nil)
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnsupportedMediaType {
		t.Fatal("application/json with charset should pass the Content-Type gate")
	}
}

func TestMetricsRequiresAuth(t *testing.T) {
	resetDB(t)

	resp := doJSON("GET", "/metrics", nil, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "unauthorized")

	resp = doBearer("GET", "/metrics", nil, testCfg.AdminAPISecret)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("authenticated /metrics status = %d, want 200", resp.StatusCode)
	}
}

func TestRootRequiresAuth(t *testing.T) {
	resetDB(t)

	resp := doJSON("GET", "/", nil, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "unauthorized")

	resp = doJSON("GET", "/", nil, adminCookie())
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("authenticated / status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "text/html; charset=utf-8" {
		t.Fatalf("authenticated / Content-Type = %q, want text/html; charset=utf-8", ct)
	}
}

func TestUnknownRouteAndWrongMethodReturnSameJSON404(t *testing.T) {
	resetDB(t)

	resp := doJSON("GET", "/definitely-not-there", nil, nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown route status = %d, want 404", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "application/json" {
		t.Fatalf("unknown route Content-Type = %q, want application/json", ct)
	}
	unknownBody := readBody(resp)
	if unknownBody != "{\"error\":\"not found\"}\n" {
		t.Fatalf("unknown route body = %q", unknownBody)
	}

	resp = doJSON("PUT", "/admin/users", nil, nil)
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("wrong-method status = %d, want 404", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "application/json" {
		t.Fatalf("wrong-method Content-Type = %q, want application/json", ct)
	}
	if allow := resp.Header.Get("Allow"); allow != "" {
		t.Fatalf("wrong-method leaked Allow header: %q", allow)
	}
	wrongMethodBody := readBody(resp)
	if wrongMethodBody != unknownBody {
		t.Fatalf("wrong-method body = %q, unknown route body = %q", wrongMethodBody, unknownBody)
	}

	// The same path with its real method and no session stays 401 JSON.
	resp = doJSON("GET", "/admin/users", nil, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "unauthorized")
}

func TestUnauthorizedContentTypeUnified(t *testing.T) {
	resetDB(t)

	resp := doJSON("GET", "/admin/users", nil, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "unauthorized")

	resp = doJSON("GET", "/portal/me", nil, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "unauthorized")
}

func TestAdminLoginPerAccountRateLimit(t *testing.T) {
	resetDB(t)

	body, _ := json.Marshal(map[string]string{
		"username": "rl-target@example.com",
		"password": "wrong-password",
	})
	const accountBudget = 20
	for i := range accountBudget {
		xff := fmt.Sprintf("203.0.113.%d", i+1)
		resp := doRawRequest(t, "POST", "/admin/login", "application/json", body, map[string]string{
			"X-Forwarded-For": xff,
		})
		if resp.StatusCode != http.StatusUnauthorized {
			resp.Body.Close()
			t.Fatalf("attempt %d status = %d, want 401", i+1, resp.StatusCode)
		}
		resp.Body.Close()
	}

	resp := doRawRequest(t, "POST", "/admin/login", "application/json", body, map[string]string{
		"X-Forwarded-For": "203.0.113.250",
	})
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("over-budget status = %d, want 429", resp.StatusCode)
	}
	if ra := resp.Header.Get("Retry-After"); ra != "900" {
		t.Fatalf("Retry-After = %q, want 900", ra)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
	bodyMap := parseJSON(resp)
	if bodyMap["error"] != "too many requests, please try again later" {
		t.Fatalf("error = %v", bodyMap["error"])
	}
}

func TestPortalRegisterIPRateLimit(t *testing.T) {
	resetDB(t)

	// Invalid email keeps the handler cheap while still exercising the limiter
	// that wraps requireJSON + HandlePortalRegister.
	body, _ := json.Marshal(map[string]string{
		"email":    "not-an-email",
		"password": "test1234",
	})
	const budget = 5
	for i := range budget {
		resp := doRawRequest(t, "POST", "/portal/register", "application/json", body, nil)
		if resp.StatusCode == http.StatusTooManyRequests {
			resp.Body.Close()
			t.Fatalf("request %d: unexpectedly rate limited", i+1)
		}
		resp.Body.Close()
	}

	resp := doRawRequest(t, "POST", "/portal/register", "application/json", body, nil)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("over-budget status = %d, want 429", resp.StatusCode)
	}
	if ra := resp.Header.Get("Retry-After"); ra != "60" {
		t.Fatalf("Retry-After = %q, want 60", ra)
	}
	assertJSONError(t, resp, http.StatusTooManyRequests, "too many requests, please try again later")
}

func TestPortalLoginDisabledAccountWrongPasswordIs401(t *testing.T) {
	resetDB(t)
	cid := insertTestCustomer(t, "disabled-wrong@example.com")
	testDB.Exec("UPDATE customers SET status = 'banned' WHERE id = ?", cid)

	resp := doJSON("POST", "/portal/login", map[string]string{
		"email":    "disabled-wrong@example.com",
		"password": "not-the-password",
	}, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "invalid credentials")

	resp = doJSON("POST", "/portal/login", map[string]string{
		"email":    "disabled-wrong@example.com",
		"password": "test123",
	}, nil)
	assertJSONError(t, resp, http.StatusForbidden, "account disabled")
}

func TestLoginErrorMessagesUnified(t *testing.T) {
	resetDB(t)

	resp := doJSON("POST", "/admin/login", map[string]string{
		"username": "no-such-user",
		"password": "whatever",
	}, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "invalid credentials")

	resp = doJSON("POST", "/admin/login", map[string]string{
		"username": testCfg.AdminUser,
		"password": "definitely-wrong",
	}, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "invalid credentials")

	resp = doJSON("POST", "/portal/login", map[string]string{
		"email":    "no-such-customer@example.com",
		"password": "whatever",
	}, nil)
	assertJSONError(t, resp, http.StatusUnauthorized, "invalid credentials")
}
