package handler

import (
	"context"
	"log"
	"net/http"
	"time"

	"hive/registry/internal/model"
)

const (
	publicStatusOperational = "operational"
	publicStatusDegraded    = "degraded"
	publicStatusOutage      = "outage"

	// publicStatusFreshness is the maximum age of a node_status_checks row for
	// the node to still count as online on the public status page.
	publicStatusFreshness = 5 * time.Minute
	// publicStatusQueryTimeout bounds the aggregate query so a wedged DB can
	// never hold the unauthenticated status endpoint open.
	publicStatusQueryTimeout = 3 * time.Second
)

// PublicStatusComponent is a single user-facing component in GET /status.
type PublicStatusComponent struct {
	ID     string `json:"id" example:"edge_network" enums:"portal,subscription,edge_network,device_management"`
	Status string `json:"status" example:"operational" enums:"operational,degraded,outage"`
}

// PublicStatusResponse is the public GET /status payload. It deliberately
// carries only coarse component health: no node counts, identifiers, addresses,
// regions, versions or error details.
type PublicStatusResponse struct {
	Status     string                  `json:"status" example:"operational" enums:"operational,degraded,outage"`
	UpdatedAt  string                  `json:"updated_at" example:"2026-12-31T12:00:00Z"`
	Components []PublicStatusComponent `json:"components"`
}

// publicStatusAggregate holds the single-row aggregate scanned from the nodes
// joined with their latest probe status.
type publicStatusAggregate struct {
	ActiveTotal int64 `gorm:"column:active_total"`
	OnlineNodes int64 `gorm:"column:online_nodes"`
	OnlineExits int64 `gorm:"column:online_exits"`
}

// HandlePublicStatus godoc
// @Summary      公开服务状态
// @ID           PublicStatus
// @Description  面向终端用户的服务组件健康状态汇总，仅返回粗粒度状态枚举，不含节点细节
// @Tags         portal-public
// @Produce      json
// @Success      200 {object} PublicStatusResponse
// @Router       /status [get]
func (h *Handler) HandlePublicStatus(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	cutoff := now.Add(-publicStatusFreshness).Format(model.TimeLayout)

	ctx, cancel := context.WithTimeout(r.Context(), publicStatusQueryTimeout)
	defer cancel()

	var agg publicStatusAggregate
	queryErr := h.DB.WithContext(ctx).Raw(`
		SELECT
			COUNT(*) AS active_total,
			COALESCE(SUM(CASE WHEN nsc.status = 'online' AND nsc.checked_at >= ? THEN 1 ELSE 0 END), 0) AS online_nodes,
			COALESCE(SUM(CASE WHEN n.exit_enabled = 1 AND n.owner_exit_enabled = 1 AND nsc.status = 'online' AND nsc.checked_at >= ? THEN 1 ELSE 0 END), 0) AS online_exits
		FROM nodes n
		LEFT JOIN node_status_checks nsc ON n.mac = nsc.mac
		WHERE n.enabled = 1 AND n.status = 'active'
	`, cutoff, cutoff).Scan(&agg).Error
	if queryErr != nil {
		// Never leak DB errors to the public; log server-side and degrade.
		log.Printf("public status: aggregate query failed: %v", queryErr)
	}

	portalStatus := publicStatusOperational
	if queryErr != nil {
		portalStatus = publicStatusOutage
	}

	edgeStatus := publicStatusOperational
	if queryErr != nil || agg.ActiveTotal == 0 || agg.OnlineNodes == 0 {
		edgeStatus = publicStatusOutage
	} else if agg.OnlineNodes < 3 {
		edgeStatus = publicStatusDegraded
	}

	subscriptionStatus := publicStatusOperational
	if queryErr != nil || agg.OnlineExits == 0 {
		subscriptionStatus = publicStatusOutage
	} else if agg.OnlineExits < 3 {
		subscriptionStatus = publicStatusDegraded
	}

	deviceStatus := publicStatusOperational
	if queryErr != nil {
		deviceStatus = publicStatusOutage
	} else if agg.OnlineNodes == 0 {
		deviceStatus = publicStatusDegraded
	}

	components := []PublicStatusComponent{
		{ID: "portal", Status: portalStatus},
		{ID: "subscription", Status: subscriptionStatus},
		{ID: "edge_network", Status: edgeStatus},
		{ID: "device_management", Status: deviceStatus},
	}

	overall := publicStatusOperational
	for _, c := range components {
		if publicStatusSeverity(c.Status) > publicStatusSeverity(overall) {
			overall = c.Status
		}
	}

	w.Header().Set("Cache-Control", "public, max-age=15")
	h.jsonOK(w, PublicStatusResponse{
		Status:     overall,
		UpdatedAt:  now.Format(time.RFC3339),
		Components: components,
	})
}

// publicStatusSeverity ranks statuses so the overall status is the worst
// component status: outage > degraded > operational.
func publicStatusSeverity(status string) int {
	switch status {
	case publicStatusOutage:
		return 3
	case publicStatusDegraded:
		return 2
	default:
		return 1
	}
}
