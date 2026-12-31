package store

import (
	"errors"
	"fmt"
	"log"

	"github.com/go-sql-driver/mysql"
	"gorm.io/gorm"
)

// Migration describes a single, non-reversible sequential migration step.
// Each migration is executed exactly once and recorded in the schema_migrations table.
type Migration struct {
	version int
	desc    string
	up      string // single SQL; use semicolons to separate multiple statements
}

// Migrations is the full ordered list of migrations, strictly ascending by version.
// Do not modify already-published entries.
var Migrations = []Migration{
	{
		version: 1,
		desc:    "initial schema: users, rbac, audit_logs, nodes, subscription_groups",
		up: `
CREATE TABLE IF NOT EXISTS users (
	id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	username      VARCHAR(64)  NOT NULL UNIQUE COMMENT '用户名',
	password_hash VARCHAR(255) NOT NULL COMMENT 'bcrypt hash',
	role          ENUM('superadmin','admin','viewer') NOT NULL DEFAULT 'viewer' COMMENT '角色',
	created_at    DATETIME NOT NULL,
	updated_at    DATETIME NOT NULL,
	INDEX idx_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='管理员用户表';

CREATE TABLE IF NOT EXISTS roles (
	id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	name        VARCHAR(64)  NOT NULL UNIQUE COMMENT '角色名，如 superadmin',
	description VARCHAR(256) NOT NULL DEFAULT '',
	created_at  DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色表';

CREATE TABLE IF NOT EXISTS permissions (
	id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	slug        VARCHAR(64)  NOT NULL UNIQUE COMMENT '如 node:read',
	description VARCHAR(256) NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='权限表（系统预定义）';

CREATE TABLE IF NOT EXISTS role_permissions (
	role_id       INT UNSIGNED NOT NULL,
	permission_id INT UNSIGNED NOT NULL,
	PRIMARY KEY (role_id, permission_id),
	FOREIGN KEY (role_id)       REFERENCES roles(id)       ON DELETE CASCADE,
	FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色-权限映射';

CREATE TABLE IF NOT EXISTS user_roles (
	user_id INT UNSIGNED NOT NULL,
	role_id INT UNSIGNED NOT NULL,
	PRIMARY KEY (user_id, role_id),
	FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
	FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户-角色映射（多对多）';

CREATE TABLE IF NOT EXISTS user_permissions (
	user_id       INT UNSIGNED NOT NULL,
	permission_id INT UNSIGNED NOT NULL,
	PRIMARY KEY (user_id, permission_id),
	FOREIGN KEY (user_id)       REFERENCES users(id)       ON DELETE CASCADE,
	FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户直接权限（绕过角色）';

CREATE TABLE IF NOT EXISTS audit_logs (
	id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	username   VARCHAR(64)  NOT NULL COMMENT '操作用户',
	action     VARCHAR(64)  NOT NULL COMMENT 'login_success / login_fail / logout / user_create / user_delete / password_change',
	detail     VARCHAR(256) NOT NULL DEFAULT '',
	ip         VARCHAR(45)  NOT NULL DEFAULT '',
	created_at DATETIME     NOT NULL,
	INDEX idx_audit_username   (username),
	INDEX idx_audit_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='操作审计日志';

CREATE TABLE IF NOT EXISTS nodes (
	mac           VARCHAR(12)       NOT NULL COMMENT 'MAC 地址（无冒号小写，如 aabbccddeeff）',
	mac6          VARCHAR(6)        NOT NULL COMMENT 'MAC 末6位（设备短 ID）',
	hostname      VARCHAR(64)       NOT NULL,
	cf_url        VARCHAR(256)      NOT NULL COMMENT 'CF Tunnel URL（含 https://）',
	tunnel_id     VARCHAR(64)       NOT NULL DEFAULT '' COMMENT 'Cloudflare Tunnel UUID',
	tailscale_ip  VARCHAR(40)       NOT NULL DEFAULT 'pending' COMMENT 'Tailscale IP，pending 表示尚未接入',
	easytier_ip   VARCHAR(40)       NOT NULL DEFAULT '' COMMENT 'EasyTier mesh IP（10.x.x.x）',
	frp_port      SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'FRP SSH 远程端口',
	xray_uuid     CHAR(36)          NOT NULL COMMENT 'xray VLESS UUID（确定性，基于 MAC）',
	location      VARCHAR(128)      NOT NULL DEFAULT '' COMMENT '管理员标注的地理位置（不随节点重注册覆盖）',
	note          VARCHAR(256)      NOT NULL DEFAULT '' COMMENT '管理员备注（不随节点重注册覆盖）',
	registered_at DATETIME          NOT NULL COMMENT '首次注册时间（不随节点重注册覆盖）',
	last_seen     DATETIME          NOT NULL COMMENT '最近一次注册/心跳时间',
	PRIMARY KEY  (mac),
	INDEX idx_mac6      (mac6),
	INDEX idx_last_seen (last_seen)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hive 边缘节点注册表';

CREATE TABLE IF NOT EXISTS subscription_groups (
	id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	name       VARCHAR(64) NOT NULL COMMENT '分组名称',
	token      CHAR(64)    NOT NULL UNIQUE COMMENT '公开订阅 token（32字节 hex）',
	created_at DATETIME    NOT NULL,
	updated_at DATETIME    NOT NULL,
	INDEX idx_token (token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Clash 订阅分组';

CREATE TABLE IF NOT EXISTS subscription_group_nodes (
	group_id INT UNSIGNED NOT NULL,
	node_mac VARCHAR(12)  NOT NULL,
	PRIMARY KEY (group_id, node_mac),
	FOREIGN KEY (group_id)  REFERENCES subscription_groups(id) ON DELETE CASCADE,
	FOREIGN KEY (node_mac)  REFERENCES nodes(mac)              ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='订阅分组-节点映射';
`,
	},
	{
		version: 2,
		desc:    "alter users.role from ENUM to VARCHAR(64) for multi-role support",
		up:      `ALTER TABLE users MODIFY COLUMN role VARCHAR(64) NOT NULL DEFAULT 'viewer' COMMENT '主角色（快捷字段，用于 session cookie）'`,
	},
	{
		version: 3,
		desc:    "add node asset management fields: enabled, status, weight, region, country, city, tags, offline_reason",
		up: `
ALTER TABLE nodes ADD COLUMN enabled        TINYINT(1)        NOT NULL DEFAULT 1    COMMENT '启用/禁用，禁用后订阅不输出';
ALTER TABLE nodes ADD COLUMN status         VARCHAR(32)       NOT NULL DEFAULT 'active' COMMENT '运维状态：active/maintenance/retired';
ALTER TABLE nodes ADD COLUMN weight         SMALLINT UNSIGNED  NOT NULL DEFAULT 100  COMMENT '权重，用于线路编排排序';
ALTER TABLE nodes ADD COLUMN region         VARCHAR(64)       NOT NULL DEFAULT ''   COMMENT '区域，如 Asia、Europe';
ALTER TABLE nodes ADD COLUMN country        VARCHAR(64)       NOT NULL DEFAULT ''   COMMENT '国家代码，如 JP、HK、US';
ALTER TABLE nodes ADD COLUMN city           VARCHAR(64)       NOT NULL DEFAULT ''   COMMENT '城市，如 Tokyo、HongKong';
ALTER TABLE nodes ADD COLUMN tags           VARCHAR(512)      NOT NULL DEFAULT ''   COMMENT '逗号分隔标签，如 residential,premium';
ALTER TABLE nodes ADD COLUMN offline_reason VARCHAR(256)      NOT NULL DEFAULT ''   COMMENT '下线/维护原因';
ALTER TABLE nodes ADD INDEX idx_enabled (enabled);
ALTER TABLE nodes ADD INDEX idx_status  (status);
ALTER TABLE nodes ADD INDEX idx_country (country);
`,
	},
	{
		version: 4,
		desc:    "add lines and line_nodes tables for route management",
		up: "CREATE TABLE IF NOT EXISTS `lines` (\n" +
			"\tid            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n" +
			"\tname          VARCHAR(128) NOT NULL COMMENT '线路名称',\n" +
			"\tregion        VARCHAR(64)  NOT NULL DEFAULT '' COMMENT '区域代码，如 JP/HK/SG/US',\n" +
			"\tdisplay_order INT          NOT NULL DEFAULT 0 COMMENT '展示排序，越小越靠前',\n" +
			"\tenabled       TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '是否启用',\n" +
			"\tnote          VARCHAR(256) NOT NULL DEFAULT '' COMMENT '备注/展示文案',\n" +
			"\ttoken         CHAR(64)     NOT NULL UNIQUE COMMENT '公开订阅 token（32字节 hex）',\n" +
			"\tcreated_at    DATETIME     NOT NULL,\n" +
			"\tupdated_at    DATETIME     NOT NULL,\n" +
			"\tINDEX idx_enabled_order (enabled, display_order),\n" +
			"\tINDEX idx_token (token)\n" +
			") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='线路表';\n" +
			"\n" +
			"CREATE TABLE IF NOT EXISTS line_nodes (\n" +
			"\tline_id  INT UNSIGNED NOT NULL,\n" +
			"\tnode_mac VARCHAR(12)  NOT NULL,\n" +
			"\tPRIMARY KEY (line_id, node_mac),\n" +
			"\tFOREIGN KEY (line_id)  REFERENCES `lines`(id) ON DELETE CASCADE,\n" +
			"\tFOREIGN KEY (node_mac) REFERENCES nodes(mac)  ON DELETE CASCADE\n" +
			") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='线路-节点映射';",
	},
	{
		version: 5,
		desc:    "add node_status_checks table for Prometheus-based probing",
		up: `
CREATE TABLE IF NOT EXISTS node_status_checks (
	mac         VARCHAR(12) NOT NULL PRIMARY KEY,
	status      ENUM('online','offline','unknown') NOT NULL DEFAULT 'unknown',
	latency_ms  INT          NULL COMMENT 'node-exporter 抓取延迟(ms)',
	cpu_pct     FLOAT        NULL COMMENT 'CPU 使用率 %',
	mem_pct     FLOAT        NULL COMMENT '内存使用率 %',
	disk_pct    FLOAT        NULL COMMENT '根分区使用率 %',
	uptime_sec  BIGINT       NULL COMMENT '系统运行时间(秒)',
	checked_at  DATETIME     NOT NULL COMMENT '最近一次探测时间',
	FOREIGN KEY (mac) REFERENCES nodes(mac) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='节点探测状态（由 Prometheus 数据填充）';
`,
	},
	{
		version: 6,
		desc:    "commerce: plans, customers, customer_subscriptions, traffic_logs",
		up: `
CREATE TABLE IF NOT EXISTS plans (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(128) NOT NULL COMMENT '套餐名称',
    traffic_limit BIGINT NOT NULL DEFAULT 0 COMMENT '流量上限(字节), 0=无限',
    speed_limit   INT NOT NULL DEFAULT 0 COMMENT '限速(Mbps), 0=不限',
    device_limit  INT NOT NULL DEFAULT 3 COMMENT '设备数上限',
    duration_days INT NOT NULL DEFAULT 30 COMMENT '有效天数',
    price         INT NOT NULL DEFAULT 0 COMMENT '价格(分)',
    enabled       TINYINT(1) NOT NULL DEFAULT 1,
    sort_order    INT NOT NULL DEFAULT 0,
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='套餐表';

CREATE TABLE IF NOT EXISTS customers (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email         VARCHAR(128) NOT NULL UNIQUE COMMENT '客户邮箱',
    password_hash VARCHAR(255) NOT NULL COMMENT 'bcrypt hash',
    nickname      VARCHAR(64) NOT NULL DEFAULT '',
    status        ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active',
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL,
    INDEX idx_email (email),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='客户表';

CREATE TABLE IF NOT EXISTS customer_subscriptions (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id   INT UNSIGNED NOT NULL,
    plan_id       INT UNSIGNED NOT NULL,
    token         CHAR(64) NOT NULL UNIQUE COMMENT '订阅 token',
    traffic_used  BIGINT NOT NULL DEFAULT 0 COMMENT '已用流量(字节)',
    traffic_limit BIGINT NOT NULL DEFAULT 0 COMMENT '流量上限(字节)',
    device_limit  INT NOT NULL DEFAULT 3,
    started_at    DATETIME NOT NULL,
    expires_at    DATETIME NOT NULL,
    status        ENUM('active','expired','suspended') NOT NULL DEFAULT 'active',
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    FOREIGN KEY (plan_id) REFERENCES plans(id),
    INDEX idx_customer (customer_id),
    INDEX idx_token (token),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='客户订阅表';

CREATE TABLE IF NOT EXISTS traffic_logs (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id     INT UNSIGNED NOT NULL,
    subscription_id INT UNSIGNED NOT NULL,
    bytes_up        BIGINT NOT NULL DEFAULT 0,
    bytes_down      BIGINT NOT NULL DEFAULT 0,
    logged_at       DATETIME NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    FOREIGN KEY (subscription_id) REFERENCES customer_subscriptions(id) ON DELETE CASCADE,
    INDEX idx_customer_time (customer_id, logged_at),
    INDEX idx_sub_time (subscription_id, logged_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='流量日志表';
`,
	},
	{
		version: 7,
		desc:    "commerce: orders, promo_codes, tickets, ticket_replies, risk_events",
		up: `
CREATE TABLE IF NOT EXISTS orders (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_no      VARCHAR(32) NOT NULL UNIQUE COMMENT '订单号',
    customer_id   INT UNSIGNED NOT NULL,
    plan_id       INT UNSIGNED NOT NULL,
    amount        INT NOT NULL DEFAULT 0 COMMENT '实付金额(分)',
    original_amount INT NOT NULL DEFAULT 0 COMMENT '原价(分)',
    promo_code_id INT UNSIGNED DEFAULT NULL,
    status        ENUM('pending','paid','cancelled','refunded') NOT NULL DEFAULT 'pending',
    paid_at       DATETIME DEFAULT NULL,
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id),
    FOREIGN KEY (plan_id) REFERENCES plans(id),
    INDEX idx_customer (customer_id),
    INDEX idx_order_no (order_no),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='订单表';

CREATE TABLE IF NOT EXISTS promo_codes (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code          VARCHAR(32) NOT NULL UNIQUE COMMENT '优惠码',
    discount_pct  INT NOT NULL DEFAULT 0 COMMENT '折扣百分比(0-100)',
    discount_amt  INT NOT NULL DEFAULT 0 COMMENT '固定减免金额(分)',
    max_uses      INT NOT NULL DEFAULT 0 COMMENT '最大使用次数, 0=无限',
    used_count    INT NOT NULL DEFAULT 0,
    valid_from    DATETIME NOT NULL,
    valid_to      DATETIME NOT NULL,
    enabled       TINYINT(1) NOT NULL DEFAULT 1,
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL,
    INDEX idx_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='优惠码表';

CREATE TABLE IF NOT EXISTS tickets (
    id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id   INT UNSIGNED NOT NULL,
    subject       VARCHAR(256) NOT NULL,
    status        ENUM('open','replied','closed') NOT NULL DEFAULT 'open',
    created_at    DATETIME NOT NULL,
    updated_at    DATETIME NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
    INDEX idx_customer (customer_id),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='工单表';

CREATE TABLE IF NOT EXISTS ticket_replies (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    ticket_id  INT UNSIGNED NOT NULL,
    author     VARCHAR(64) NOT NULL COMMENT '回复者(admin username 或 customer email)',
    is_admin   TINYINT(1) NOT NULL DEFAULT 0,
    content    TEXT NOT NULL,
    created_at DATETIME NOT NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    INDEX idx_ticket (ticket_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='工单回复表';

CREATE TABLE IF NOT EXISTS risk_events (
    id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    customer_id   INT UNSIGNED DEFAULT NULL,
    event_type    VARCHAR(64) NOT NULL COMMENT 'login_fail, traffic_spike, device_exceed, abuse',
    detail        VARCHAR(512) NOT NULL DEFAULT '',
    ip            VARCHAR(45) NOT NULL DEFAULT '',
    created_at    DATETIME NOT NULL,
    INDEX idx_customer (customer_id),
    INDEX idx_type (event_type),
    INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='风控事件表';
`,
	},
	{
		version: 8,
		desc:    "plan_lines: plan-to-line access mapping",
		up: `
CREATE TABLE IF NOT EXISTS plan_lines (
    plan_id INT UNSIGNED NOT NULL,
    line_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (plan_id, line_id),
    FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
    FOREIGN KEY (line_id) REFERENCES ` + "`lines`" + `(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='套餐-线路映射';
`,
	},
	{
		version: 9,
		desc:    "customer_subscriptions: add traffic_reset_at",
		up:      `ALTER TABLE customer_subscriptions ADD COLUMN traffic_reset_at DATETIME DEFAULT NULL COMMENT '流量重置时间' AFTER traffic_limit`,
	},
	{
		version: 10,
		desc:    "password_reset_codes table + expiry_notified_at column",
		up: `
CREATE TABLE IF NOT EXISTS password_reset_codes (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email      VARCHAR(255) NOT NULL,
    code       VARCHAR(6) NOT NULL,
    expires_at DATETIME NOT NULL,
    used       TINYINT(1) NOT NULL DEFAULT 0,
    INDEX idx_email (email),
    INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='密码重置验证码';

ALTER TABLE customer_subscriptions ADD COLUMN expiry_notified_at DATETIME DEFAULT NULL COMMENT '到期提醒发送时间' AFTER status;
`,
	},
	{
		version: 11,
		desc:    "referral system: add referral fields to customers, create referrals table",
		up: `
ALTER TABLE customers ADD COLUMN referral_code VARCHAR(16) DEFAULT NULL UNIQUE COMMENT '邀请码（8位大写字母+数字）' AFTER status;
ALTER TABLE customers ADD COLUMN referred_by INT UNSIGNED DEFAULT NULL COMMENT '邀请人 customer ID' AFTER referral_code;
ALTER TABLE customers ADD COLUMN balance INT NOT NULL DEFAULT 0 COMMENT '余额（分），可用于抵扣订单' AFTER referred_by;

CREATE TABLE IF NOT EXISTS referrals (
    id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    referrer_id INT UNSIGNED NOT NULL COMMENT '邀请人',
    referee_id  INT UNSIGNED NOT NULL COMMENT '被邀请人',
    order_id    INT UNSIGNED DEFAULT NULL COMMENT '触发返利的订单',
    commission  INT NOT NULL DEFAULT 0 COMMENT '返利金额（分）',
    status      ENUM('pending','paid','cancelled') NOT NULL DEFAULT 'pending',
    created_at  DATETIME NOT NULL,
    INDEX idx_referrer (referrer_id),
    INDEX idx_referee (referee_id),
    INDEX idx_order (order_id),
    INDEX idx_status (status),
    FOREIGN KEY (referrer_id) REFERENCES customers(id) ON DELETE CASCADE,
    FOREIGN KEY (referee_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='邀请返利记录';
`,
	},
	{
		version: 12,
		desc:    "announcements table",
		up: `
CREATE TABLE IF NOT EXISTS announcements (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title      VARCHAR(256) NOT NULL DEFAULT '' COMMENT '公告标题',
    content    TEXT         NOT NULL COMMENT '公告内容（Markdown）',
    level      VARCHAR(16)  NOT NULL DEFAULT 'info' COMMENT 'info / warning / critical',
    pinned     TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否置顶',
    published  TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否发布',
    created_at DATETIME     NOT NULL,
    updated_at DATETIME     NOT NULL,
    INDEX idx_ann_published (published, pinned, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='公告表';
`,
	},
	{
		version: 13,
		desc:    "add mesh_tunnel_id and mesh_ip columns to nodes",
		up: `
ALTER TABLE nodes ADD COLUMN mesh_tunnel_id VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'Cloudflare Mesh (WARP Connector) tunnel UUID';
ALTER TABLE nodes ADD COLUMN mesh_ip        VARCHAR(40) NOT NULL DEFAULT '' COMMENT 'Cloudflare Mesh virtual IP (100.96.x.x)';
`,
	},
	{
		version: 14,
		desc:    "drop unused node columns: country, city, tags, offline_reason",
		up: `
DROP INDEX idx_country ON nodes;
ALTER TABLE nodes DROP COLUMN country;
ALTER TABLE nodes DROP COLUMN city;
ALTER TABLE nodes DROP COLUMN tags;
ALTER TABLE nodes DROP COLUMN offline_reason;
`,
	},
	{
		version: 15,
		desc:    "customer_subscriptions: add xray_uuid for per-subscription xray identity & billing",
		up: `
ALTER TABLE customer_subscriptions ADD COLUMN xray_uuid CHAR(36) NOT NULL DEFAULT '' COMMENT '订阅专属 Xray UUID (VLESS client id), 用于按用户计费';
UPDATE customer_subscriptions SET xray_uuid = LOWER(CONCAT(
    LPAD(HEX(FLOOR(RAND()*4294967296)), 8, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*65536)), 4, '0'), '-4',
    LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    HEX(FLOOR(RAND()*4)+8), LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*281474976710656)), 12, '0')
)) WHERE xray_uuid = '';
CREATE INDEX idx_sub_xray_uuid ON customer_subscriptions (xray_uuid);
`,
	},
	{
		version: 16,
		desc:    "nodes: add transparent-proxy gateway role fields",
		up: `
ALTER TABLE nodes ADD COLUMN gateway_enabled        TINYINT(1)  NOT NULL DEFAULT 1        COMMENT '启用网关角色（LAN/WiFi 透明代理）';
ALTER TABLE nodes ADD COLUMN gateway_direction      VARCHAR(16) NOT NULL DEFAULT 'domestic' COMMENT '分流方向: domestic/overseas/global/direct';
ALTER TABLE nodes ADD COLUMN gateway_upstream_mode  VARCHAR(8)  NOT NULL DEFAULT 'auto'    COMMENT '上游选择: auto(url-test)/manual';
ALTER TABLE nodes ADD COLUMN gateway_upstream_nodes VARCHAR(2048) NOT NULL DEFAULT ''      COMMENT 'manual 模式选定的上游节点 MAC, 逗号分隔';
`,
	},
	{
		version: 17,
		desc:    "nodes: bind gateway device to a customer subscription for billing",
		up: `
ALTER TABLE nodes ADD COLUMN bound_subscription_id INT UNSIGNED NULL DEFAULT NULL COMMENT '网关设备绑定的客户订阅 id；非空时网关上游流量按此订阅计费';
ALTER TABLE nodes ADD CONSTRAINT fk_nodes_bound_sub FOREIGN KEY (bound_subscription_id) REFERENCES customer_subscriptions(id) ON DELETE SET NULL;
`,
	},
	{
		version: 18,
		desc:    "device ownership: nodes.owner_customer_id + claim code",
		up: `
ALTER TABLE nodes ADD COLUMN owner_customer_id INT UNSIGNED NULL DEFAULT NULL COMMENT '设备归属客户 id；NULL=未认领。一台设备至多一个客户';
ALTER TABLE nodes ADD COLUMN claimed_at        DATETIME     NULL DEFAULT NULL COMMENT '被客户认领的时间';
ALTER TABLE nodes ADD COLUMN claim_code_hash   CHAR(64)     NOT NULL DEFAULT '' COMMENT '认领码的 sha256(hex)，明文只在注册响应回传一次、永不落库';
ALTER TABLE nodes ADD CONSTRAINT fk_nodes_owner FOREIGN KEY (owner_customer_id) REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE nodes ADD INDEX idx_owner (owner_customer_id);
`,
	},
	{
		version: 19,
		desc:    "device command queue: node_commands",
		up: `
CREATE TABLE IF NOT EXISTS node_commands (
    id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    node_mac      VARCHAR(12)  NOT NULL COMMENT '目标节点 MAC',
    action        VARCHAR(32)  NOT NULL COMMENT '白名单动作: reboot/restart-xray/restart-mihomo/resync',
    params        VARCHAR(512) NOT NULL DEFAULT '' COMMENT 'JSON 参数，多数动作为空',
    status        ENUM('pending','sent','done','failed','expired') NOT NULL DEFAULT 'pending',
    result        VARCHAR(1024) NOT NULL DEFAULT '' COMMENT '节点 ACK 回传的执行结果/错误',
    created_by    VARCHAR(64)  NOT NULL DEFAULT '' COMMENT '发起者: customer:<id> 或 admin:<username>',
    created_at    DATETIME     NOT NULL,
    sent_at       DATETIME     NULL DEFAULT NULL COMMENT '节点领取时间',
    acked_at      DATETIME     NULL DEFAULT NULL COMMENT 'ACK 回传时间',
    FOREIGN KEY (node_mac) REFERENCES nodes(mac) ON DELETE CASCADE,
    INDEX idx_mac_status (node_mac, status),
    INDEX idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='设备远程命令队列（客户/管理员 enqueue，节点主动拉取执行）';
`,
	},
	{
		version: 20,
		desc:    "easytier static IP allocation pool (172.20.0.0/16, per-MAC idempotent)",
		up: `
CREATE TABLE IF NOT EXISTS easytier_allocations (
    ip_int        INT UNSIGNED PRIMARY KEY COMMENT '172.20.0.0/16 内 IP 的 32 位整数值，PRIMARY KEY 杜绝重号',
    mac           VARCHAR(12)  NOT NULL UNIQUE COMMENT '设备 MAC（12 位无冒号 hex），UNIQUE 杜绝一机多号；infra 保留位此列为占位串',
    reserved      TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '1=infra 保留段占位（172.20.0.0/24），发号器跳过',
    allocated_at  DATETIME     NOT NULL COMMENT '分配时间',
    INDEX idx_mac (mac)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='EasyTier 静态发号池：按 MAC 幂等分配 172.20.1.0+ 的固定 IP，取代 MAC 自算/DHCP';
`,
	},
	{
		version: 21,
		desc:    "application-layer OTA: rollouts + per-node assignments",
		up: `
CREATE TABLE IF NOT EXISTS ota_rollouts (
    id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    version    VARCHAR(64)   NOT NULL COMMENT 'OTA bundle 版本号，如 1.0.0',
    url        VARCHAR(1024) NOT NULL COMMENT 'bundle 下载地址',
    sha256     CHAR(64)      NOT NULL COMMENT 'bundle sha256',
    note       VARCHAR(512)  NOT NULL DEFAULT '' COMMENT '备注',
    created_by VARCHAR(64)   NOT NULL DEFAULT '' COMMENT '创建者',
    created_at DATETIME      NOT NULL,
    INDEX idx_version (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='OTA 发布记录';

CREATE TABLE IF NOT EXISTS ota_assignments (
    node_mac    VARCHAR(12)  NOT NULL COMMENT '目标节点 MAC',
    rollout_id  INT UNSIGNED NOT NULL COMMENT '关联的 rollout',
    status      ENUM('pending','done','failed') NOT NULL DEFAULT 'pending',
    result      VARCHAR(1024) NOT NULL DEFAULT '' COMMENT '节点回传结果',
    assigned_at DATETIME     NOT NULL,
    acked_at    DATETIME     NULL DEFAULT NULL,
    PRIMARY KEY (node_mac),
    FOREIGN KEY (rollout_id) REFERENCES ota_rollouts(id) ON DELETE CASCADE,
    FOREIGN KEY (node_mac) REFERENCES nodes(mac) ON DELETE CASCADE,
    INDEX idx_rollout (rollout_id),
    INDEX idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='OTA 节点分配：每个节点至多一条待安装记录（PRIMARY KEY = node_mac），完成后被下一次分配覆盖';
`,
	},
	{
		version: 22,
		desc:    "device identity, reset attempt limits and durable RBAC bootstrap",
		up: `
CREATE TABLE device_credentials (
    mac VARCHAR(32) NOT NULL PRIMARY KEY,
    token_hash CHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE password_reset_codes ADD COLUMN attempts INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE password_reset_codes ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE users ADD COLUMN rbac_initialized BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE customers MODIFY COLUMN status ENUM('active','suspended','deleted','banned') NOT NULL DEFAULT 'active';
`,
	},
	{
		version: 23,
		desc:    "transactional order balance and fulfillment records",
		up: `
ALTER TABLE orders ADD COLUMN balance_deducted INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN balance_returned BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE order_fulfillments (
    order_id INT UNSIGNED NOT NULL PRIMARY KEY,
    subscription_id INT UNSIGNED NULL,
    referral_id INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`,
	},
	{
		version: 24,
		desc:    "identify OTA assignments across retries",
		up: `
ALTER TABLE ota_assignments ADD COLUMN assignment_token VARCHAR(128) NOT NULL DEFAULT '';
UPDATE ota_assignments SET assignment_token = SHA2(UUID(), 256) WHERE assignment_token = '';
`,
	},
	{
		version: 25,
		desc:    "durable device traffic accounting",
		up: `
CREATE TABLE node_traffic_counters (
    node_mac VARCHAR(12) NOT NULL,
    epoch VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    counter_name VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    bytes BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (node_mac, epoch, counter_name),
    FOREIGN KEY (node_mac) REFERENCES nodes(mac) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`,
	},
	{
		version: 26,
		desc:    "subscription renewal grants and suspension reasons",
		up: `
ALTER TABLE order_fulfillments ADD COLUMN sequence_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE;
ALTER TABLE order_fulfillments ADD COLUMN duration_days INT NOT NULL DEFAULT 0;
ALTER TABLE order_fulfillments ADD COLUMN granted_at DATETIME NULL;
ALTER TABLE order_fulfillments ADD COLUMN previous_expires_at DATETIME NULL;
CREATE INDEX idx_subscription_fulfillments ON order_fulfillments (subscription_id, sequence_id);
ALTER TABLE customer_subscriptions ADD COLUMN suspension_reason VARCHAR(16) NOT NULL DEFAULT '';
`,
	},
	{
		version: 27,
		desc:    "OTA installation and rollback states",
		up:      `ALTER TABLE ota_assignments MODIFY COLUMN status ENUM('pending','installing','done','failed','rolled_back') NOT NULL DEFAULT 'pending';`,
	},
	{
		version: 28,
		desc:    "separate trusted exit servers from customer devices",
		up: `
ALTER TABLE nodes ADD COLUMN server_enabled BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE server_credentials (
    mac VARCHAR(12) NOT NULL PRIMARY KEY,
    token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    FOREIGN KEY (mac) REFERENCES nodes(mac) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`,
	},
	{
		version: 29,
		desc:    "bounded traffic counter history with per-server generation fences",
		up: `
CREATE TABLE node_accounting_state (
    node_mac VARCHAR(12) NOT NULL PRIMARY KEY,
    generation BIGINT NOT NULL DEFAULT 0,
    epoch VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
    FOREIGN KEY (node_mac) REFERENCES nodes(mac) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE node_traffic_counters
    ADD COLUMN generation BIGINT NOT NULL DEFAULT 0,
    DROP PRIMARY KEY,
    ADD PRIMARY KEY (node_mac, generation, epoch, counter_name);
`,
	},
	{
		version: 30,
		desc:    "session revocation epochs, email-width columns, separate expired-notice flag",
		up: `
ALTER TABLE users ADD COLUMN session_epoch BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '会话代际：改密后自增使旧 cookie 失效';
ALTER TABLE customers ADD COLUMN session_epoch BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '会话代际：改密后自增使旧 cookie 失效';
ALTER TABLE customer_subscriptions ADD COLUMN expired_notified_at DATETIME DEFAULT NULL COMMENT '过期通知发送时间' AFTER expiry_notified_at;
ALTER TABLE ticket_replies MODIFY COLUMN author VARCHAR(128) NOT NULL COMMENT '回复者(admin username 或 customer email)';
ALTER TABLE audit_logs MODIFY COLUMN username VARCHAR(128) NOT NULL COMMENT '操作用户';
`,
	},
	{
		version: 31,
		desc:    "per-node exit switches defaulting on for all devices",
		up: `
ALTER TABLE nodes ADD COLUMN exit_enabled BOOLEAN NOT NULL DEFAULT TRUE COMMENT '管理员出口开关';
ALTER TABLE nodes ADD COLUMN owner_exit_enabled BOOLEAN NOT NULL DEFAULT TRUE COMMENT '设备所有者出口开关';
`,
	},
	{
		version: 32,
		desc:    "exit-side online device IPs for subscription device limits",
		up: `
CREATE TABLE IF NOT EXISTS subscription_online_devices (
    subscription_id INT UNSIGNED NOT NULL,
    node_mac        VARCHAR(12)  NOT NULL,
    ip              VARCHAR(45)  NOT NULL,
    first_seen      DATETIME(6)  NOT NULL,
    last_seen       DATETIME(6)  NOT NULL,
    PRIMARY KEY (subscription_id, node_mac, ip),
    INDEX idx_sod_sub_last_seen (subscription_id, last_seen),
    INDEX idx_sod_last_seen (last_seen),
    FOREIGN KEY (subscription_id) REFERENCES customer_subscriptions(id) ON DELETE CASCADE,
    FOREIGN KEY (node_mac)        REFERENCES nodes(mac)                   ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='订阅在线设备 IP（出口侧设备数限制）';
`,
	},
	{
		version: 33,
		desc:    "nodes: exit_direction splits 出海 (overseas) and 回国 (domestic) subscriptions",
		up: `
ALTER TABLE nodes ADD COLUMN exit_direction VARCHAR(16) NOT NULL DEFAULT 'overseas' COMMENT '出口方向: overseas(出海/节点在墙外)/domestic(回国/节点在墙内)';
CREATE INDEX idx_nodes_exit_direction ON nodes (exit_direction);
`,
	},
	{
		version: 34,
		desc:    "nodes: subscription_sync tells whether the node accepts subscription UUIDs",
		// 旧镜像的出口节点只有一个静态 client（节点自身 uuid，hive-xray-prepare 会清空并
		// 拒绝订阅用户），网关拿订阅 uuid 连它必然 invalid request user id。默认 0 表示
		// "只认自身 uuid"；节点首次向 /nodes/{mac}/xray-users POST 计费快照时自动置 1
		// （只有新 agent 会 POST，见 HandleNodeAccounting），升级后的旧节点也会自愈。
		up: `
ALTER TABLE nodes ADD COLUMN subscription_sync TINYINT(1) NOT NULL DEFAULT 0 COMMENT '节点是否同步订阅用户：1 用订阅 uuid，0 用节点自身 xray_uuid';
UPDATE nodes SET subscription_sync = 1
 WHERE mac IN (SELECT DISTINCT node_mac FROM node_traffic_counters);
`,
	},
	{
		version: 35,
		desc:    "nodes: country reported by the heartbeat drives gateway_direction=auto",
		// 网关分流方向要能自动判定：节点在大陆 → domestic（CN 直连、其余出海）；
		// 不在大陆 → overseas（CN 走回国节点、其余直连）。国家由节点心跳上报
		// （hive-command-agent 读 cloudflare trace 的 loc），旧镜像不上报则留空，
		// auto 会退回 domestic（安全默认：不要把国内流量绕到境外）。
		up: `
ALTER TABLE nodes ADD COLUMN country VARCHAR(2) NOT NULL DEFAULT '' COMMENT '节点出口所在国家（ISO-3166 alpha-2，心跳上报）';
`,
	},
	{
		version: 36,
		desc:    "nodes: country_override lets an operator pin the location by hand",
		// 心跳上报的国家可能缺失（旧镜像、被墙解析不到），也可能判断错（例如经
		// 中转出口的机器）。country_override 非空时优先于上报值，直接决定
		// gateway_direction=auto 的分流方向；空串表示"跟随心跳上报"。
		up: `
ALTER TABLE nodes ADD COLUMN country_override VARCHAR(2) NOT NULL DEFAULT '' COMMENT '人工指定的国家（优先于心跳上报；空=自动）';
`,
	},
	{
		version: 37,
		desc:    "nodes: private owner subscription credentials independent of paid plans",
		up: `
ALTER TABLE nodes ADD COLUMN owner_access_token CHAR(64) NULL DEFAULT NULL, ADD UNIQUE KEY uk_nodes_owner_access_token (owner_access_token);
ALTER TABLE nodes ADD COLUMN owner_xray_uuid CHAR(36) NULL DEFAULT NULL;
`,
	},
	{
		version: 38,
		desc:    "nodes: latest allowlisted service state heartbeat snapshot",
		up: `
ALTER TABLE nodes ADD COLUMN service_states TEXT NULL DEFAULT NULL, ADD COLUMN services_sampled_at VARCHAR(32) NULL DEFAULT NULL;
`,
	},
	{
		version: 39,
		desc:    "nodes: physical LAN and observed egress heartbeat snapshot",
		up: `
ALTER TABLE nodes ADD COLUMN address_snapshot JSON NULL DEFAULT NULL, ADD COLUMN addresses_sampled_at VARCHAR(32) NULL DEFAULT NULL;
`,
	},
	{
		version: 40,
		desc:    "nodes: operator-visible claim code plaintext",
		// 认领仍以 claim_code_hash 为准；claim_code 只为管理员面板展示而留。
		// 历史设备（迁移前入网）没有明文，只能保持空串（或由设备重新入网回填）。
		up: `
ALTER TABLE nodes ADD COLUMN claim_code CHAR(9) NOT NULL DEFAULT '' COMMENT '认领码明文（仅管理员视图）；认领校验仍用 claim_code_hash';
`,
	},
	{
		version: 41,
		desc:    "admin-only relay nodes and relay subscription token",
		// 中转节点独立于 nodes：不进客户/线路/分组订阅，只有管理员面板与 /r/{token} 可见。
		up: `
CREATE TABLE IF NOT EXISTS relay_nodes (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(128) NOT NULL,
    uuid       VARCHAR(64)  NOT NULL,
    server     VARCHAR(255) NOT NULL,
    port       SMALLINT UNSIGNED NOT NULL DEFAULT 443,
    sni        VARCHAR(255) NOT NULL DEFAULT '',
    host       VARCHAR(255) NOT NULL DEFAULT '',
    path       VARCHAR(255) NOT NULL DEFAULT '/ray?ed=2560',
    enabled    TINYINT(1)   NOT NULL DEFAULT 1,
    created_at DATETIME     NOT NULL,
    updated_at DATETIME     NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='管理员专用中转节点';

CREATE TABLE IF NOT EXISTS relay_subscription (
    id         TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    token      CHAR(64) NOT NULL,
    updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='中转订阅 token';

INSERT IGNORE INTO relay_subscription (id, token, updated_at)
VALUES (1, SHA2(CONCAT(UUID(), UUID(), RAND()), 256), NOW());
`,
	},
	{
		version: 42,
		desc:    "users: link an admin account to its own customer account for the admin devices page",
		// 管理员“我的设备”复用客户门户的设备接口：管理员会话只有关联到
		// customers.id 后才被接受。初始化时按管理员用户名和客户邮箱本地部分
		// 相同自动建立匹配（例如 sakurapuare → sakurapuare@...），后续可在
		// 「我的设备」页重新关联。
		up: `
ALTER TABLE users ADD COLUMN customer_id INT UNSIGNED NULL DEFAULT NULL COMMENT '管理员关联的客户账号（我的设备页）';
UPDATE users u
JOIN (
    SELECT LOWER(SUBSTRING_INDEX(email, '@', 1)) AS local_part, MIN(id) AS customer_id
    FROM customers
    GROUP BY LOWER(SUBSTRING_INDEX(email, '@', 1))
) c ON c.local_part = LOWER(u.username)
SET u.customer_id = c.customer_id
WHERE u.customer_id IS NULL;
`,
	},
	{
		version: 43,
		desc:    "admin_subscriptions: standalone unmetered admin subscription and node binding",
		up: `
CREATE TABLE IF NOT EXISTS admin_subscriptions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(64) NOT NULL,
    token CHAR(64) NOT NULL UNIQUE,
    xray_uuid CHAR(36) NOT NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='管理员订阅（独立订阅，不计费不过期）';
INSERT IGNORE INTO admin_subscriptions (id, name, token, xray_uuid, enabled, created_at, updated_at)
VALUES (1, '管理员订阅', SHA2(CONCAT(UUID(), UUID(), RAND()), 256), LOWER(CONCAT(
    LPAD(HEX(FLOOR(RAND()*4294967296)), 8, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*65536)), 4, '0'), '-4',
    LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    HEX(FLOOR(RAND()*4)+8), LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*281474976710656)), 12, '0')
)), 1, NOW(), NOW());
ALTER TABLE nodes ADD COLUMN bound_admin_subscription_id INT UNSIGNED NULL DEFAULT NULL COMMENT '绑定的管理员订阅 ID';
`,
	},
	{
		version: 44,
		desc:    "subscription_groups: admin subscriptions are groups; add per-group xray_uuid and node binding",
		up: `
ALTER TABLE subscription_groups ADD COLUMN xray_uuid CHAR(36) NOT NULL DEFAULT '' COMMENT '分组订阅专属 Xray UUID（管理员订阅不计费身份）';
UPDATE subscription_groups SET xray_uuid = LOWER(CONCAT(
    LPAD(HEX(FLOOR(RAND()*4294967296)), 8, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*65536)), 4, '0'), '-4',
    LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    HEX(FLOOR(RAND()*4)+8), LPAD(HEX(FLOOR(RAND()*4096)), 3, '0'), '-',
    LPAD(HEX(FLOOR(RAND()*281474976710656)), 12, '0')
)) WHERE xray_uuid = '';
CREATE INDEX idx_group_xray_uuid ON subscription_groups (xray_uuid);
ALTER TABLE nodes ADD COLUMN bound_admin_group_id INT UNSIGNED NULL DEFAULT NULL COMMENT '绑定的管理员订阅（subscription_groups.id）';
UPDATE nodes n JOIN subscription_groups g ON g.id = n.bound_admin_subscription_id SET n.bound_admin_group_id = g.id WHERE n.bound_admin_subscription_id IS NOT NULL;
ALTER TABLE nodes DROP COLUMN bound_admin_subscription_id;
DROP TABLE IF EXISTS admin_subscriptions;
`,
	},
	{
		version: 45,
		desc:    "subscription groups: admin-only relay node membership",
		up: `
CREATE TABLE IF NOT EXISTS subscription_group_relays (
    group_id INT UNSIGNED NOT NULL,
    relay_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (group_id, relay_id),
    KEY idx_group_relays_relay (relay_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='订阅组中转节点';
`,
	},
	{
		version: 46,
		desc:    "server-side auth sessions for cookie revocation",
		up: `
CREATE TABLE IF NOT EXISTS auth_sessions (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  subject_type ENUM('admin','customer') NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL DEFAULT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_auth_sessions_subject (subject_type, subject_id),
  KEY idx_auth_sessions_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='认证会话表（服务端撤销）';
`,
	},
}

