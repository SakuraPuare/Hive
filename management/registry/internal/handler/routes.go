package handler

import (
	"net/http"
	"time"

	"github.com/prometheus/client_golang/prometheus/promhttp"

	"hive/registry/internal/middleware"
)

// RegisterRoutes creates and returns a ServeMux with all routes registered.
func (h *Handler) RegisterRoutes() *http.ServeMux {
	mux := http.NewServeMux()
	perm := h.Auth.RequirePerm

	// ── 限流器 ──────────────────────────────────────────────────────────
	loginRL := middleware.NewRateLimiter(5, 1*time.Minute)
	registerRL := middleware.NewRateLimiter(5, 1*time.Minute)
	forgotPwRL := middleware.NewRateLimiter(3, 1*time.Minute)
	// First enrollment and safe retries share the same IP rate limit.
	enrollRL := middleware.NewRateLimiter(20, 1*time.Minute)
	// Per-account login limits (IP-independent): stop distributed-IP password
	// spraying against one username/email without locking out a real user.
	loginAccountRL := middleware.NewRateLimiter(20, 15*time.Minute)
	portalAccountRL := middleware.NewRateLimiter(20, 15*time.Minute)
	h.loginRL = loginRL
	h.registerRL = registerRL
	h.forgotPwRL = forgotPwRL
	h.enrollRL = enrollRL
	h.loginAccountRL = loginAccountRL
	h.portalAccountRL = portalAccountRL

	// ── 节点注册（设备端调用，Bearer token 认证）──────────────────────────
	mux.HandleFunc("POST /nodes/register", h.HandleRegister)
	// 首启自助上线：设备先持久化随机 token，携带 MAC + token 安全重试入网。
	mux.HandleFunc("POST /nodes/enroll", enrollRL.Wrap(h.HandleNodeEnroll))
	mux.HandleFunc("POST /admin/nodes/{mac}/credential", perm("node:write")(h.HandleIssueDeviceCredential))
	// EasyTier IP 早期分配（provision 首步调用，仅需 MAC，幂等）
	mux.HandleFunc("POST /nodes/allocate-easytier", h.HandleAllocateEasytier)
	mux.HandleFunc("POST /nodes/heartbeat", h.HandleHeartbeat)
	// 旧设备计费接口：GET 保留 426 提示升级；POST 恢复设备凭据计费，
	// 让普通节点（没有 server-token）也能开机即跑 Xray。
	mux.HandleFunc("GET /nodes/{mac}/xray-users", h.HandleLegacyNodeXrayUsers)
	mux.HandleFunc("POST /nodes/{mac}/xray-users", h.HandleLegacyNodeAccounting)
	mux.HandleFunc("GET /nodes/{mac}/accounting/state", h.HandleDeviceAccountingState)
	mux.HandleFunc("POST /servers/{mac}/accounting", h.HandleNodeAccounting)
	mux.HandleFunc("GET /servers/{mac}/accounting/state", h.HandleNodeAccountingState)
	mux.HandleFunc("POST /admin/nodes/{mac}/server-credential", perm("node:write")(h.HandleIssueServerCredential))
	mux.HandleFunc("DELETE /admin/nodes/{mac}/server-credential", perm("node:write")(h.HandleRevokeServerCredential))
	// 节点拉取本机网关角色的 Mihomo 配置（设备端调用，Bearer token 认证）
	mux.HandleFunc("GET /nodes/{mac}/clash-config", h.HandleNodeClashConfig)
	// 远程命令队列（设备端：拉取待执行 + 回传结果，Bearer token 认证）
	mux.HandleFunc("GET /nodes/{mac}/commands", h.HandleNodePullCommands)
	mux.HandleFunc("POST /nodes/{mac}/commands/{id}/ack", h.HandleNodeAckCommand)
	// OTA 轮询（设备端：查询待安装版本 + 回传结果，Bearer token 认证）
	mux.HandleFunc("GET /nodes/{mac}/ota-version", h.HandleNodeOtaVersion)
	mux.HandleFunc("POST /nodes/{mac}/ota-ack", h.HandleNodeOtaAck)
	mux.HandleFunc("GET /nodes/{mac}/ota-bundle/{sha}", h.HandleNodeOTABundle)

	// ── 节点查询 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /nodes", perm("node:read")(h.HandleListNodes))
	mux.HandleFunc("GET /nodes/{mac}", perm("node:read")(h.HandleGetNode))

	// ── 节点管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("PATCH /nodes/{mac}", perm("node:write")(h.HandleUpdateNode))
	mux.HandleFunc("DELETE /nodes/{mac}", perm("node:delete")(h.HandleDeleteNode))
	// 设备归属（管理员分配/解除）
	mux.HandleFunc("POST /admin/nodes/{mac}/assign", perm("node:write")(h.HandleAdminAssignDevice))
	mux.HandleFunc("POST /admin/nodes/{mac}/unassign", perm("node:write")(h.HandleAdminUnassignDevice))
	// ── 管理员订阅（分组）与管理员设备绑定 ─────────────────────────────────
	mux.HandleFunc("PUT /admin/my-devices/{mac}/admin-subscription", perm("node:write")(h.HandleBindMyDeviceAdminSubscription))
	mux.HandleFunc("DELETE /admin/my-devices/{mac}/admin-subscription", perm("node:write")(h.HandleUnbindMyDeviceAdminSubscription))
	// 认领码明文只给有写权限的管理员（node:read 只读账号看不到）。
	mux.HandleFunc("GET /admin/nodes/{mac}/claim-code", perm("node:write")(h.HandleAdminGetClaimCode))
	// 设备远程命令（管理员下发/查历史）
	mux.HandleFunc("POST /admin/nodes/{mac}/commands", perm("node:write")(h.HandleAdminEnqueueCommand))
	mux.HandleFunc("GET /admin/nodes/{mac}/commands", perm("node:read")(h.HandleAdminListCommands))
	mux.HandleFunc("GET /admin/nodes/{mac}/services", perm("node:read")(h.HandleAdminDeviceServices))
	// SSH 命令生成所需的全局配置（FRP 服务器地址；不含 token）
	mux.HandleFunc("GET /admin/ssh-config", perm("node:read")(h.HandleAdminSSHConfig))

	// ── OTA 管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/ota/storage", perm("ota:read")(h.HandleAdminOTAStorage))
	mux.HandleFunc("POST /admin/ota/storage/cleanup", perm("ota:write")(h.HandleAdminCleanupOTA))
	mux.HandleFunc("POST /admin/ota/bundles", perm("ota:write")(h.HandleAdminUploadOTA))
	mux.HandleFunc("POST /admin/ota/uploads", perm("ota:write")(h.HandleCreateOTAUpload))
	mux.HandleFunc("PUT /admin/ota/uploads/{id}/{part}", perm("ota:write")(h.HandleOTAUploadPart))
	mux.HandleFunc("POST /admin/ota/uploads/{id}/complete", perm("ota:write")(h.HandleCompleteOTAUpload))
	mux.HandleFunc("GET /admin/ota/rollouts", perm("ota:read")(h.HandleAdminListRollouts))
	mux.HandleFunc("POST /admin/ota/rollouts", perm("ota:write")(h.HandleAdminCreateRollout))
	mux.HandleFunc("GET /admin/ota/rollouts/{id}", perm("ota:read")(h.HandleAdminGetRollout))
	mux.HandleFunc("POST /admin/ota/rollouts/{id}/assign", perm("ota:write")(h.HandleAdminAssignOta))

	// ── 管理端登录（Cookie 会话）────────────────────────────────────────────
	mux.HandleFunc("POST /admin/login", middleware.MaxBodyBytes(64<<10)(loginRL.Wrap(h.requireJSON(h.HandleAdminLogin))))
	mux.HandleFunc("POST /admin/logout", h.HandleAdminLogout)

	// ── 当前用户信息（任意已登录用户）──────────────────────────────────────
	mux.HandleFunc("GET /admin/me", h.HandleAdminMe)
	mux.HandleFunc("PUT /admin/me/customer", perm("node:write")(h.HandleAdminLinkMyCustomer))

	// ── 用户管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/users", perm("user:read")(h.HandleListUsers))
	mux.HandleFunc("POST /admin/users", perm("user:write")(h.HandleCreateUser))
	mux.HandleFunc("DELETE /admin/users/{id}", perm("user:delete")(h.HandleDeleteUser))

	// ── 密码修改（user:write 或本人，handler 内部鉴权）──────────────────────
	mux.HandleFunc("POST /admin/users/{id}/password", h.HandleChangePasswordRoute)

	// ── 用户角色管理 ──────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/users/{id}/roles", perm("user:read")(h.HandleGetUserRoles))
	mux.HandleFunc("PUT /admin/users/{id}/roles", perm("user:write")(h.HandleSetUserRoles))

	// ── 角色管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/roles", perm("role:read")(h.HandleListRoles))
	mux.HandleFunc("PUT /admin/roles/{id}/permissions", perm("role:write")(h.HandleUpdateRolePermissions))

	// ── 权限列表（任意已登录用户）──────────────────────────────────────────
	mux.HandleFunc("GET /admin/permissions", h.HandleListPermissionsRoute)

	// ── 审计日志 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/audit-logs", perm("audit:read")(h.HandleListAuditLogs))

	// ── 订阅（管理员 session 认证）──────────────────────────────────────
	mux.HandleFunc("GET /subscription", perm("subscription:read")(h.HandleSubscriptionVless))
	mux.HandleFunc("GET /subscription/clash", perm("subscription:read")(h.HandleSubscriptionClash))

	// ── 公开订阅分组（无需认证）────────────────────────────────────────────
	mux.HandleFunc("GET /s/{token}", h.HandlePublicGroupSubscription)
	mux.HandleFunc("GET /d/{token}", h.HandleOwnerSubscriptionClash)
	mux.HandleFunc("GET /d/{token}/vless", h.HandleOwnerSubscriptionVless)

	// ── 订阅分组管理 ──────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/subscription-groups", perm("subscription:read")(h.HandleListGroups))
	mux.HandleFunc("POST /admin/subscription-groups", perm("subscription:write")(h.HandleCreateGroup))
	mux.HandleFunc("PATCH /admin/subscription-groups/{id}", perm("subscription:write")(h.HandleUpdateGroup))
	mux.HandleFunc("DELETE /admin/subscription-groups/{id}", perm("subscription:write")(h.HandleDeleteGroup))
	mux.HandleFunc("GET /admin/subscription-groups/{id}/nodes", perm("subscription:read")(h.HandleGetGroupNodes))
	mux.HandleFunc("PUT /admin/subscription-groups/{id}/nodes", perm("subscription:write")(h.HandleSetGroupNodes))
	mux.HandleFunc("POST /admin/subscription-groups/{id}/reset-token", perm("subscription:write")(h.HandleResetGroupToken))
	// ── 管理员专用中转节点（不进入客户/线路/分组订阅）──────────────────────
	mux.HandleFunc("GET /admin/relay-nodes", perm("subscription:read")(h.HandleListRelayNodes))
	mux.HandleFunc("POST /admin/relay-nodes", perm("subscription:write")(h.HandleCreateRelayNode))
	mux.HandleFunc("PATCH /admin/relay-nodes/{id}", perm("subscription:write")(h.HandleUpdateRelayNode))
	mux.HandleFunc("DELETE /admin/relay-nodes/{id}", perm("subscription:write")(h.HandleDeleteRelayNode))
	mux.HandleFunc("GET /admin/relay-subscription", perm("subscription:read")(h.HandleGetRelaySubscriptionToken))
	mux.HandleFunc("POST /admin/relay-subscription/reset-token", perm("subscription:write")(h.HandleResetRelaySubscriptionToken))
	mux.HandleFunc("GET /r/{token}", h.HandlePublicRelaySubscription)

	// ── 线路管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/lines", perm("line:read")(h.HandleListLines))
	mux.HandleFunc("POST /admin/lines", perm("line:write")(h.HandleCreateLine))
	mux.HandleFunc("PATCH /admin/lines/{id}", perm("line:write")(h.HandleUpdateLine))
	mux.HandleFunc("DELETE /admin/lines/{id}", perm("line:write")(h.HandleDeleteLine))
	mux.HandleFunc("GET /admin/lines/{id}/nodes", perm("line:read")(h.HandleGetLineNodes))
	mux.HandleFunc("PUT /admin/lines/{id}/nodes", perm("line:write")(h.HandleSetLineNodes))
	mux.HandleFunc("POST /admin/lines/{id}/reset-token", perm("line:write")(h.HandleResetLineToken))

	// ── 公开线路订阅（无需认证）────────────────────────────────────────────
	mux.HandleFunc("GET /l/{token}", h.HandlePublicLineClash)
	mux.HandleFunc("GET /l/{token}/vless", h.HandlePublicLineVless)

	// ── 套餐管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/plans", perm("plan:read")(h.HandleListPlans))
	mux.HandleFunc("POST /admin/plans", perm("plan:write")(h.HandleCreatePlan))
	mux.HandleFunc("PATCH /admin/plans/{id}", perm("plan:write")(h.HandleUpdatePlan))
	mux.HandleFunc("DELETE /admin/plans/{id}", perm("plan:write")(h.HandleDeletePlan))
	mux.HandleFunc("GET /admin/plans/{id}/lines", perm("plan:read")(h.HandleGetPlanLines))
	mux.HandleFunc("PUT /admin/plans/{id}/lines", perm("plan:write")(h.HandleSetPlanLines))

	// ── 客户订阅（公开，token 认证）─────────────────────────────────────
	// 出海（默认，/c/{token}）与回国（/c/{token}/domestic）是两份独立配置：
	// 节点方向不同、CN 分流规则相反，不能合并。
	mux.HandleFunc("GET /c/{token}", h.HandleCustomerSubscriptionClash)
	mux.HandleFunc("GET /c/{token}/vless", h.HandleCustomerSubscriptionVless)
	mux.HandleFunc("GET /c/{token}/domestic", h.HandleCustomerSubscriptionDomesticClash)
	mux.HandleFunc("GET /c/{token}/domestic/vless", h.HandleCustomerSubscriptionDomesticVless)

	// ── 订单管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/orders", perm("order:read")(h.HandleListOrders))
	mux.HandleFunc("GET /admin/orders/{id}", perm("order:read")(h.HandleGetOrder))
	mux.HandleFunc("PATCH /admin/orders/{id}/status", perm("order:write")(h.HandleUpdateOrderStatus))
	mux.HandleFunc("GET /admin/promo-codes", perm("order:read")(h.HandleListPromoCodes))
	mux.HandleFunc("POST /admin/promo-codes", perm("order:write")(h.HandleCreatePromoCode))
	mux.HandleFunc("PATCH /admin/promo-codes/{id}", perm("order:write")(h.HandleUpdatePromoCode))
	mux.HandleFunc("DELETE /admin/promo-codes/{id}", perm("order:write")(h.HandleDeletePromoCode))

	// ── 客户管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/customers", perm("customer:read")(h.HandleListCustomers))
	mux.HandleFunc("POST /admin/customers", perm("customer:write")(h.HandleCreateCustomer))
	mux.HandleFunc("GET /admin/customers/{id}", perm("customer:read")(h.HandleGetCustomer))
	mux.HandleFunc("PATCH /admin/customers/{id}", perm("customer:write")(h.HandleUpdateCustomer))
	mux.HandleFunc("DELETE /admin/customers/{id}", perm("customer:delete")(h.HandleDeleteCustomer))
	mux.HandleFunc("POST /admin/customers/{id}/password", perm("customer:write")(h.HandleResetCustomerPassword))
	mux.HandleFunc("POST /admin/customers/{id}/subscriptions", perm("customer:write")(h.HandleCreateSubscription))
	mux.HandleFunc("GET /admin/customers/{id}/subscriptions", perm("customer:read")(h.HandleListSubscriptions))
	mux.HandleFunc("GET /admin/customers/{id}/traffic", perm("customer:read")(h.HandleGetCustomerTraffic))
	mux.HandleFunc("GET /admin/subscriptions", perm("customer:read")(h.HandleListAllSubscriptions))
	mux.HandleFunc("PATCH /admin/subscriptions/{id}", perm("customer:write")(h.HandleUpdateSubscription))
	mux.HandleFunc("DELETE /admin/subscriptions/{id}", perm("customer:delete")(h.HandleDeleteSubscription))
	mux.HandleFunc("POST /admin/subscriptions/{id}/reset-token", perm("customer:write")(h.HandleResetSubscriptionToken))

	// ── 流量管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/traffic/summary", perm("customer:read")(h.HandleTrafficSummary))
	mux.HandleFunc("POST /admin/subscriptions/{id}/reset-traffic", perm("customer:write")(h.HandleResetSubscriptionTraffic))

	// ── 订阅生命周期管理 ────────────────────────────────────────────────────
	mux.HandleFunc("POST /admin/subscriptions/{id}/activate", perm("subscription:write")(h.HandleActivateSubscription))
	mux.HandleFunc("POST /admin/subscriptions/{id}/suspend", perm("subscription:write")(h.HandleSuspendSubscription))
	mux.HandleFunc("POST /admin/subscriptions/{id}/expire", perm("subscription:write")(h.HandleExpireSubscription))
	mux.HandleFunc("POST /admin/customers/{id}/ban", perm("customer:write")(h.HandleBanCustomer))
	mux.HandleFunc("POST /admin/customers/{id}/unban", perm("customer:write")(h.HandleUnbanCustomer))

	// ── 工单系统 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/tickets", perm("ticket:read")(h.HandleListTickets))
	mux.HandleFunc("GET /admin/tickets/{id}", perm("ticket:read")(h.HandleGetTicket))
	mux.HandleFunc("POST /admin/tickets/{id}/replies", perm("ticket:write")(h.HandleAddTicketReply))
	mux.HandleFunc("POST /admin/tickets/{id}/close", perm("ticket:write")(h.HandleCloseTicket))
	mux.HandleFunc("DELETE /admin/tickets/{id}", perm("ticket:write")(h.HandleDeleteTicket))

	// ── 公告管理 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/announcements", perm("announcement:write")(h.HandleListAnnouncements))
	mux.HandleFunc("POST /admin/announcements", perm("announcement:write")(h.HandleCreateAnnouncement))
	mux.HandleFunc("PATCH /admin/announcements/{id}", perm("announcement:write")(h.HandleUpdateAnnouncement))
	mux.HandleFunc("DELETE /admin/announcements/{id}", perm("announcement:write")(h.HandleDeleteAnnouncement))

	// ── 风控事件 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/risk-events", perm("customer:read")(h.HandleListRiskEvents))

	// ── 客户门户（公开）──────────────────────────────────────────────────────
	mux.HandleFunc("GET /status", h.HandlePublicStatus)
	// Browser-facing credential POSTs require Content-Type: application/json so
	// a cross-site simple request (text/plain form/fetch) cannot drive them.
	maxAuthBody := middleware.MaxBodyBytes(64 << 10)
	mux.HandleFunc("POST /portal/register", maxAuthBody(registerRL.Wrap(h.requireJSON(h.HandlePortalRegister))))
	mux.HandleFunc("POST /portal/login", maxAuthBody(loginRL.Wrap(h.requireJSON(h.HandlePortalLogin))))
	mux.HandleFunc("POST /portal/logout", h.HandlePortalLogout)
	mux.HandleFunc("GET /portal/plans", h.HandlePortalPlans)
	mux.HandleFunc("GET /portal/announcements", h.HandlePortalAnnouncements)
	mux.HandleFunc("POST /portal/forgot-password", maxAuthBody(forgotPwRL.Wrap(h.requireJSON(h.HandleForgotPassword))))
	mux.HandleFunc("POST /portal/reset-password", maxAuthBody(loginRL.Wrap(h.requireJSON(h.HandleResetPassword))))

	// ── 客户门户（需登录）────────────────────────────────────────────────────
	cust := h.requireCustomer
	// Portal device routes are also used by the admin "我的设备" page through a
	// linked admin session (users.customer_id). Other portal routes stay
	// customer-only.
	linkedCust := h.requireCustomerOrLinkedAdmin
	mux.HandleFunc("GET /portal/me", linkedCust(h.HandlePortalMe))
	mux.HandleFunc("PATCH /portal/me", cust(h.HandlePortalUpdateMe))
	mux.HandleFunc("GET /portal/subscriptions", cust(h.HandlePortalSubscriptions))
	mux.HandleFunc("POST /portal/orders", cust(h.HandlePortalCreateOrder))
	mux.HandleFunc("GET /portal/orders", cust(h.HandlePortalOrders))
	mux.HandleFunc("POST /portal/tickets", cust(h.HandlePortalCreateTicket))
	mux.HandleFunc("GET /portal/tickets", cust(h.HandlePortalTickets))
	mux.HandleFunc("GET /portal/tickets/{id}", cust(h.HandlePortalGetTicket))
	mux.HandleFunc("POST /portal/tickets/{id}/reply", cust(h.HandlePortalReplyTicket))

	// ── 客户门户 — 我的设备 ──────────────────────────────────────────────────
	mux.HandleFunc("GET /portal/devices", linkedCust(h.HandlePortalListDevices))
	mux.HandleFunc("GET /portal/devices/{mac}", linkedCust(h.HandlePortalGetDevice))
	mux.HandleFunc("GET /portal/devices/{mac}/subscription-access", linkedCust(h.HandlePortalDeviceSubscriptionAccess))
	mux.HandleFunc("POST /portal/devices/claim", linkedCust(h.HandlePortalClaimDevice))
	mux.HandleFunc("POST /portal/devices/{mac}/unbind", linkedCust(h.HandlePortalUnbindDevice))
	mux.HandleFunc("PUT /portal/devices/{mac}/exit", linkedCust(h.HandlePortalSetDeviceExit))
	mux.HandleFunc("PUT /portal/devices/{mac}/gateway", linkedCust(h.HandlePortalSetDeviceGateway))
	mux.HandleFunc("PUT /portal/devices/{mac}/subscription", linkedCust(h.HandlePortalBindDeviceSubscription))
	mux.HandleFunc("DELETE /portal/devices/{mac}/subscription", linkedCust(h.HandlePortalUnbindDeviceSubscription))
	mux.HandleFunc("GET /portal/devices/{mac}/commands", linkedCust(h.HandlePortalListCommands))
	mux.HandleFunc("GET /portal/devices/{mac}/services", linkedCust(h.HandlePortalDeviceServices))
	mux.HandleFunc("GET /portal/devices/{mac}/addresses", linkedCust(h.HandlePortalDeviceAddresses))
	mux.HandleFunc("POST /portal/devices/{mac}/commands", linkedCust(h.HandlePortalEnqueueCommand))
	mux.HandleFunc("GET /portal/devices/{mac}/dashboard", linkedCust(h.HandlePortalDeviceDashboard))
	mux.HandleFunc("GET /portal/devices/{mac}/mihomo/{path}", linkedCust(h.HandlePortalDeviceMihomo))

	// ── 客户门户 — 邀请返利 ──────────────────────────────────────────────────
	mux.HandleFunc("GET /portal/referral", cust(h.HandlePortalReferral))
	mux.HandleFunc("GET /portal/referral/records", cust(h.HandlePortalReferralRecords))

	// ── 管理端 — 邀请返利 ──────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/referrals", perm("customer:read")(h.HandleListReferrals))
	mux.HandleFunc("PATCH /admin/referrals/{id}", perm("customer:write")(h.HandleUpdateReferral))

	// ── 运维接口 ──────────────────────────────────────────────────────────
	mux.HandleFunc("GET /admin/node-status", perm("node:read")(h.HandleNodeStatus))
	mux.HandleFunc("GET /prometheus-targets", perm("prometheus:read")(h.HandlePrometheusTargets))
	mux.HandleFunc("GET /labels", perm("label:read")(h.HandleLabels))
	mux.HandleFunc("GET /health", h.HandleHealth)
	mux.Handle("GET /metrics", perm("prometheus:read")(promhttp.Handler().ServeHTTP))

	// ── 控制台 Dashboard ─────────────────────────────────────────────────
	mux.HandleFunc("GET /{$}", perm("node:read")(h.HandleRoot))

	// Catch-all: unknown paths and registered paths called with the wrong
	// method both fall through to the JSON 404 handler (see HandleNotFound).
	mux.HandleFunc("/", h.HandleNotFound)

	return mux
}
