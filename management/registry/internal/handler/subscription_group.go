package handler

import (
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"hive/registry/internal/middleware"
	"hive/registry/internal/model"

	"gorm.io/gorm"
)

type CreateGroupRequest struct {
	Name string `json:"name"`
}

type UpdateGroupRequest struct {
	Name string `json:"name"`
}

type SetGroupNodesRequest struct {
	Nodes []string `json:"nodes"`
}

type ResetTokenResponse struct {
	Token string `json:"token"`
}

// relayTokenPrefix marks a subscription_group_relays membership entry inside
// the existing []string node list of the admin group nodes endpoints.
const relayTokenPrefix = "relay:"

// clashRenderOptions assembles the render options shared by every client-facing
// subscription config: the Xray WS path, the optional per-subscription UUID, and
// the optional Cloudflare 优选 dial host.
func (h *Handler) clashRenderOptions(overrideUUID string) clashOptions {
	return clashOptions{
		XrayPath:      h.Config.XrayPath,
		OverrideUUID:  overrideUUID,
		PreferredHost: h.Config.CFPreferredHost,
	}
}

// HandleListGroups handles GET /admin/subscription-groups
// @Summary      获取订阅组列表
// @ID           AdminListSubscriptionGroups
// @Description  返回所有订阅组
// @Tags         admin
// @Produce      json
// @Success      200 {array} model.SubscriptionGroup
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups [get]
func (h *Handler) HandleListGroups(w http.ResponseWriter, r *http.Request) {
	groups := make([]model.SubscriptionGroup, 0)
	if err := h.DB.Raw("SELECT g.id, g.name, g.token, (SELECT COUNT(*) FROM subscription_group_nodes gn WHERE gn.group_id = g.id) + (SELECT COUNT(*) FROM subscription_group_relays gr WHERE gr.group_id = g.id) AS node_count, g.created_at, g.updated_at FROM subscription_groups g ORDER BY g.id").Scan(&groups).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, groups)
}

// HandleCreateGroup handles POST /admin/subscription-groups
// @Summary      创建订阅组
// @ID           AdminCreateSubscriptionGroup
// @Description  创建新的订阅组
// @Tags         admin
// @Accept       json
// @Produce      json
// @Param        body body CreateGroupRequest true "订阅组信息"
// @Success      200 {object} model.SubscriptionGroup
// @Failure      400 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups [post]
func (h *Handler) HandleCreateGroup(w http.ResponseWriter, r *http.Request) {
	var req CreateGroupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		h.jsonErr(w, http.StatusBadRequest, "name is required")
		return
	}

	token, err := generateToken()
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "token: "+err.Error())
		return
	}
	xrayUUID, err := generateUUID()
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "uuid: "+err.Error())
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)
	var id uint
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(
			"INSERT INTO subscription_groups (name, token, xray_uuid, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
			req.Name, token, xrayUUID, now, now,
		).Error; err != nil {
			return err
		}
		return tx.Raw("SELECT LAST_INSERT_ID()").Scan(&id).Error
	}); err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, model.SubscriptionGroup{
		ID:        id,
		Name:      req.Name,
		Token:     token,
		NodeCount: 0,
		CreatedAt: now,
		UpdatedAt: now,
	})
}

// HandleUpdateGroup handles PATCH /admin/subscription-groups/{id}
// @Summary      更新订阅组
// @ID           AdminUpdateSubscriptionGroup
// @Description  修改指定订阅组的名称
// @Tags         admin
// @Accept       json
// @Produce      json
// @Param        id path int true "订阅组 ID"
// @Param        body body UpdateGroupRequest true "要更新的字段"
// @Success      200 {object} model.SubscriptionGroup
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups/{id} [patch]
func (h *Handler) HandleUpdateGroup(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var req UpdateGroupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		h.jsonErr(w, http.StatusBadRequest, "name is required")
		return
	}
	if utf8.RuneCountInString(req.Name) > 64 {
		h.jsonErr(w, http.StatusBadRequest, "name too long")
		return
	}
	var existing model.SubscriptionGroup
	if err := h.DB.Raw("SELECT id FROM subscription_groups WHERE id=?", id).Scan(&existing).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if existing.ID == 0 {
		h.jsonErr(w, http.StatusNotFound, "group not found")
		return
	}
	now := time.Now().UTC().Format(model.TimeLayout)
	if err := h.DB.Exec("UPDATE subscription_groups SET name=?, updated_at=? WHERE id=?", req.Name, now, id).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	group := model.SubscriptionGroup{}
	if err := h.DB.Raw("SELECT g.id, g.name, g.token, (SELECT COUNT(*) FROM subscription_group_nodes gn WHERE gn.group_id = g.id) + (SELECT COUNT(*) FROM subscription_group_relays gr WHERE gr.group_id = g.id) AS node_count, g.created_at, g.updated_at FROM subscription_groups g WHERE g.id = ?", id).Scan(&group).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, group)
}

