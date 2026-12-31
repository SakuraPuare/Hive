package handler

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"hive/registry/internal/model"
)

// gatewaySecret derives a per-node controller secret using a server-only key.
// GATEWAY_SECRET_KEY is preferred; when unset it falls back to
// AdminSessionSecret so already-shipped nodes keep the same derived secret.
func (h *Handler) gatewaySecret(mac string) string {
	key := h.Config.GatewaySecretKey
	if key == "" {
		key = h.Config.AdminSessionSecret
	}
	hash := hmac.New(sha256.New, []byte(key))
	hash.Write([]byte("hive-mihomo-secret:v2:" + strings.ToLower(mac)))
	return hex.EncodeToString(hash.Sum(nil))
}

// gatewayUpstreamDirection returns the node direction a gateway must dial for the
// traffic it proxies. A domestic gateway (node in China) sends non-CN traffic to
// an overseas exit; an overseas gateway (node abroad) sends CN traffic to a
// domestic entry. global/direct have no CN split, so they use the opposite of the
// node's own direction: the gateway still needs exits on the other side.
func gatewayUpstreamDirection(gatewayDirection, nodeExitDirection string) string {
	switch gatewayDirection {
	case "overseas":
		return DirectionDomestic
	case "domestic":
		return DirectionOverseas
	}
	if nodeExitDirection == DirectionDomestic {
		return DirectionOverseas
	}
	return DirectionDomestic
}

