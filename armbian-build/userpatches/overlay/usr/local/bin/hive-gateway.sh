#!/bin/bash
# /usr/local/bin/hive-gateway.sh
# 探测有线网卡拓扑 → 双网口设备(如 NanoPi R3S)自动当路由器：
#   WAN 口  接上游（DHCP 客户端，method=auto）
#   LAN 口  给下游设备发 DHCP + NAT（NM method=shared 自带 dnsmasq），静态网关 10.42.2.1/24
#
# 透明代理由 Mihomo(hive-mihomo.service)接管，本脚本只负责把"物理拓扑"配好：
#   - 单网口且无无线（如 Zero2 无 USB 无线卡）：单臂（旁路）网关是 WIP，暂不配置，
#     干净退出 0，节点保持普通角色。
#   - 单网口但有无线：交给 WiFi 热点路径，本脚本不配 WAN/LAN（Mihomo 仍接管热点转发）。
#   - 双/多网口设备：自动选择 WAN，其余口作 LAN（10.42.2.1 / .3.1 / .4.1 递增，避开热点的 .0.1/.1.1）。
#
# 设计与 hive-hotspot.sh 一致：一切从 MAC 确定性派生、NM keyfile、flock 单实例锁、幂等可反复调用。
# 触发：hive-gateway.service（开机）+ udev（网线热插拔）。门控：网卡 < 2 时干净退出 0。

set -o pipefail

LOG_TAG="hive-gateway"
NODE_INFO="/etc/hive/node-info"
KF_DIR="/etc/NetworkManager/system-connections"

log() { echo "[$LOG_TAG] $*"; logger -t "$LOG_TAG" "$*" 2>/dev/null || true; }

# One-arm (bypass) gateway is WIP: single-NIC nodes exit without WAN/LAN. This
# removes the rules a firmware that shipped the WIP implementation left behind
# (FORWARD accepts, NAT, ip_forward sysctl, GATEWAY_ONE_ARM_* in node-info), so
# an upgraded node does not keep routing for its L2 peers.
cleanup_one_arm() {
    local ifc net
    [ -f "$NODE_INFO" ] || return 0
    ifc=$(sed -n 's/^GATEWAY_ONE_ARM_IFACE=//p' "$NODE_INFO" | head -1)
    net=$(sed -n 's/^GATEWAY_ONE_ARM_NET=//p' "$NODE_INFO" | head -1)
    if command -v iptables >/dev/null 2>&1 && [ -n "$ifc" ]; then
        while iptables -w 3 -C FORWARD -i "$ifc" -m comment --comment hive-one-arm-in -j ACCEPT 2>/dev/null; do
            iptables -w 3 -D FORWARD -i "$ifc" -m comment --comment hive-one-arm-in -j ACCEPT 2>/dev/null || break
        done
        while iptables -w 3 -C FORWARD -o "$ifc" -m comment --comment hive-one-arm-out -j ACCEPT 2>/dev/null; do
            iptables -w 3 -D FORWARD -o "$ifc" -m comment --comment hive-one-arm-out -j ACCEPT 2>/dev/null || break
        done
        if [ -n "$net" ]; then
            while iptables -w 3 -t nat -C POSTROUTING -s "$net" -o "$ifc" \
                    -m comment --comment hive-one-arm-nat -j MASQUERADE 2>/dev/null; do
                iptables -w 3 -t nat -D POSTROUTING -s "$net" -o "$ifc" \
                    -m comment --comment hive-one-arm-nat -j MASQUERADE 2>/dev/null || break
            done
        fi
    fi
    rm -f /etc/sysctl.d/99-hive-one-arm.conf
    sed -i '/^GATEWAY_ONE_ARM_/d' "$NODE_INFO" 2>/dev/null || true
}

# ── 0. 前置检查 + 单实例锁（udev 与 systemd 可能并发触发）──────────────
if ! command -v nmcli >/dev/null 2>&1; then
    log "nmcli 不存在（NetworkManager 未安装），跳过"; exit 0
