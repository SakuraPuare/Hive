package handler

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"

	"hive/registry/internal/model"
	"hive/registry/internal/store"
)

// ── 客户门户请求/响应类型 ────────────────────────────────────────────────────

// PortalRegisterRequest is the request body for POST /portal/register.
type PortalRegisterRequest struct {
	Email        string `json:"email" example:"user@example.com"`
	Password     string `json:"password" example:"secret123"`
	Nickname     string `json:"nickname" example:"alice"`
	ReferralCode string `json:"referral_code" example:"REF001"`
}

// PortalLoginRequest is the request body for POST /portal/login.
type PortalLoginRequest struct {
	Email    string `json:"email" example:"user@example.com"`
	Password string `json:"password" example:"secret123"`
}

// PortalCreateOrderRequest is the request body for POST /portal/orders.
type PortalCreateOrderRequest struct {
	PlanID     uint   `json:"plan_id" example:"1"`
	PromoCode  string `json:"promo_code" example:"SAVE10"`
	UseBalance bool   `json:"use_balance" example:"false"`
}

// PortalCreateTicketRequest is the request body for POST /portal/tickets.
type PortalCreateTicketRequest struct {
	Subject string `json:"subject" example:"连接问题"`
	Content string `json:"content" example:"无法连接到节点"`
}

// PortalReplyTicketRequest is the request body for POST /portal/tickets/{id}/reply.
type PortalReplyTicketRequest struct {
	Content string `json:"content" example:"问题仍然存在"`
}

// PortalMeResponse is the response body for GET /portal/me.
type PortalMeResponse struct {
	ID        uint                   `json:"id" example:"1"`
	Email     string                 `json:"email" example:"user@example.com"`
	Nickname  string                 `json:"nickname" example:"alice"`
	Status    string                 `json:"status" example:"active"`
	CreatedAt string                 `json:"created_at" example:"2025-01-01 00:00:00"`
	Subs      []SubscriptionWithPlan `json:"subscriptions"`
}

// PortalUpdateMeRequest is the request body for PATCH /portal/me. Fields are
// pointers so an omitted field means "leave unchanged".
type PortalUpdateMeRequest struct {
	Nickname *string `json:"nickname" example:"alice"`
}

// PortalSubscription is an alias for SubscriptionWithPlan used in swagger docs.
type PortalSubscription = SubscriptionWithPlan

// PortalOrder is an alias for model.Order used in swagger docs.
type PortalOrder = model.Order

// PortalTicket is an alias for model.Ticket used in swagger docs.
type PortalTicket = model.Ticket

// PortalTicketReply is an alias for model.TicketReply used in swagger docs.
type PortalTicketReply = model.TicketReply

// PortalTicketDetail is the response body for GET /portal/tickets/{id}.
type PortalTicketDetail = TicketDetailResponse

// PortalOrderListResponse is the response body for GET /portal/orders.
type PortalOrderListResponse struct {
	Total int64         `json:"total" example:"10"`
	Items []model.Order `json:"items"`
}

// PortalTicketListResponse is the response body for GET /portal/tickets.
type PortalTicketListResponse struct {
	Total int64          `json:"total" example:"5"`
	Items []model.Ticket `json:"items"`
}

// PortalCreateOrderResponse is the response body for POST /portal/orders.
type PortalCreateOrderResponse struct {
	OrderNo         string `json:"order_no" example:"ORD20250101000000ABC"`
	Amount          int    `json:"amount" example:"100"`
	OriginalAmount  int    `json:"original_amount" example:"120"`
	BalanceDeducted int    `json:"balance_deducted" example:"0"`
}

// PortalCreateTicketResponse is the response body for POST /portal/tickets.
type PortalCreateTicketResponse struct {
	ID uint `json:"id" example:"1"`
}

// ── 客户认证中间件 ──────────────────────────────────────────────────────────

// ctxKeyCustomerID 是存储已验证客户 ID 的 context key。
type ctxKeyCustomerID struct{}

// withCustomerID 将客户 ID 存入 context。
func withCustomerID(ctx context.Context, id uint) context.Context {
	return context.WithValue(ctx, ctxKeyCustomerID{}, id)
}

// customerID 从 context 中提取已验证的客户 ID。
func customerID(r *http.Request) uint {
	id, _ := r.Context().Value(ctxKeyCustomerID{}).(uint)
	return id
}

