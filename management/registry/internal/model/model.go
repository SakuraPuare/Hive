package model

// TimeLayout 是项目统一使用的时间格式字符串。
const TimeLayout = "2006-01-02 15:04:05"

// ── Node ─────────────────────────────────────────────────────────────────────

// Node 是所有接口通用的节点数据结构。
type Node struct {
	MAC          string `json:"mac" gorm:"primaryKey;column:mac"`
	MAC6         string `json:"mac6"`
	Hostname     string `json:"hostname"`
	CFURL        string `json:"cf_url"`
	TunnelID     string `json:"tunnel_id"`
	TailscaleIP  string `json:"tailscale_ip"`
	EasytierIP   string `json:"easytier_ip"`
	FRPPort      int    `json:"frp_port"`
	XrayUUID     string `json:"xray_uuid"`
	MeshTunnelID string `json:"mesh_tunnel_id"`
	MeshIP       string `json:"mesh_ip"`
	Location     string `json:"location"`
	Note         string `json:"note"`
	RegisteredAt string `json:"registered_at"`
	LastSeen     string `json:"last_seen"`
	Enabled      bool   `json:"enabled"`
	Status       string `json:"status"`
	Weight       int    `json:"weight"`
	Region       string `json:"region"`
	ProbeStatus  string `json:"probe_status"`

	ServerEnabled bool `json:"server_enabled"` // Only explicitly provisioned operator-controlled exit servers may meter traffic.

	// ── 出口开关（默认开启）──────────────────────────────────────────────
	// ExitEnabled 是管理员开关；OwnerExitEnabled 是设备所有者在客户门户的开关。
	// 实际是否作为 Xray 出口 = ExitEnabled && OwnerExitEnabled && Enabled && Status==active。
	ExitEnabled      bool `json:"exit_enabled"`
	OwnerExitEnabled bool `json:"owner_exit_enabled"`

	// ExitDirection 决定节点服务哪一类订阅，不参与"是否出口"的判定：
	//   overseas（默认）节点在墙外，进"出海"订阅（国内用户翻墙）；
	//   domestic 节点在墙内，进"回国"订阅（海外用户访问国内服务）。
	// 两类订阅使用不同的分流规则，因此不能混在同一份客户端配置里。
	ExitDirection string `json:"exit_direction"`

	// Country 是节点出口所在国家（ISO-3166 alpha-2），由心跳上报；用于
	// gateway_direction=auto 时判定"在大陆就出海、不在大陆就回国"。
	Country string `json:"country"`

	// CountryOverride 非空时覆盖心跳上报的 Country（人工指定位置），
	// gateway_direction=auto 用它判定分流方向。空串表示跟随上报。
	CountryOverride string `json:"country_override"`

	// SubscriptionSync 表示该节点的 Xray 会不会接受"订阅用户"的 UUID。
	// 新镜像由 hive-xray-sync 从 /nodes/{mac}/xray-users 拉取并写入 clients；
	// 旧镜像只有一个静态 client（节点自身 UUID），网关必须改用节点自身 UUID。
	// 节点首次 POST 计费快照时自动置 1，因此旧节点升级后无需人工干预。
	SubscriptionSync bool `json:"subscription_sync"`

	// ── 透明代理网关角色（gateway）──────────────────────────────────────
	// 节点作为"梯子入口"：LAN/WiFi 设备连上后流量经本机 Mihomo 透明代理。
	GatewayEnabled       bool   `json:"gateway_enabled"`        // 是否启用网关角色（默认 true）
	GatewayDirection     string `json:"gateway_direction"`      // 分流方向：domestic（境内,墙外走代理）/ overseas（境外,墙内走代理）/ global（全走代理）/ direct（全直连）
	GatewayUpstreamMode  string `json:"gateway_upstream_mode"`  // 上游选择：auto（url-test 自动选最快）/ manual（手选）
	GatewayUpstreamNodes string `json:"gateway_upstream_nodes"` // manual 模式下选定的上游节点 MAC，逗号分隔

	// 网关设备计费绑定：非空时，本网关走上游 Hive 节点的流量按此客户订阅的
	// UUID 下发（email sub-<id>），由可信出口计入该订阅；未绑定或失效时拒绝转发。
	BoundSubscriptionID *uint `json:"bound_subscription_id"`

	// BoundAdminGroupID 非空时网关绑定的是管理员订阅（subscription_groups.id），
	// 不计费、不过期，与 BoundSubscriptionID 互斥；上游池限定为该分组节点。
	BoundAdminGroupID *uint `json:"bound_admin_group_id"`

	// 设备归属：owner_customer_id 非空即"这台设备属于某客户"，客户可在门户查看/管理。
	// 认领校验只认 claim_code_hash；claim_code 是管理员面板展示用的明文，
	// 不出现在节点 JSON 中（见 /admin/nodes/{mac}/claim-code）。
	OwnerCustomerID *uint   `json:"owner_customer_id"`
	ClaimedAt       *string `json:"claimed_at"`
	ClaimCodeHash   string  `json:"-"`
	ClaimCode       string  `json:"-"`

	// Private heartbeat snapshot; only the owned-device address endpoint exposes it.
	AddressSnapshot    *string `json:"-"`
	AddressesSampledAt *string `json:"-"`
}

