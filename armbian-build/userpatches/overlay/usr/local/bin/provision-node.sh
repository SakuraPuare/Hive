#!/bin/bash
# /usr/local/bin/provision-node.sh
# 首次启动编排脚本 — 仅执行一次，完成后自我禁用
# 基于用户提供的 CF Tunnel + v2ray 脚本改编

set -e

# 预算必须用单调时钟。首启实测：RTC 读不到、NTP 在跑完 enroll 后把时间从镜像构建
# 时刻跳到当前时刻，bash 的 SECONDS（按 time() 差值算）凭空多出 94 分钟，紧接着的
# budget_exceeded 判"已用 5666s / 超出 600s"并把整轮首启中止。SECONDS 还会从环境
# 继承（实测首启带着 ~9112 进来）。/proc/uptime 不受时钟跳变影响，也拿不到继承值。
PROVISION_START_UPTIME=$(awk '{print int($1)}' /proc/uptime)

DONE_MARKER="/etc/hive/provisioned"
LOG="/var/log/provision-node.log"

# 如果已经跑过就退出
[ -f "$DONE_MARKER" ] && exit 0

exec > >(tee -a "$LOG") 2>&1
echo "=== provision-node start: $(date) ==="

# 依赖本脚本产出的服务（easytier 要 EASYTIER_IP、frpc 要 frpc.toml）用这个标记判断
# "provision 还在跑"，从而等待而不是当场失败退出。成功、失败、超预算退出都会经过
# trap 删掉它，所以标记残留只可能来自 SIGKILL。
PROVISIONING_MARKER="/etc/hive/provisioning"
mkdir -p /etc/hive
: > "$PROVISIONING_MARKER"
trap 'rm -f "$PROVISIONING_MARKER"' EXIT

# systemd 的 TimeoutStartSec 会硬杀这里，进程被杀时 DONE_MARKER 不会落，日志也
# 可能截断。超过预算就主动退出并留下可诊断的状态，让下次开机重试有据可查。
# 每个外部 API 调用都有 --max-time，所以预算是可推算的。
PROVISION_BUDGET="${PROVISION_BUDGET:-600}"
provision_spent() {
    local now
    now=$(awk '{print int($1)}' /proc/uptime) || return 1
    # 读取失败或计数回绕时按 0 处理，宁可多给一轮重试也不误判超预算。
    [ "$now" -ge "$PROVISION_START_UPTIME" ] || { echo 0; return 0; }
    echo $((now - PROVISION_START_UPTIME))
}

budget_exceeded() {
    local stage="$1" spent
    spent=$(provision_spent) || spent=0
    # 未超预算时必须返回 0：调用点处在 set -e 之下，返回 1 会直接终止脚本。
    [ "$spent" -ge "$PROVISION_BUDGET" ] || return 0
    echo "!!! provision 超出时间预算 ${PROVISION_BUDGET}s（在 ${stage} 阶段），放弃本次首启置备"
    echo "    已用时 ${spent}s；下次开机重试。若持续出现，检查外部 API 连通性。"
    exit 1
}

# 等待网络就绪
for i in $(seq 1 30); do
    ip route get 8.8.8.8 &>/dev/null && break
    echo ">>> Waiting for network... ($i/30)"
    sleep 2
done

source /etc/hive/config.env
[ ! -s /etc/hive/device-token ] || NODE_REGISTRY_API_SECRET=$(cat /etc/hive/device-token)

# ─────────────────────────────────────────────
# 1. 设备唯一标识
# ─────────────────────────────────────────────
# Board Ethernet identity is stable even if a Wi-Fi or tunnel interface appears first.
source /usr/local/bin/hive-board
IFACE=$(hive_identity_interface) || { echo 'No physical Ethernet interface found'; exit 1; }
MAC=$(cat /sys/class/net/${IFACE}/address | tr -d ':')
MAC6="${MAC: -6}"
HOSTNAME="hive-${MAC6}"

echo ">>> Device: ${HOSTNAME}  MAC: ${MAC}  IFACE: ${IFACE}"

# Keep the enrollment proof separate from the active credential: a lost response
# must retry enrollment, not skip it. /etc/hive is bind-persisted by hive-data.
# Flush the temporary secret before rename, then the directory before any request.
persist_enrollment_secret() (
    umask 077
    target="$1"
    secret="$2"
    temp=$(mktemp "${target}.tmp.XXXXXX") || exit 1
    trap 'rm -f "$temp"' EXIT
    printf '%s\n' "$secret" > "$temp" && sync "$temp" &&
        mv -f "$temp" "$target" && sync "${target%/*}"
)

