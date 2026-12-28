package handler

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"hive/registry/internal/model"
)

const (
	testRelayUUID    = "c5299c89-5f26-44de-8fe4-def079aeabd1"
	testRelayServer  = "67.230.190.197"
	testRelayOffUUID = "dddddddd-1111-4222-8333-444444444444"
	testRelayOffHost = "198.51.100.90"
)

func createTestGroup(t *testing.T, name string) (int, string) {
	t.Helper()
	resp := doJSON("POST", "/admin/subscription-groups", map[string]string{"name": name}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	g := parseJSON(resp)
	return int(g["id"].(float64)), g["token"].(string)
}

func createTestRelay(t *testing.T, name, server, uuid, path string, port int, enabled bool) int {
	t.Helper()
	resp := doJSON("POST", "/admin/relay-nodes", map[string]any{
		"name":    name,
		"uuid":    uuid,
		"server":  server,
		"port":    port,
		"sni":     server,
		"host":    server,
		"path":    path,
		"enabled": enabled,
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	return int(parseJSON(resp)["id"].(float64))
}

func relayToken(id int) string {
	return fmt.Sprintf("%s%d", relayTokenPrefix, id)
}

func groupNodes(t *testing.T, groupID int) []string {
	t.Helper()
	resp := doJSON("GET", fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID), nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	return parseStringArray(resp)
}

func TestSubscriptionGroupRelayMembershipAPI(t *testing.T) {
	resetDB(t)
	insertSubTestNode(t, "112233445566")
	groupID, _ := createTestGroup(t, "relay-group")
	relayID := createTestRelay(t, "中转一号", testRelayServer, testRelayUUID, "/relayws?ed=2560", 24080, true)
	nodesPath := fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID)

	// Malformed or unknown relay ids are rejected before touching membership.
	for _, bad := range []string{"relay:", "relay:abc", "relay:0", "relay:-1", "relay:999999"} {
		resp := doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{"112233445566", bad}}, adminCookie())
		assertStatus(t, resp, http.StatusBadRequest)
		resp.Body.Close()
	}
	if got := groupNodes(t, groupID); len(got) != 0 {
		t.Fatalf("rejected PUT changed membership: %v", got)
	}

	// MACs and relay tokens coexist; duplicate relay ids are deduped.
	wantToken := relayToken(relayID)
	resp := doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{
		"112233445566", wantToken, wantToken,
	}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	got := groupNodes(t, groupID)
	if len(got) != 2 || got[0] != "112233445566" || got[1] != wantToken {
		t.Fatalf("group nodes = %v, want [112233445566 %s]", got, wantToken)
	}
	if n := scalar(t, "SELECT COUNT(*) FROM subscription_group_relays WHERE group_id = ?", groupID); n != 1 {
		t.Fatalf("relay membership rows = %d, want 1", n)
	}

	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var groups []model.SubscriptionGroup
	decodeBody(t, resp, &groups)
	if len(groups) != 1 || groups[0].NodeCount != 2 {
		t.Fatalf("group list node_count must count nodes and relays: %+v", groups)
	}

	// Replacing the list drops relay membership again.
	resp = doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{wantToken}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := groupNodes(t, groupID); len(got) != 1 || got[0] != wantToken {
		t.Fatalf("group nodes after relay-only PUT = %v", got)
	}
	if n := scalar(t, "SELECT COUNT(*) FROM subscription_group_nodes WHERE group_id = ?", groupID); n != 0 {
		t.Fatalf("stale node membership rows = %d, want 0", n)
	}
}