// DeviceCommand 是设备远程命令队列的一行（node_commands 表）。
type DeviceCommand struct {
	ID        uint64  `json:"id"`
	NodeMAC   string  `json:"node_mac"`
	Action    string  `json:"action"`
	Params    string  `json:"params"`
	Status    string  `json:"status"`
	Result    string  `json:"result"`
	CreatedBy string  `json:"created_by"`
	CreatedAt string  `json:"created_at"`
	SentAt    *string `json:"sent_at"`
	AckedAt   *string `json:"acked_at"`
}

// NodeCols SELECT 列顺序，用于 LEFT JOIN 查询
const NodeCols = "n.mac, n.mac6, n.hostname, n.cf_url, n.tunnel_id, n.tailscale_ip, n.easytier_ip, n.frp_port, n.xray_uuid, n.mesh_tunnel_id, n.mesh_ip, n.location, n.note, n.registered_at, n.last_seen, n.server_enabled, n.exit_enabled, n.owner_exit_enabled, n.exit_direction, n.subscription_sync, n.country, n.country_override, n.enabled, n.status, n.weight, n.region, n.gateway_enabled, n.gateway_direction, n.gateway_upstream_mode, n.gateway_upstream_nodes, n.bound_subscription_id, n.bound_admin_group_id, n.owner_customer_id, n.claimed_at, COALESCE(nsc.status, 'unknown') AS probe_status"

// NodeColsPlain 用于不需要 JOIN 的场景
const NodeColsPlain = "mac, mac6, hostname, cf_url, tunnel_id, tailscale_ip, easytier_ip, frp_port, xray_uuid, mesh_tunnel_id, mesh_ip, location, note, registered_at, last_seen, server_enabled, exit_enabled, owner_exit_enabled, exit_direction, subscription_sync, country, country_override, enabled, status, weight, region, gateway_enabled, gateway_direction, gateway_upstream_mode, gateway_upstream_nodes, bound_subscription_id, bound_admin_group_id, owner_customer_id, claimed_at"