if [ -n "${NODE_REGISTRY_URL}" ] && [ -z "${NODE_REGISTRY_API_SECRET}" ]; then
    echo ">>> No device credential; enrolling ${MAC} at ${NODE_REGISTRY_URL}/nodes/enroll ..."
    umask 077
    if [ ! -e /etc/hive/enrollment-token ]; then
        enrollment_token=$(openssl rand -hex 32)
        [[ "$enrollment_token" =~ ^[0-9a-fA-F]{64}$ ]] || exit 1
        persist_enrollment_secret /etc/hive/enrollment-token "$enrollment_token"
    fi
    enrollment_token=$(cat /etc/hive/enrollment-token)
    if [[ ! "$enrollment_token" =~ ^[0-9a-fA-F]{64}$ ]]; then
        echo '!!! FATAL: invalid /etc/hive/enrollment-token; preserve it for administrator recovery.'
        exit 1
    fi
    # Also finish a previous boot's interrupted rename/directory-sync before use.
    sync /etc/hive/enrollment-token
    sync /etc/hive
    ENROLL_ERR=""
    for enroll_try in $(seq 1 6); do
        enroll_body=$(mktemp)
        # -4 同其余调用：避开 IPv6+Mihomo 半开死路。
        enroll_code=$(curl -4 -s -o "$enroll_body" -w '%{http_code}' --max-time 15 \
            -X POST "${NODE_REGISTRY_URL}/nodes/enroll" \
            -H 'Content-Type: application/json' \
            -d "{\"mac\":\"${MAC}\",\"mac6\":\"${MAC6}\",\"hostname\":\"${HOSTNAME}\",\"token\":\"${enrollment_token}\"}" \
            2>/dev/null || echo 000)
        enroll_token=$(jq -r '.token // empty' "$enroll_body" 2>/dev/null || true)
        enroll_claim=$(jq -r '.claim_code // empty' "$enroll_body" 2>/dev/null || true)
        ENROLL_ERR=$(jq -r '.error // empty' "$enroll_body" 2>/dev/null || true)
        rm -f "$enroll_body"
        if [ "$enroll_code" = 200 ] && [ "$enroll_token" = "$enrollment_token" ]; then
            # Publish device-token LAST: power loss before it must leave enrollment
            # retryable, including recovery of the claim code from the same proof.
            if [ -n "$enroll_claim" ]; then
                persist_enrollment_secret /etc/hive/claim-code "$enroll_claim"
            fi
            persist_enrollment_secret /etc/hive/device-token "$enroll_token"
            NODE_REGISTRY_API_SECRET="$enroll_token"
            echo ">>> Enrolled. Claim code: ${enroll_claim:-<already minted>}"
            break
        fi
        case "$enroll_code" in
            409)
                # A different/revoked proof or an ineligible legacy row needs admin
                # recovery. Identical retries after a lost response return 200.
                # Leave a visible marker and stop Restart=on-failure from spinning.
                echo "!!! FATAL: 设备 ${MAC} 的入网凭证被拒绝（${ENROLL_ERR:-409}）。"
                echo "!!!        凭证丢失请让管理员在面板轮换："
                echo "!!!        POST ${NODE_REGISTRY_URL}/admin/nodes/${MAC}/credential（ADMIN_API_SECRET）"
                umask 077
                printf '%s\n' "409 ${ENROLL_ERR:-already-claimed}: 需要管理员轮换凭证（POST ${NODE_REGISTRY_URL}/admin/nodes/${MAC}/credential）" \
                    > /etc/hive/provision-blocked
                exit 0
                ;;
        esac
        echo ">>> enroll 第 ${enroll_try}/6 次失败（http=${enroll_code} ${ENROLL_ERR}），5s 后重试..."
        sleep 5
    done
fi
if [ -n "${NODE_REGISTRY_URL}" ] && [ -z "${NODE_REGISTRY_API_SECRET}" ]; then
    echo "!!! FATAL: 无法从 registry 领取设备凭证（网络不可达或服务端 5xx）。"
    echo "!!!        可手工签发后写入 /etc/hive/device-token 再重跑："
    echo "!!!        POST ${NODE_REGISTRY_URL}/admin/nodes/${MAC}/credential（ADMIN_API_SECRET）"
    exit 1
fi
if [ -n "${NODE_REGISTRY_API_SECRET}" ] && [ -e /etc/hive/provision-blocked ]; then
    rm -f /etc/hive/provision-blocked
    sync /etc/hive
fi

# 设主机名：直接写文件最可靠。systemd-hostnamed 跑在 sandbox 里，在精简内核上
# 可能把 /etc 误判为只读并返回非零，绝不能让它触发 set -e 拖垮整个 provision。
echo "$HOSTNAME" > /etc/hostname 2>/dev/null || true
hostnamectl set-hostname "$HOSTNAME" 2>/dev/null \
    || hostnamectl --transient set-hostname "$HOSTNAME" 2>/dev/null \
    || hostname "$HOSTNAME" 2>/dev/null || true
grep -q "$HOSTNAME" /etc/hosts || echo "127.0.1.1 $HOSTNAME" >> /etc/hosts
systemd-machine-id-setup --commit

# ── 随机 SSH Host Key────────
# 已由 hive-regen-hostkeys.service 在 sshd 之前重建（不依赖网络）。此处兜底：
# 若该服务因故未生成 ed25519 key，则现场补一次；并确保 sshd 已用上 key。
if [ ! -s /etc/ssh/ssh_host_ed25519_key ] && [ -x /usr/local/bin/hive-regen-hostkeys.sh ]; then
    echo ">>> SSH host key missing, regenerating via hive-regen-hostkeys.sh..."
    /usr/local/bin/hive-regen-hostkeys.sh || ssh-keygen -A
