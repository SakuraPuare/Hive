package handler

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"hive/registry/internal/model"
)

func TestCreateSubscriptionGroup(t *testing.T) {
	resetDB(t)

	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{
		"name": "Group A",
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	body := parseJSON(resp)
	id, ok := body["id"].(float64)
	if !ok || id == 0 {
		t.Fatalf("expected non-zero id, got %v", body["id"])
	}
	token, ok := body["token"].(string)
	if !ok || len(token) != 64 {
		t.Fatalf("expected 64-char hex token, got %q", body["token"])
	}
	if body["name"] != "Group A" {
		t.Fatalf("expected name=Group A, got %v", body["name"])
	}
}

func TestCreateSubscriptionGroup_MissingName(t *testing.T) {
	resetDB(t)

	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
}

func TestListSubscriptionGroups(t *testing.T) {
	resetDB(t)

	// 创建两个分组
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "G1"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp = doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "G2"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	groups := parseJSONArray(resp)
	if len(groups) != 2 {
		t.Fatalf("expected 2 groups, got %d", len(groups))
	}
}

func TestListSubscriptionGroups_Empty(t *testing.T) {
	resetDB(t)

	resp := doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	groups := parseJSONArray(resp)
	if len(groups) != 0 {
		t.Fatalf("expected 0 groups, got %d", len(groups))
	}
}

func TestSetAndGetGroupNodes(t *testing.T) {
	resetDB(t)
	insertTestNode(t, "aabbccddeeff")
	insertTestNode(t, "112233445566")

	// 创建分组
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "NodeGroup"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))

	// 设置节点
	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff", "112233445566"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 获取节点
	resp = doJSON("GET", "/admin/subscription-groups/"+groupID+"/nodes", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	nodes := parseStringArray(resp)
	if len(nodes) != 2 {
		t.Fatalf("expected 2 nodes, got %d", len(nodes))
	}
}

func TestSetGroupNodes_ReplaceExisting(t *testing.T) {
	resetDB(t)
	insertTestNode(t, "aabbccddeeff")
	insertTestNode(t, "112233445566")

	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "ReplaceTest"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))

	// 先设置一个节点
	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 替换为另一个节点
	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"112233445566"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	resp = doJSON("GET", "/admin/subscription-groups/"+groupID+"/nodes", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	nodes := parseStringArray(resp)
	if len(nodes) != 1 {
		t.Fatalf("expected 1 node after replace, got %d", len(nodes))
	}
}