func TestSubscriptionGroupRelayOperatorExports(t *testing.T) {
	resetDB(t)
	customerToken := setupCustomerSubscription(t)
	insertSubTestNode(t, "334455667788")
	mustExec(t, "UPDATE nodes SET cf_url=?, exit_direction='domestic' WHERE mac=?", "https://domestic.example.com", "334455667788")
	groupID, groupToken := createTestGroup(t, "relay-export")
	enabledID := createTestRelay(t, "中转启用", testRelayServer, testRelayUUID, "/relayws?ed=2560", 24080, true)
	disabledID := createTestRelay(t, "中转禁用", testRelayOffHost, testRelayOffUUID, "/off", 24443, false)

	nodesPath := fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID)
	resp := doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{
		"aabbccddeeff", "334455667788", relayToken(enabledID), relayToken(disabledID),
	}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	// Omitted direction exports every node (both directions) plus relays.
	clash := readBody(doJSON("GET", "/s/"+groupToken+"?format=clash", nil, nil))
	for _, want := range []string{
		"中转启用", "server: " + testRelayServer, "port: 24080", "uuid: " + testRelayUUID,
		"servername: " + testRelayServer, `path: "/relayws"`, "test.example.com", "domestic.example.com",
	} {
		if !strings.Contains(clash, want) {
			t.Fatalf("/s clash export missing %q:\n%s", want, clash)
		}
	}
	for _, leak := range []string{"中转禁用", testRelayOffHost, testRelayOffUUID} {
		if strings.Contains(clash, leak) {
			t.Fatalf("/s clash export leaked disabled relay %q:\n%s", leak, clash)
		}
	}

	vlessRaw := readBody(doJSON("GET", "/s/"+groupToken+"?format=vless", nil, nil))
	vlessBytes, err := base64.StdEncoding.DecodeString(vlessRaw)
	if err != nil {
		t.Fatalf("decode vless export: %v", err)
	}
	vless := string(vlessBytes)
	if !strings.Contains(vless, "vless://"+testRelayUUID+"@"+testRelayServer+":24080?") ||
		!strings.Contains(vless, "path=%2Frelayws%3Fed%3D2560") {
		t.Fatalf("/s vless export missing enabled relay link:\n%s", vless)
	}
	if strings.Contains(vless, testRelayOffUUID) || strings.Contains(vless, testRelayOffHost) {
		t.Fatalf("/s vless export leaked disabled relay:\n%s", vless)
	}
	if !strings.Contains(vless, "domestic.example.com") {
		t.Fatalf("/s vless export missing domestic node:\n%s", vless)
	}

	// Explicit direction keeps the old direction-split filter.
	overseas := readBody(doJSON("GET", "/s/"+groupToken+"?format=clash&direction=overseas", nil, nil))
	if !strings.Contains(overseas, "test.example.com") {
		t.Fatalf("/s overseas clash export missing overseas node:\n%s", overseas)
	}
	if strings.Contains(overseas, "domestic.example.com") {
		t.Fatalf("/s overseas clash export leaked domestic node:\n%s", overseas)
	}
	overseasVlessRaw := readBody(doJSON("GET", "/s/"+groupToken+"?format=vless&direction=overseas", nil, nil))
	if decoded, err := base64.StdEncoding.DecodeString(overseasVlessRaw); err != nil {
		t.Fatalf("decode overseas vless export: %v", err)
	} else if strings.Contains(string(decoded), "domestic.example.com") {
		t.Fatalf("/s overseas vless export leaked domestic node:\n%s", decoded)
	}

	domestic := readBody(doJSON("GET", "/s/"+groupToken+"?format=clash&direction=domestic", nil, nil))
	if strings.Contains(domestic, testRelayServer) || strings.Contains(domestic, testRelayUUID) {
		t.Fatalf("/s domestic clash export must exclude overseas-only relays:\n%s", domestic)
	}

	// Customer-scoped export must never include admin-only relays.
	scoped := readBody(doJSON("GET", "/s/"+groupToken+"?subscription="+customerToken+"&format=clash", nil, nil))
	if strings.Contains(scoped, testRelayServer) || strings.Contains(scoped, testRelayUUID) || strings.Contains(scoped, "中转启用") {
		t.Fatalf("customer-scoped export leaked relay:\n%s", scoped)
	}
	scopedVless := readBody(doJSON("GET", "/s/"+groupToken+"?subscription="+customerToken+"&format=vless", nil, nil))
	if decoded, err := base64.StdEncoding.DecodeString(scopedVless); err == nil {
		if strings.Contains(string(decoded), testRelayUUID) || strings.Contains(string(decoded), testRelayServer) {
			t.Fatalf("customer-scoped vless export leaked relay:\n%s", decoded)
		}
	}

	// Legacy group-token export includes relays too.
	legacy := readBody(doJSON("GET", "/subscription/clash?token="+groupToken, nil, nil))
	if !strings.Contains(legacy, testRelayServer) || !strings.Contains(legacy, testRelayUUID) || !strings.Contains(legacy, "中转启用") {
		t.Fatalf("legacy group clash export missing relay:\n%s", legacy)
	}
	legacyVlessRaw := readBody(doJSON("GET", "/subscription?token="+groupToken, nil, nil))
	legacyVless, err := base64.StdEncoding.DecodeString(legacyVlessRaw)
	if err != nil {
		t.Fatalf("decode legacy vless export: %v", err)
	}
	if !strings.Contains(string(legacyVless), testRelayUUID+"@"+testRelayServer+":24080") {
		t.Fatalf("legacy group vless export missing relay:\n%s", legacyVless)
	}
}