fi
# sshd 可能在 host key 就绪前已尝试启动并失败，复位失败计数并拉起
systemctl reset-failed ssh.service ssh.socket 2>/dev/null || true
systemctl restart ssh.service 2>/dev/null || systemctl restart ssh 2>/dev/null || true
# ──────────────────────────────────────────────────────────────────────

echo ">>> Identity set. random SSH host keys ready"

# ── 导入 GitHub 公钥作为 root authorized_keys ─────────────────────
# 来源由 config.env 的 SSH_IMPORT_GITHUB 配置（逗号分隔多用户）；留空则跳过。
# 拉取失败非致命：root 仍可用预设密码登录，不因网络抖动中止整个 provision。
mkdir -p /root/.ssh && chmod 700 /root/.ssh
if [ -n "${SSH_IMPORT_GITHUB:-}" ]; then
    echo ">>> Importing SSH public keys from GitHub: ${SSH_IMPORT_GITHUB}"
    IFS=',' read -ra GH_USERS <<< "${SSH_IMPORT_GITHUB}"
    for gh_user in "${GH_USERS[@]}"; do
        gh_user=$(echo "$gh_user" | tr -d ' ')
        [ -z "$gh_user" ] && continue
        if curl -fsSL --connect-timeout 10 --max-time 30 "https://github.com/${gh_user}.keys" >> /root/.ssh/authorized_keys; then
            echo ">>> imported keys for ${gh_user}"
        else
            echo ">>> WARN: failed to fetch keys for ${gh_user} (non-fatal)"
        fi
    done
    chmod 600 /root/.ssh/authorized_keys
    echo ">>> $(wc -l < /root/.ssh/authorized_keys 2>/dev/null || echo 0) authorized keys installed."
else
    echo ">>> SSH_IMPORT_GITHUB empty, skipping GitHub key import (password login only)."
fi

# ─────────────────────────────────────────────
# 2. 随机生成并持久化 xray UUID
# ─────────────────────────────────────────────
# Keep the same random UUID across retries, without deriving it from a MAC.
umask 077
if [ ! -s /etc/hive/xray-uuid ]; then
    cat /proc/sys/kernel/random/uuid > /etc/hive/xray-uuid.new
    mv -f /etc/hive/xray-uuid.new /etc/hive/xray-uuid
fi
UUID=$(cat /etc/hive/xray-uuid)
sed -i "s/%%XRAY_UUID%%/${UUID}/g" /etc/xray/config.json
# The node identity is metadata only; no static proxy clients are permitted.
sed -i "s/%%NODE_MAC%%/${MAC}/g" /etc/xray/config.json
echo ">>> xray UUID: ${UUID} (persisted random identity)"

# 伪装跳转 URL
CAMOUFLAGE_URL="${CAMOUFLAGE_URL:-https://www.cloudflare.com/}"
sed -i "s|%%CAMOUFLAGE_URL%%|${CAMOUFLAGE_URL}|g" /etc/nginx/sites-available/hive
nginx -t -q && systemctl reload nginx
echo ">>> Camouflage URL: ${CAMOUFLAGE_URL}"

# ─────────────────────────────────────────────
# 3. 三套管理通道地址（全部从 MAC6 确定性推导）
# ─────────────────────────────────────────────

# FRP 端口：MAC 全段 md5 哈希 → 10000-59999
# 取 md5 前 8 位十六进制转十进制再 %50000，均匀覆盖整个 50000 宽度区间。
# （旧实现 `tr -dc '0-9' | cut -c1-4` 只截前 4 个十进制字符，值域 0-9999，
#   %50000 恒等于自身，实际范围塌缩到 10000-19999、碰撞率飙升，已修正。）
PORT_HEX=$(printf '%s' "$MAC" | md5sum | cut -c1-8)
FRP_PORT=$((10000 + 0x${PORT_HEX} % 50000))
sed -i "s/%%FRP_PORT%%/${FRP_PORT}/g"  /etc/frp/frpc.toml
sed -i "s/%%HOSTNAME%%/${HOSTNAME}/g"  /etc/frp/frpc.toml
echo ">>> FRP port: ${FRP_PORT}"

