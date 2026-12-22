package handler

import (
	"encoding/json"
	"net/http"
	"strconv"

	"hive/registry/internal/store"
)

// HandleBindMyDeviceAdminSubscription godoc
// @Summary      给网关设备下发管理员订阅
// @ID           BindMyDeviceAdminSubscription
// @Description  管理员给任意网关设备绑定一个管理员订阅（subscription_groups 分组）；不计费、不过期、只使用该分组内节点。不要求设备归属管理员客户账号。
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
	actor, _, ok := h.Auth.ParseSession(r)
	if !ok || actor == "" {
		h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	mac := r.PathValue("mac")
	var node struct {
		MAC            string
		GatewayEnabled bool
		ServerEnabled  bool
	}
	if err := h.DB.Raw("SELECT mac, gateway_enabled, server_enabled FROM nodes WHERE mac = ?", mac).Scan(&node).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if node.MAC == "" {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}
	if node.ServerEnabled {
		h.jsonErr(w, http.StatusConflict, "revoke the exit server credential before binding a gateway subscription")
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
			"WHERE mac = ? AND server_enabled = 0",
		body.GroupID, mac,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_bind_admin_subscription",
		"mac="+mac+" group_id="+strconv.FormatUint(uint64(body.GroupID), 10), getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// HandleUnbindMyDeviceAdminSubscription godoc
// @Summary      解除网关设备的管理员订阅
// @ID           UnbindMyDeviceAdminSubscription
// @Description  解除任意网关设备的管理员订阅（分组）绑定；设备下次同步退化为直连兜底。
// @Tags         admin
// @Security     AdminSessionCookie
// @Produce      json
// @Param        mac path string true "设备 MAC"
// @Success      200 {object} StatusResponse
// @Failure      404 {object} ErrorResponse
// @Router       /admin/my-devices/{mac}/admin-subscription [delete]
func (h *Handler) HandleUnbindMyDeviceAdminSubscription(w http.ResponseWriter, r *http.Request) {
	actor, _, ok := h.Auth.ParseSession(r)
	if !ok || actor == "" {
		h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	mac := r.PathValue("mac")
	var exists int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM nodes WHERE mac = ?", mac).Scan(&exists).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if exists == 0 {
		h.jsonErr(w, http.StatusNotFound, "node not found")
		return
	}
	if err := h.DB.Exec(
		"UPDATE nodes SET bound_admin_group_id = NULL WHERE mac = ? AND server_enabled = 0",
		mac,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, actor, "device_unbind_admin_subscription", "mac="+mac, getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}