// HandleDeleteGroup handles DELETE /admin/subscription-groups/{id}
// @Summary      删除订阅组
// @ID           AdminDeleteSubscriptionGroup
// @Description  根据 ID 删除订阅组
// @Tags         admin
// @Produce      json
// @Param        id path int true "订阅组 ID"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups/{id} [delete]
func (h *Handler) HandleDeleteGroup(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var name string
	if err := h.DB.Raw("SELECT name FROM subscription_groups WHERE id=?", id).Scan(&name).Error; err != nil || name == "" {
		h.jsonErr(w, http.StatusNotFound, "group not found")
		return
	}
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("group_id=?", id).Delete(&model.SubscriptionGroupRelay{}).Error; err != nil {
			return err
		}
		return tx.Exec("DELETE FROM subscription_groups WHERE id=?", id).Error
	}); err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleGetGroupNodes handles GET /admin/subscription-groups/{id}/nodes
// @Summary      获取订阅组节点列表
// @ID           AdminGetSubscriptionGroupNodes
// @Description  返回指定订阅组的节点 MAC 列表
// @Tags         admin
// @Produce      json
// @Param        id path int true "订阅组 ID"
// @Success      200 {array} string
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups/{id}/nodes [get]
func (h *Handler) HandleGetGroupNodes(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var cnt int64
	if err := h.DB.Table("subscription_groups").Where("id=?", id).Count(&cnt).Error; err != nil || cnt == 0 {
		h.jsonErr(w, http.StatusNotFound, "group not found")
		return
	}
	var macs []string
	if err := h.DB.Model(&model.SubscriptionGroupNode{}).Where("group_id=?", id).Order("node_mac").Pluck("node_mac", &macs).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	var relayIDs []uint
	if err := h.DB.Model(&model.SubscriptionGroupRelay{}).Where("group_id=?", id).Order("relay_id").Pluck("relay_id", &relayIDs).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	out := make([]string, 0, len(macs)+len(relayIDs))
	out = append(out, macs...)
	for _, rid := range relayIDs {
		out = append(out, relayTokenPrefix+strconv.FormatUint(uint64(rid), 10))
	}
	h.jsonOK(w, out)
}

// HandleSetGroupNodes handles PUT /admin/subscription-groups/{id}/nodes
// @Summary      设置订阅组节点
// @ID           AdminSetSubscriptionGroupNodes
// @Description  替换指定订阅组的节点列表
// @Tags         admin
// @Accept       json
// @Produce      json
// @Param        id path int true "订阅组 ID"
// @Param        body body SetGroupNodesRequest true "节点列表"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups/{id}/nodes [put]
func (h *Handler) HandleSetGroupNodes(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var cnt int64
	if err := h.DB.Table("subscription_groups").Where("id=?", id).Count(&cnt).Error; err != nil || cnt == 0 {
		h.jsonErr(w, http.StatusNotFound, "group not found")
		return
	}

	var req SetGroupNodesRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
		return
	}
	if req.Nodes == nil {
		req.Nodes = []string{}
	}

	macs := make([]string, 0, len(req.Nodes))
	relayIDs := make([]uint, 0)
	seenRelay := make(map[uint]bool)
	for _, entry := range req.Nodes {
		if !strings.HasPrefix(entry, relayTokenPrefix) {
			macs = append(macs, entry)
			continue
		}
		raw := strings.TrimPrefix(entry, relayTokenPrefix)
		n, err := strconv.ParseUint(raw, 10, 64)
		if err != nil || n == 0 {
			h.jsonErr(w, http.StatusBadRequest, "invalid relay id")
			return
		}
		rid := uint(n)
		if !seenRelay[rid] {
			seenRelay[rid] = true
			relayIDs = append(relayIDs, rid)
		}
	}
	if len(relayIDs) > 0 {
		var existing int64
		if err := h.DB.Table("relay_nodes").Where("id IN ?", relayIDs).Count(&existing).Error; err != nil {
			h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
			return
		}
		if existing != int64(len(relayIDs)) {
			h.jsonErr(w, http.StatusBadRequest, "unknown relay node")
			return
		}
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("group_id=?", id).Delete(&model.SubscriptionGroupNode{}).Error; err != nil {
			return err
		}
		if err := tx.Where("group_id=?", id).Delete(&model.SubscriptionGroupRelay{}).Error; err != nil {
			return err
		}
		for _, mac := range macs {
			if err := tx.Exec("INSERT IGNORE INTO subscription_group_nodes (group_id, node_mac) VALUES (?, ?)", id, mac).Error; err != nil {
				return err
			}
		}
		for _, rid := range relayIDs {
			if err := tx.Exec("INSERT IGNORE INTO subscription_group_relays (group_id, relay_id) VALUES (?, ?)", id, rid).Error; err != nil {
				return err
			}
		}
		now := time.Now().UTC().Format(model.TimeLayout)
		return tx.Exec("UPDATE subscription_groups SET updated_at=? WHERE id=?", now, id).Error
	}); err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleResetGroupToken handles POST /admin/subscription-groups/{id}/reset-token
