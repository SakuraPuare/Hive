package handler

import (
	"net/http"
	"testing"
	"time"
)

func TestMyDevicesAdminSessionUsesLinkedCustomer(t *testing.T) {
	resetDB(t)
	cid := insertTestCustomer(t, "admin-owner@example.com")
	mac := "aabbccddeeff"
	portalGatewayNode(t, mac, cid)
	mustExec(t, "UPDATE users SET customer_id = ? WHERE username = ?", cid, "admin")

	resp := doJSON("GET", "/portal/devices", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	list := parseJSONArray(resp)
	if len(list) != 1 || list[0]["mac"] != mac {
		t.Fatalf("admin device list = %v, want [%s]", list, mac)
	}

	resp = doJSON("PUT", "/portal/devices/"+mac+"/exit", map[string]any{"enabled": false}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT owner_exit_enabled FROM nodes WHERE mac = ?", mac); got != 0 {
		t.Fatalf("owner_exit_enabled = %d, want 0", got)
	}
	if got := scalar(t, "SELECT COUNT(*) FROM audit_logs WHERE username = 'admin' AND action = 'device_exit_toggle'"); got != 1 {
		t.Fatalf("admin audit rows = %d, want 1", got)
	}

	planID := insertTestPlan(t, "admin-plan")
	subID := insertTestSubscription(t, cid, planID, "active", time.Now().Add(24*time.Hour))
	resp = doJSON("PUT", "/portal/devices/"+mac+"/subscription", map[string]any{"subscription_id": subID}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT bound_subscription_id FROM nodes WHERE mac = ?", mac); got != int64(subID) {
		t.Fatalf("bound_subscription_id = %d, want %d", got, subID)
	}
}

func TestMyDevicesAdminNeedsLinkedCustomerAndCanLinkSelf(t *testing.T) {
	resetDB(t)
	resp := doJSON("GET", "/portal/devices", nil, adminCookie())
	assertStatus(t, resp, http.StatusConflict)
	resp.Body.Close()

	cid := insertTestCustomer(t, "selflink-admin@example.com")
	resp = doJSON("PUT", "/admin/me/customer", map[string]any{"customer_id": cid}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if got := scalar(t, "SELECT customer_id FROM users WHERE username = 'admin'"); got != int64(cid) {
		t.Fatalf("users.customer_id = %d, want %d", got, cid)
	}

	resp = doJSON("GET", "/portal/devices", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()
}
