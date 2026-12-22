package handler

import (
	"net/http"
	"strings"
	"testing"
)

func TestAdminSubscriptionBindingAndGateway(t *testing.T) {
	resetDB(t)
	cid := insertTestCustomer(t, "admin-sub-owner@example.com")
	mustExec(t, "UPDATE users SET customer_id = ? WHERE username = 'admin'", cid)

	gw := "112233445566"
	upstream := "aabbccddeeff"
	insertSubTestNode(t, upstream)
	mustExec(t, "UPDATE nodes SET exit_direction = 'domestic', exit_enabled = 1, owner_exit_enabled = 1 WHERE mac = ?", upstream)
	portalGatewayNode(t, gw, cid)
	mustExec(t, "UPDATE nodes SET subscription_sync = 1, country = 'US', gateway_direction = 'global' WHERE mac = ?", gw)

	var adminUUID string
	if err := testDB.Raw("SELECT xray_uuid FROM admin_subscriptions WHERE id = 1").Scan(&adminUUID).Error; err != nil || adminUUID == "" {
		t.Fatalf("seeded admin subscription missing: %v", err)
	}

	resp := doJSON("GET", "/admin/admin-subscriptions", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var subs []AdminSubscription
	decodeBody(t, resp, &subs)
	if len(subs) != 1 || subs[0].ID != 1 || !subs[0].Enabled || subs[0].Name != "管理员订阅" {
		t.Fatalf("admin subscriptions = %+v", subs)
	}

	// Unbound admin gateway is blocked; binding the admin subscription opens it.
	assertGatewayAccess(t, gw, deviceToken(t, gw), "blocked")
	resp = doJSON("PUT", "/admin/my-devices/"+gw+"/admin-subscription",
		map[string]uint{"admin_subscription_id": 1}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT COALESCE(bound_admin_subscription_id, 0) FROM nodes WHERE mac = ?", gw); got != 1 {
		t.Fatalf("bound_admin_subscription_id = %d, want 1", got)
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
	if !strings.Contains(body, adminUUID) || !strings.Contains(body, "MATCH,代理") {
		t.Fatalf("admin-bound gateway config missing admin UUID or proxy route: %s", body)
	}

	// Exit nodes authorize the admin identity and ignore it for traffic billing.
	report := emptyNodeReport()
	resp = doBearer("POST", "/nodes/"+upstream+"/xray-users", report, deviceToken(t, upstream))
	assertStatus(t, resp, http.StatusOK)
	var grant NodeXrayUsersResponse
	decodeBody(t, resp, &grant)
	foundAdmin := false
	for _, u := range grant.Users {
		if u.Email == "admin-1" && u.UUID == adminUUID {
			foundAdmin = true
		}
	}
	if !foundAdmin {
		t.Fatalf("exit xray users missing admin-1: %+v", grant.Users)
	}

	resp = doJSON("DELETE", "/admin/my-devices/"+gw+"/admin-subscription", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT COALESCE(bound_admin_subscription_id, 0) FROM nodes WHERE mac = ?", gw); got != 0 {
		t.Fatalf("bound_admin_subscription_id = %d after unbind, want 0", got)
	}
	assertGatewayAccess(t, gw, deviceToken(t, gw), "blocked")
}

func TestAdminSubscriptionRejectsUnlinkedAdminAndForeignDevice(t *testing.T) {
	resetDB(t)
	mac := "112233445566"
	insertSubTestNode(t, mac)

	resp := doJSON("PUT", "/admin/my-devices/"+mac+"/admin-subscription",
		map[string]uint{"admin_subscription_id": 1}, adminCookie())
	assertStatus(t, resp, http.StatusConflict)
	resp.Body.Close()

	cid := insertTestCustomer(t, "admin-sub-self@example.com")
	other := insertTestCustomer(t, "admin-sub-other@example.com")
	mustExec(t, "UPDATE users SET customer_id = ? WHERE username = 'admin'", cid)
	mustExec(t, "UPDATE nodes SET owner_customer_id = ?, gateway_enabled = 1 WHERE mac = ?", other, mac)

	resp = doJSON("PUT", "/admin/my-devices/"+mac+"/admin-subscription",
		map[string]uint{"admin_subscription_id": 1}, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
}