func TestUpdateSubscriptionGroup(t *testing.T) {
	resetDB(t)
	insertSubTestNode(t, "112233445566")
	groupID, token := createTestGroup(t, "Old Name")
	relayID := createTestRelay(t, "中转改名", testRelayServer, testRelayUUID, "/relayws?ed=2560", 24080, true)
	resp := doJSON("PUT", fmt.Sprintf("/admin/subscription-groups/%d/nodes", groupID), SetGroupNodesRequest{
		Nodes: []string{"112233445566", relayToken(relayID)},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	resp.Body.Close()

	// Rename trims surrounding whitespace and returns the full updated row.
	resp = doJSON("PATCH", fmt.Sprintf("/admin/subscription-groups/%d", groupID), map[string]any{
		"name": "  New Name  ",
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var updated model.SubscriptionGroup
	decodeBody(t, resp, &updated)
	if updated.ID != uint(groupID) {
		t.Fatalf("id = %d, want %d", updated.ID, groupID)
	}
	if updated.Name != "New Name" {
		t.Fatalf("name = %q, want %q", updated.Name, "New Name")
	}
	if updated.Token != token {
		t.Fatalf("token changed: %q, want %q", updated.Token, token)
	}
	if updated.NodeCount != 2 {
		t.Fatalf("node_count = %d, want 2 (node + relay)", updated.NodeCount)
	}
	if updated.CreatedAt == "" || updated.UpdatedAt == "" {
		t.Fatalf("missing timestamps: %+v", updated)
	}

	// Persisted in the list endpoint with the same node_count.
	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var groups []model.SubscriptionGroup
	decodeBody(t, resp, &groups)
	if len(groups) != 1 || groups[0].Name != "New Name" || groups[0].NodeCount != 2 {
		t.Fatalf("group list after rename = %+v", groups)
	}
	if n := scalar(t, "SELECT COUNT(*) FROM subscription_groups WHERE id = ? AND name = ?", groupID, "New Name"); n != 1 {
		t.Fatalf("renamed row count = %d, want 1", n)
	}

	// Exactly 64 runes is allowed (column is VARCHAR(64)).
	maxName := strings.Repeat("名", 64)
	resp = doJSON("PATCH", fmt.Sprintf("/admin/subscription-groups/%d", groupID), map[string]any{
		"name": maxName,
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	if got := parseJSON(resp)["name"]; got != maxName {
		t.Fatalf("64-rune name not persisted: %v", got)
	}
}

func TestUpdateSubscriptionGroup_Validation(t *testing.T) {
	resetDB(t)
	groupID, _ := createTestGroup(t, "Keep Me")
	path := fmt.Sprintf("/admin/subscription-groups/%d", groupID)

	cases := []struct {
		name string
		body any
	}{
		{"empty", map[string]any{"name": ""}},
		{"whitespace only", map[string]any{"name": "   \t\n"}},
		{"missing field", map[string]any{}},
		{"too long", map[string]any{"name": strings.Repeat("x", 65)}},
		{"too long multibyte", map[string]any{"name": strings.Repeat("界", 65)}},
		{"invalid json", "not-an-object"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resp := doJSON("PATCH", path, tc.body, adminCookie())
			assertStatus(t, resp, http.StatusBadRequest)
			resp.Body.Close()
		})
	}

	// Invalid id is a 400, independent of body validity.
	resp := doJSON("PATCH", "/admin/subscription-groups/abc", map[string]any{"name": "Valid"}, adminCookie())
	assertStatus(t, resp, http.StatusBadRequest)
	resp.Body.Close()

	// Failed updates must leave the row untouched.
	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	var groups []model.SubscriptionGroup
	decodeBody(t, resp, &groups)
	if len(groups) != 1 || groups[0].Name != "Keep Me" {
		t.Fatalf("group mutated by rejected requests: %+v", groups)
	}
}

func TestUpdateSubscriptionGroup_NotFound(t *testing.T) {
	resetDB(t)

	resp := doJSON("PATCH", "/admin/subscription-groups/99999", map[string]any{"name": "Ghost"}, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
	body := parseJSON(resp)
	if body["error"] != "group not found" {
		t.Fatalf("error = %v, want group not found", body["error"])
	}
}

func TestUpdateSubscriptionGroup_PermissionDenied(t *testing.T) {
	resetDB(t)
	groupID, _ := createTestGroup(t, "Locked")
	createTestUser(t, "viewer-rename", "pass123", "viewer")
	cookie := userCookieWithRole("viewer-rename", "viewer")

	resp := doJSON("PATCH", fmt.Sprintf("/admin/subscription-groups/%d", groupID), map[string]any{"name": "Hijack"}, cookie)
	assertStatus(t, resp, http.StatusForbidden)
	resp.Body.Close()
}

func TestResetGroupToken(t *testing.T) {
	resetDB(t)

	// 创建分组
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "TokenTest"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))
	oldToken := body["token"].(string)

	// 重置 token
	resp = doJSON("POST", "/admin/subscription-groups/"+groupID+"/reset-token", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	body = parseJSON(resp)
	newToken, ok := body["token"].(string)
	if !ok || len(newToken) != 64 {
		t.Fatalf("expected 64-char hex token, got %q", body["token"])
	}
	if newToken == oldToken {
		t.Fatalf("expected new token to differ from old token")
	}
}

func TestResetGroupToken_NotFound(t *testing.T) {
	resetDB(t)

	resp := doJSON("POST", "/admin/subscription-groups/99999/reset-token", nil, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
}

func TestPublicGroupClash(t *testing.T) {
	resetDB(t)
	customerToken := setupCustomerSubscription(t)

	// 创建分组并获取 token
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "PublicTest"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))
	token := body["token"].(string)

	// 设置节点
	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 公开访问（无 cookie）
	resp = doJSON("GET", "/s/"+token+"?subscription="+customerToken+"&format=clash", nil, nil)
	assertStatus(t, resp, http.StatusOK)

	ct := resp.Header.Get("Content-Type")
	if !strings.Contains(ct, "text/plain") {
		t.Fatalf("expected Content-Type text/plain, got %s", ct)
	}

	text := readBody(resp)
	if !strings.Contains(text, "proxies:") {
		t.Fatalf("expected Clash YAML with proxies, got: %s", text[:min(len(text), 200)])
	}
}

func TestPublicGroupClash_InvalidToken(t *testing.T) {
	resetDB(t)

	// 短 token
	resp := doJSON("GET", "/s/abc", nil, nil)
	assertStatus(t, resp, http.StatusNotFound)

	// 64 字符但不存在
	fakeToken := strings.Repeat("a", 64)
	resp = doJSON("GET", "/s/"+fakeToken, nil, nil)
	assertStatus(t, resp, http.StatusNotFound)
}

func TestPublicGroupClash_OperatorExport(t *testing.T) {
	resetDB(t)
	insertSubTestNode(t, "aabbccddeeff")

	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "Ops"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))
	groupToken := body["token"].(string)
	if len(groupToken) != 64 {
		t.Fatalf("expected 64-char group token, got %q", groupToken)
	}

	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// The path token alone authorizes the group; format never selects identity.
	resp = doJSON("GET", "/s/"+groupToken+"?format=clash", nil, nil)
	assertStatus(t, resp, http.StatusOK)
	text := readBody(resp)
	if !strings.Contains(text, "test-aabbccddeeff") {
		t.Fatalf("expected the group node in the export, got: %s", text[:min(len(text), 300)])
	}
	// Operator export uses the node's own UUID, not a customer subscription UUID.
	if !strings.Contains(text, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee") {
		t.Fatalf("expected node UUID in the export, got: %s", text[:min(len(text), 300)])
	}
}

func TestSubscriptionGroupExportLegacyShape(t *testing.T) {
	resetDB(t)
	insertSubTestNode(t, "aabbccddeeff")

	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "Ops"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))
	groupToken := body["token"].(string)

	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// The panel keeps the historical URL shape: /subscription/clash?token=<credential>
	resp = doJSON("GET", "/subscription/clash?token="+groupToken, nil, nil)
	assertStatus(t, resp, http.StatusOK)
	text := readBody(resp)
	if !strings.Contains(text, "test-aabbccddeeff") || !strings.Contains(text, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee") {
		t.Fatalf("expected the group node and node UUID in the export, got: %s", text[:min(len(text), 300)])
	}

	// VLESS keeps the same shape and uses the node UUID.
	resp = doJSON("GET", "/subscription?token="+groupToken, nil, nil)
	assertStatus(t, resp, http.StatusOK)
	decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(readBody(resp)))
	if err != nil {
		t.Fatalf("decode vless export: %v", err)
	}
	if !strings.Contains(string(decoded), "vless://aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee@") {
		t.Fatalf("expected vless link with node UUID, got: %s", string(decoded))
	}

	// The master secret still means the all-nodes export.
	resp = doJSON("GET", "/subscription/clash?token="+testCfg.APISecret, nil, nil)
	assertStatus(t, resp, http.StatusOK)
	if !strings.Contains(readBody(resp), "test-aabbccddeeff") {
		t.Fatal("expected the master export to include the node")
	}

	// A group credential is export-only: it must not authenticate management APIs.
	resp = doBearer("GET", "/admin/users", nil, groupToken)
	assertStatus(t, resp, http.StatusUnauthorized)
}