// @Summary      重置订阅组 Token
// @ID           AdminResetSubscriptionGroupToken
// @Description  为指定订阅组生成新的访问 Token
// @Tags         admin
// @Produce      json
// @Param        id path int true "订阅组 ID"
// @Success      200 {object} ResetTokenResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /admin/subscription-groups/{id}/reset-token [post]
func (h *Handler) HandleResetGroupToken(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid id")
		return
	}
	var cnt int64
	if err := h.DB.Table("subscription_groups").Where("id=?", id).Count(&cnt).Error; err != nil || cnt == 0 {
		h.jsonErr(w, http.StatusNotFound, "group not found")
		return
	}

	token, err := generateToken()
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "token: "+err.Error())
		return
	}
	now := time.Now().UTC().Format(model.TimeLayout)
	if err := h.DB.Exec("UPDATE subscription_groups SET token=?, updated_at=? WHERE id=?", token, now, id).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, ResetTokenResponse{Token: token})
}

// HandlePublicGroupSubscription handles GET /s/{token}.
// @Summary      获取订阅分组配置（自动识别格式）
// @ID           PublicGroupSubscription
// @Description  分组 Token 独立授权管理员导出；提供 subscription 时按客户套餐、额度和有效期过滤。
// @Description  format 显式指定优先，否则 v2rayN/v2rayNG UA 返回 Base64 VLESS 链接列表，其余（含浏览器和空 UA）默认返回 Clash/Mihomo YAML。
// @Tags         subscription
// @Produce      plain
// @Param        token path string true "订阅组 Token"
// @Success      200 {string} string "Clash YAML or Base64 VLESS subscription"
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      404 {string} string "Not Found"
// @Failure      500 {string} string "Internal Server Error"
// @Param        subscription query string false "客户订阅 Token（提供时校验套餐、额度和有效期）"
// @Param        format query string false "显式格式（优先于 User-Agent）；省略时自动识别，默认 clash" Enums(clash,vless)
// @Param        direction query string false "出口方向；省略导出全部节点（配置同时包含境内与境外分组）" Enums(overseas,domestic)
// @Router       /s/{token} [get]
func (h *Handler) HandlePublicGroupSubscription(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Add("Vary", "User-Agent")
	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid subscription query")
		return
	}
	vless, err := negotiateSubscriptionFormat(query, r.UserAgent())
	if err != nil {
		h.jsonErr(w, http.StatusBadRequest, err.Error())
		return
	}
	middleware.SubscriptionRequestsTotal.WithLabelValues("public_group").Inc()

	token := r.PathValue("token")
	if len(token) != 64 {
		http.NotFound(w, r)
		return
	}

	var sg struct {
		ID   uint
		Name string
	}
	if err := h.DB.Raw("SELECT id, name FROM subscription_groups WHERE token=?", token).Scan(&sg).Error; err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	if sg.ID == 0 {
		http.NotFound(w, r)
		return
	}

	var macs []string
	if err := h.DB.Model(&model.SubscriptionGroupNode{}).Where("group_id=?", sg.ID).Pluck("node_mac", &macs).Error; err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}

	nodes, err := h.queryNodesByMACs(macs)
	if err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}

	// A supplied customer scope must never fall back to the unmetered group
	// identity, including when the value is empty, invalid or expired.
	if subscriptions, scoped := query["subscription"]; scoped {
		if len(subscriptions) != 1 {
			h.jsonErr(w, http.StatusBadRequest, "subscription must be specified once")
			return
		}
		h.serveScopedSubscription(w, r, nodes, vless)
		return
	}
	relays, err := h.queryEnabledRelaysByGroupID(sg.ID)
	if err != nil {
		http.Error(w, "db error", http.StatusInternalServerError)
		return
	}
	if vless {
		h.serveGroupOperatorVless(w, r, nodes, relays)
	} else {
		h.serveGroupOperatorClash(w, r, sg.Name, nodes, relays)
	}
}