# EasyTier IP：向 registry 请求静态发号（按 MAC 幂等，172.20.0.0/16 池，0 冲突）。
# 取代旧的“MAC6 自算 10.x”——那套会与 K8S 的 Pod/Service 段(10.x)撞、且不防冲突。
# 出厂激活时 registry 必然可达；拿不到号则 EasyTier 无法起,视为致命(fail-closed:
# provision 不落 DONE_MARKER、下次开机自动重试)。同一 MAC 重刷镜像会领回同一 IP。
EASYTIER_IP=""
if [ -n "${NODE_REGISTRY_URL}" ]; then
    # -4 强制 IPv4：全局代理网关 + 有 IPv6 的现场，默认会挑 IPv6+Mihomo 那条半开死路
    # （TLS 握手成功但响应回不来，超时 → 注册失败）。IPv4 走 Mihomo 上游中继实测可通。
    # 带重试：代理网关上游中继会间歇抽风（偶发 SSL 握手失败 http=000），单次抖动
    # 不该让「拿号」这个 FATAL 步骤把整个首启置备打断。最多 6 次、间隔 5s。
    # 401/403 不是抖动：凭证缺失或被吊销，重试只会白等 30s。
    for et_try in $(seq 1 6); do
        ET_ALLOC_CODE=$(curl -4 -s -o /tmp/easytier-alloc.json -w '%{http_code}' --max-time 15 \
            -X POST "${NODE_REGISTRY_URL}/nodes/allocate-easytier" \
            -H "Content-Type: application/json" \
            -H "Authorization: Bearer ${NODE_REGISTRY_API_SECRET}" \
            -d "{\"mac\": \"${MAC}\"}" 2>/dev/null || echo 000)
        ET_ALLOC_RESP=$(cat /tmp/easytier-alloc.json 2>/dev/null || true)
        rm -f /tmp/easytier-alloc.json
        EASYTIER_IP=$(echo "$ET_ALLOC_RESP" | jq -r '.easytier_ip // empty' 2>/dev/null)
        [ -n "${EASYTIER_IP}" ] && break
        if [ "$ET_ALLOC_CODE" = 401 ] || [ "$ET_ALLOC_CODE" = 403 ]; then
            echo "!!! FATAL: registry 拒绝设备凭证（http=${ET_ALLOC_CODE}）：${ET_ALLOC_RESP:-<empty>}"
            echo "!!!        该 MAC 的 credential 缺失/已轮换，重新签发后写入 /etc/hive/device-token。"
            exit 1
        fi
        echo ">>> allocate-easytier 第 ${et_try}/6 次失败（http=${ET_ALLOC_CODE}），5s 后重试..."
        sleep 5
    done
fi
if [ -z "${EASYTIER_IP}" ]; then
    echo "!!! FATAL: EasyTier IP allocation failed (registry unreachable or pool exhausted)."
    echo "!!! Response: ${ET_ALLOC_RESP:-<none>}"
    exit 1
fi
echo ">>> EasyTier IP (registry-allocated): ${EASYTIER_IP}"

# Tailscale：hostname 固定为 hive-<mac6>，MagicDNS 自动解析
# IP 由 Tailscale 云分配（不可预测），但 hostname 始终可达
echo ">>> Tailscale hostname: ${HOSTNAME}"

# ─────────────────────────────────────────────
# 4. Cloudflare Tunnel（参考用户提供的脚本）
# ─────────────────────────────────────────────
budget_exceeded "cloudflare"
TUNNEL_NAME="hive-${MAC6}"
FULL_DOMAIN="hive-${MAC6}.${CF_DOMAIN}"

echo ">>> Creating CF Tunnel: ${TUNNEL_NAME} → ${FULL_DOMAIN}"

# 先尝试查找已存在的同名 tunnel（幂等）
if ! EXISTING=$(curl -s --connect-timeout 10 --max-time 30 -G \
    "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/tunnels" \
    -H "Authorization: Bearer ${CF_API_TOKEN}" \
    --data-urlencode "name=${TUNNEL_NAME}" \
    --data-urlencode "is_deleted=false"); then
    # 查询失败按"不存在"处理，不能因为一次 API 抖动中断首启。
    echo ">>> CF Tunnel 查询失败（non-fatal），按不存在处理"
    EXISTING=""
fi

TUNNEL_ID=$(echo "$EXISTING" | jq -r '.result[0].id // empty')

if [ -n "$TUNNEL_ID" ] && [ -f /etc/cloudflared/cert.json ]; then
    # tunnel 存在且本地有凭证，直接复用
    echo ">>> Tunnel already exists: ${TUNNEL_ID}, reusing with existing cert.json."