// HandleNodeClashConfig godoc
// @Summary Gateway Mihomo config for a node
// @ID      NodeClashConfig
// @Description Returns the full Mihomo (Clash.Meta) YAML config for this node's
// @Description transparent-proxy gateway role. The upstream proxy pool is every
// @Description enabled exit node in the cluster EXCEPT this node itself (no
// @Description self-routing loop); the CN split-routing rule is flipped according
// @Description to the node's gateway_direction. Authenticated with this device's MAC-scoped token.
// @Tags nodes
// @Security BearerAuth
// @Produce plain
// @Param mac path string true "node MAC"
// @Success 200 {string} string "Mihomo YAML"
// @Failure 401 {object} ErrorResponse
// @Failure 404 {object} ErrorResponse
// @Failure 500 {object} ErrorResponse
// @Router /nodes/{mac}/clash-config [get]
func (h *Handler) HandleNodeClashConfig(w http.ResponseWriter, r *http.Request) {
	if !h.Auth.RequireDeviceAuth(w, r) {
		return
	}

	mac := strings.ToLower(r.PathValue("mac"))
	if mac == "" {
		h.jsonErr(w, http.StatusBadRequest, "mac required")
		return
	}

	// Self: gateway settings (direction / upstream mode / selected upstreams).
	var self model.Node
	if err := h.DB.Raw(
		"SELECT "+model.NodeColsPlain+" FROM nodes WHERE mac = ?", mac,
	).Scan(&self).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if self.MAC == "" {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}

	// 方向必须归一化后再参与判定：旧面板/API 写入的大小写或空白（如 "Overseas"）
	// 会让下面两个 switch 同时落到默认分支，产出"分流规则=境内、上游池=境内节点"
	// 这种自相矛盾的配置（实测）。
	direction := resolveGatewayDirection(self.GatewayDirection, effectiveNodeCountry(self))
	upstreamMode := self.GatewayUpstreamMode
	if upstreamMode == "" {
		upstreamMode = "auto"
	}
	var upstreamMACs []string
	if self.GatewayUpstreamNodes != "" {
		upstreamMACs = strings.Split(self.GatewayUpstreamNodes, ",")
	}

	// 上游方向必须与本网关的分流方向互补：境内网关只需要墙外出口（出海），
	// 境外网关只需要墙内节点（回国）。把两类节点混进同一个上游池会出现"境外
	// 网关代理到另一个境外节点"和"境内网关回国"这类拿不到目标地区 IP 的路线。
	upstreamDirection := gatewayUpstreamDirection(direction, nodeDirection(self))

	// Exclude self before deciding whether an authorized upstream exists.
	var all []model.Node
	if err := h.DB.Raw(
		"SELECT "+model.NodeColsPlain+" FROM nodes "+
			"WHERE mac <> ? AND enabled = 1 AND exit_enabled = 1 AND owner_exit_enabled = 1 AND status = 'active' AND cf_url <> '' AND xray_uuid <> '' AND exit_direction = ? "+
			"ORDER BY weight DESC, hostname", mac, upstreamDirection,
	).Scan(&all).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	// 计费绑定：若本网关绑定了某客户订阅，且该订阅有效（未停用/未过期/未超量），
	// 则上游代理统一使用该订阅的 UUID —— 网关走上游 Hive 节点的流量落到 sub-<id>
	// 客户，由可信出口的计费接口计入该订阅。已绑定或属于客户的网关失效时不再代理
	// （blocked），但配置会退化为直连兜底，下游网络不断。
	overrideUUID := ""
	blocked := true
	lease := subscriptionLeaseSeconds
	var relays []model.RelayNode
	if self.BoundAdminGroupID != nil && *self.BoundAdminGroupID != 0 {
		// Admin subscriptions are subscription groups: unmetered, no expiry/quota,
		// and the upstream pool is limited to the group's member nodes. Member
		// exit nodes accept the group UUID (group-<id>) when synced; legacy nodes
		// still use their own static UUID via LegacyUUIDs.
		var group struct {
			XrayUUID string
		}
		if err := h.DB.Raw(
			"SELECT xray_uuid FROM subscription_groups WHERE id = ?",
			*self.BoundAdminGroupID,
		).Scan(&group).Error; err != nil {
			log.Printf("gateway: query admin group %d for node %s: %v", *self.BoundAdminGroupID, mac, err)
		} else if group.XrayUUID != "" && self.Enabled && self.Status == "active" {
			overrideUUID = group.XrayUUID
			blocked = false
			var members []string
			if err := h.DB.Raw("SELECT node_mac FROM subscription_group_nodes WHERE group_id = ?", *self.BoundAdminGroupID).Scan(&members).Error; err != nil {
				blocked = true
			} else {
				permitted := make(map[string]bool, len(members))
				for _, m := range members {
					permitted[m] = true
				}
				filtered := make([]model.Node, 0, len(all))
				for _, n := range all {
					if permitted[n.MAC] {
						filtered = append(filtered, n)
					}
				}
				all = filtered
				if upstreamDirection == DirectionOverseas {
					groupRelays, err := h.queryEnabledRelaysByGroupID(*self.BoundAdminGroupID)
					if err != nil {
						blocked = true
					} else {
						relays = groupRelays
					}
				}
				if len(all) == 0 && len(relays) == 0 {
					blocked = true
				}
			}
		}
	} else if self.BoundSubscriptionID != nil && *self.BoundSubscriptionID != 0 {
		blocked = true
		var srow struct {
			CustomerStatus string
			PlanID         uint
			Status         string
			XrayUUID       string
			TrafficUsed    int64
			TrafficLimit   int64
			ExpiresAt      time.Time
		}
		if err := h.DB.Raw(
			"SELECT cs.status, cs.xray_uuid, cs.traffic_used, cs.traffic_limit, cs.expires_at, cs.plan_id, c.status AS customer_status "+
				"FROM customer_subscriptions cs JOIN customers c ON c.id = cs.customer_id "+
				"JOIN nodes n ON n.mac = ? AND n.bound_subscription_id = cs.id "+
				"WHERE cs.id = ? AND (n.owner_customer_id IS NULL OR n.owner_customer_id = cs.customer_id)", mac, *self.BoundSubscriptionID,
		).Scan(&srow).Error; err != nil {
			log.Printf("gateway: query bound subscription %d for node %s: %v", *self.BoundSubscriptionID, mac, err)
		} else if srow.XrayUUID != "" {
			expStr := srow.ExpiresAt.UTC().Format(model.TimeLayout)
			if ok, _ := checkSubscriptionValid(srow.Status, srow.TrafficUsed, srow.TrafficLimit, expStr); ok && srow.CustomerStatus == "active" && self.Enabled && self.Status == "active" {
				remaining := int(time.Until(srow.ExpiresAt).Seconds())
				if remaining < lease {
					lease = max(1, remaining)
				}
				overrideUUID = srow.XrayUUID
				blocked = false
				var allowed []string
				if err := h.DB.Raw("SELECT DISTINCT ln.node_mac FROM line_nodes ln JOIN `lines` l ON l.id = ln.line_id AND l.enabled = 1 JOIN plan_lines pl ON pl.line_id = l.id WHERE pl.plan_id = ?", srow.PlanID).Scan(&allowed).Error; err != nil {
					blocked = true
				}
				permitted := make(map[string]bool)
				for _, mac := range allowed {
					permitted[mac] = true
				}
				filtered := make([]model.Node, 0)
				for _, n := range all {
					if permitted[n.MAC] {
						filtered = append(filtered, n)
					}
				}
				all = filtered
				if len(all) == 0 {
					blocked = true
				}
			}
			// 无效或查询失败时保持 blocked，不能回退节点级 UUID。
		}
	}

	if blocked {
		all = nil
		relays = nil
		direction = "blocked"
	}
	legacyUUIDs := make(map[string]string)
	for _, n := range all {
		if !n.SubscriptionSync && n.XrayUUID != "" {
			legacyUUIDs[strings.ToLower(n.MAC)] = n.XrayUUID
		}
	}
	yaml := buildGatewayClashYAML(gatewayClashArgs{
		Title:         fmt.Sprintf("gateway %s", self.Hostname),
		XrayPath:      h.Config.XrayPath,
		Secret:        h.gatewaySecret(mac),
		DashboardPath: "/var/www/metacubexd",
		SelfMAC:       mac,
		Direction:     direction,
		UpstreamMode:  upstreamMode,
		UpstreamMACs:  upstreamMACs,
		AllNodes:      all,
		Relays:        relays,
		OverrideUUID:  overrideUUID,
		LegacyUUIDs:   legacyUUIDs,
		PreferredHost: h.Config.CFPreferredHost,
	})

	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Hive-Lease-Seconds", fmt.Sprint(lease))
	access := "active"
	if blocked {
		access = "blocked"
	}
	w.Header().Set("X-Hive-Access", access)
	w.Header().Set("Content-Type", "text/yaml; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(yaml))
}
