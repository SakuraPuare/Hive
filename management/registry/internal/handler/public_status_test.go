package handler

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"hive/registry/internal/model"
)

type statusNodeOpts struct {
	hostname         string
	enabled          bool
	status           string
	exitEnabled      bool
	ownerExitEnabled bool
	checkStatus      string // "" = no node_status_checks row
	checkedAt        time.Time
}

func insertStatusNode(t *testing.T, mac string, opts statusNodeOpts) {
	t.Helper()
	now := time.Now().UTC().Format(model.TimeLayout)
	hostname := opts.hostname
	if hostname == "" {
		hostname = "host-" + mac
	}
	mac6 := mac
	if len(mac) > 6 {
		mac6 = mac[len(mac)-6:]
	}
	result := testDB.Exec(
		`INSERT INTO nodes (mac, mac6, hostname, cf_url, xray_uuid, registered_at, last_seen, enabled, status, exit_enabled, owner_exit_enabled)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		mac, mac6, hostname, "https://"+mac+".example.com", "uuid-"+mac, now, now,
		opts.enabled, opts.status, opts.exitEnabled, opts.ownerExitEnabled,
	)
	if result.Error != nil {
		t.Fatalf("insert status node %s: %v", mac, result.Error)
	}
	if opts.checkStatus != "" {
		checkedAt := opts.checkedAt
		if checkedAt.IsZero() {
			checkedAt = time.Now().UTC()
		}
		result = testDB.Exec(
			`INSERT INTO node_status_checks (mac, status, checked_at) VALUES (?, ?, ?)`,
			mac, opts.checkStatus, checkedAt.UTC().Format(model.TimeLayout),
		)
		if result.Error != nil {
			t.Fatalf("insert status check %s: %v", mac, result.Error)
		}
	}
}

func fetchPublicStatus(t *testing.T) (PublicStatusResponse, string, *http.Response) {
	t.Helper()
	resp := doJSON("GET", "/status", nil, nil)
	if resp.StatusCode != http.StatusOK {
		body := readBody(resp)
		t.Fatalf("GET /status status = %d, want 200; body=%s", resp.StatusCode, body)
	}
	raw := readBody(resp)
	var out PublicStatusResponse
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("decode GET /status body: %v; body=%s", err, raw)
	}
	return out, raw, resp
}

// assertPublicStatusShape verifies the strict public contract: no fields other
// than status/updated_at/components and id/status per component, fixed order,
// known status enum values.
func assertPublicStatusShape(t *testing.T, raw string) {
	t.Helper()
	var top map[string]any
	if err := json.Unmarshal([]byte(raw), &top); err != nil {
		t.Fatalf("decode status body: %v", err)
	}
	if len(top) != 3 {
		t.Fatalf("top-level keys = %v, want exactly status, updated_at, components", top)
	}
	for _, k := range []string{"status", "updated_at", "components"} {
		if _, ok := top[k]; !ok {
			t.Fatalf("missing top-level key %q in %v", k, top)
		}
	}
	if _, ok := top["status"].(string); !ok {
		t.Fatalf("status must be a string, got %T", top["status"])
	}
	comps, ok := top["components"].([]any)
	if !ok || len(comps) != 4 {
		t.Fatalf("components must be a 4-element array, got %v", top["components"])
	}
	wantIDs := []string{"portal", "subscription", "edge_network", "device_management"}
	valid := map[string]bool{"operational": true, "degraded": true, "outage": true}
	for i, c := range comps {
		m, ok := c.(map[string]any)
		if !ok {
			t.Fatalf("component %d is not an object: %v", i, c)
		}
		if len(m) != 2 {
			t.Fatalf("component %d keys = %v, want exactly id, status", i, m)
		}
		if m["id"] != wantIDs[i] {
			t.Fatalf("component %d id = %v, want %q", i, m["id"], wantIDs[i])
		}
		st, ok := m["status"].(string)
		if !ok || !valid[st] {
			t.Fatalf("component %d status = %v, want one of operational/degraded/outage", i, m["status"])
		}
	}
}

func componentStatus(t *testing.T, res PublicStatusResponse, id string) string {
	t.Helper()
	for _, c := range res.Components {
		if c.ID == id {
			return c.Status
		}
	}
	t.Fatalf("missing component %q", id)
	return ""
}

func TestPublicStatusEmptyDB(t *testing.T) {
	resetDB(t)

	res, raw, resp := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)

	if got := resp.Header.Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", got)
	}
	if got := resp.Header.Get("Cache-Control"); got != "public, max-age=15" {
		t.Fatalf("Cache-Control = %q, want public, max-age=15", got)
	}

	updatedAt, err := time.Parse(time.RFC3339, res.UpdatedAt)
	if err != nil {
		t.Fatalf("updated_at %q is not RFC3339: %v", res.UpdatedAt, err)
	}
	if updatedAt.Location() != time.UTC {
		t.Fatalf("updated_at location = %v, want UTC", updatedAt.Location())
	}
	if d := time.Since(updatedAt); d < 0 || d > time.Minute {
		t.Fatalf("updated_at %v is not near now", updatedAt)
	}

	if got := componentStatus(t, res, "portal"); got != "operational" {
		t.Errorf("portal status = %q, want operational", got)
	}
	if got := componentStatus(t, res, "subscription"); got != "outage" {
		t.Errorf("subscription status = %q, want outage", got)
	}
	if got := componentStatus(t, res, "edge_network"); got != "outage" {
		t.Errorf("edge_network status = %q, want outage", got)
	}
	if got := componentStatus(t, res, "device_management"); got != "degraded" {
		t.Errorf("device_management status = %q, want degraded", got)
	}
	if res.Status != "outage" {
		t.Errorf("overall status = %q, want outage", res.Status)
	}

	// Wrong method must fall through to the JSON 404 catch-all.
	postResp := doJSON("POST", "/status", nil, nil)
	if postResp.StatusCode != http.StatusNotFound {
		t.Fatalf("POST /status status = %d, want 404", postResp.StatusCode)
	}
	postResp.Body.Close()
}

func TestPublicStatusAllOperational(t *testing.T) {
	resetDB(t)
	now := time.Now().UTC()
	for i, mac := range []string{"aa0000000001", "aa0000000002", "aa0000000003"} {
		insertStatusNode(t, mac, statusNodeOpts{
			hostname:         "fresh-" + string(rune('a'+i)),
			enabled:          true,
			status:           "active",
			exitEnabled:      true,
			ownerExitEnabled: true,
			checkStatus:      "online",
			checkedAt:        now,
		})
	}

	res, raw, _ := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)
	for _, id := range []string{"portal", "subscription", "edge_network", "device_management"} {
		if got := componentStatus(t, res, id); got != "operational" {
			t.Errorf("%s status = %q, want operational", id, got)
		}
	}
	if res.Status != "operational" {
		t.Errorf("overall status = %q, want operational", res.Status)
	}
}

func TestPublicStatusDegradedExcludesStaleOfflineDisabled(t *testing.T) {
	resetDB(t)
	now := time.Now().UTC()
	stale := now.Add(-10 * time.Minute)
	active := func(mac string, checkStatus string, checkedAt time.Time) statusNodeOpts {
		return statusNodeOpts{
			hostname:         "n-" + mac,
			enabled:          true,
			status:           "active",
			exitEnabled:      true,
			ownerExitEnabled: true,
			checkStatus:      checkStatus,
			checkedAt:        checkedAt,
		}
	}

	// The only node that may count: fresh online, exit-enabled.
	insertStatusNode(t, "bb0000000001", active("bb0000000001", "online", now))
	// Two members per excluded class so leaking an entire class crosses the
	// degraded -> operational/outage thresholds and fails the assertions.
	for _, mac := range []string{"bb0000000002", "bb0000000003"} {
		insertStatusNode(t, mac, active(mac, "online", stale)) // stale probe
	}
	for _, mac := range []string{"bb0000000004", "bb0000000005"} {
		insertStatusNode(t, mac, active(mac, "offline", now)) // offline probe
	}
	for _, mac := range []string{"bb0000000006", "bb0000000007"} {
		opts := active(mac, "online", now)
		opts.enabled = false // disabled node
		insertStatusNode(t, mac, opts)
	}
	for _, mac := range []string{"bb0000000008", "bb0000000009"} {
		opts := active(mac, "online", now)
		opts.status = "maintenance" // not active
		insertStatusNode(t, mac, opts)
	}

	res, raw, _ := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)

	// online_nodes must be exactly 1 (only bb..01) -> edge_network degraded.
	if got := componentStatus(t, res, "edge_network"); got != "degraded" {
		t.Errorf("edge_network status = %q, want degraded", got)
	}
	// online_exits must be exactly 1 -> subscription degraded.
	if got := componentStatus(t, res, "subscription"); got != "degraded" {
		t.Errorf("subscription status = %q, want degraded", got)
	}
	if got := componentStatus(t, res, "portal"); got != "operational" {
		t.Errorf("portal status = %q, want operational", got)
	}
	if got := componentStatus(t, res, "device_management"); got != "operational" {
		t.Errorf("device_management status = %q, want operational", got)
	}
	if res.Status != "degraded" {
		t.Errorf("overall status = %q, want degraded", res.Status)
	}
}

func TestPublicStatusExitDisabledExcludedFromSubscription(t *testing.T) {
	resetDB(t)
	now := time.Now().UTC()
	base := func(mac string) statusNodeOpts {
		return statusNodeOpts{
			hostname:         "n-" + mac,
			enabled:          true,
			status:           "active",
			exitEnabled:      true,
			ownerExitEnabled: true,
			checkStatus:      "online",
			checkedAt:        now,
		}
	}

	// Exactly one node is a usable exit.
	insertStatusNode(t, "cc0000000001", base("cc0000000001"))
	// Two exit-disabled by admin switch, two by owner switch.
	for _, mac := range []string{"cc0000000002", "cc0000000003"} {
		opts := base(mac)
		opts.exitEnabled = false
		insertStatusNode(t, mac, opts)
	}
	for _, mac := range []string{"cc0000000004", "cc0000000005"} {
		opts := base(mac)
		opts.ownerExitEnabled = false
		insertStatusNode(t, mac, opts)
	}

	res, raw, _ := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)

	// 5 online nodes -> edge_network operational, but only 1 exit -> degraded.
	if got := componentStatus(t, res, "edge_network"); got != "operational" {
		t.Errorf("edge_network status = %q, want operational", got)
	}
	if got := componentStatus(t, res, "subscription"); got != "degraded" {
		t.Errorf("subscription status = %q, want degraded", got)
	}
	if res.Status != "degraded" {
		t.Errorf("overall status = %q, want degraded", res.Status)
	}
}

func TestPublicStatusOnlineButNoExits(t *testing.T) {
	resetDB(t)
	now := time.Now().UTC()
	for i, mac := range []string{"dd0000000001", "dd0000000002", "dd0000000003"} {
		insertStatusNode(t, mac, statusNodeOpts{
			hostname:         "online-" + string(rune('a'+i)),
			enabled:          true,
			status:           "active",
			exitEnabled:      i != 1, // mix of admin/owner exits disabled
			ownerExitEnabled: i != 2,
			checkStatus:      "online",
			checkedAt:        now,
		})
	}
	// Node dd..02 has exit disabled by admin; dd..03 by owner; dd..01 is exit
	// enabled. Make dd..01 also exit-disabled so zero usable exits remain.
	testDB.Exec("UPDATE nodes SET exit_enabled = 0 WHERE mac = ?", "dd0000000001")

	res, raw, _ := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)

	if got := componentStatus(t, res, "edge_network"); got != "operational" {
		t.Errorf("edge_network status = %q, want operational", got)
	}
	if got := componentStatus(t, res, "subscription"); got != "outage" {
		t.Errorf("subscription status = %q, want outage", got)
	}
	if got := componentStatus(t, res, "device_management"); got != "operational" {
		t.Errorf("device_management status = %q, want operational", got)
	}
	if got := componentStatus(t, res, "portal"); got != "operational" {
		t.Errorf("portal status = %q, want operational", got)
	}
	if res.Status != "outage" {
		t.Errorf("overall status = %q, want outage", res.Status)
	}
}

func TestPublicStatusNeverLeaksNodeDetails(t *testing.T) {
	resetDB(t)
	const hostname = "secret-node-hostname-9f8e7d"
	const mac = "aabbccddeeff"
	insertStatusNode(t, mac, statusNodeOpts{
		hostname:         hostname,
		enabled:          true,
		status:           "active",
		exitEnabled:      true,
		ownerExitEnabled: true,
		checkStatus:      "online",
		checkedAt:        time.Now().UTC(),
	})

	_, raw, _ := fetchPublicStatus(t)
	assertPublicStatusShape(t, raw)

	for _, forbidden := range []string{hostname, mac, "aabbccddeeff", "example.com", "uuid-", "hostname", "mac", "error", "count", "online_nodes"} {
		if strings.Contains(raw, forbidden) {
			t.Errorf("GET /status body leaked %q: %s", forbidden, raw)
		}
	}
}