func TestDeleteSubscriptionGroup(t *testing.T) {
	resetDB(t)

	// 创建分组
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "ToDelete"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))

	// 删除
	resp = doJSON("DELETE", "/admin/subscription-groups/"+groupID, nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 验证列表为空
	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	groups := parseJSONArray(resp)
	if len(groups) != 0 {
		t.Fatalf("expected 0 groups after delete, got %d", len(groups))
	}
}

func TestDeleteSubscriptionGroup_NotFound(t *testing.T) {
	resetDB(t)

	resp := doJSON("DELETE", "/admin/subscription-groups/99999", nil, adminCookie())
	assertStatus(t, resp, http.StatusNotFound)
}

func TestSubscriptionGroups_PermissionDenied(t *testing.T) {
	resetDB(t)
	createTestUser(t, "viewer1", "pass123", "viewer")
	cookie := userCookieWithRole("viewer1", "viewer")

	// viewer 没有 subscription:read（默认角色有，但确认 write 被拒）
	// viewer 没有 subscription:write 权限
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "Nope"}, cookie)
	assertStatus(t, resp, http.StatusForbidden)
}

func TestSubscriptionGroupsFullFlow(t *testing.T) {
	resetDB(t)
	customerToken := setupCustomerSubscription(t)

	// 1. 创建分组
	resp := doJSON("POST", "/admin/subscription-groups", map[string]any{"name": "FlowTest"}, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body := parseJSON(resp)
	groupID := fmt.Sprintf("%.0f", body["id"].(float64))
	token := body["token"].(string)

	// 2. 列表验证
	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	groups := parseJSONArray(resp)
	if len(groups) != 1 {
		t.Fatalf("expected 1 group, got %d", len(groups))
	}

	// 3. 设置节点
	resp = doJSON("PUT", "/admin/subscription-groups/"+groupID+"/nodes", map[string]any{
		"nodes": []string{"aabbccddeeff"},
	}, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 4. 获取节点
	resp = doJSON("GET", "/admin/subscription-groups/"+groupID+"/nodes", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	nodes := parseStringArray(resp)
	if len(nodes) != 1 {
		t.Fatalf("expected 1 node, got %d", len(nodes))
	}

	// 5. 重置 token
	resp = doJSON("POST", "/admin/subscription-groups/"+groupID+"/reset-token", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	body = parseJSON(resp)
	newToken := body["token"].(string)
	if newToken == token {
		t.Fatalf("expected new token to differ")
	}

	// 6. 公开订阅用新 token
	resp = doJSON("GET", "/s/"+newToken+"?subscription="+customerToken, nil, nil)
	assertStatus(t, resp, http.StatusOK)

	// 7. 旧 token 应该 404
	resp = doJSON("GET", "/s/"+token+"?subscription="+customerToken, nil, nil)
	assertStatus(t, resp, http.StatusNotFound)

	// 8. 删除分组
	resp = doJSON("DELETE", "/admin/subscription-groups/"+groupID, nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)

	// 9. 列表为空
	resp = doJSON("GET", "/admin/subscription-groups", nil, adminCookie())
	assertStatus(t, resp, http.StatusOK)
	groups = parseJSONArray(resp)
	if len(groups) != 0 {
		t.Fatalf("expected 0 groups after delete, got %d", len(groups))
	}
}