else
    # 没有本地凭证就必须（重新）创建 tunnel 才能拿到 secret
    if [ -n "$TUNNEL_ID" ]; then
        echo ">>> Tunnel exists but no local cert.json, deleting to recreate..."
        curl -s --connect-timeout 10 --max-time 30 -X DELETE \
            "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/tunnels/${TUNNEL_ID}" \
            -H "Authorization: Bearer ${CF_API_TOKEN}" >/dev/null \
            || echo ">>> 删除旧 tunnel 失败（non-fatal，继续尝试创建）"
    fi

    if ! CREATE_RES=$(curl -s --connect-timeout 10 --max-time 30 -X POST \
        "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/tunnels" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" \
        -H "Content-Type: application/json" \
        --data "{\"name\":\"${TUNNEL_NAME}\",\"config_src\":\"local\"}"); then
        # 传输层失败（实测 curl 35 TLS handshake）不能拖垮首启：Cloudflare 只是
        # 三条管理通道之一，按"不可用"继续，Tailscale 与 EasyTier 仍能工作。
        echo ">>> CF Tunnel API 请求失败（non-fatal），按 Cloudflare 不可用继续"
        CREATE_RES=""
        CLOUDFLARE_UNAVAILABLE=1
        : > /etc/hive/cloudflare-unavailable
    fi

    TUNNEL_ID=$(echo "$CREATE_RES" | jq -r '.result.id')
    TUNNEL_SECRET=$(echo "$CREATE_RES" | jq -r '.result.credentials_file.TunnelSecret')

    if [ "$TUNNEL_ID" = "null" ] || [ -z "$TUNNEL_ID" ]; then
        echo "!!! CF Tunnel creation failed:"
        echo "$CREATE_RES"
        # CLOUDFLARE_API failure 不能拖垮整机 provision：cloudflared 只是三条
        # 管理通道之一，Tailscale 与 EasyTier 仍可用。过去这里 exit 1，于是
        # provisioned 标记永远不落，每次开机重跑，而 hive-firmware 的确认要求
        # cloudflared.service active —— 固件试启动必然回滚。
        CLOUDFLARE_UNAVAILABLE=1
        TUNNEL_ID=""
    fi

    cat > /etc/cloudflared/cert.json << EOF
{
    "AccountTag":   "${CF_ACCOUNT_ID}",
    "TunnelSecret": "${TUNNEL_SECRET}",
    "TunnelID":     "${TUNNEL_ID}"
}
EOF
fi
echo ">>> Tunnel ID: ${TUNNEL_ID:-<none>}"

# 没有 tunnel 就没有可用的入口，DNS 与 cloudflared 配置都跳过。
if [ -z "$TUNNEL_ID" ]; then
    echo "!!! Cloudflare 不可用，跳过 DNS 与 cloudflared 配置（Tailscale/EasyTier 仍可用）"
    : > /etc/hive/cloudflare-unavailable
else
# 添加 DNS CNAME 记录（幂等：先查再建）
if ! EXISTING_DNS=$(curl -s --connect-timeout 10 --max-time 30 -G \
    "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records" \
    -H "Authorization: Bearer ${CF_API_TOKEN}" \
    --data-urlencode "type=CNAME" \
    --data-urlencode "name=${FULL_DOMAIN}"); then
    echo ">>> DNS 记录查询失败（non-fatal），按不存在处理"
    EXISTING_DNS=""
fi

DNS_ID=$(echo "$EXISTING_DNS" | jq -r '.result[0].id // empty')

if [ -n "$DNS_ID" ]; then
    echo ">>> DNS record already exists for ${FULL_DOMAIN}, updating."
    curl -s --connect-timeout 10 --max-time 30 -X PUT \
        "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records/${DNS_ID}" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" \
        -H "Content-Type: application/json" \
        --data "{\"type\":\"CNAME\",\"name\":\"${TUNNEL_NAME}\",\"content\":\"${TUNNEL_ID}.cfargotunnel.com\",\"proxied\":true}" >/dev/null \
        || { echo ">>> DNS 记录更新失败（non-fatal）"; CLOUDFLARE_UNAVAILABLE=1; : > /etc/hive/cloudflare-unavailable; }
else
    if ! DNS_RES=$(curl -s --connect-timeout 10 --max-time 30 -X POST \
        "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" \
        -H "Content-Type: application/json" \
        --data "{\"type\":\"CNAME\",\"name\":\"${TUNNEL_NAME}\",\"content\":\"${TUNNEL_ID}.cfargotunnel.com\",\"proxied\":true}"); then
        echo ">>> DNS 记录创建请求失败（non-fatal）"
        DNS_RES='{"success":false}'
        CLOUDFLARE_UNAVAILABLE=1
        : > /etc/hive/cloudflare-unavailable
    fi
    if ! echo "$DNS_RES" | grep -q '"success":true'; then
        echo "!!! DNS record creation failed (non-fatal):"
        echo "$DNS_RES"
        CLOUDFLARE_UNAVAILABLE=1
        : > /etc/hive/cloudflare-unavailable
    fi
fi
echo ">>> DNS record OK: ${FULL_DOMAIN}"

# 生成 cloudflared 运行配置（protocol: http2，与用户脚本一致）
cat > /etc/cloudflared/config.yml << EOF
tunnel: ${TUNNEL_ID}
credentials-file: /etc/cloudflared/cert.json
protocol: http2

ingress:
  - hostname: ${FULL_DOMAIN}
    service: http://localhost:10077
  - service: http_status:404
EOF
echo ">>> cloudflared config written."
fi

# ─────────────────────────────────────────────
# 5. 写入节点信息汇总文件（运维查阅用）
# ─────────────────────────────────────────────
cat > /etc/hive/node-info << EOF
# 本节点访问信息（由 provision-node.sh 生成）
HOSTNAME=${HOSTNAME}
MAC=${MAC}
MAC6=${MAC6}

# 管理通道（EASYTIER_IP 由 registry 静态发号，FRP_PORT 从 MAC 派生）
EASYTIER_IP=${EASYTIER_IP}
FRP_PORT=${FRP_PORT}
TAILSCALE_HOST=${HOSTNAME}

# 代理接入
CF_URL=https://${FULL_DOMAIN}
XRAY_UUID=${UUID}

# CF Tunnel
TUNNEL_ID=${TUNNEL_ID}

# CF Mesh (WARP Connector)
MESH_TUNNEL_ID=${MESH_TUNNEL_ID:-none}
MESH_IP=${MESH_IP:-pending}
EOF
echo ">>> node-info written to /etc/hive/node-info"

# ─────────────────────────────────────────────
# 6. 启动核心服务
# ─────────────────────────────────────────────
echo ">>> Starting services..."
systemctl enable --now hive-subscription-guard.timer
# Xray 配置故障不能拖垮整机 provision：Tailscale/cloudflared/frpc 仍必须起来，
# hive-xray-sync.timer 会在下一轮重试并重新拉起 Xray。
# Xray prepares as root before dropping to xray; gateway TPROXY is required by mihomo.
systemctl enable hive-xray-prepare.service hive-gateway-route.service >/dev/null 2>&1 || true
systemctl enable --now xray || echo ">>> xray failed (non-fatal; sync timer will retry)"
# 没有 tunnel 就没有 config.yml；enable 它只会让 ExecStartPre 永久等待，
# 并在固件试启动确认时把整次升级判失败。
if [ -f /etc/cloudflared/config.yml ]; then
    systemctl enable --now cloudflared
else
    echo ">>> cloudflared 无配置，跳过启用（non-fatal）"
fi
systemctl enable --now frpc

# Xray 用户同步定时器（从 registry 拉取订阅用户并注入 Xray，非致命）
systemctl enable --now hive-xray-sync.timer || echo ">>> hive-xray-sync.timer failed (non-fatal)"

# Xray 流量统计 exporter（供 Prometheus 抓取 per-user 流量，非致命）
systemctl enable --now xray-exporter || echo ">>> xray-exporter failed (non-fatal)"

# EasyTier：start-easytier.sh 从 node-info 读取 --ipv4 参数
systemctl enable --now easytier

# WiFi 热点：检测无线网卡 → 自动开热点（SSID/密码由 MAC 确定性派生）。
# hive-hotspot.sh 会把 WIFI_SSID/WIFI_PSK/WIFI_IFACE 追加进 node-info。
# 无网卡时脚本自行 exit 0，不影响 provision。
echo ">>> Setting up WiFi hotspot (auto-detect wireless NIC)..."
systemctl enable hive-hotspot.service >/dev/null 2>&1 || true
/usr/local/bin/hive-hotspot.sh || echo ">>> hive-hotspot setup skipped/failed (non-fatal)"

# 透明代理网关：双网口设备自动当路由器（WAN DHCP + LAN shared），Mihomo 做透明代理。
# hive-gateway.sh 探测有线拓扑（单网口设备自行 exit 0）；Mihomo 加载 registry 下发的配置；
# hive-clash-sync.timer 周期拉取并热重载配置。全部非致命。
echo ">>> Setting up transparent proxy gateway (Mihomo)..."
systemctl enable hive-gateway.service >/dev/null 2>&1 || true
/usr/local/bin/hive-gateway.sh || echo ">>> hive-gateway setup skipped/failed (non-fatal)"
systemctl enable --now hive-mihomo.service || echo ">>> hive-mihomo failed (non-fatal)"
systemctl enable --now hive-clash-sync.timer || echo ">>> hive-clash-sync.timer failed (non-fatal)"

# 安全加固：防火墙 + 入侵防护（非致命，不中止 provision）
systemctl enable --now hive-firewall || echo ">>> hive-firewall failed (non-fatal)"
systemctl enable --now hive-fail2ban || echo ">>> hive-fail2ban failed (non-fatal)"

# ─────────────────────────────────────────────
# 7. Tailscale 加入（使用嵌入的可复用 AuthKey）
# ─────────────────────────────────────────────
budget_exceeded "tailscale"
echo ">>> Joining Tailscale..."
systemctl enable --now tailscaled
sleep 2

# OAuth client secret → access token → 生成非临时 pre-auth key
# tskey-client-<ID>-<SECRET> 格式中提取 client ID
TS_CLIENT_ID=$(echo "${TAILSCALE_OAUTH_SECRET}" | sed 's/tskey-client-\([^-]*\)-.*/\1/')

TS_ACCESS_TOKEN=$(curl -sf --connect-timeout 10 --max-time 30 -X POST "https://api.tailscale.com/api/v2/oauth/token" \
    -d "client_id=${TS_CLIENT_ID}" \
    -d "client_secret=${TAILSCALE_OAUTH_SECRET}" | jq -r '.access_token // empty')

if [ -n "${TS_ACCESS_TOKEN}" ]; then
    if ! TS_AUTHKEY=$(curl -sf --connect-timeout 10 --max-time 30 -X POST "https://api.tailscale.com/api/v2/tailnet/-/keys" \
        -H "Authorization: Bearer ${TS_ACCESS_TOKEN}" \
        -H "Content-Type: application/json" \
        -d "{
            \"capabilities\": {
                \"devices\": {
                    \"create\": {
                        \"reusable\": false,
                        \"ephemeral\": false,
                        \"preauthorized\": true,
                        \"tags\": [\"tag:hive\"]
                    }
                }
            },
            \"expirySeconds\": 300
        }" | jq -r '.key // empty'); then
        # 签发失败回退到 OAuth secret（下面有兜底），不能中断首启。
        TS_AUTHKEY=""
    fi