// RelayNode is an admin-only VLESS-over-WS relay endpoint (中转节点).
// It lives outside nodes so it never enters customer, line or group exports.
type RelayNode struct {
	ID        uint   `json:"id" gorm:"primaryKey"`
	Name      string `json:"name"`
	UUID      string `json:"uuid"`
	Server    string `json:"server"`
	Port      int    `json:"port"`
	SNI       string `json:"sni"`
	Host      string `json:"host"`
	Path      string `json:"path"`
	Enabled   bool   `json:"enabled"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
	VLESSLink string `json:"vless_link,omitempty" gorm:"-"`
}

// ── User & Auth ──────────────────────────────────────────────────────────────

type User struct {
	ID        uint   `json:"id"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

type AuditLog struct {
	ID        uint64 `json:"id"`
	Username  string `json:"username"`
	Action    string `json:"action"`
	Detail    string `json:"detail"`
	IP        string `json:"ip"`
	CreatedAt string `json:"created_at"`
}

// ── Subscription Group ───────────────────────────────────────────────────────

type SubscriptionGroup struct {
	ID        uint   `json:"id"`
	Name      string `json:"name"`
	Token     string `json:"token"`
	NodeCount int    `json:"node_count"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

// ── Plan & Line ──────────────────────────────────────────────────────────────

type Plan struct {
	ID           uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Name         string `json:"name"`
	TrafficLimit int64  `json:"traffic_limit"`
	SpeedLimit   int    `json:"speed_limit"`
	DeviceLimit  int    `json:"device_limit"`
	DurationDays int    `json:"duration_days"`
	Price        int    `json:"price"`
	Enabled      bool   `json:"enabled"`
	SortOrder    int    `json:"sort_order"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type PlanLine struct {
	PlanID uint `json:"plan_id" gorm:"primaryKey"`
	LineID uint `json:"line_id" gorm:"primaryKey"`
}

type Line struct {
	ID           uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Name         string `json:"name"`
	Region       string `json:"region"`
	Token        string `json:"token"`
	Enabled      bool   `json:"enabled"`
	DisplayOrder int    `json:"display_order"`
	Note         string `json:"note"`
	NodeCount    int    `json:"node_count" gorm:"->;-:migration"`
	CreatedAt    string `json:"created_at"`
	UpdatedAt    string `json:"updated_at"`
}

type LineNode struct {
	LineID  uint   `json:"line_id" gorm:"primaryKey"`
	NodeMAC string `json:"node_mac" gorm:"primaryKey;column:node_mac"`
}

// ── Customer ─────────────────────────────────────────────────────────────────

type Customer struct {
	Balance   int    `json:"balance"`
	ID        uint   `json:"id"`
	Email     string `json:"email"`
	Nickname  string `json:"nickname"`
	Status    string `json:"status"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

type CustomerSubscription struct {
	ID             uint    `json:"id"`
	CustomerID     uint    `json:"customer_id"`
	PlanID         uint    `json:"plan_id"`
	Token          string  `json:"token"`
	XrayUUID       string  `json:"xray_uuid"`
	TrafficUsed    int64   `json:"traffic_used"`
	TrafficLimit   int64   `json:"traffic_limit"`
	TrafficResetAt *string `json:"traffic_reset_at"`
	DeviceLimit    int     `json:"device_limit"`
	StartedAt      string  `json:"started_at"`
	ExpiresAt      string  `json:"expires_at"`
	Status         string  `json:"status"`
	CreatedAt      string  `json:"created_at"`
	UpdatedAt      string  `json:"updated_at"`
}

// ── Order & PromoCode ────────────────────────────────────────────────────────

type Order struct {
	BalanceDeducted int     `json:"balance_deducted"`
	BalanceReturned bool    `json:"balance_returned"`
	ID              uint    `json:"id"`
	OrderNo         string  `json:"order_no"`
	CustomerID      uint    `json:"customer_id"`
	PlanID          uint    `json:"plan_id"`
	Amount          int     `json:"amount"`
	OriginalAmount  int     `json:"original_amount"`
	PromoCodeID     *uint   `json:"promo_code_id"`
	Status          string  `json:"status"`
	PaidAt          *string `json:"paid_at"`
	CreatedAt       string  `json:"created_at"`
	UpdatedAt       string  `json:"updated_at"`
}

type PromoCode struct {
	ID          uint   `json:"id"`
	Code        string `json:"code"`
	DiscountPct int    `json:"discount_pct"`
	DiscountAmt int    `json:"discount_amt"`
	MaxUses     int    `json:"max_uses"`
	UsedCount   int    `json:"used_count"`
	ValidFrom   string `json:"valid_from"`
	ValidTo     string `json:"valid_to"`
	Enabled     bool   `json:"enabled"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
}

// ── Ticket ───────────────────────────────────────────────────────────────────

type Ticket struct {
	ID            uint   `json:"id"`
	CustomerID    uint   `json:"customer_id"`
	CustomerEmail string `json:"customer_email"`
	Subject       string `json:"subject"`
	Status        string `json:"status"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type TicketReply struct {
	ID        uint   `json:"id"`
	TicketID  uint   `json:"ticket_id"`
	Author    string `json:"author"`
	IsAdmin   bool   `json:"is_admin"`
	Content   string `json:"content"`
	CreatedAt string `json:"created_at"`
}

// ── Password Reset ──────────────────────────────────────────────────────────

type PasswordResetCode struct {
	ID        uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Email     string `json:"email"`
	Code      string `json:"code"`
	ExpiresAt string `json:"expires_at"`
	Used      bool   `json:"used"`
}

// ── Risk ─────────────────────────────────────────────────────────────────────

type RiskEvent struct {
	ID         uint   `json:"id"`
	CustomerID *uint  `json:"customer_id"`
	EventType  string `json:"event_type"`
	Detail     string `json:"detail"`
	IP         string `json:"ip"`
	CreatedAt  string `json:"created_at"`
}

// ── RBAC GORM Models ─────────────────────────────────────────────────────────

type NodeStatusCheck struct {
	MAC             string   `json:"mac" gorm:"primaryKey;column:mac"`
	Hostname        string   `json:"hostname" gorm:"column:hostname;->"`
	Location        string   `json:"location" gorm:"column:location;->"`
	Country         string   `json:"country" gorm:"column:country;->;-:migration"`
	CountryOverride string   `json:"country_override" gorm:"column:country_override;->;-:migration"`
	Status          string   `json:"status"`
	LatencyMs       *int     `json:"latency_ms"`
	CpuPct          *float64 `json:"cpu_pct" gorm:"column:cpu_pct"`
	MemPct          *float64 `json:"mem_pct" gorm:"column:mem_pct"`
	DiskPct         *float64 `json:"disk_pct" gorm:"column:disk_pct"`
	UptimeSec       *int64   `json:"uptime_sec"`
	CheckedAt       string   `json:"checked_at"`
}

func (NodeStatusCheck) TableName() string { return "node_status_checks" }

type SubscriptionGroupNode struct {
	GroupID uint   `gorm:"primaryKey;column:group_id"`
	NodeMAC string `gorm:"primaryKey;column:node_mac"`
}

func (SubscriptionGroupNode) TableName() string { return "subscription_group_nodes" }

type SubscriptionGroupRelay struct {
	GroupID uint `gorm:"primaryKey;column:group_id"`
	RelayID uint `gorm:"primaryKey;column:relay_id"`
}

func (SubscriptionGroupRelay) TableName() string { return "subscription_group_relays" }

type Permission struct {
	ID          uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Slug        string `json:"slug"`
	Description string `json:"description"`
}

type RoleModel struct {
	ID          uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Name        string `json:"name"`
	Description string `json:"description"`
	CreatedAt   string `json:"created_at"`
}

func (RoleModel) TableName() string { return "roles" }

type RolePermission struct {
	RoleID       uint `gorm:"primaryKey;column:role_id"`
	PermissionID uint `gorm:"primaryKey;column:permission_id"`
}

func (RolePermission) TableName() string { return "role_permissions" }

type UserRole struct {
	UserID uint `gorm:"primaryKey;column:user_id"`
	RoleID uint `gorm:"primaryKey;column:role_id"`
}

func (UserRole) TableName() string { return "user_roles" }

type UserPermission struct {
	UserID       uint `gorm:"primaryKey;column:user_id"`
	PermissionID uint `gorm:"primaryKey;column:permission_id"`
}

func (UserPermission) TableName() string { return "user_permissions" }

type SchemaVersion struct {
	Version   int    `gorm:"primaryKey;column:version"`
	AppliedAt string `gorm:"column:applied_at"`
}

func (SchemaVersion) TableName() string { return "schema_migrations" }

// ── Referral ─────────────────────────────────────────────────────────────────

type Referral struct {
	ID         uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	ReferrerID uint   `json:"referrer_id"`
	RefereeID  uint   `json:"referee_id"`
	OrderID    *uint  `json:"order_id"`
	Commission int    `json:"commission"`
	Status     string `json:"status"`
	CreatedAt  string `json:"created_at"`
}

// ── Announcement ─────────────────────────────────────────────────────────────

type Announcement struct {
	ID        uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	Level     string `json:"level"`
	Pinned    bool   `json:"pinned"`
	Published bool   `json:"published"`
	CreatedAt string `json:"created_at"`
	UpdatedAt string `json:"updated_at"`
}

func (Announcement) TableName() string { return "announcements" }

// ── OTA Rollout ─────────────────────────────────────────────────────────────

type OtaRollout struct {
	ID        uint   `json:"id" gorm:"primaryKey;autoIncrement"`
	Version   string `json:"version"`
	URL       string `json:"url"`
	SHA256    string `json:"sha256"`
	Note      string `json:"note"`
	CreatedBy string `json:"created_by"`
	CreatedAt string `json:"created_at"`
}

func (OtaRollout) TableName() string { return "ota_rollouts" }

type OtaAssignment struct {
	NodeMAC    string  `json:"node_mac" gorm:"primaryKey;column:node_mac"`
	RolloutID  uint    `json:"rollout_id"`
	Status     string  `json:"status"`
	Result     string  `json:"result"`
	AssignedAt string  `json:"assigned_at"`
	AckedAt    *string `json:"acked_at"`
}

func (OtaAssignment) TableName() string { return "ota_assignments" }

// ── Heartbeat ────────────────────────────────────────────────────────────────

type HeartbeatRequest struct {
	MAC       string  `json:"mac"`
	CPUPct    float64 `json:"cpu_pct"`
	MemPct    float64 `json:"mem_pct"`
	DiskPct   float64 `json:"disk_pct"`
	UptimeSec int64   `json:"uptime_sec"`
	// Country is the node's egress country (ISO-3166 alpha-2). Empty on legacy
	// agents; the registry keeps the last known value.
	Country string `json:"country"`
	// Services is omitted by legacy agents; nil must not invent a fresh sample.
	Services []ServiceStatus `json:"services,omitempty"`
	// Addresses is omitted by legacy agents; receipt time must remain unchanged.
	Addresses *DeviceAddressSnapshot `json:"addresses,omitempty"`
}

// ServiceStatus is one allowlisted systemd unit's observed state.
type ServiceStatus struct {
	Name        string `json:"name"`
	ActiveState string `json:"active_state"`
	SubState    string `json:"sub_state"`
	LoadState   string `json:"load_state"`
}

// DeviceServicesResponse is the latest heartbeat sample, not a live RPC.
type DeviceServicesResponse struct {
	SampledAt *string         `json:"sampled_at"`
	Services  []ServiceStatus `json:"services"`
}

// LANAddress is an observed address on a physical network interface.
type LANAddress struct {
	Interface    string `json:"interface"`
	Address      string `json:"address"`
	PrefixLength int    `json:"prefix_length"`
	Role         string `json:"role,omitempty"` // wan/lan from main-table default routes; empty on legacy/unknown samples.
}

// DeviceEgress is the observed node HTTPS request path, not guaranteed direct WAN.
type DeviceEgress struct {
	IPv4      string  `json:"ipv4"`
	IPv6      string  `json:"ipv6"`
	SampledAt *string `json:"sampled_at"`
}

type DeviceAddressSnapshot struct {
	LAN    []LANAddress `json:"lan"`
	Egress DeviceEgress `json:"egress"`
	// HotspotCapable reports a Wi-Fi adapter that supports AP mode. Legacy
	// agents omit it; portal falls back to an observed hotspot address.
	HotspotCapable bool `json:"hotspot_capable,omitempty"`
}

// DeviceAddressesResponse contains addresses only, never node credentials.
// Overlay and tunnel details (Tailscale/EasyTier/mesh/FRP) are operator-only
// and deliberately absent here.
type DeviceAddressesResponse struct {
	Hostname  string       `json:"hostname"`
	MAC       string       `json:"mac"`
	LastSeen  string       `json:"last_seen"`
	SampledAt *string      `json:"sampled_at"`
	LAN       []LANAddress `json:"lan"`
	Egress    DeviceEgress `json:"egress"`
}
