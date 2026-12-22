package handler

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"gorm.io/gorm"

	"hive/registry/internal/middleware"
	"hive/registry/internal/model"
	"hive/registry/internal/store"
)

// HandleRegister godoc
// @Summary Register a node
// @ID      NodeRegister
// @Description Register a new node or update an existing one by MAC address
// @Tags nodes
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param body body NodeRegisterRequest true "node info"
// @Success 200 {object} NodeRegisterResponse
// @Failure 400 {object} ErrorResponse
// @Failure 401 {object} ErrorResponse
// @Router /nodes/register [post]
func (h *Handler) HandleRegister(w http.ResponseWriter, r *http.Request) {

	var body struct {
		MAC          string `json:"mac"`
		MAC6         string `json:"mac6"`
		Hostname     string `json:"hostname"`
		CFURL        string `json:"cf_url"`
		TunnelID     string `json:"tunnel_id"`
		FRPPort      int    `json:"frp_port"`
		XrayUUID     string `json:"xray_uuid"`
		MeshTunnelID string `json:"mesh_tunnel_id"`
		MeshIP       string `json:"mesh_ip"`
		TailscaleIP  string `json:"tailscale_ip"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	body.MAC = strings.ToLower(body.MAC)
	if !h.Auth.RequireDeviceAuth(w, r, body.MAC) {
		return
	}
	if body.MAC == "" || body.Hostname == "" || body.CFURL == "" || body.XrayUUID == "" {
		h.jsonErr(w, http.StatusBadRequest, "mac, hostname, cf_url, xray_uuid required")
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)

	var existing model.Node
	if err := h.DB.Where("mac = ?", body.MAC).First(&existing).Error; err != nil && err.Error() != "record not found" {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	// 认领码：仅在首次注册（或历史节点尚无 code）时铸造一次；重刷/重注册保持稳定，
	// 不覆盖既有 code（避免把已认领设备的码悄悄换掉）。明文同时落库供管理员面板查看。
	claimCodePlain := ""

	if existing.MAC != "" {
		updates := map[string]any{
			"mac6":           body.MAC6,
			"hostname":       body.Hostname,
			"cf_url":         body.CFURL,
			"tunnel_id":      body.TunnelID,
			"frp_port":       body.FRPPort,
			"xray_uuid":      body.XrayUUID,
			"mesh_tunnel_id": body.MeshTunnelID,
			"mesh_ip":        body.MeshIP,
			"last_seen":      now,
		}
		// A re-registration is how a node reports its current tailnet address;
		// dropping it keeps the node 'pending' and out of Prometheus forever.
		if body.TailscaleIP != "" {
			updates["tailscale_ip"] = body.TailscaleIP
		}
		// 历史节点（v18 之前注册）无 claim_code_hash，补铸一次。
		if existing.ClaimCodeHash == "" {
			if code, err := generateClaimCode(); err == nil {
				claimCodePlain = code
				updates["claim_code_hash"] = hashClaimCode(code)
				updates["claim_code"] = code
			}
		}
		// EasyTier 静态发号：老节点若 easytier_ip 为空则幂等补分配回填（迁移过渡期）。
		easytierIP := existing.EasytierIP
		if easytierIP == "" {
			if ip, err := h.allocateEasytierIP(body.MAC); err == nil {
				easytierIP = ip
				updates["easytier_ip"] = ip
			} else {
				log.Printf("register: easytier alloc for %s failed (non-fatal): %v", body.MAC, err)
			}
		}
		if err := h.DB.Model(&model.Node{}).Where("mac = ?", body.MAC).Updates(updates).Error; err != nil {
			h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
			return
		}
		resp := map[string]any{
			"status":        "updated",
			"hostname":      body.Hostname,
			"registered_at": existing.RegisteredAt,
		}
		if claimCodePlain != "" {
			resp["claim_code"] = claimCodePlain
		}
		if easytierIP != "" {
			resp["easytier_ip"] = easytierIP
		}
		h.jsonOK(w, resp)
	} else {
		claimHash := ""
		if code, err := generateClaimCode(); err == nil {
			claimCodePlain = code
			claimHash = hashClaimCode(code)
		}
		// EasyTier 静态发号：新节点分配一个 172.20.1.0+ 的固定 IP（按 MAC 幂等）。
		// 失败不阻断注册，落空串，节点后续可经 allocate-easytier 重取。
		easytierIP := ""
		if ip, err := h.allocateEasytierIP(body.MAC); err == nil {
			easytierIP = ip
		} else {
			log.Printf("register: easytier alloc for %s failed (non-fatal): %v", body.MAC, err)
		}
		tailscaleIP := body.TailscaleIP
		if tailscaleIP == "" {
			// Unknown yet (Tailscale not joined during provisioning); an
			// administrator or a later re-registration fills it in.
			tailscaleIP = "pending"
		}
		if err := h.DB.Exec(
			"INSERT INTO nodes (mac, mac6, hostname, cf_url, tunnel_id, frp_port, tailscale_ip, easytier_ip, xray_uuid, mesh_tunnel_id, mesh_ip, claim_code_hash, claim_code, registered_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
			body.MAC, body.MAC6, body.Hostname, body.CFURL, body.TunnelID, body.FRPPort, tailscaleIP, easytierIP, body.XrayUUID, body.MeshTunnelID, body.MeshIP, claimHash, claimCodePlain, now, now,
		).Error; err != nil {
			h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
			return
		}
		middleware.RefreshNodeGauge(h.DB)
		resp := map[string]any{
			"status":        "registered",
			"hostname":      body.Hostname,
			"registered_at": now,
		}
		if claimCodePlain != "" {
			resp["claim_code"] = claimCodePlain
		}
		if easytierIP != "" {
			resp["easytier_ip"] = easytierIP
		}
		h.jsonOK(w, resp)
	}
}

// HandleListNodes godoc
// @Summary List nodes
// @ID      NodesList
// @Description List all nodes with optional filters
// @Tags admin
// @Security AdminSessionCookie
// @Produce json
// @Param status query string false "filter by status"
// @Param enabled query string false "filter by enabled (0 or 1)"
// @Param region query string false "filter by region"
// @Param search query string false "search hostname, location, note, or mac"
// @Success 200 {array} model.Node
// @Failure 500 {object} ErrorResponse
// @Router /nodes [get]
func (h *Handler) HandleListNodes(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	query := "SELECT " + model.NodeCols + " FROM nodes n LEFT JOIN node_status_checks nsc ON n.mac = nsc.mac"
	var args []any
	var conditions []string

	if v := q.Get("status"); v != "" {
		conditions = append(conditions, "n.status = ?")
		args = append(args, v)
	}
	if v := q.Get("enabled"); v != "" {
		conditions = append(conditions, "n.enabled = ?")
		args = append(args, v)
	}
	if v := q.Get("region"); v != "" {
		conditions = append(conditions, "n.region = ?")
		args = append(args, v)
	}
	if v := q.Get("search"); v != "" {
		conditions = append(conditions, "(n.hostname LIKE ? OR n.location LIKE ? OR n.note LIKE ? OR n.mac LIKE ?)")
		like := "%" + v + "%"
		args = append(args, like, like, like, like)
	}
	if len(conditions) > 0 {
		query += " WHERE " + strings.Join(conditions, " AND ")
	}
	query += " ORDER BY n.hostname"

	var nodes []model.Node
	if err := h.DB.Raw(query, args...).Scan(&nodes).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, nodes)
}

// HandleGetNode godoc
// @Summary Get a node
// @ID      NodeGet
// @Description Get a single node by MAC address
// @Tags admin
// @Security AdminSessionCookie
// @Produce json
// @Param mac path string true "node MAC address"
// @Success 200 {object} model.Node
// @Failure 404 {object} ErrorResponse
// @Failure 500 {object} ErrorResponse
// @Router /nodes/{mac} [get]
func (h *Handler) HandleGetNode(w http.ResponseWriter, r *http.Request) {
	mac := r.PathValue("mac")
	var node model.Node
	if err := h.DB.Raw("SELECT "+model.NodeCols+" FROM nodes n LEFT JOIN node_status_checks nsc ON n.mac = nsc.mac WHERE n.mac = ?", mac).Scan(&node).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if node.MAC == "" {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}
	h.jsonOK(w, node)
}

// HandleUpdateNode godoc
// @Summary Update a node
// @ID      NodeUpdate
// @Description Update allowed fields of a node by MAC address
// @Tags admin
// @Security AdminSessionCookie
// @Accept json
// @Produce json
// @Param mac path string true "node MAC address"
// @Param body body NodeUpdateRequest true "fields to update"
// @Success 200 {object} StatusResponse
// @Failure 400 {object} ErrorResponse
// @Failure 404 {object} ErrorResponse
// @Failure 500 {object} ErrorResponse
// @Router /nodes/{mac} [patch]
func (h *Handler) HandleUpdateNode(w http.ResponseWriter, r *http.Request) {
	mac := r.PathValue("mac")

	var existing model.Node
	if err := h.DB.Where("mac = ?", mac).First(&existing).Error; err != nil {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}

	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid json")
		return
	}

	allowed := map[string]bool{
		"location": true, "note": true, "tailscale_ip": true, "easytier_ip": true,
		"frp_port": true, "enabled": true, "status": true, "weight": true,
		"region": true, "mesh_tunnel_id": true, "mesh_ip": true,
		"gateway_enabled": true, "gateway_direction": true,
		"gateway_upstream_mode": true, "gateway_upstream_nodes": true,
		"bound_subscription_id": true, "exit_enabled": true, "exit_direction": true,
		"subscription_sync": true, "country_override": true,
	}
	updates := make(map[string]any)
	for k, v := range body {
		if allowed[k] {
			updates[k] = v
		}
	}
	if len(updates) == 0 {
		h.jsonErr(w, http.StatusBadRequest, "no valid fields to update")
		return
	}
	// Customer subscription binding and the admin subscription (group) binding
	// are mutually exclusive; an operator changing bound_subscription_id via the
	// gateway page clears the admin group binding.
	if _, ok := updates["bound_subscription_id"]; ok {
		updates["bound_admin_group_id"] = nil
	}
	if raw, ok := updates["exit_direction"]; ok {
		rawDir, isString := raw.(string)
		if !isString {
			h.jsonErr(w, http.StatusBadRequest, "exit_direction must be overseas or domestic")
			return
		}
		rawDir = strings.TrimSpace(rawDir)
		dir, valid := normalizeDirection(rawDir)
		if !valid || rawDir == "" {
			h.jsonErr(w, http.StatusBadRequest, "exit_direction must be overseas or domestic")
			return
		}
		updates["exit_direction"] = dir
	}
	if raw, ok := updates["gateway_direction"]; ok {
		rawDir, isString := raw.(string)
		if !isString {
			h.jsonErr(w, http.StatusBadRequest, "gateway_direction must be domestic, overseas, global or direct")
			return
		}
		dir, valid := normalizeGatewayDirection(rawDir)
		if !valid {
			h.jsonErr(w, http.StatusBadRequest, "gateway_direction must be auto, domestic, overseas, global or direct")
			return
		}
		updates["gateway_direction"] = dir
	}

	if raw, ok := updates["country_override"]; ok {
		rawCountry, isString := raw.(string)
		if !isString {
			h.jsonErr(w, http.StatusBadRequest, "country_override must be an ISO-3166 alpha-2 code or empty")
			return
		}
		if strings.TrimSpace(rawCountry) == "" {
			updates["country_override"] = ""
		} else if c := normalizeCountry(rawCountry); c != "" {
			updates["country_override"] = c
		} else {
			h.jsonErr(w, http.StatusBadRequest, "country_override must be an ISO-3166 alpha-2 code or empty")
			return
		}
	}

	if err := h.DB.Model(&model.Node{}).Where("mac = ?", mac).Updates(updates).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	actor, _, _ := h.Auth.ParseSession(r)
	store.WriteAuditLog(h.DB, actor, "node_update", fmt.Sprintf("mac=%s fields=%v", mac, updates), getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleDeleteNode godoc
// @Summary Delete a node
// @ID      NodeDelete
// @Description Delete a node by MAC address
// @Tags admin
// @Security AdminSessionCookie
// @Produce json
// @Param mac path string true "node MAC address"
// @Success 200 {object} StatusResponse
// @Failure 404 {object} ErrorResponse
// @Router /nodes/{mac} [delete]
func (h *Handler) HandleDeleteNode(w http.ResponseWriter, r *http.Request) {
	mac := r.PathValue("mac")
	var affected int64
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		result := tx.Where("mac = ?", mac).Delete(&model.Node{})
		if result.Error != nil {
			return result.Error
		}
		affected = result.RowsAffected
		return tx.Exec("DELETE FROM device_credentials WHERE mac = ?", mac).Error
	})
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if affected == 0 {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}
	middleware.RefreshNodeGauge(h.DB)

	actor, _, _ := h.Auth.ParseSession(r)
	store.WriteAuditLog(h.DB, actor, "node_delete", "mac="+mac, getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// XrayUser is one VLESS client to be provisioned on a node's Xray inbound.
type XrayUser struct {
	UUID  string `json:"uuid"`
	Email string `json:"email"`
}

// NodeDeviceLimit tells an exit node which source IPs may still use a
// subscription. The agent blocks local online IPs outside AllowedIPs with a
// dynamic routing rule (user + source -> block). DeviceLimit 0 means unlimited.
type NodeDeviceLimit struct {
	SubscriptionID uint     `json:"subscription_id"`
	DeviceLimit    int      `json:"device_limit"`
	Used           int      `json:"used"`
	AllowedIPs     []string `json:"allowed_ips"`
}

// NodeXrayUsersResponse is the body returned by POST /servers/{mac}/accounting.
type NodeXrayUsersResponse struct {
	MAC          string            `json:"mac"`
	LeaseSeconds int               `json:"lease_seconds"`
	Users        []XrayUser        `json:"users"`
	DeviceLimits []NodeDeviceLimit `json:"device_limits"`
}

// nodeDeviceLimits aggregates distinct online IPs across all exits. The
// earliest first_seen IPs keep their slots; later IPs are reported as blocked.
// Rows older than onlineDeviceTTL are ignored (and cleaned up by accounting).
func (h *Handler) nodeDeviceLimits(subIDs []uint, now time.Time) ([]NodeDeviceLimit, error) {
	limits := make([]NodeDeviceLimit, 0, len(subIDs))
	if len(subIDs) == 0 {
		return limits, nil
	}
	var subs []struct {
		ID          uint
		DeviceLimit int
	}
	if err := h.DB.Raw(
		"SELECT id, device_limit FROM customer_subscriptions WHERE id IN ?", subIDs,
	).Scan(&subs).Error; err != nil {
		return nil, err
	}
	var rows []struct {
		SubscriptionID uint
		IP             string
		FirstSeen      time.Time
	}
	if err := h.DB.Raw(
		"SELECT subscription_id, ip, MIN(first_seen) AS first_seen FROM subscription_online_devices "+
			"WHERE subscription_id IN ? AND last_seen >= ? "+
			"GROUP BY subscription_id, ip ORDER BY subscription_id, first_seen, ip",
		subIDs, now.Add(-onlineDeviceTTL),
	).Scan(&rows).Error; err != nil {
		return nil, err
	}
	bySub := make(map[uint][]string, len(subs))
	for _, row := range rows {
		bySub[row.SubscriptionID] = append(bySub[row.SubscriptionID], row.IP)
	}
	for _, sub := range subs {
		ips := bySub[sub.ID]
		allowed := ips
		if sub.DeviceLimit > 0 && len(ips) > sub.DeviceLimit {
			allowed = ips[:sub.DeviceLimit]
		}
		if sub.DeviceLimit <= 0 || allowed == nil {
			allowed = []string{}
		}
		limits = append(limits, NodeDeviceLimit{
			SubscriptionID: sub.ID,
			DeviceLimit:    sub.DeviceLimit,
			Used:           len(ips),
			AllowedIPs:     allowed,
		})
	}
	return limits, nil
}

// HandleNodeXrayUsers responds after durable accounting has committed.
func (h *Handler) HandleNodeXrayUsers(w http.ResponseWriter, r *http.Request) {
	h.respondXrayUsers(w, r, true, false)
}

// respondXrayUsers returns the subscriptions this node may serve. Trusted exit
// servers only see subscriptions assigned to them via lines; legacy device mode
// keeps the pre-2026-10-27 behaviour where every enabled node can serve a line.
func (h *Handler) respondXrayUsers(w http.ResponseWriter, r *http.Request, requireServer, ownerAccess bool) {
	if requireServer {
		if !h.Auth.RequireServerAuth(w, r) {
			return
		}
	} else if !h.Auth.RequireDeviceAuth(w, r) {
		return
	}

	mac := r.PathValue("mac")
	if mac == "" {
		h.jsonErr(w, http.StatusBadRequest, "mac required")
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)

	var rows []struct {
		ID        uint
		XrayUUID  string
		ExpiresAt time.Time
	}
	// Resolve: node MAC -> enabled lines containing it -> plans granting those lines
	// -> active subscriptions of those plans whose customer is active, not expired,
	// and not over traffic quota. DISTINCT because a sub's plan may map to several
	// lines that all include this node.
	eligibilityFilter := "AND n.exit_enabled = 1 AND n.owner_exit_enabled = 1 "
	if requireServer {
		eligibilityFilter += "AND n.server_enabled = 1 AND n.owner_customer_id IS NULL "
	}
	query := "SELECT DISTINCT cs.id, cs.xray_uuid, cs.expires_at " +
		"FROM customer_subscriptions cs " +
		"JOIN customers c ON c.id = cs.customer_id AND c.status = 'active' " +
		"JOIN plan_lines pl ON pl.plan_id = cs.plan_id " +
		"JOIN `lines` l ON l.id = pl.line_id AND l.enabled = 1 " +
		"JOIN line_nodes ln ON ln.line_id = pl.line_id AND ln.node_mac = ? " +
		"JOIN nodes n ON n.mac = ln.node_mac AND n.enabled = 1 AND n.status = 'active' " +
		eligibilityFilter +
		"WHERE cs.status = 'active' " +
		"AND cs.xray_uuid <> '' " +
		"AND cs.expires_at > ? " +
		"AND (cs.traffic_limit = 0 OR cs.traffic_used < cs.traffic_limit)"
	if err := h.DB.Raw(query, mac, now).Scan(&rows).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	lease := subscriptionLeaseSeconds
	users := make([]XrayUser, 0, len(rows))
	subIDs := make([]uint, 0, len(rows))
	for _, row := range rows {
		remaining := int(time.Until(row.ExpiresAt).Seconds())
		if remaining < 1 {
			continue
		}
		if remaining < lease {
			lease = remaining
		}
		users = append(users, XrayUser{
			UUID:  row.XrayUUID,
			Email: fmt.Sprintf("sub-%d", row.ID),
		})
		subIDs = append(subIDs, row.ID)
	}
	// Admin subscriptions are subscription groups. Member exit nodes accept the
	// group's own unmetered identity (group-<id>) only while some gateway device
	// is bound to that group.
	adminEligibility := "AND n.enabled = 1 AND n.status = 'active' AND n.exit_enabled = 1 AND n.owner_exit_enabled = 1 "
	if requireServer {
		adminEligibility += "AND n.server_enabled = 1 AND n.owner_customer_id IS NULL "
	}
	var groupRows []struct {
		ID       uint
		XrayUUID string
	}
	if err := h.DB.Raw(
		"SELECT g.id, g.xray_uuid FROM subscription_groups g "+
			"JOIN subscription_group_nodes gn ON gn.group_id = g.id AND gn.node_mac = ? "+
			"JOIN nodes n ON n.mac = gn.node_mac "+
			adminEligibility+"WHERE g.xray_uuid <> '' "+
			"AND EXISTS (SELECT 1 FROM nodes gw WHERE gw.bound_admin_group_id = g.id) ORDER BY g.id", mac,
	).Scan(&groupRows).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	for _, g := range groupRows {
		users = append(users, XrayUser{UUID: g.XrayUUID, Email: fmt.Sprintf("group-%d", g.ID)})
	}
	// Owner access is a separate, unmetered identity, never a subscription or
	// a device-limit entry. Trusted servers cannot serve customer-owned devices.
	if !requireServer && ownerAccess {
		var owner struct {
			CustomerID uint
			UUID       string
		}
		if err := h.DB.Raw("SELECT n.owner_customer_id AS customer_id, n.owner_xray_uuid AS uuid "+
			"FROM nodes n JOIN customers c ON c.id = n.owner_customer_id AND c.status = 'active' "+
			"WHERE n.mac = ? AND n.server_enabled = 0 AND n.enabled = 1 AND n.status = 'active' "+
			"AND n.exit_enabled = 1 AND n.owner_exit_enabled = 1 "+
			"AND n.owner_access_token IS NOT NULL AND n.owner_xray_uuid <> ''", mac).Scan(&owner).Error; err != nil {
			h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
			return
		}
		if owner.CustomerID != 0 && owner.UUID != "" {
			users = append(users, XrayUser{UUID: owner.UUID, Email: fmt.Sprintf("owner-%d", owner.CustomerID)})
		}
	}
	deviceLimits, err := h.nodeDeviceLimits(subIDs, time.Now().UTC())
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	h.jsonOK(w, NodeXrayUsersResponse{MAC: mac, Users: users, LeaseSeconds: lease, DeviceLimits: deviceLimits})
}