fi

if [ -z "${TS_AUTHKEY}" ]; then
    echo "!!! Failed to generate Tailscale auth key via OAuth, using secret directly"
    TS_AUTHKEY="${TAILSCALE_OAUTH_SECRET}"
fi

# 清理同 hostname 的旧节点（避免重刷后出现 -1 -2 后缀）
if [ -n "${TS_ACCESS_TOKEN}" ]; then
    echo ">>> Checking for stale Tailscale nodes with hostname: ${HOSTNAME}..."
    STALE_IDS=$(curl -sf --connect-timeout 10 --max-time 30 \
        -H "Authorization: Bearer ${TS_ACCESS_TOKEN}" \
        "https://api.tailscale.com/api/v2/tailnet/-/devices" | \
        jq -r --arg h "${HOSTNAME}" '.devices[] | select(.hostname == $h) | .id')
    for DEVICE_ID in $STALE_IDS; do
        echo ">>> Deleting stale node: ${DEVICE_ID}"
        curl -sf --connect-timeout 10 --max-time 30 -X DELETE \
            -H "Authorization: Bearer ${TS_ACCESS_TOKEN}" \
            "https://api.tailscale.com/api/v2/device/${DEVICE_ID}" \
            && echo ">>> Deleted ${DEVICE_ID}" \
            || echo ">>> Failed to delete ${DEVICE_ID} (non-fatal)"
    done
