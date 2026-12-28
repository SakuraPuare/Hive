package handler

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestGroupSubscriptionFormatNegotiation(t *testing.T) {
	resetDB(t)
	customerToken := setupCustomerSubscription(t)
	insertSubTestNode(t, "112233445566")
	insertSubTestNode(t, "223344556677")
	insertSubTestNode(t, "334455667788")
	mustExec(t, "UPDATE nodes SET cf_url=? WHERE mac=?", "https://allowed.example.com", "aabbccddeeff")
	mustExec(t, "UPDATE nodes SET cf_url=? WHERE mac=?", "https://group-only.example.com", "112233445566")
	mustExec(t, "UPDATE nodes SET cf_url=? WHERE mac=?", "https://outside.example.com", "223344556677")
	mustExec(t, "UPDATE nodes SET cf_url=?, exit_direction='domestic' WHERE mac=?", "https://domestic.example.com", "334455667788")

	resp := doJSON("POST", "/admin/subscription-groups", map[string]string{"name": "format-test"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	group := parseJSON(resp)
	groupID := int(group["id"].(float64))
	groupToken := group["token"].(string)
	for _, mac := range []string{"aabbccddeeff", "112233445566", "334455667788"} {
		mustExec(t, "INSERT INTO subscription_group_nodes (group_id, node_mac) VALUES (?, ?)", groupID, mac)
	}

	request := func(path, ua string) *http.Response {
		t.Helper()
		req, err := http.NewRequest(http.MethodGet, testServer.URL+path, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("User-Agent", ua)
		response, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return response
	}

	cases := []struct {
		name, ua, query string
		clash           bool
	}{
		{name: "empty UA defaults clash", clash: true},
		{name: "browser defaults clash", ua: "Mozilla/5.0 Chrome/130.0.0.0", clash: true},
		{name: "unknown defaults clash", ua: "custom-client/1.0", clash: true},
		{name: "v2rayN", ua: "v2rayN/7.0"},
		{name: "v2rayNG", ua: "v2rayNG/1.9"},
		{name: "sing-box falls back to clash not native JSON", ua: "sing-box/1.12", clash: true},
		{name: "substring is not product", ua: "not-v2rayN/1.0", clash: true},
		{name: "case insensitive vless UA", ua: "V2RAYng/1.9"},
		{name: "bare vless UA", ua: "v2rayN"},
		{name: "embedded vless UA", ua: "app/1.0 v2rayNG/1.9"},
		{name: "clash", ua: "Clash/1.18.0", clash: true},
		{name: "mihomo", ua: "mihomo/1.19.0", clash: true},
		{name: "mixed case meta", ua: "cLaSh.MeTa/1.18.0", clash: true},
		{name: "embedded core UA", ua: "Clash-Verge-Rev/2.0 mihomo/1.19.0", clash: true},
		{name: "flclash", ua: "FlClash/0.8", clash: true},
		{name: "explicit clash without UA", query: "?format=clash", clash: true},
		{name: "explicit clash overrides vless UA", ua: "v2rayN/7.0", query: "?format=clash", clash: true},
		{name: "explicit vless overrides clash UA", ua: "Clash/1.18.0", query: "?format=vless"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			response := request("/s/"+groupToken+tc.query, tc.ua)
			assertStatus(t, response, http.StatusOK)
			if !strings.Contains(strings.Join(response.Header.Values("Vary"), ","), "User-Agent") || response.Header.Get("Cache-Control") != "no-store" {
				t.Fatalf("missing format cache isolation: %v", response.Header)
			}
			wantExt := ".txt"
			if tc.clash {
				wantExt = ".yaml"
			}
			if !strings.Contains(response.Header.Get("Content-Disposition"), wantExt) {
				t.Fatalf("wrong format filename: %s", response.Header.Get("Content-Disposition"))
			}
			body := readBody(response)
			assertGroupSubscriptionNodes(t, body, tc.clash, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", []string{"allowed.example.com", "group-only.example.com", "domestic.example.com"})
			if tc.clash && (!strings.Contains(body, "name: 境内") || !strings.Contains(body, "name: 境外")) {
				t.Fatalf("default clash export must carry both 境内 and 境外 groups:\n%s", body)
			}
		})
	}

	for _, format := range []string{"clash", "vless"} {
		t.Run("domestic "+format, func(t *testing.T) {
			response := request("/s/"+groupToken+"?format="+format+"&direction=domestic", "")
			assertStatus(t, response, http.StatusOK)
			assertGroupSubscriptionNodes(t, readBody(response), format == "clash", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", []string{"domestic.example.com"})
		})
		t.Run("overseas "+format, func(t *testing.T) {
			response := request("/s/"+groupToken+"?format="+format+"&direction=overseas", "")
			assertStatus(t, response, http.StatusOK)
			body := readBody(response)
			assertGroupSubscriptionNodes(t, body, format == "clash", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", []string{"allowed.example.com", "group-only.example.com"})
			if format == "clash" {
				if strings.Contains(body, "domestic.example.com") {
					t.Fatalf("explicit overseas export leaked domestic node:\n%s", body)
				}
			} else if decoded, err := base64.StdEncoding.DecodeString(body); err == nil && strings.Contains(string(decoded), "domestic.example.com") {
				t.Fatalf("explicit overseas vless export leaked domestic node:\n%s", decoded)
			}
		})
		t.Run("customer scope "+format, func(t *testing.T) {
			response := request("/s/"+groupToken+"?subscription="+customerToken+"&format="+format, "Clash/1.18.0")
			assertStatus(t, response, http.StatusOK)
			assertGroupSubscriptionNodes(t, readBody(response), format == "clash", "11111111-2222-4333-8444-555555555555", []string{"allowed.example.com"})
		})
		for _, invalidScope := range []string{"", "invalid", strings.Repeat("f", 64)} {
			t.Run("invalid scope "+format+" "+invalidScope, func(t *testing.T) {
				response := request("/s/"+groupToken+"?subscription="+invalidScope+"&format="+format, "Clash/1.18.0")
				defer response.Body.Close()
				if response.StatusCode != http.StatusUnauthorized && response.StatusCode != http.StatusNotFound {
					t.Fatalf("invalid customer scope fell back to group: status %d", response.StatusCode)
				}
			})
		}
	}

	for _, query := range []string{"?format=", "?format=singbox", "?format=Clash", "?format=clash&format=vless", "?format=vless&format=vless", "?format=%ZZ", "?subscription=%ZZ", "?subscription=bad;format=clash", "?subscription=&subscription="} {
		response := request("/s/"+groupToken+query, "Clash/1.18.0")
		assertStatus(t, response, http.StatusBadRequest)
		response.Body.Close()
	}

	// A client cannot recover expired customer credentials by choosing a format
	// or adding the group's token as a second credential.
	mustExec(t, "UPDATE customer_subscriptions SET traffic_used=traffic_limit WHERE token=?", customerToken)
	for _, format := range []string{"clash", "vless"} {
		response := request("/s/"+groupToken+"?subscription="+customerToken+"&token="+groupToken+"&format="+format, "Clash/1.18.0")
		assertStatus(t, response, http.StatusOK)
		body := readBody(response)
		if format == "vless" {
			decoded, err := base64.StdEncoding.DecodeString(body)
			if err != nil {
				t.Fatal(err)
			}
			body = string(decoded)
		} else if !strings.Contains(body, "MATCH,DIRECT") {
			t.Fatalf("missing direct fallback: %s", body)
		}
		if strings.Contains(body, "11111111-2222-4333-8444-555555555555") || strings.Contains(body, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee") || strings.Contains(body, "vless://") || strings.Contains(body, "type: vless") {
			t.Fatalf("quota bypass in %s response", format)
		}
	}

	// Unknown path tokens cannot be authenticated by a master token or a UA.
	response := request("/s/"+strings.Repeat("e", 64)+"?token="+testCfg.AdminAPISecret, "Clash/1.18.0")
	assertStatus(t, response, http.StatusNotFound)
	response.Body.Close()
	response = doBearer("GET", "/admin/users", nil, groupToken)
	assertStatus(t, response, http.StatusUnauthorized)
	response.Body.Close()

	// Both automatic representations are revoked by the existing reset action.
	response = doJSON("POST", fmt.Sprintf("/admin/subscription-groups/%d/reset-token", groupID), nil, adminCookie())
	assertStatus(t, response, http.StatusOK)
	newToken := parseJSON(response)["token"].(string)
	for _, ua := range []string{"v2rayN/7.0", "Clash/1.18.0"} {
		response = request("/s/"+groupToken, ua)
		assertStatus(t, response, http.StatusNotFound)
		response.Body.Close()
		response = request("/s/"+newToken, ua)
		assertStatus(t, response, http.StatusOK)
		assertGroupSubscriptionNodes(t, readBody(response), ua == "Clash/1.18.0", "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", []string{"allowed.example.com", "group-only.example.com", "domestic.example.com"})
	}
}

func assertGroupSubscriptionNodes(t *testing.T, body string, clash bool, uuid string, hosts []string) {
	t.Helper()
	if clash {
		if count := strings.Count(body, "type: vless"); count != len(hosts) {
			t.Fatalf("got %d Clash nodes, want %d", count, len(hosts))
		}
		if count := strings.Count(body, "uuid: "+uuid); count != len(hosts) {
			t.Fatalf("wrong UUIDs in Clash response")
		}
		for _, host := range hosts {
			if !strings.Contains(body, "servername: "+host+"\n") {
				t.Fatalf("missing host %s in Clash response", host)
			}
		}
		return
	}
	decoded, err := base64.StdEncoding.DecodeString(body)
	if err != nil {
		t.Fatalf("expected Base64 VLESS response: %v", err)
	}
	links := strings.Split(string(decoded), "\n")
	if len(links) != len(hosts) {
		t.Fatalf("got %d VLESS nodes, want %d", len(links), len(hosts))
	}
	seen := make(map[string]bool, len(hosts))
	for _, link := range links {
		parsed, err := url.Parse(link)
		if err != nil || parsed.Scheme != "vless" || parsed.User == nil || parsed.User.Username() != uuid {
			t.Fatalf("invalid VLESS identity: %s", link)
		}
		seen[parsed.Query().Get("sni")] = true
	}
	for _, host := range hosts {
		if !seen[host] {
			t.Fatalf("missing host %s in VLESS response", host)
		}
	}
}

func TestGroupSubscriptionDatabaseFailure(t *testing.T) {
	resetDB(t)
	// Unknown tokens are 404, but a failed lookup must not masquerade as one.
	mustExec(t, "RENAME TABLE subscription_groups TO subscription_groups_unavailable")
	t.Cleanup(func() { mustExec(t, "RENAME TABLE subscription_groups_unavailable TO subscription_groups") })
	req := httptest.NewRequest(http.MethodGet, "/s/"+strings.Repeat("a", 64), nil)
	req.SetPathValue("token", strings.Repeat("a", 64))
	response := httptest.NewRecorder()
	testH.HandlePublicGroupSubscription(response, req)
	if response.Code != http.StatusInternalServerError {
		t.Fatalf("database failure returned %d instead of 500", response.Code)
	}
}