fi
if command -v flock >/dev/null 2>&1; then
    exec 9>/run/hive-gateway.lock || { log "无法创建锁文件，退出"; exit 0; }
    flock -n 9 || { log "已有实例在运行，退出"; exit 0; }
fi

# ── 配置（可在 /etc/hive/config.env 覆盖）─────────────────────────────
[ -f /etc/hive/config.env ] && . /etc/hive/config.env 2>/dev/null
GW_ENABLED="${GATEWAY_ENABLED:-on}"
case "$(echo "$GW_ENABLED" | tr 'A-Z' 'a-z')" in
    off|0|false|no) log "GATEWAY_ENABLED=$GW_ENABLED，网关功能已禁用，跳过"; cleanup_one_arm; exit 0 ;;
esac
WAN_PIN="${GATEWAY_WAN_IFACE:-}"        # 指定 WAN 口（留空自动探测）
LAN_PIN="${GATEWAY_LAN_IFACE:-}"        # 指定 LAN 口（留空：除 WAN 外其余有线口都当 LAN）

# ── 1. 取节点身份 MAC（与 hostname/SSH 同源：第一块非 lo 有线网卡）────────
get_node_mac() {
    if [ -f "$NODE_INFO" ]; then
        local m
        m=$(grep -E '^MAC=' "$NODE_INFO" 2>/dev/null | head -1 | cut -d= -f2 | tr -d ' \r')
        if [ -n "$m" ]; then echo "$m"; return; fi
    fi
    local iface iface_path
    for iface_path in /sys/class/net/*; do
        iface=$(basename "$iface_path")
        case "$iface" in
            lo|docker*|veth*|br-*|tailscale*|easytier*|warp*|cni*|virbr*|wg*) continue ;;
        esac
        [ -e "/sys/class/net/$iface/phy80211" ] && continue
        cat "/sys/class/net/$iface/address" 2>/dev/null | tr -d ':\n'; return
    done
}
NODE_MAC=$(get_node_mac | tr 'A-F' 'a-f' | tr -cd 'a-f0-9')
if [ "${#NODE_MAC}" -lt 12 ]; then
    log "无法确定节点 MAC（得到 '${NODE_MAC}'），中止"; exit 0
fi
NODE_MAC="${NODE_MAC: -12}"

# 从种子确定性派生 RFC4122 v4 UUID（与 hive-hotspot.sh 同算法）
mkuuid() {
    local h; h=$(printf '%s:%s' "$1" "$NODE_MAC" | sha256sum | awk '{print $1}')
    printf '%s-%s-4%s-%x%s-%s\n' "${h:0:8}" "${h:8:4}" "${h:13:3}" \
        "$(( 0x${h:16:2} & 0x3f | 0x80 ))" "${h:18:2}" "${h:20:12}"
}

# 删除不再由本脚本管理的 hive-lan-* 连接。$@ = 仍需保留的接口名（可为空）。
# 角色互换或网口消失后，旧 keyfile 会留在现在的 WAN 口上，仍带 method=shared
# 与 autoconnect-priority=50；NM 下次会把上游口配成共享网关+HNAT，节点失联。
prune_lan_profiles() {
    local kf stale_conn stale_iface keep iface
    for kf in "$KF_DIR"/hive-lan-*.nmconnection; do
        [ -f "$kf" ] || continue
        stale_conn=$(basename "$kf" .nmconnection)
        stale_iface=$(sed -n 's/^interface-name=//p' "$kf" | head -1)
        keep=0
        for iface in "$@"; do
            [ "$iface" = "$stale_iface" ] && { keep=1; break; }
        done
        [ "$keep" -eq 1 ] && continue
        log "清理过期 LAN 连接：${stale_conn}${stale_iface:+（接口 ${stale_iface} 已不是 LAN）}"
        nmcli connection delete "$stale_conn" >/dev/null 2>&1 || true
        rm -f "$kf"
    done
}

# ── 2. 枚举物理有线网卡（排除虚拟口与无线口）──────────────────────────
is_wired_phys() {  # $1=iface → 0 表示是物理有线口
    local iface="$1"
    case "$iface" in
        lo|docker*|veth*|br-*|tailscale*|easytier*|warp*|cni*|virbr*|wg*|tun*|tap*) return 1 ;;
    esac
    [ -e "/sys/class/net/$iface/phy80211" ] && return 1   # 无线口排除
    [ -e "/sys/class/net/$iface/device" ]   || return 1   # 必须有真实 device（排除纯虚拟口）
    return 0
}

declare -a WIRED
for dir in /sys/class/net/*; do
    iface=$(basename "$dir")
    is_wired_phys "$iface" || continue
    WIRED+=("$iface")
done

NWIRED=${#WIRED[@]}
WIRELESS=0
for _wl in /sys/class/net/*/phy80211; do
    [[ -e "$_wl" ]] && WIRELESS=$((WIRELESS + 1))
done
log "发现 ${NWIRED} 个物理有线口: [${WIRED[*]:-none}]，无线网卡 ${WIRELESS} 个"

# One-arm (bypass) gateway: WIP, not implemented. Only the single wired NIC
# *without* wireless case was ever meant to become an L2 default gateway; a
# single-NIC device with a wireless card keeps using the WiFi hotspot path, so
# it exits for the same reason it always did. Both branches clean up leftovers
# from a firmware that shipped the WIP implementation.
if [ "$NWIRED" -lt 2 ]; then
    cleanup_one_arm
    # 网口减少（拔掉 USB 网卡/改单口）后这些连接已无对应 LAN，留着会被 NM 激活。
    prune_lan_profiles
    # 同理清掉上次多口拓扑写入的 WAN/LAN 记录；留着会让 agent 把不存在的有线网关
    # 报成 running，hive-gateway-route / motd 也会读到过期的 LAN 口。
    [ -f "$NODE_INFO" ] && sed -i '/^GATEWAY_/d' "$NODE_INFO" 2>/dev/null
    if [ "$WIRELESS" -eq 0 ]; then
        log "仅 ${NWIRED} 个有线口、无无线网卡：单臂（旁路）网关是 WIP，暂不配置；节点保持普通角色"
    else
        log "仅 ${NWIRED} 个有线口、无线 ${WIRELESS} 个，不配置 WAN/LAN（WiFi 热点下游走原有网关路径）"
    fi
    exit 0
fi

# Topology changed to multi-NIC: drop any stale one-arm rules.
cleanup_one_arm

# ── 3. 选 WAN 口 ──────────────────────────────────────────────────────
# 优先级：GATEWAY_WAN_IFACE 指定 > 当前持有默认路由的口 > 命名 wan 的口 > 第一个 up 的口 > 兜底第一个。
in_wired() {  # $1=iface 是否在 WIRED 列表里
    local w
    for w in "${WIRED[@]}"; do [ "$w" = "$1" ] && return 0; done
    return 1
}
WAN=""
if [ -n "$WAN_PIN" ] && in_wired "$WAN_PIN"; then
    WAN="$WAN_PIN"; log "WAN 口由 GATEWAY_WAN_IFACE 指定：$WAN"
fi
if [ -z "$WAN" ]; then
    # 解析默认路由的 dev
    def_dev=$(ip route show default 2>/dev/null | awk '/default/{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')
    if [ -n "$def_dev" ] && in_wired "$def_dev"; then
        WAN="$def_dev"; log "WAN 口取自当前默认路由：$WAN"
    fi
fi
if [ -z "$WAN" ] && in_wired wan; then
    WAN=wan; log "WAN 口取命名 wan 的有线口：$WAN"
fi
if [ -z "$WAN" ]; then
    for iface in "${WIRED[@]}"; do
        if [ "$(cat "/sys/class/net/$iface/operstate" 2>/dev/null)" = "up" ]; then
            WAN="$iface"; log "WAN 口取第一个 up 的有线口：$WAN"; break
        fi
    done
fi
if [ -z "$WAN" ]; then
    WAN="${WIRED[0]}"; log "WAN 口兜底取第一个有线口：$WAN"
fi

# ── 4. 选 LAN 口（除 WAN 外其余有线口；GATEWAY_LAN_IFACE 指定则只用它）──
declare -a LANS
if [ -n "$LAN_PIN" ] && in_wired "$LAN_PIN" && [ "$LAN_PIN" != "$WAN" ]; then
    LANS+=("$LAN_PIN"); log "LAN 口由 GATEWAY_LAN_IFACE 指定：$LAN_PIN"
else
    for iface in "${WIRED[@]}"; do
        [ "$iface" = "$WAN" ] && continue
        LANS+=("$iface")
    done
fi
if [ "${#LANS[@]}" -eq 0 ]; then
    log "未找到可用 LAN 口（仅 WAN=$WAN），跳过 LAN 配置"
    prune_lan_profiles
    exit 0
fi

# ── 4b. 清理已不属于当前 LAN 的旧连接 ──────────────────────────────────
# 下面的 WAN 检查按 profile 的接口名查找，但旧 hive-lan-* 必须先消失：它绑定在
# 现在的 WAN 口上、autoconnect-priority=50，NM 下次会自动接管上游口。
prune_lan_profiles "${LANS[@]}"

# ── 5. WAN 口确保为 DHCP 客户端（method=auto）────────────────────────
# WAN 口通常本就是 NM 默认连接（auto）。仅当存在绑定该口的连接且非 auto 时才纠正，
# 避免误动用户/其它机制配的连接；找不到现有连接时不强行新建，交给 NM 默认行为。
# 按 connection.interface-name 枚举，包含未激活的 profile：开机时 WAN 尚未
# 激活，按 DEVICE 查找会得到空结果并漏掉一条 method=shared 的残留连接。
wan_conn=""
while IFS= read -r conn; do
    [ -n "$conn" ] || continue
    iface=$(nmcli -t -f connection.interface-name connection show "$conn" 2>/dev/null | cut -d: -f2)
    [ "$iface" = "$WAN" ] || continue
    wan_conn="$conn"; break
done < <(nmcli -t -f NAME connection show 2>/dev/null)
if [ -n "$wan_conn" ]; then
    wan_method=$(nmcli -t -f ipv4.method connection show "$wan_conn" 2>/dev/null | cut -d: -f2)
    if [ "$wan_method" != "auto" ]; then
        nmcli connection modify "$wan_conn" ipv4.method auto 2>/dev/null \
            && log "WAN($WAN) 连接 '$wan_conn' 已设为 DHCP(auto)" \
            || log "WAN($WAN) 连接 '$wan_conn' 设 auto 失败（忽略）"
    else
        log "WAN($WAN) 连接 '$wan_conn' 已是 DHCP(auto)，不动"
    fi
else
    log "WAN($WAN) 暂无绑定连接，交由 NM 默认 DHCP 行为处理"
fi

# ── 6. 为每个 LAN 口写 NM keyfile（静态网关 + method=shared 自带 DHCP+NAT）──
# $1=conn_id $2=uuid $3=iface $4=ipv4_addr(含/24)
# 不写 mac-address：NM 的 802-3-ethernet.mac-address 按永久 MAC 匹配，而
# /sys/class/net/<iface>/address 可能是 systemd 99-default.link 的 persistent
# 克隆 MAC（addr_assign_type=3），两者不同会导致 profile 被判不兼容、永不激活。
# interface-name 已唯一绑定网卡。
write_lan_kf() {
    local kf="$KF_DIR/$1.nmconnection"
    umask 077
    {
        echo "[connection]"
        echo "id=$1"; echo "uuid=$2"; echo "type=ethernet"
        echo "interface-name=$3"
        echo "autoconnect=true"; echo "autoconnect-priority=50"
        echo
        echo "[ipv4]"; echo "method=shared"; echo "address1=$4"
        echo
        echo "[ipv6]"; echo "method=ignore"
    } > "$kf"
    chmod 600 "$kf"; chown root:root "$kf"
    log "已写入 $kf (addr=$4)"
}

declare -a LAN_DONE
PRIMARY_LAN_IP="10.42.2.1"
oct=2                                   # LAN 网段从 10.42.2.0/24 起（避开热点 10.42.0/1）
for iface in "${LANS[@]}"; do
    addr="10.42.${oct}.1/24"
    conn_id="hive-lan-${iface}"
    uuid=$(mkuuid "hive-lan-uuid-${iface}")
    write_lan_kf "$conn_id" "$uuid" "$iface" "$addr"
    LAN_DONE+=("$iface")
    [ "$oct" -eq 2 ] && PRIMARY_LAN_IP="10.42.2.1"
    oct=$((oct+1))
done

# ── 7. 把网关拓扑记入 node-info（运维查阅 + 面板访问）────────────────
mkdir -p /etc/hive
if [ -f "$NODE_INFO" ]; then
    sed -i '/^GATEWAY_/d' "$NODE_INFO"
fi
grep -q '^MAC=' "$NODE_INFO" 2>/dev/null || echo "MAC=${NODE_MAC}" >> "$NODE_INFO"
{
    echo "GATEWAY_WAN_IFACE=${WAN}"
    echo "GATEWAY_LAN_IFACES=${LAN_DONE[*]}"
    echo "GATEWAY_LAN_IP=${PRIMARY_LAN_IP}"
} >> "$NODE_INFO"

# ── 8. 让 NM 重载并激活 LAN 连接 ──────────────────────────────────────
nmcli connection reload 2>/dev/null || true
for iface in "${LAN_DONE[@]}"; do
    conn_id="hive-lan-${iface}"
    # 等待设备就绪（热插拔时网卡可能稍晚出现）
    for _ in $(seq 1 10); do
        nmcli -t -f DEVICE device status 2>/dev/null | grep -qx "$iface" && break; sleep 1
    done
    if nmcli connection up "$conn_id" >/dev/null 2>&1; then
        log "LAN 已启动：$conn_id on $iface"
    else
        log "$conn_id nmcli up 失败（将由 autoconnect 重试）"
    fi
done
# NM shared dnsmasq 的上游跟着 mihomo 状态走；首次启动时 mihomo 可能已先跑，
# 写完 conf 后脚本会 SIGHUP NM dnsmasq 使其生效（否则 LAN 客户端拿到的是
# 上游路由器的 fake-IP，非 sniff 端口断）。
if [ -x /usr/local/bin/hive-lan-dns.sh ]; then
    /usr/local/bin/hive-lan-dns.sh --wait || true
fi

# warp-svc 只在真正启用 CF Mesh（MESH_TUNNEL_ID 非空且不是 none/pending）时
# 才需要。1GB 网关上空转实测占 188–239MB RSS、换页 100–400MB，导致 Tailscale
# SSH 超时；这里在网关启动路径上兜底关闭未用 Mesh 的 warp-svc。
mesh_id=$(sed -n 's/^MESH_TUNNEL_ID=//p' "$NODE_INFO" 2>/dev/null | head -1)
case "$mesh_id" in
    ""|none|pending)
        if command -v systemctl >/dev/null 2>&1; then
            if systemctl is-active --quiet warp-svc 2>/dev/null ||
               systemctl is-enabled --quiet warp-svc 2>/dev/null; then
                systemctl disable --now warp-svc >/dev/null 2>&1 || true
                log "未使用 CF Mesh（MESH_TUNNEL_ID=${mesh_id:-empty}），已停用 warp-svc"
            fi
        fi ;;
esac

log "完成。WAN=[$WAN] LAN=[${LAN_DONE[*]:-none}] 主 LAN IP=${PRIMARY_LAN_IP}"
exit 0