fi

# --timeout=30s：tailscale up 默认会一直阻塞到节点上线。代理网关网络抽风时它会
# 无限挂起，把整段首启拖到 systemd 300s 超时被 kill（历史事故根因）。加超时后连不上
# 就返回、继续往下走；tailscaled 会在后台自行重试上线，非致命。
tailscale up \
    --timeout=30s \
    --authkey="${TS_AUTHKEY}" \
    --hostname="${HOSTNAME}" \
    --accept-dns=false \
    || echo ">>> Tailscale up failed/timed out (tailscaled 会后台重试，non-fatal)"

# ─────────────────────────────────────────────
# 7.5. Cloudflare Mesh（WARP Connector）
# ─────────────────────────────────────────────
MESH_NAME="hive-${MAC6}"
echo ">>> Setting up Cloudflare Mesh node: ${MESH_NAME}"

# 1) 查未删除的同名 WARP Connector，存在则直接复用（幂等）
MESH_TUNNEL_ID=$(curl -s --connect-timeout 10 --max-time 30 -G \
    "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector" \
    -H "Authorization: Bearer ${CF_API_TOKEN}" \
    --data-urlencode "name=${MESH_NAME}" \
    --data-urlencode "is_deleted=false" | jq -r '.result[0].id // empty')

if [ -n "$MESH_TUNNEL_ID" ]; then
    echo ">>> Mesh node already exists: ${MESH_TUNNEL_ID}, reusing."
else
    # 2) WARP Connector 软删除后名字仍被占用，直接 POST 会撞 code 1013。
    #    先查出已删除的同名残留并硬删，释放名字（CF Tunnel 段同款幂等思路）。
    STALE_MESH_IDS=$(curl -s --connect-timeout 10 --max-time 30 -G \
        "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" \
        --data-urlencode "name=${MESH_NAME}" \
        --data-urlencode "is_deleted=true" | jq -r '.result[]?.id')
    for SID in $STALE_MESH_IDS; do
        echo ">>> Deleting soft-deleted Mesh connector holding the name: ${SID}"
        curl -s --connect-timeout 10 --max-time 30 -X DELETE \
            "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector/${SID}" \
            -H "Authorization: Bearer ${CF_API_TOKEN}" >/dev/null \
            || echo ">>> 删除旧 Mesh connector 失败（non-fatal，继续）"
    done

    # 3) 创建新的 Mesh node
    echo ">>> Creating new Mesh node..."
    if ! MESH_CREATE_RES=$(curl -s --connect-timeout 10 --max-time 30 -X POST \
        "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" \
        -H "Content-Type: application/json" \
        -d "{\"name\":\"${MESH_NAME}\"}"); then
        # Mesh 是可选通道；一次 TLS 抖动（实测 curl 35）不能中断整轮首启。
        echo ">>> Mesh API 请求失败（non-fatal）"
        MESH_CREATE_RES=""
    fi
    MESH_TUNNEL_ID=$(echo "$MESH_CREATE_RES" | jq -r '.result.id // empty')

    # 4) 仍因撞名失败（残留未能清理等）→ 兜底再查一次未删除列表复用其 ID
    if [ -z "$MESH_TUNNEL_ID" ] && echo "$MESH_CREATE_RES" | grep -q '"code":1013'; then
        echo ">>> Name still taken, re-querying non-deleted connectors to reuse..."
        MESH_TUNNEL_ID=$(curl -s --connect-timeout 10 --max-time 30 -G \
            "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector" \
            -H "Authorization: Bearer ${CF_API_TOKEN}" \
            --data-urlencode "name=${MESH_NAME}" \
            --data-urlencode "is_deleted=false" | jq -r '.result[0].id // empty')
    fi

    if [ -z "$MESH_TUNNEL_ID" ]; then
        echo "!!! Mesh node creation failed (non-fatal):"
        echo "$MESH_CREATE_RES"
    fi