func TestGatewayAdminGroupRelayUpstreams(t *testing.T) {
	resetDB(t)
	gw := "112233445566"
	upstream := "aabbccddeeff"
	insertSubTestNode(t, upstream)
	mustExec(t, "UPDATE nodes SET exit_direction = 'overseas', exit_enabled = 1, owner_exit_enabled = 1, subscription_sync = 1 WHERE mac = ?", upstream)
	insertSubTestNode(t, gw)
	mustExec(t, "UPDATE nodes SET gateway_enabled = 1, gateway_direction = 'domestic', gateway_upstream_mode = 'auto' WHERE mac = ?", gw)

	groupID, _ := createTestGroup(t, "gateway-relay")
	var groupUUID string
	if err := testDB.Raw("SELECT xray_uuid FROM subscription_groups WHERE id = ?", groupID).Scan(&groupUUID).Error; err != nil || groupUUID == "" {
		t.Fatalf("group xray_uuid = %q (%v)", groupUUID, err)
	}
	mustExec(t, "UPDATE nodes SET bound_admin_group_id = ?, bound_subscription_id = NULL WHERE mac = ?", groupID, gw)

	enabledID := createTestRelay(t, "中转启用", testRelayServer, testRelayUUID, "/relayws?ed=2560", 24080, true)
	disabledID := createTestRelay(t, "中转禁用", testRelayOffHost, testRelayOffUUID, "/off", 24443, false)
	nodesPath := fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID)
	resp := doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{
		upstream, relayToken(enabledID), relayToken(disabledID),
	}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	cred := deviceToken(t, gw)
	getConfig := func() (string, string) {
		t.Helper()
		resp := doBearer("GET", "/nodes/"+gw+"/clash-config", nil, cred)
		assertStatus(t, resp, http.StatusOK)
		return resp.Header.Get("X-Hive-Access"), readBody(resp)
	}

	access, body := getConfig()
	if access != "active" {
		t.Fatalf("gateway access = %q, want active; body:\n%s", access, body)
	}
	for _, want := range []string{
		"uuid: " + groupUUID,
		"uuid: " + testRelayUUID,
		"server: " + testRelayServer,
		"port: 24080",
		`path: "/relayws"`,
		"servername: " + testRelayServer,
		`name: "中转启用"`,
		"test.example.com",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("admin-group gateway missing %q:\n%s", want, body)
		}
	}
	for _, leak := range []string{testRelayOffHost, testRelayOffUUID, "中转禁用"} {
		if strings.Contains(body, leak) {
			t.Fatalf("admin-group gateway leaked disabled relay %q:\n%s", leak, body)
		}
	}

	// Manual mode excludes relays.
	mustExec(t, "UPDATE nodes SET gateway_upstream_mode = 'manual' WHERE mac = ?", gw)
	_, manualBody := getConfig()
	if strings.Contains(manualBody, testRelayUUID) || strings.Contains(manualBody, testRelayServer) || strings.Contains(manualBody, "中转启用") {
		t.Fatalf("manual-mode gateway must exclude relays:\n%s", manualBody)
	}
	if !strings.Contains(manualBody, "uuid: "+groupUUID) {
		t.Fatalf("manual-mode gateway lost its node upstream:\n%s", manualBody)
	}
	mustExec(t, "UPDATE nodes SET gateway_upstream_mode = 'auto' WHERE mac = ?", gw)

	// A blocked gateway must never leak relay credentials.
	mustExec(t, "UPDATE nodes SET enabled = 0 WHERE mac = ?", gw)
	access, blockedBody := getConfig()
	if access != "blocked" {
		t.Fatalf("disabled gateway access = %q, want blocked", access)
	}
	for _, leak := range []string{testRelayUUID, testRelayServer, groupUUID, "type: vless"} {
		if strings.Contains(blockedBody, leak) {
			t.Fatalf("blocked gateway leaked %q:\n%s", leak, blockedBody)
		}
	}
	if !strings.Contains(blockedBody, "MATCH,直连") {
		t.Fatalf("blocked gateway must degrade to DIRECT:\n%s", blockedBody)
	}
	mustExec(t, "UPDATE nodes SET enabled = 1 WHERE mac = ?", gw)

	// A relay-only admin group still authorizes an overseas-dialing gateway.
	resp = doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{relayToken(enabledID)}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	access, relayOnly := getConfig()
	if access != "active" || !strings.Contains(relayOnly, testRelayUUID) || !strings.Contains(relayOnly, "MATCH,代理") {
		t.Fatalf("relay-only admin group gateway not active: access=%q\n%s", access, relayOnly)
	}
	if strings.Contains(relayOnly, "test.example.com") {
		t.Fatalf("relay-only gateway still exposed removed node:\n%s", relayOnly)
	}

	// Only a disabled relay left means no usable upstream → blocked.
	resp = doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{relayToken(disabledID)}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	access, disabledOnly := getConfig()
	if access != "blocked" {
		t.Fatalf("disabled-relay-only gateway access = %q, want blocked", access)
	}
	if strings.Contains(disabledOnly, testRelayOffUUID) || strings.Contains(disabledOnly, testRelayOffHost) {
		t.Fatalf("blocked gateway leaked disabled relay:\n%s", disabledOnly)
	}
}