// ctxKeyAuditActor carries an operator username when an admin uses the linked
// customer device endpoints; audit rows attribute the action to the admin
// instead of a synthetic customer actor.
type ctxKeyAuditActor struct{}

// auditActor returns the acting admin username when present, otherwise the
// customer actor string used by the portal.
func auditActor(r *http.Request, cid uint) string {
	if actor, ok := r.Context().Value(ctxKeyAuditActor{}).(string); ok && actor != "" {
		return actor
	}
	return customerActor(cid)
}

func (h *Handler) customerStatus(w http.ResponseWriter, cid uint) (string, bool) {
	var status string
	if err := h.DB.Raw("SELECT status FROM customers WHERE id = ?", cid).Scan(&status).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return "", false
	}
	if status != "active" && status != "suspended" {
		h.jsonErr(w, http.StatusForbidden, "account disabled")
		return "", false
	}
	return status, true
}

// requireCustomer 验证客户 session cookie，将 customerID 注入 context 供后续使用。
func (h *Handler) requireCustomer(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cid, ok := h.Auth.ParseCustomerSession(r)
		if !ok {
			h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		if _, ok := h.customerStatus(w, cid); !ok {
			return
		}
		next(w, r.WithContext(withCustomerID(r.Context(), cid)))
	}
}

// requireCustomerOrLinkedAdmin accepts a customer session, or an admin session
// whose user row is linked to a customer via users.customer_id and who has
// node:write. It lets the admin "我的设备" page reuse the portal device
// handlers while keeping the normal portal routes customer-only.
func (h *Handler) requireCustomerOrLinkedAdmin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// The admin "我的设备" page sends this marker so it always resolves the
		// admin's linked customer account, even if the same browser still holds
		// a stale customer-portal session cookie (e.g. a wuki test login).
		adminContext := r.Header.Get("X-Hive-Admin-My-Devices") == "1"
		cid := uint(0)
		if !adminContext {
			if customerID, ok := h.Auth.ParseCustomerSession(r); ok {
				cid = customerID
			}
		}
		adminActor := ""
		if cid == 0 {
			username, _, sessionOK := h.Auth.ParseSession(r)
			if !sessionOK || username == "" {
				h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			var row struct {
				ID         uint
				CustomerID *uint
			}
			if err := h.DB.Raw("SELECT id, customer_id FROM users WHERE username = ?", username).Scan(&row).Error; err != nil {
				h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
				return
			}
			if row.ID == 0 || row.CustomerID == nil || *row.CustomerID == 0 {
				h.jsonErr(w, http.StatusConflict, "当前管理员未关联客户账号")
				return
			}
			if !h.hasPermission(row.ID, "node:write") {
				h.jsonErr(w, http.StatusForbidden, "node:write required")
				return
			}
			cid = *row.CustomerID
			adminActor = username
		}
		if _, ok := h.customerStatus(w, cid); !ok {
			return
		}
		ctx := withCustomerID(r.Context(), cid)
		if adminActor != "" {
			ctx = context.WithValue(ctx, ctxKeyAuditActor{}, adminActor)
		}
		next(w, r.WithContext(ctx))
	}
}

