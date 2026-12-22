package handler

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"hive/registry/internal/model"
)

func TestAdminSubscriptionGroupBindingAndGateway(t *testing.T) {
	resetDB(t)
	cid := insertTestCustomer(t, "admin-sub-owner@example.com")
	mustExec(t, "UPDATE users SET customer_id = ? WHERE username = 'admin'", cid)

	gw := "112233445566"
	upstream := "aabbccddeeff"
	insertSubTestNode(t, upstream)
	mustExec(t, "UPDATE nodes SET exit_direction = 'domestic', exit_enabled = 1, owner_exit_enabled = 1 WHERE mac = ?", upstream)
	portalGatewayNode(t, gw, cid)
	mustExec(t, "UPDATE nodes SET subscription_sync = 1, country = 'US', gateway_direction = 'global' WHERE mac = ?", gw)

	now := time.Now().UTC().Format(model.TimeLayout)
	groupUUID := "88888888-7777-4666-8555-444444444444"
	if err := testDB.Exec(
		"INSERT INTO subscription_groups (name, token, xray_uuid, created_at, updated_at) VALUES ('全局', ?, ?, ?, ?)",
		strings.Repeat("b", 64), groupUUID, now, now,
	).Error; err != nil {
		t.Fatal(err)
	}
	groupID := uint(scalar(t, "SELECT id FROM subscription_groups WHERE name = '全局'"))
	mustExec(t, "INSERT INTO subscription_group_nodes (group_id, node_mac) VALUES (?, ?)", groupID, upstream)

	resp := doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var groups []model.SubscriptionGroup
	decodeBody(t, resp, &groups)
	if len(groups) != 1 || groups[0].Name != "全局" || groups[0].NodeCount != 1 {
		t.Fatalf("admin subscription groups = %+v", groups)
	}

	// Unbound admin gateway is blocked; binding the admin subscription group opens it.
	assertGatewayAccess(t, gw, deviceToken(t, gw), "blocked")
	resp = doJSON("PUT", "/admin/my-devices/"+gw+"/admin-subscription",
		map[string]uint{"group_id": groupID}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT COALESCE(bound_admin_group_id, 0) FROM nodes WHERE mac = ?", gw); got != int64(groupID) {
		t.Fatalf("bound_admin_group_id = %d, want %d", got, groupID)
	}
	if got := scalar(t, "SELECT COALESCE(bound_subscription_id, 0) FROM nodes WHERE mac = ?", gw); got != 0 {
		t.Fatalf("bound_subscription_id = %d, want 0", got)
	}

	resp = doBearer("GET", "/nodes/"+gw+"/clash-config", nil, deviceToken(t, gw))
	assertStatus(t, resp, http.StatusOK)
	if got := resp.Header.Get("X-Hive-Access"); got != "active" {
		t.Fatalf("gateway access = %q, want active", got)
	}
	body := readBody(resp)
	if !strings.Contains(body, groupUUID) || !strings.Contains(body, "MATCH,代理") {
		t.Fatalf("admin-group gateway config missing group UUID or proxy route: %s", body)
	}

	// Member exit nodes authorize the group identity (group-<id>).
	report := emptyNodeReport()
	resp = doBearer("POST", "/nodes/"+upstream+"/xray-users", report, deviceToken(t, upstream))
	assertStatus(t, resp, http.StatusOK)
	var grant NodeXrayUsersResponse
	decodeBody(t, resp, &grant)
	foundGroup := false
	for _, u := range grant.Users {
		if u.Email == "group-1" && u.UUID == groupUUID {
			foundGroup = true
		}
	}
	if !foundGroup {
		t.Fatalf("exit xray users missing group identity: %+v", grant.Users)
	}

	resp = doJSON("DELETE", "/admin/my-devices/"+gw+"/admin-subscription", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT COALESCE(bound_admin_group_id, 0) FROM nodes WHERE mac = ?", gw); got != 0 {
		t.Fatalf("bound_admin_group_id = %d after unbind, want 0", got)
	}
	assertGatewayAccess(t, gw, deviceToken(t, gw), "blocked")
}

func TestAdminMyDevicesHeaderOverridesStaleCustomerCookie(t *testing.T) {
	resetDB(t)
	adminCid := insertTestCustomer(t, "admin-linked@example.com")
	staleCid := insertTestCustomer(t, "stale-customer@example.com")
	mustExec(t, "UPDATE users SET customer_id = ? WHERE username = 'admin'", adminCid)
	mac := "112233445566"
	portalGatewayNode(t, mac, adminCid)

	req, _ := http.NewRequest("GET", testServer.URL+"/portal/devices", nil)
	req.AddCookie(adminCookie())
	req.AddCookie(customerCookie(staleCid))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	assertStatus(t, resp, http.StatusOK)
	var stale []map[string]any
	decodeBody(t, resp, &stale)
	if len(stale) != 0 {
		t.Fatalf("stale customer cookie should yield 0 devices, got %d", len(stale))
	}

	req2, _ := http.NewRequest("GET", testServer.URL+"/portal/devices", nil)
	req2.AddCookie(adminCookie())
	req2.AddCookie(customerCookie(staleCid))
	req2.Header.Set("X-Hive-Admin-My-Devices", "1")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	assertStatus(t, resp2, http.StatusOK)
	var linked []map[string]any
	decodeBody(t, resp2, &linked)
	if len(linked) != 1 || linked[0]["mac"] != mac {
		t.Fatalf("admin context should resolve linked customer devices, got %+v", linked)
	}
}

func TestAdminSubscriptionGroupAllowsAnyGatewayDevice(t *testing.T) {
	resetDB(t)
	// Admin account is not linked to any customer; the device is owned by a
	// different customer (e.g. hive-8928d8 under wuki). Admin group binding must
	// still work from the admin backend.
	owner := insertTestCustomer(t, "admin-sub-other@example.com")
	mac := "112233445566"
	insertSubTestNode(t, mac)
	mustExec(t, "UPDATE nodes SET owner_customer_id = ?, gateway_enabled = 1 WHERE mac = ?", owner, mac)
	now := time.Now().UTC().Format(model.TimeLayout)
	if err := testDB.Exec(
		"INSERT INTO subscription_groups (name, token, xray_uuid, created_at, updated_at) VALUES ('全局', ?, ?, ?, ?)",
		strings.Repeat("c", 64), "77777777-6666-4555-8444-333333333333", now, now,
	).Error; err != nil {
		t.Fatal(err)
	}
	groupID := uint(scalar(t, "SELECT id FROM subscription_groups WHERE name = '全局'"))

	resp := doJSON("PUT", "/admin/my-devices/"+mac+"/admin-subscription",
		map[string]uint{"group_id": groupID}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT COALESCE(bound_admin_group_id, 0) FROM nodes WHERE mac = ?", mac); got != int64(groupID) {
		t.Fatalf("bound_admin_group_id = %d, want %d", got, groupID)
	}

	resp = doJSON("PUT", "/admin/my-devices/112233445500/admin-subscription",
		map[string]uint{"group_id": groupID}, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
}