func TestSubscriptionGroupRelayCleanup(t *testing.T) {
	resetDB(t)
	insertSubTestNode(t, "aabbccddeeff")
	relayID := createTestRelay(t, "中转一号", testRelayServer, testRelayUUID, "/relayws?ed=2560", 24080, true)
	keepID := createTestRelay(t, "中转二号", testRelayOffHost, testRelayOffUUID, "/relayws2", 24444, true)
	groupID, groupToken := createTestGroup(t, "relay-cleanup")
	nodesPath := fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID)
	resp := doJSON("PUT", nodesPath, SetGroupNodesRequest{Nodes: []string{
		"aabbccddeeff", relayToken(relayID), relayToken(keepID),
	}}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	// Deleting a relay removes its group membership and export entry.
	resp = doJSON("DELETE", fmt.Sprintf("/admin/relay-nodes/%d", relayID), nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if n := scalar(t, "SELECT COUNT(*) FROM subscription_group_relays WHERE relay_id = ?", relayID); n != 0 {
		t.Fatalf("deleted relay membership rows = %d, want 0", n)
	}
	got := groupNodes(t, groupID)
	for _, entry := range got {
		if entry == relayToken(relayID) {
			t.Fatalf("deleted relay still in group nodes: %v", got)
		}
	}
	if !strings.Contains(strings.Join(got, ","), relayToken(keepID)) {
		t.Fatalf("unrelated relay membership lost: %v", got)
	}
	clash := readBody(doJSON("GET", "/s/"+groupToken+"?format=clash", nil, nil))
	if strings.Contains(clash, testRelayUUID) || strings.Contains(clash, testRelayServer) {
		t.Fatalf("deleted relay still exported:\n%s", clash)
	}

	// Deleting the group removes remaining membership rows.
	resp = doJSON("DELETE", fmt.Sprintf("/admin/subscription-groups/%d", groupID), nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if n := scalar(t, "SELECT COUNT(*) FROM subscription_group_relays WHERE group_id = ?", groupID); n != 0 {
		t.Fatalf("deleted group relay membership rows = %d, want 0", n)
	}
	if n := scalar(t, "SELECT COUNT(*) FROM relay_nodes WHERE id = ?", keepID); n != 1 {
		t.Fatalf("group delete removed relay node itself: count=%d", n)
	}
}