// queryEnabledRelaysByGroupID returns the enabled admin-only relay nodes bound
// to a subscription group, ordered by relay id.
func (h *Handler) queryEnabledRelaysByGroupID(groupID uint) ([]model.RelayNode, error) {
	var all []model.RelayNode
	if err := h.DB.Raw(
		"SELECT r.id, r.name, r.uuid, r.server, r.port, r.sni, r.host, r.path, r.enabled, r.created_at, r.updated_at "+
			"FROM relay_nodes r JOIN subscription_group_relays gr ON gr.relay_id = r.id "+
			"WHERE gr.group_id = ? ORDER BY r.id", groupID,
	).Scan(&all).Error; err != nil {
		return nil, err
	}
	relays := make([]model.RelayNode, 0, len(all))
	for _, r := range all {
		if r.Enabled {
			relays = append(relays, r)
		}
	}
	return relays, nil
}

// groupByExportCredential resolves a group-scoped operator credential (as
// emitted by the panel) back to its group. Only the subscription export routes
// call this; customer subscriptions and the master/legacy secrets never match.
// found=false means no group has this credential (404); err is a database
// failure (500) and must not masquerade as an unknown link.
func (h *Handler) groupByExportCredential(credential string) (name string, nodes []model.Node, relays []model.RelayNode, found bool, err error) {
	if credential == "" {
		return "", nil, nil, false, nil
	}
	var groups []struct {
		ID    uint
		Token string
		Name  string
	}
	if err := h.DB.Raw("SELECT id, token, name FROM subscription_groups").Scan(&groups).Error; err != nil {
		return "", nil, nil, false, err
	}
	for _, g := range groups {
		if len(g.Token) != 64 || subtle.ConstantTimeCompare([]byte(credential), []byte(g.Token)) != 1 {
			continue
		}
		var macs []string
		if err := h.DB.Model(&model.SubscriptionGroupNode{}).Where("group_id=?", g.ID).Pluck("node_mac", &macs).Error; err != nil {
			return "", nil, nil, false, err
		}
		nodes, err := h.queryNodesByMACs(macs)
		if err != nil {
			return "", nil, nil, false, err
		}
		if nodes == nil {
			nodes = []model.Node{}
		}
		relays, err := h.queryEnabledRelaysByGroupID(g.ID)
		if err != nil {
			return "", nil, nil, false, err
		}
		return g.Name, nodes, relays, true, nil
	}
	return "", nil, nil, false, nil
}

// serveGroupOperatorVless is the VLESS counterpart of serveGroupOperatorClash:
// same node UUIDs, same no-quota trust boundary.
func (h *Handler) serveGroupOperatorVless(w http.ResponseWriter, r *http.Request, nodes []model.Node, relays []model.RelayNode) {
	direction, filter, ok := normalizeExportDirection(r.URL.Query().Get("direction"))
	if !ok {
		h.jsonErr(w, http.StatusBadRequest, "direction must be overseas or domestic")
		return
	}
	if filter {
		nodes = filterNodesByDirection(nodes, direction)
	}
	links := make([]string, 0, len(nodes)+len(relays))
	for _, n := range nodes {
		if link := vlessLink(n, n.XrayUUID, h.Config.XrayPath, h.Config.CFPreferredHost); link != "" {
			links = append(links, link)
		}
	}
	// Relays are overseas-style endpoints: never emit them for domestic exports.
	if direction != DirectionDomestic {
		for _, relay := range relays {
			if !relay.Enabled {
				continue
			}
			if link := relayVlessLink(relay); link != "" {
				links = append(links, link)
			}
		}
	}
	if len(links) == 0 && direction == DirectionDomestic {
		links = append(links, "# 本分组暂无可用的回国节点")
	}
	filename := "hive-group-nodes.txt"
	if direction == DirectionDomestic {
		filename = "hive-group-nodes-cn.txt"
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	fmt.Fprint(w, base64.StdEncoding.EncodeToString([]byte(strings.Join(links, "\n"))))
}

// serveGroupOperatorClash renders one subscription group as an operator export.
// Same trust boundary as serveAllNodesClash: the caller proved possession of an
// automation credential, so nodes are rendered with their public node UUIDs and
// the customer quota is not consulted.
func (h *Handler) serveGroupOperatorClash(w http.ResponseWriter, r *http.Request, name string, nodes []model.Node, relays []model.RelayNode) {
	direction, filter, ok := normalizeExportDirection(r.URL.Query().Get("direction"))
	if !ok {
		h.jsonErr(w, http.StatusBadRequest, "direction must be overseas or domestic")
		return
	}
	if filter {
		nodes = filterNodesByDirection(nodes, direction)
	}
	if direction == DirectionDomestic {
		relays = nil
	}
	name = strings.NewReplacer("\r", " ", "\n", " ").Replace(name)

	title := "Hive nodes · " + name
	if direction == DirectionDomestic {
		title += " · 回国"
	}
	opts := h.clashRenderOptions("")
	opts.Direction = direction
	filename := "hive-group-nodes.yaml"
	if direction == DirectionDomestic {
		filename = "hive-group-nodes-cn.yaml"
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	fmt.Fprint(w, buildFullClashYAMLWithRelays(title, nodes, relays, opts))
}
