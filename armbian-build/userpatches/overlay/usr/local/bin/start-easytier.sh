#!/bin/bash
# EasyTier 启动包装脚本
# 从 /etc/hive/node-info 读取确定性 IP，确保每次重启 IP 不变
# 由 easytier.service 调用

set -e

NODE_INFO="/etc/hive/node-info"
CONFIG_ENV="/etc/hive/config.env"
# provision-node.sh 在运行期间留这个标记；它跑完（成功或失败）就删掉
PROVISIONING_MARKER="/etc/hive/provisioning"

# 等待 node-info 存在（provision-node.sh 尚未跑完时可能不存在）
for i in $(seq 1 30); do
    [ -f "$NODE_INFO" ] && break
    echo "start-easytier: waiting for node-info... ($i/30)"
    sleep 5
done

if [ ! -f "$NODE_INFO" ]; then
    echo "start-easytier: node-info not found, cannot start"
    exit 1
fi

# shellcheck source=/dev/null
source /usr/local/bin/hive-node-info
hive_load_node_info "$NODE_INFO"
# shellcheck source=/dev/null
source "$CONFIG_ENV"

# EASYTIER_IP 由 registry 分配、provision-node 写回 node-info。重刷/重新注册的设备
# 开机时 node-info 里往往还没有这个字段，老逻辑当场 exit 1，被 Restart=always 变成
# 每 10s 一次的重启风暴（实测 5 次失败）。这里改成：provision-node 还在跑就等它，
# provision 跑完仍没有才算真缺配置。
for i in $(seq 1 300); do
    [ -z "${EASYTIER_IP:-}" ] || break
    [ -f "$PROVISIONING_MARKER" ] || break
    [ $((i % 5)) -ne 1 ] || echo "start-easytier: waiting for provision-node to assign EASYTIER_IP... (${i}s/300s)"
    sleep 1
    hive_load_node_info "$NODE_INFO"
done

# 这三个值决定了整条 mesh 是否成立。空的 --ipv4 会变成 "/16"，空的
# --network-secret 会让节点出现在错误的网络里；easytier-core 随后退出，而
# Restart=always 把它变成每 10s 一次的重启循环，日志里只有参数错误。
missing=""
[ -n "${EASYTIER_IP:-}" ] || missing="${missing} EASYTIER_IP(node-info)"
[ -n "${EASYTIER_NETWORK_NAME:-}" ] || missing="${missing} EASYTIER_NETWORK_NAME(config.env)"
[ -n "${EASYTIER_SECRET:-}" ] || missing="${missing} EASYTIER_SECRET(config.env)"
if [ -n "$missing" ]; then
    echo "start-easytier: 缺少必需配置:${missing}" >&2
    echo "start-easytier: 修复前不启动，避免无意义的 Restart=always 循环" >&2
    exit 1
fi

# 构造 --peers 参数：EASYTIER_PEERS 逗号分隔，单 peer 填一个即可
PEER_ARGS=()
if [ -n "${EASYTIER_PEERS}" ]; then
    IFS=',' read -ra PARSED <<< "${EASYTIER_PEERS}"
    for p in "${PARSED[@]}"; do
        p=$(echo "$p" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
        [ -z "$p" ] && continue
        if [[ "$p" != *://* ]]; then
            if [[ "$p" == *:* ]]; then
                p="tcp://${p}"
            else
                p="tcp://${p}:11010"
            fi
        fi
        PEER_ARGS+=(--peers "$p")
    done
fi

echo "start-easytier: ${HOSTNAME} @ ${EASYTIER_IP}/16"

# bind_device 默认 true：connector 会给每个本机地址（含 LAN 网关 10.42.x 和
# 热点 10.42.x）各开一个绑定设备的 socket 去连公网 peer，在 end1/wlan0 上留下
# 公网 IP 的 ARP FAILED/INCOMPLETE、SYN-SENT 噪声，并触发内核
# "icmp: detected local route ... during ICMP sending" 刷屏。关掉后由内核按
# 路由表选 WAN 口（end0）出站。
exec /usr/local/bin/easytier-core \
    --network-name   "${EASYTIER_NETWORK_NAME}" \
    --network-secret "${EASYTIER_SECRET}" \
    "${PEER_ARGS[@]}" \
    --ipv4           "${EASYTIER_IP}/16" \
    --hostname       "${HOSTNAME}" \
    --bind-device    false \
    --relay-network-whitelist "${EASYTIER_NETWORK_NAME}"