// RunMigrations runs all pending migrations in order.
// Each migration's up field may contain multiple semicolon-separated SQL statements.
func RunMigrations(db *gorm.DB) {
	ensureMigrationsTable(db)
	applied := appliedVersions(db)

	for _, m := range Migrations {
		if applied[m.version] {
			continue
		}
		log.Printf("migration %03d: %s", m.version, m.desc)
		if err := execMigration(db, m); err != nil {
			log.Fatalf("migration %03d failed: %v", m.version, err)
		}
		if err := db.Exec(
			`INSERT INTO schema_migrations (version, description, applied_at) VALUES (?, ?, NOW())`,
			m.version, m.desc,
		).Error; err != nil {
			log.Fatalf("migration %03d record: %v", m.version, err)
		}
		log.Printf("migration %03d: done", m.version)
	}
	log.Printf("schema up to date (latest: %d)", LatestVersion())
}

// CurrentDBVersion returns the highest applied migration version, used by /health.
func CurrentDBVersion(db *gorm.DB) int {
	var v int
	if err := db.Raw(`SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&v).Error; err != nil {
		return 0
	}
	return v
}

// LatestVersion returns the version number of the last defined migration.
func LatestVersion() int {
	if len(Migrations) == 0 {
		return 0
	}
	return Migrations[len(Migrations)-1].version
}

// ensureMigrationsTable creates the migration tracking table (idempotent).
func ensureMigrationsTable(db *gorm.DB) {
	if err := db.Exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    INT UNSIGNED NOT NULL,
			description VARCHAR(256) NOT NULL DEFAULT '',
			applied_at DATETIME     NOT NULL,
			PRIMARY KEY (version)
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
		  COMMENT='数据库迁移版本记录'
	`).Error; err != nil {
		log.Fatalf("ensureMigrationsTable: %v", err)
	}
}