// HandleAdminLinkMyCustomer handles PUT /admin/me/customer.
// It links the current admin account to a customer account so the admin
// "我的设备" page can use the customer device endpoints.
func (h *Handler) HandleAdminLinkMyCustomer(w http.ResponseWriter, r *http.Request) {
	username, _, ok := h.Auth.ParseSession(r)
	if !ok || username == "" {
		h.jsonErr(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var body struct {
		CustomerID *uint `json:"customer_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid json")
		return
	}
	if body.CustomerID == nil || *body.CustomerID == 0 {
		h.jsonErr(w, http.StatusBadRequest, "customer_id required")
		return
	}
	var exists int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM customers WHERE id = ?", *body.CustomerID).Scan(&exists).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if exists == 0 {
		h.jsonErr(w, http.StatusBadRequest, "customer not found")
		return
	}
	if err := h.DB.Exec("UPDATE users SET customer_id = ? WHERE username = ?", *body.CustomerID, username).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	store.WriteAuditLog(h.DB, username, "admin_link_customer",
		"customer_id="+strconv.FormatUint(uint64(*body.CustomerID), 10), getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// ── POST /portal/register — 客户自助注册 ────────────────────────────────────

// HandlePortalRegister godoc
// @Summary      客户自助注册
// @ID           PortalRegister
// @Tags         portal-auth
// @Accept       json
// @Produce      json
// @Param        body body PortalRegisterRequest true "注册信息"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      409 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /portal/register [post]
func (h *Handler) HandlePortalRegister(w http.ResponseWriter, r *http.Request) {
	var req PortalRegisterRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Email == "" || req.Password == "" {
		h.jsonErr(w, http.StatusBadRequest, "required: email, password")
		return
	}
	if !isValidEmail(req.Email) {
		h.jsonErr(w, http.StatusBadRequest, "邮箱格式无效")
		return
	}
	if !isValidPassword(req.Password) {
		h.jsonErr(w, http.StatusBadRequest, "密码长度不能少于8个字符")
		return
	}

	// 检查 email 唯一性
	var exists int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM customers WHERE email = ?", req.Email).Scan(&exists).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if exists > 0 {
		h.jsonErr(w, http.StatusConflict, "email already registered")
		return
	}

	hash, err := hashPassword(req.Password)
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "bcrypt: "+err.Error())
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)
	nickname := req.Nickname
	if nickname == "" {
		nickname = req.Email
	}

	result := h.DB.Exec(
		"INSERT INTO customers (email, password_hash, nickname, status, created_at, updated_at) VALUES (?,?,?,?,?,?)",
		req.Email, string(hash), nickname, "active", now, now,
	)
	if result.Error != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+result.Error.Error())
		return
	}

	// 处理邀请关系
	var newCID uint
	if err := h.DB.Raw("SELECT id FROM customers WHERE email = ?", req.Email).Scan(&newCID).Error; err != nil {
		log.Printf("register: lookup new customer id for %s: %v", req.Email, err)
	}
	if newCID > 0 {
		h.ProcessReferralOnRegister(newCID, req.ReferralCode)
	}

	store.WriteAuditLog(h.DB, req.Email, "customer_register", "", getClientIP(r))
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// ── POST /portal/login — 客户登录 ──────────────────────────────────────────

// HandlePortalLogin godoc
// @Summary      客户登录
// @ID           PortalLogin
// @Tags         portal-auth
// @Accept       json
// @Produce      json
// @Param        body body PortalLoginRequest true "登录凭证"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      403 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Router       /portal/login [post]
func (h *Handler) HandlePortalLogin(w http.ResponseWriter, r *http.Request) {
	var req PortalLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Email == "" || req.Password == "" {
		h.jsonErr(w, http.StatusBadRequest, "required: email, password")
		return
	}
	if h.portalAccountRL != nil && !h.portalAccountRL.AllowKey("acct:portal:"+strings.ToLower(strings.TrimSpace(req.Email))) {
		w.Header().Set("Retry-After", "900")
		h.jsonErr(w, http.StatusTooManyRequests, "too many requests, please try again later")
		return
	}

	ip := getClientIP(r)

	var c struct {
		ID           uint
		PasswordHash string
		Status       string
	}
	if err := h.DB.Table("customers").Select("id, password_hash, status").
		Where("email = ?", req.Email).Scan(&c).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if c.ID == 0 {
		_ = bcrypt.CompareHashAndPassword([]byte(dummyPasswordHash), []byte(req.Password))
		store.WriteAuditLog(h.DB, req.Email, "customer_login_fail", "not found", ip)
		h.jsonErr(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	// Check the password before the account-status gate so a wrong password on
	// a disabled account still returns 401, not a 403 that reveals the account
	// exists and is disabled.
	if bcrypt.CompareHashAndPassword([]byte(c.PasswordHash), []byte(req.Password)) != nil {
		store.WriteAuditLog(h.DB, req.Email, "customer_login_fail", "wrong password", ip)
		h.jsonErr(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if c.Status != "active" && c.Status != "suspended" {
		store.WriteAuditLog(h.DB, req.Email, "customer_login_fail", "account disabled", ip)
		h.jsonErr(w, http.StatusForbidden, "account disabled")
		return
	}

	// Transparently upgrade legacy hashes to the current bcrypt cost. The
	// session_epoch is left untouched so this login's cookie stays valid.
	if needsRehash(c.PasswordHash) {
		if newHash, err := hashPassword(req.Password); err != nil {
			log.Printf("portal login rehash: customer %d: %v", c.ID, err)
		} else if err := h.DB.Exec("UPDATE customers SET password_hash=? WHERE id=?", newHash, c.ID).Error; err != nil {
			log.Printf("portal login rehash: customer %d: %v", c.ID, err)
		}
	}

	// 签发 cookie，有效期 7 天
	exp := time.Now().UTC().Add(7 * 24 * time.Hour).Unix()
	token, err := h.Auth.CreateCustomerSession(exp, c.ID)
	if err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "create session: "+err.Error())
		return
	}

	secure := isSecureRequest(r)
	http.SetCookie(w, &http.Cookie{
		Name:     "hive_customer_session",
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   secure,
		SameSite: h.Auth.Config.AdminCookieSameSite,
		MaxAge:   7 * 24 * 3600,
	})

	store.WriteAuditLog(h.DB, req.Email, "customer_login", "", ip)
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// ── POST /portal/logout — 客户登出 ─────────────────────────────────────────

// HandlePortalLogout godoc
// @Summary      客户登出
// @ID           PortalLogout
// @Tags         portal-auth
// @Produce      json
// @Success      200 {object} StatusResponse
// @Router       /portal/logout [post]
func (h *Handler) HandlePortalLogout(w http.ResponseWriter, r *http.Request) {
	h.Auth.RevokeCustomerSession(r)
	secure := isSecureRequest(r)
	http.SetCookie(w, &http.Cookie{
		Name:     "hive_customer_session",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   secure,
		SameSite: h.Auth.Config.AdminCookieSameSite,
		MaxAge:   -1,
	})
	h.jsonOK(w, map[string]string{"status": "ok"})
}

// ── GET /portal/me — 当前客户信息 + 活跃订阅 ────────────────────────────────

// HandlePortalMe godoc
// @Summary      获取当前客户信息
// @ID           PortalMe
// @Tags         portal
// @Produce      json
// @Success      200 {object} PortalMeResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/me [get]
func (h *Handler) HandlePortalMe(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)

	var c model.Customer
	if err := h.DB.Raw("SELECT id, email, nickname, status, created_at, updated_at FROM customers WHERE id = ?", cid).Scan(&c).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	subs := make([]SubscriptionWithPlan, 0)
	if err := h.DB.Raw(
		"SELECT cs.*, COALESCE(p.name, '') AS plan_name FROM customer_subscriptions cs "+
			"LEFT JOIN plans p ON p.id = cs.plan_id WHERE cs.customer_id = ? AND cs.status = 'active' ORDER BY cs.id DESC", cid,
	).Scan(&subs).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	h.annotateSubscriptionDirections(subs)
	h.jsonOK(w, PortalMeResponse{
		ID:        c.ID,
		Email:     c.Email,
		Nickname:  c.Nickname,
		Status:    c.Status,
		CreatedAt: c.CreatedAt,
		Subs:      subs,
	})
}

// annotateSubscriptionDirections marks each subscription with whether its plan
// currently exports any usable node on each side of the GFW. 出海 and 回国 are
// separate configs; the portal uses these flags to avoid offering a link that
// would render an empty config.
func (h *Handler) annotateSubscriptionDirections(subs []SubscriptionWithPlan) {
	if len(subs) == 0 {
		return
	}
	ids := make([]uint, 0, len(subs))
	for i := range subs {
		ids = append(ids, subs[i].ID)
	}
	var rows []struct {
		SubscriptionID uint
		Direction      string
		NodeCount      int64
	}
	if err := h.DB.Raw(
		"SELECT cs.id AS subscription_id, n.exit_direction AS direction, COUNT(DISTINCT n.mac) AS node_count "+
			"FROM customer_subscriptions cs "+
			"JOIN plan_lines pl ON pl.plan_id = cs.plan_id "+
			"JOIN line_nodes ln ON ln.line_id = pl.line_id "+
			"JOIN `lines` l ON l.id = ln.line_id AND l.enabled = 1 "+
			"JOIN nodes n ON n.mac = ln.node_mac "+
			"WHERE cs.id IN ? AND n.exit_enabled = 1 AND n.owner_exit_enabled = 1 AND n.enabled = 1 AND n.status = 'active' AND n.cf_url <> '' AND n.xray_uuid <> '' "+
			"GROUP BY cs.id, n.exit_direction", ids,
	).Scan(&rows).Error; err != nil {
		log.Printf("portal subscription directions: %v", err)
		return
	}
	for i := range subs {
		for _, row := range rows {
			if row.SubscriptionID != subs[i].ID {
				continue
			}
			if row.Direction == DirectionDomestic {
				subs[i].HasDomestic = row.NodeCount > 0
			} else {
				subs[i].HasOverseas = row.NodeCount > 0
			}
		}
	}
}

// HandlePortalUpdateMe godoc
// @Summary      更新当前客户资料
// @ID           PortalUpdateMe
// @Description  客户更新自己的昵称等资料字段
// @Tags         portal
// @Accept       json
// @Produce      json
// @Param        body body PortalUpdateMeRequest true "更新字段"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/me [patch]
func (h *Handler) HandlePortalUpdateMe(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)

	var req PortalUpdateMeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}

	updates := map[string]any{"updated_at": time.Now().UTC().Format(model.TimeLayout)}
	if req.Nickname != nil {
		nn := strings.TrimSpace(*req.Nickname)
		if nn == "" {
			h.jsonErr(w, http.StatusBadRequest, "nickname must not be empty")
			return
		}
		if utf8.RuneCountInString(nn) > 40 {
			h.jsonErr(w, http.StatusBadRequest, "nickname too long (max 40)")
			return
		}
		updates["nickname"] = nn
	}

	// Nothing to update beyond the timestamp → nothing was provided.
	if len(updates) == 1 {
		h.jsonErr(w, http.StatusBadRequest, "no updatable fields provided")
		return
	}

	if err := h.DB.Table("customers").Where("id = ?", cid).Updates(updates).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	var email string
	if err := h.DB.Raw("SELECT email FROM customers WHERE id = ?", cid).Scan(&email).Error; err != nil {
		log.Printf("update me: lookup email for customer %d: %v", cid, err)
	}
	store.WriteAuditLog(h.DB, email, "portal_profile_update", "", getClientIP(r))

	h.jsonOK(w, map[string]string{"status": "ok"})
}

// ── GET /portal/plans — 公开套餐列表 ────────────────────────────────────────

// HandlePortalPlans godoc
// @Summary      获取公开套餐列表
// @ID           PortalPlans
// @Tags         portal-public
// @Produce      json
// @Success      200 {array} model.Plan
// @Failure      500 {object} ErrorResponse
// @Router       /portal/plans [get]
func (h *Handler) HandlePortalPlans(w http.ResponseWriter, r *http.Request) {
	plans := make([]model.Plan, 0)
	if err := h.DB.Raw("SELECT * FROM plans WHERE enabled = 1 ORDER BY sort_order, id").Scan(&plans).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.jsonOK(w, plans)
}

// ── GET /portal/subscriptions — 当前客户的所有订阅 ──────────────────────────

// HandlePortalSubscriptions godoc
// @Summary      获取当前客户的所有订阅
// @ID           PortalSubscriptions
// @Tags         portal
// @Produce      json
// @Success      200 {array} PortalSubscription
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/subscriptions [get]
func (h *Handler) HandlePortalSubscriptions(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)
	subs := make([]SubscriptionWithPlan, 0)
	if err := h.DB.Raw(
		"SELECT cs.*, COALESCE(p.name, '') AS plan_name FROM customer_subscriptions cs "+
			"LEFT JOIN plans p ON p.id = cs.plan_id WHERE cs.customer_id = ? ORDER BY cs.id DESC", cid,
	).Scan(&subs).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	h.annotateSubscriptionDirections(subs)
	h.jsonOK(w, subs)
}

// ── POST /portal/orders — 客户下单 ─────────────────────────────────────────

// HandlePortalCreateOrder godoc
// @Summary      客户下单
// @ID           PortalCreateOrder
// @Tags         portal
// @Accept       json
// @Produce      json
// @Param        body body PortalCreateOrderRequest true "下单信息"
// @Success      200 {object} PortalCreateOrderResponse
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/orders [post]
func (h *Handler) HandlePortalCreateOrder(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)

	var req PortalCreateOrderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.PlanID == 0 {
		h.jsonErr(w, http.StatusBadRequest, "required: plan_id")
		return
	}

	order, err := h.createCustomerOrder(cid, req)
	if err != nil {
		h.orderError(w, err)
		return
	}
	store.WriteAuditLog(h.DB, fmt.Sprintf("customer:%d", cid), "portal_order_create",
		fmt.Sprintf("order: %s, plan: %d, balance_deducted: %d", order.OrderNo, order.PlanID, order.BalanceDeducted), getClientIP(r))
	h.jsonOK(w, map[string]any{"order_no": order.OrderNo, "amount": order.Amount, "original_amount": order.OriginalAmount, "balance_deducted": order.BalanceDeducted, "status": order.Status})

}

// ── GET /portal/orders — 当前客户的订单列表 ─────────────────────────────────

// HandlePortalOrders godoc
// @Summary      获取当前客户的订单列表
// @ID           PortalOrders
// @Tags         portal
// @Produce      json
// @Param        page  query int false "页码" default(1)
// @Param        limit query int false "每页数量" default(20)
// @Success      200 {object} PortalOrderListResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/orders [get]
func (h *Handler) HandlePortalOrders(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	var total int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM orders WHERE customer_id = ?", cid).Scan(&total).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	orders := make([]model.Order, 0)
	if err := h.DB.Raw("SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT ? OFFSET ?", cid, limit, offset).Scan(&orders).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	h.jsonOK(w, map[string]any{"total": total, "items": orders})
}

// ── POST /portal/tickets — 提交工单 ────────────────────────────────────────

// HandlePortalCreateTicket godoc
// @Summary      提交工单
// @ID           PortalCreateTicket
// @Tags         portal
// @Accept       json
// @Produce      json
// @Param        body body PortalCreateTicketRequest true "工单内容"
// @Success      200 {object} PortalCreateTicketResponse
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/tickets [post]
func (h *Handler) HandlePortalCreateTicket(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)

	var req PortalCreateTicketRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Subject == "" || req.Content == "" {
		h.jsonErr(w, http.StatusBadRequest, "required: subject, content")
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)

	var tid uint
	var email string
	// The ticket and its first message are one unit: a reply that fails to
	// insert (column too narrow, storage error) left an empty ticket behind
	// while the API reported success.
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(
			"INSERT INTO tickets (customer_id, subject, status, created_at, updated_at) VALUES (?,?,?,?,?)",
			cid, req.Subject, "open", now, now,
		).Error; err != nil {
			return err
		}
		if err := tx.Raw("SELECT LAST_INSERT_ID()").Scan(&tid).Error; err != nil {
			return err
		}
		if err := tx.Raw("SELECT email FROM customers WHERE id = ?", cid).Scan(&email).Error; err != nil {
			return err
		}
		return tx.Exec(
			"INSERT INTO ticket_replies (ticket_id, author, is_admin, content, created_at) VALUES (?,?,0,?,?)",
			tid, email, req.Content, now,
		).Error
	}); err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	store.WriteAuditLog(h.DB, email, "portal_ticket_create", fmt.Sprintf("ticket_id: %d", tid), getClientIP(r))

	h.jsonOK(w, map[string]any{"id": tid})
}

// ── GET /portal/tickets — 当前客户的工单列表 ────────────────────────────────

// HandlePortalTickets godoc
// @Summary      获取当前客户的工单列表
// @ID           PortalTickets
// @Tags         portal
// @Produce      json
// @Param        page  query int false "页码" default(1)
// @Param        limit query int false "每页数量" default(20)
// @Success      200 {object} PortalTicketListResponse
// @Failure      401 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/tickets [get]
func (h *Handler) HandlePortalTickets(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)
	q := r.URL.Query()
	page, _ := strconv.Atoi(q.Get("page"))
	limit, _ := strconv.Atoi(q.Get("limit"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit

	var total int64
	if err := h.DB.Raw("SELECT COUNT(*) FROM tickets WHERE customer_id = ?", cid).Scan(&total).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	tickets := make([]model.Ticket, 0)
	if err := h.DB.Raw(
		"SELECT t.id, t.customer_id, COALESCE(c.email,'') AS customer_email, t.subject, t.status, t.created_at, t.updated_at "+
			"FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.customer_id = ? ORDER BY t.id DESC LIMIT ? OFFSET ?",
		cid, limit, offset,
	).Scan(&tickets).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	h.jsonOK(w, map[string]any{"total": total, "items": tickets})
}

// ── GET /portal/tickets/{id} — 工单详情+回复 ────────────────────────────────

// HandlePortalGetTicket godoc
// @Summary      获取工单详情及回复
// @ID           PortalGetTicket
// @Tags         portal
// @Produce      json
// @Param        id path int true "工单 ID"
// @Success      200 {object} PortalTicketDetail
// @Failure      401 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/tickets/{id} [get]
func (h *Handler) HandlePortalGetTicket(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)
	id := r.PathValue("id")

	var t model.Ticket
	if err := h.DB.Raw(
		"SELECT t.id, t.customer_id, COALESCE(c.email,'') AS customer_email, t.subject, t.status, t.created_at, t.updated_at "+
			"FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.id = ? AND t.customer_id = ?",
		id, cid,
	).Scan(&t).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if t.ID == 0 {
		h.jsonErr(w, http.StatusNotFound, "ticket not found")
		return
	}

	var rows []ticketReplyRow
	if err := h.DB.Raw(
		"SELECT id, ticket_id, author, is_admin, content, created_at FROM ticket_replies WHERE ticket_id = ? ORDER BY id ASC", id,
	).Scan(&rows).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	replies := make([]model.TicketReply, 0, len(rows))
	for _, row := range rows {
		replies = append(replies, model.TicketReply{
			ID:        row.ID,
			TicketID:  row.TicketID,
			Author:    row.Author,
			IsAdmin:   row.IsAdmin == 1,
			Content:   row.Content,
			CreatedAt: row.CreatedAt,
		})
	}

	h.jsonOK(w, TicketDetailResponse{Ticket: t, Replies: replies})
}

// ── POST /portal/tickets/{id}/reply — 客户回复工单 ──────────────────────────

// HandlePortalReplyTicket godoc
// @Summary      客户回复工单
// @ID           PortalReplyTicket
// @Tags         portal
// @Accept       json
// @Produce      json
// @Param        id   path int                    true "工单 ID"
// @Param        body body PortalReplyTicketRequest true "回复内容"
// @Success      200 {object} StatusResponse
// @Failure      400 {object} ErrorResponse
// @Failure      401 {object} ErrorResponse
// @Failure      404 {object} ErrorResponse
// @Failure      500 {object} ErrorResponse
// @Security     CustomerSessionCookie
// @Router       /portal/tickets/{id}/reply [post]
func (h *Handler) HandlePortalReplyTicket(w http.ResponseWriter, r *http.Request) {
	cid := customerID(r)
	id := r.PathValue("id")

	var req PortalReplyTicketRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonErr(w, http.StatusBadRequest, "invalid JSON")
		return
	}
	if req.Content == "" {
		h.jsonErr(w, http.StatusBadRequest, "content required")
		return
	}

	// 验证工单属于当前客户
	var ticketID uint
	if err := h.DB.Raw("SELECT id FROM tickets WHERE id = ? AND customer_id = ?", id, cid).Scan(&ticketID).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}
	if ticketID == 0 {
		h.jsonErr(w, http.StatusNotFound, "ticket not found")
		return
	}

	now := time.Now().UTC().Format(model.TimeLayout)
	var email string
	if err := h.DB.Raw("SELECT email FROM customers WHERE id = ?", cid).Scan(&email).Error; err != nil {
		log.Printf("reply ticket: lookup email for customer %d: %v", cid, err)
	}

	if err := h.DB.Exec(
		"INSERT INTO ticket_replies (ticket_id, author, is_admin, content, created_at) VALUES (?,?,0,?,?)",
		id, email, req.Content, now,
	).Error; err != nil {
		h.jsonErr(w, http.StatusInternalServerError, "db: "+err.Error())
		return
	}

	// 更新工单状态为 open（客户回复后重新打开）
	if err := h.DB.Exec("UPDATE tickets SET status='open', updated_at=? WHERE id=?", now, id).Error; err != nil {
		log.Printf("reply ticket: update ticket %s status: %v", id, err)
	}

	h.jsonOK(w, map[string]string{"status": "ok"})
}
