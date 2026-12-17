package handler

import (
	"encoding/base64"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
)

const sampleRelayURL = "vless://c5299c89-5f26-44de-8fe4-def079aeabd1@67.230.190.197:24080?path=%2Fray%3Fed%3D2560&security=tls&encryption=none&insecure=0&host=hive-db988a.548126.xyz&type=ws&allowInsecure=0&sni=hive-db988a.548126.xyz#%E3%80%90%F0%9F%87%A7%F0%9F%87%B7%E8%A5%BF%E3%80%91109%20-%20hive-db988a%20%E4%B8%AD%E8%BD%AC"

func TestRelayNodeCRUDAndIsolation(t *testing.T) {
	resetDB(t)
	customerToken := setupCustomerSubscription(t)

	// Create from a pasted VLESS link.
	resp := doJSON("POST", "/admin/relay-nodes", map[string]any{"url": sampleRelayURL}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	created := parseJSON(resp)
	if created["name"] != "【🇧🇷西】109 - hive-db988a 中转" {
		t.Fatalf("name = %q", created["name"])
	}
	if created["uuid"] != "c5299c89-5f26-44de-8fe4-def079aeabd1" {
		t.Fatalf("uuid = %q", created["uuid"])
	}
	if created["server"] != "67.230.190.197" || created["port"].(float64) != 24080 {
		t.Fatalf("server/port = %v/%v", created["server"], created["port"])
	}
	if created["sni"] != "hive-db988a.548126.xyz" || created["host"] != "hive-db988a.548126.xyz" {
		t.Fatalf("sni/host = %v/%v", created["sni"], created["host"])
	}
	if created["path"] != "/ray?ed=2560" {
		t.Fatalf("path = %q", created["path"])
	}
	link, _ := created["vless_link"].(string)
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "vless" {
		t.Fatalf("bad vless_link %q: %v", link, err)
	}
	if u.User.Username() != "c5299c89-5f26-44de-8fe4-def079aeabd1" || u.Host != "67.230.190.197:24080" {
		t.Fatalf("bad vless_link identity %q", link)
	}
	q := u.Query()
	if q.Get("sni") != "hive-db988a.548126.xyz" {
		t.Fatalf("sni = %q", q.Get("sni"))
	}
	if q.Get("host") != "hive-db988a.548126.xyz" || q.Get("path") != "/ray?ed=2560" {
		t.Fatalf("host/path = %q/%q", q.Get("host"), q.Get("path"))
	}
	if q.Get("type") != "ws" || q.Get("security") != "tls" {
		t.Fatalf("type/security = %q/%q", q.Get("type"), q.Get("security"))
	}
	if u.Fragment != "【🇧🇷西】109 - hive-db988a 中转" {
		t.Fatalf("fragment = %q", u.Fragment)
	}
	id := int(created["id"].(float64))

	// List returns it with the computed link.
	resp = doJSON("GET", "/admin/relay-nodes", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	relays := parseJSONArray(resp)
	if len(relays) != 1 {
		t.Fatalf("expected 1 relay, got %d", len(relays))
	}

	// Patch fields.
	resp = doJSON("PATCH", "/admin/relay-nodes/"+strconv.Itoa(id), map[string]any{
		"name":    "中转二",
		"enabled": false,
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	updated := parseJSON(resp)
	if updated["name"] != "中转二" || updated["enabled"] != false {
		t.Fatalf("update = %+v", updated)
	}
	if updated["server"] != "67.230.190.197" || updated["port"].(float64) != 24080 {
		t.Fatalf("patch lost other fields: %+v", updated)
	}

	// Validation rejects bad payloads.
	resp = doJSON("POST", "/admin/relay-nodes", map[string]any{"url": "http://example.com"}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()
	resp = doJSON("POST", "/admin/relay-nodes", map[string]any{
		"name": "bad", "uuid": "u", "server": "s", "sni": "s", "host": "s", "path": "noslash",
	}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()

	// Admin-only isolation: customer and all-node/group exports never include relays.
	customer := readBody(doJSON("GET", "/c/"+customerToken, nil, nil))
	if strings.Contains(customer, "67.230.190.197") || strings.Contains(customer, "中转二") {
		t.Fatalf("relay leaked into customer subscription: %s", customer)
	}
	all := readBody(doJSON("GET", "/subscription/clash?token=test-admin-api-secret", nil, nil))
	if strings.Contains(all, "67.230.190.197") || strings.Contains(all, "中转二") {
		t.Fatalf("relay leaked into all-nodes export: %s", all)
	}

	// Delete.
	resp = doJSON("DELETE", "/admin/relay-nodes/"+strconv.Itoa(id), nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	resp = doJSON("DELETE", "/admin/relay-nodes/"+strconv.Itoa(id), nil, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
}

func TestRelaySubscriptionLinksAndFormat(t *testing.T) {
	resetDB(t)
	resp := doJSON("GET", "/admin/relay-subscription", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	token := parseJSON(resp)["token"].(string)
	if len(token) != 64 {
		t.Fatalf("relay token = %q", token)
	}

	// Add one enabled and one disabled relay.
	resp = doJSON("POST", "/admin/relay-nodes", map[string]any{"url": sampleRelayURL}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	resp = doJSON("POST", "/admin/relay-nodes", map[string]any{
		"name": "disabled-relay", "uuid": "11111111-2222-4333-8444-555555555555",
		"server": "198.51.100.9", "port": 443, "sni": "disabled.example.com",
		"host": "disabled.example.com", "path": "/ray", "enabled": false,
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	// Default (browser/empty UA) is Clash YAML with custom port/path/sni/host.
	clash := readBody(doJSON("GET", "/r/"+token, nil, nil))
	for _, want := range []string{
		"port: 24080",
		"server: 67.230.190.197",
		"servername: hive-db988a.548126.xyz",
		"Host: hive-db988a.548126.xyz",
		"path: \"/ray\"",
		"【🇧🇷西】109 - hive-db988a 中转",
	} {
		if !strings.Contains(clash, want) {
			t.Fatalf("clash missing %q:\n%s", want, clash)
		}
	}
	if strings.Contains(clash, "disabled.example.com") {
		t.Fatalf("disabled relay exported:\n%s", clash)
	}

	// Explicit VLESS returns base64 links.
	vlessBody := readBody(doJSON("GET", "/r/"+token+"?format=vless", nil, nil))
	decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(vlessBody))
	if err != nil {
		t.Fatalf("decode vless: %v", err)
	}
	if !strings.Contains(string(decoded), "vless://c5299c89-5f26-44de-8fe4-def079aeabd1@67.230.190.197:24080") {
		t.Fatalf("vless missing relay link: %s", decoded)
	}
	if strings.Contains(string(decoded), "disabled.example.com") {
		t.Fatalf("disabled relay in vless: %s", decoded)
	}

	// v2rayN UA opts into VLESS; explicit format overrides UA.
	resp = doBearerWithUA("GET", "/r/"+token, "v2rayN/7.0")
	assertStatus(t, resp, http.StatusOK)
	uaBody := readBody(resp)
	if _, err := base64.StdEncoding.DecodeString(strings.TrimSpace(uaBody)); err != nil {
		t.Fatalf("v2rayN UA should return base64 VLESS: %v", err)
	}
	explicitClash := readBody(doJSON("GET", "/r/"+token+"?format=clash", nil, nil))
	if !strings.Contains(explicitClash, "proxies:") {
		t.Fatalf("format=clash should return YAML: %s", explicitClash)
	}

	// Bad token / bad format.
	resp = doJSON("GET", "/r/"+strings.Repeat("a", 64), nil, nil)
	assertStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
	resp = doJSON("GET", "/r/"+token+"?format=sing-box", nil, nil)
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()

	// Reset invalidates the old token.
	resp = doJSON("POST", "/admin/relay-subscription/reset-token", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	newToken := parseJSON(resp)["token"].(string)
	if newToken == token || len(newToken) != 64 {
		t.Fatalf("reset token = %q", newToken)
	}
	resp = doJSON("GET", "/r/"+token, nil, nil)
	assertStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
	resp = doJSON("GET", "/r/"+newToken, nil, nil)
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
}

func TestRelayAdminEndpointsRequireAuth(t *testing.T) {
	resetDB(t)
	for _, tc := range []struct{ method, path string }{
		{"GET", "/admin/relay-nodes"},
		{"POST", "/admin/relay-nodes"},
		{"GET", "/admin/relay-subscription"},
		{"POST", "/admin/relay-subscription/reset-token"},
	} {
		resp := doJSON(tc.method, tc.path, map[string]any{}, nil)
		assertStatus(t, resp, http.StatusUnauthorized)
		resp.Body.Close()
	}
}

func doBearerWithUA(method, path, ua string) *http.Response {
	req, err := http.NewRequest(method, testServer.URL+path, nil)
	if err != nil {
		log.Fatalf("doBearerWithUA %s %s: %v", method, path, err)
	}
	req.Header.Set("User-Agent", ua)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatalf("doBearerWithUA %s %s: %v", method, path, err)
	}
	return resp
}