// appliedVersions returns the set of already-executed migration versions.
func appliedVersions(db *gorm.DB) map[int]bool {
	var versions []int
	if err := db.Raw(`SELECT version FROM schema_migrations`).Scan(&versions).Error; err != nil {
		log.Fatalf("appliedVersions: %v", err)
	}
	applied := make(map[int]bool)
	for _, v := range versions {
		applied[v] = true
	}
	return applied
}

// execMigration splits the up field by semicolons and executes each statement.
// Empty statements (whitespace only) are skipped.
func execMigration(db *gorm.DB, m Migration) error {
	stmts := splitSQL(m.up)
	for _, stmt := range stmts {
		if err := db.Exec(stmt).Error; err != nil {
			var mysqlErr *mysql.MySQLError
			if errors.As(err, &mysqlErr) && mysqlErr.Number == 1091 {
				continue
			}
			return fmt.Errorf("stmt %q: %w", truncate(stmt, 80), err)
		}
	}
	return nil
}

// splitSQL splits SQL by semicolons, filtering empty statements.
func splitSQL(s string) []string {
	var out []string
	for _, part := range splitBySemicolon(s) {
		trimmed := trimSQL(part)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func splitBySemicolon(s string) []string {
	var parts []string
	start := 0
	for i := 0; i < len(s); i++ {
		if s[i] == ';' {
			parts = append(parts, s[start:i])
			start = i + 1
		}
	}
	parts = append(parts, s[start:])
	return parts
}

func trimSQL(s string) string {
	i, j := 0, len(s)-1
	for i <= j && isSpace(s[i]) {
		i++
	}
	for j >= i && isSpace(s[j]) {
		j--
	}
	if i > j {
		return ""
	}
	return s[i : j+1]
}

func isSpace(b byte) bool {
	return b == ' ' || b == '\t' || b == '\n' || b == '\r'
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
