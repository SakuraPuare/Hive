package handler

import (
	"encoding/json"
	"net/http"
	"strconv"

	"hive/registry/internal/store"
)

// AdminSubscription is an unmetered, non-expiring subscription that any
// admin-linked device can bind instead of a customer plan subscription.
type AdminSubscription struct {
	ID        uint   `json:"id" example:"1"`
	Name      string `json:"name" example:"管理员订阅"`
	Enabled   bool   `json:"enabled" example:"true"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

// HandleListAdminSubscriptions godoc
// @Summary      列出管理员订阅
// @ID           ListAdminSubscriptions
// @Description  返回可绑定到管理员设备的独立管理员订阅（不计费、不过期）。
// @Tags         admin
// @Security     AdminSessionCookie
// @Produce      json
// @Success      200 {array}  AdminSubscription
// @Failure      500 {object} ErrorResponse
// @Router       /admin/admin-subscriptions [get]
func (h *Handler) HandleListAdminSubscriptions(w http.ResponseWriter, r *http.Request) {
	var rows []struct {
		ID        uint
		Name      string
		Enabled   bool
		CreatedAt string
		UpdatedAt string
	}
	if err := h.DB.Raw(
		"SELECT id, name, enabled, created_at, updated_at FROM admin_subscriptions ORDER BY id",
	).Scan(&rows).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	out := make([]AdminSubscription, 0, len(rows))
	for _, row := range rows {
		out = append(out, AdminSubscription{
			ID: row.ID, Name: row.Name, Enabled: row.Enabled,
			CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
		})
	}
	h.jsonOK(w, out)
}

// linkedAdminCustomer resolves the current admin session to its linked
// customer account (users.customer_id).
func (h *Handler) linkedAdminCustomer(w http.ResponseWriter, r *http.Request) (uint, string, bool) {
	username, _, ok := h.Auth.ParseSession(r)
	if !ok || username == "" {
		h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
		return 0, "", false
	}
	var row struct {
		CustomerID *uint
	}
	if err := h.DB.Raw("SELECT customer_id FROM users WHERE username = ?", username).Scan(&row).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return 0, "", false
	}
	if row.CustomerID == nil || *row.CustomerID == 0 {
		h.jsonErr(w, http.StatusConflict, "当前管理员未关联客户账号")
		return 0, "", false
	}
	return *row.CustomerID, username, true
}

// HandleBindMyDeviceAdminSubscription godoc
// @Summary      给管理员设备下发管理员订阅
// @ID           BindMyDeviceAdminSubscription
// @Description  管理员给自己名下网关设备绑定独立的「管理员订阅」；不计费、不过期、不受套餐线路限制。
// @Tags         admin
// @Security     AdminSessionCookie
// @Accept       json
// @Produce      json
// @Param        mac path string true "设备 MAC"
// @Param        body body map[string]uint true "管理员订阅 ID"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      409 {object} ErrorResponse
// @Router       /admin/my-devices/{mac}/admin-subscription [put]
func (h *Handler) HandleBindMyDeviceAdminSubscription(w http.ResponseWriter, r *http.Request) {
	cid, actor, ok := h.linkedAdminCustomer(w, r)
	if !ok {
		return
	}
	mac := r.PathValue("mac")
	node, ok := h.ownedNode(w, mac, cid)
	if !ok {
		return
	}
	if !node.GatewayEnabled {
		h.jsonErr(w, http.StatusBadRequest, "device is not a gateway")
		return
	}
	var body struct {
		AdminSubscriptionID uint `json:"admin_subscription_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if body.AdminSubscriptionID == 0 {
		h.jsonErr(w, http.StatusBadRequest, "admin_subscription_id required")
		return
	}
	var cnt int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM admin_subscriptions WHERE id = ? AND enabled = 1", body.AdminSubscriptionID).Scan(&cnt).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if cnt == 0 {
		h.jsonErr(w, http.StatusNotFound, "admin subscription not found")
		return
	}
	if err := h.DB.Exec(
		"UPDATE nodes SET bound_admin_subscription_id = ?, bound_subscription_id = NULL "+
			"WHERE mac = ? AND owner_customer_id = ? AND server_enabled = 0",
		body.AdminSubscriptionID, mac, cid,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_bind_admin_subscription",
		"mac="+mac+" admin_subscription="+strconv.FormatUint(uint64(body.AdminSubscriptionID), 10), getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleUnbindMyDeviceAdminSubscription godoc
// @Summary      解除管理员设备的管理员订阅
// @ID           UnbindMyDeviceAdminSubscription
// @Description  解除网关设备的管理员订阅绑定；设备下次同步退化为直连兜底。
// @Tags         admin
// @Security     AdminSessionCookie
// @Produce      json
// @Param        mac path string true "设备 MAC"
// @Success      200 {object} StatusResponse
// @Failure      404 {object} ErrorResponse
// @Router       /admin/my-devices/{mac}/admin-subscription [delete]
func (h *Handler) HandleUnbindMyDeviceAdminSubscription(w http.ResponseWriter, r *http.Request) {
	cid, actor, ok := h.linkedAdminCustomer(w, r)
	if !ok {
		return
	}
	mac := r.PathValue("mac")
	if _, ok := h.ownedNode(w, mac, cid); !ok {
		return
	}
	if err := h.DB.Exec(
		"UPDATE nodes SET bound_admin_subscription_id = NULL WHERE mac = ? AND owner_customer_id = ? AND server_enabled = 0",
		mac, cid,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_unbind_admin_subscription", "mac="+mac, getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}