fi

if [ -n "$MESH_TUNNEL_ID" ]; then
    # 只有真正使用 CF Mesh 才启动 warp-svc；镜像默认不再 enable（未用 Mesh 时
    # 这个 daemon 会白占 200MB+ RSS，1GB 网关换页严重）。
    systemctl enable --now warp-svc.service >/dev/null 2>&1 || true
    MESH_TOKEN=$(curl -s --connect-timeout 10 --max-time 30 \
        "https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/warp_connector/${MESH_TUNNEL_ID}/token" \
        -H "Authorization: Bearer ${CF_API_TOKEN}" | jq -r '.result // empty')

    if [ -n "$MESH_TOKEN" ]; then
        echo ">>> Registering WARP Connector..."
        warp-cli connector new "${MESH_TOKEN}" \
            && echo ">>> WARP Connector registered" \
            || echo ">>> WARP Connector registration failed (non-fatal)"
        warp-cli connect \
            && echo ">>> WARP connected" \
            || echo ">>> WARP connect failed (non-fatal)"
        sleep 3
        MESH_IP=$(warp-cli status 2>/dev/null | grep -oP '(?<=IP: )\S+' || echo "pending")
    else
        echo "!!! Failed to get Mesh token (non-fatal)"
    fi
else
    # 没拿到 Mesh ID：确保镜像里残留的 warp-svc 不会空转。
    systemctl disable --now warp-svc.service >/dev/null 2>&1 || true
fi
echo ">>> Mesh tunnel ID: ${MESH_TUNNEL_ID:-none}"
echo ">>> Mesh IP: ${MESH_IP:-none}"

# ─────────────────────────────────────────────
# 8. 上报 Node Registry（非关键，失败不中止）
# ─────────────────────────────────────────────
TAILSCALE_IP=$(tailscale ip -4 2>/dev/null || echo "pending")
# 更新 node-info 里的 Tailscale IP
sed -i "s/^TAILSCALE_HOST=.*/TAILSCALE_HOST=${HOSTNAME}\nTAILSCALE_IP=${TAILSCALE_IP}/" \
    /etc/hive/node-info

budget_exceeded "registry"
if [ -n "${NODE_REGISTRY_URL}" ]; then
    # -4 强制 IPv4：同 allocate-easytier，避开 IPv6+Mihomo 半开死路。
    # 带重试：代理网关上游中继间歇抽风，单次抖动不该让节点漏注册（漏了要等下次
    # 重刷才补，因为下面会 touch DONE_MARKER 自禁用）。最多 6 次、间隔 5s。
    REG_JSON="{
          \"mac\":          \"${MAC}\",
          \"mac6\":         \"${MAC6}\",
          \"hostname\":     \"${HOSTNAME}\",
          \"cf_url\":       \"https://${FULL_DOMAIN}\",
          \"tunnel_id\":    \"${TUNNEL_ID}\",
          \"tailscale_ip\": \"${TAILSCALE_IP}\",
          \"easytier_ip\":  \"${EASYTIER_IP}\",
          \"frp_port\":     ${FRP_PORT},
          \"xray_uuid\":    \"${UUID}\",
          \"mesh_tunnel_id\": \"${MESH_TUNNEL_ID:-}\",
          \"mesh_ip\":      \"${MESH_IP:-}\"
        }"
    for reg_try in $(seq 1 6); do
        if curl -4 -sf --max-time 15 -X POST "${NODE_REGISTRY_URL}/nodes/register" \
            -H "Content-Type: application/json" \
            ${NODE_REGISTRY_API_SECRET:+-H "Authorization: Bearer ${NODE_REGISTRY_API_SECRET}"} \
            -d "${REG_JSON}" >/dev/null; then
            echo ">>> Registered with Node Registry."
            break
        fi
        echo ">>> register 第 ${reg_try}/6 次失败（registry 抖动？），5s 后重试..."
        sleep 5
    done
fi

# ─────────────────────────────────────────────
# 9. 完成，自我禁用
# ─────────────────────────────────────────────
touch "$DONE_MARKER"
systemctl disable provision-node.service

echo "=== provision-node done: $(date) ==="
echo "============================================"
echo "  NODE    : ${HOSTNAME}"
echo "  Tailscale: ssh root@${HOSTNAME}  (MagicDNS)"
echo "  EasyTier : ssh root@${EASYTIER_IP}"
echo "  FRP      : ssh -p ${FRP_PORT} root@<VPS>"
echo "  CF Proxy : https://${FULL_DOMAIN}"
echo "  CF Mesh  : ${MESH_IP:-pending} (tunnel: ${MESH_TUNNEL_ID:-none})"
echo "============================================"
