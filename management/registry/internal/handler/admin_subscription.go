package handler

import (
	"encoding/json"
	"net/http"
	"strconv"

	"hive/registry/internal/store"
)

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
// @Description  管理员给自己名下网关设备绑定一个管理员订阅（subscription_groups 分组）；不计费、不过期、只使用该分组内节点。
// @Tags         admin
// @Security     AdminSessionCookie
// @Accept       json
// @Produce      json
// @Param        mac path string true "设备 MAC"
// @Param        body body map[string]uint true "订阅分组 ID（group_id）"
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
		GroupID uint `json:"group_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if body.GroupID == 0 {
		h.jsonErr(w, http.StatusBadRequest, "group_id required")
		return
	}
	var cnt int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM subscription_groups WHERE id = ?", body.GroupID).Scan(&cnt).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if cnt == 0 {
		h.jsonErr(w, http.StatusNotFound, "subscription group not found")
		return
	}
	if err := h.DB.Exec(
		"UPDATE nodes SET bound_admin_group_id = ?, bound_subscription_id = NULL "+
			"WHERE mac = ? AND owner_customer_id = ? AND server_enabled = 0",
		body.GroupID, mac, cid,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_bind_admin_subscription",
		"mac="+mac+" group_id="+strconv.FormatUint(uint64(body.GroupID), 10), getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleUnbindMyDeviceAdminSubscription godoc
// @Summary      解除管理员设备的管理员订阅
// @ID           UnbindMyDeviceAdminSubscription
// @Description  解除网关设备的管理员订阅（分组）绑定；设备下次同步退化为直连兜底。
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
		"UPDATE nodes SET bound_admin_group_id = NULL WHERE mac = ? AND owner_customer_id = ? AND server_enabled = 0",
		mac, cid,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_unbind_admin_subscription", "mac="+mac, getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}
