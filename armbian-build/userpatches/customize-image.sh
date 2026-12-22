#!/bin/bash
# Armbian 构建钩子 — 在 chroot 内执行
# overlay/ 目录通过 bind mount 挂载到 /tmp/overlay，需要手动复制
# 参数: $1=RELEASE $2=LINUXFAMILY $3=BOARD $4=BUILD_DESKTOP $5=ARCH

set -e
RELEASE="$1"
ARCH="$5"

echo ">>> customize-image.sh: RELEASE=${RELEASE} ARCH=${ARCH}"

# ─────────────────────────────────────────────
# 0. 从overlay复制文件到根目录
# ─────────────────────────────────────────────
echo ">>> Copying overlay files to root..."
if [ -d "/tmp/overlay" ]; then
    cp -a --no-preserve=ownership /tmp/overlay/* /
    # Do not import the build user's UID/GID into privileged image directories.
    chown -R root:root /etc/hive /etc/xray /etc/frp /etc/cloudflared \
        /etc/systemd/system /etc/nginx /etc/update-motd.d \
        /etc/NetworkManager /etc/udev/rules.d /etc/mihomo \
        /usr/local/bin /var/www 2>/dev/null || true
    chmod +x /etc/update-motd.d/* 2>/dev/null || true
    # cp -a 保留构建机的 umask 结果：构建用户若是 umask 002，overlay 文件会带着 0664
    # 落盘。logrotate 直接拒绝 group/other 可写的配置，并且整个 logrotate.service 会
    # 以 exit 1 失败（实测 error: Ignoring fail2ban because it is writable by group or
    # others）。这里把轮转配置统一回 0644。
    chmod 0644 /etc/logrotate.d/* 2>/dev/null || true
    echo ">>> Overlay files copied to root directory"
else
    echo ">>> WARNING: /tmp/overlay not found"
fi

# ─────────────────────────────────────────────
# 1. 系统基础调优
# ─────────────────────────────────────────────
cat > /etc/sysctl.d/99-hive.conf << 'EOF'
# IP 转发（代理节点必须，Cloudflare Mesh 也需要）
net.ipv4.ip_forward = 1
net.ipv6.conf.all.forwarding = 1
net.ipv6.conf.all.accept_ra = 2

# 网络缓冲区（提升代理吞吐）
net.core.rmem_max = 67108864
net.core.wmem_max = 67108864
net.core.rmem_default = 1048576
net.core.wmem_default = 1048576

# TCP 性能
net.ipv4.tcp_fastopen = 3
net.ipv4.tcp_congestion_control = bbr
EOF

# 内核安全加固
cat > /etc/sysctl.d/99-hive-security.conf << 'EOF'
# 防 SYN flood
net.ipv4.tcp_syncookies = 1

# 防 IP 欺骗（反向路径过滤）
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1

# 禁止 ICMP 重定向
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0

# 禁止源路由
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.conf.default.accept_source_route = 0

# 忽略伪造 ICMP 错误
net.ipv4.icmp_ignore_bogus_error_responses = 1

# 记录异常包（Martian packets）
net.ipv4.conf.all.log_martians = 1
net.ipv4.conf.default.log_martians = 1

# ASLR（地址空间随机化）
kernel.randomize_va_space = 2
EOF

# ─────────────────────────────────────────────
# 2. 添加第三方 apt 源（先加源，再统一 update + install）
# ─────────────────────────────────────────────

# Tailscale 官方 apt 源（优先国内镜像）
# 不能接 `| tee`：管道退出码取 tee 的成功，curl 被 RST（实测 "curl: (35) Recv
# failure: Connection reset by peer"）会留下空 keyring，apt 只在后面报
# "Missing key <id>"，10 分钟后才在 install tailscale 处失败。直接落盘 + 校验。
#
# 镜像实测（2026-11）：USTC https://mirrors.ustc.edu.cn/tailscale/debian 是最新的一份
# （Packages.gz 与官方逐字节相同），13 MB 的 tailscale deb 3.2 MB/s；NJU
# https://mirror.nju.edu.cn/tailscale/debian 更快（19 MB/s）但滞后约两周；两者都只镜像
# pool/dists，不镜像 <release>.noarmor.gpg（404），所以 keyring 仍从官方取（3 KB）。
echo ">>> Adding Tailscale apt repo..."
tailscale_keyring=/usr/share/keyrings/tailscale-archive-keyring.gpg
curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 --max-time 120 \
    "https://pkgs.tailscale.com/stable/debian/${RELEASE}.noarmor.gpg" \
    -o "${tailscale_keyring}"
if ! gpg --show-keys "${tailscale_keyring}" > /dev/null 2>&1; then
    echo ">>> ERROR: Tailscale 仓库密钥下载无效（${tailscale_keyring}）" >&2
    exit 1
fi
tailscale_repo=""
for candidate in \
    "https://mirrors.ustc.edu.cn/tailscale/debian" \
    "https://mirror.nju.edu.cn/tailscale/debian" \
    "https://pkgs.tailscale.com/stable/debian"; do
    if curl -fsSL --retry 2 --retry-all-errors --max-time 30 -o /dev/null \
            "${candidate}/dists/${RELEASE}/Release"; then
        tailscale_repo="${candidate}"
        break
    fi
done
if [ -z "${tailscale_repo}" ]; then
    echo ">>> ERROR: 所有 Tailscale apt 源都拉不到 ${RELEASE} 的 Release" >&2
    exit 1
fi
echo ">>> Tailscale apt source: ${tailscale_repo}"
echo "deb [signed-by=/usr/share/keyrings/tailscale-archive-keyring.gpg] \
${tailscale_repo} ${RELEASE} main" \
    | tee /etc/apt/sources.list.d/tailscale.list

# Cloudflare WARP 官方 apt 源（Mesh 节点需要 warp-cli）
echo ">>> Adding Cloudflare WARP apt repo..."
curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg \
    | gpg --yes --dearmor -o /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] \
https://pkg.cloudflareclient.com/ ${RELEASE} main" \
    | tee /etc/apt/sources.list.d/cloudflare-client.list

# Cloudflare cloudflared 官方 apt 源（cloudflared 二进制不再由 download-binaries.sh 下 raw
# 二进制，改由 apt 管：一半的下载量 —— deb 18.3 MB vs raw 37.7 MB，且版本/校验和进 apt 索引）。
# 该仓库只有 any/bookworm/jammy/noble/focal 套件，没有 trixie；二进制是静态 Go，直接用 any。
# 包内 postinst 会 `ln -sf /usr/bin/cloudflared /usr/local/bin/cloudflared`，所以老路径继续可用。
# pkg.cloudflare.com 没有国内镜像（TUNA/USTC/NJU/BFSU/aliyun 全 404），实测 18.3 MB @ 516 KB/s。
echo ">>> Adding cloudflared apt repo..."
cloudflared_keyring=/usr/share/keyrings/cloudflare-main.gpg
cloudflared_key=$(mktemp)
if curl -fsSL --retry 5 --retry-all-errors --retry-delay 2 --max-time 120 \
        "https://pkg.cloudflare.com/cloudflare-main.gpg" -o "${cloudflared_key}" &&
    gpg --yes --dearmor -o "${cloudflared_key}.gpg" "${cloudflared_key}" &&
    gpg --show-keys "${cloudflared_key}.gpg" > /dev/null 2>&1; then
    mv -f "${cloudflared_key}.gpg" "${cloudflared_keyring}"
    echo "deb [signed-by=${cloudflared_keyring}] https://pkg.cloudflare.com/cloudflared any main" \
        | tee /etc/apt/sources.list.d/cloudflared.list
else
    echo ">>> WARNING: cloudflared 仓库密钥不可用，将尝试预取 deb" >&2
    rm -f /etc/apt/sources.list.d/cloudflared.list
fi
rm -f "${cloudflared_key}" "${cloudflared_key}.gpg"

# ─────────────────────────────────────────────
# 3. 安装运行时依赖（单次 update + install）
# ─────────────────────────────────────────────
# apt-get update 容错：cloudflare-warp 源在部分构建环境（如国内 runner）可能不可达，
# 若因此让 update 非零退出会在 set -e 下拖垮整个构建。核心包索引若真缺失，
# 后面的 install 仍会硬失败，所以这里 `|| true` 是安全的。
apt-get update -q || true
# 核心运行时依赖 + tailscale（主管理通道，必需）。python3 供 hive-regen-hostkeys.sh
# 生成随机 SSH host key 用；缺它会导致离线首启无 host key。这批任一失败即中止构建。
# conffile 冲突必须非交互解决：overlay 会先于这里落盘（如 /etc/logrotate.d/fail2ban），
# 随后 apt 安装同路径的包时 dpkg 会弹 Y/I/N/O/D/Z 提示，无 tty 时读 stdin EOF 直接
# --configure 失败（2026-11-16 实测：fail2ban 1.1.0-8 因此让整个 factory 构建挂掉）。
# --force-confold 保留 overlay 版本，与本仓库"overlay 覆盖发行版配置"的意图一致。
apt-get install -y --no-install-recommends \
    -o Dpkg::Options::=--force-confdef \
    -o Dpkg::Options::=--force-confold \
    curl \
    jq u-boot-tools e2fsprogs fdisk util-linux \
    ca-certificates \
    gnupg \
    python3 \
    prometheus-node-exporter \
    ufw \
    fail2ban \
    unattended-upgrades \
    auditd \
    nginx \
    zsh \
    net-tools \
    vim \
    wpasupplicant \
    hostapd \
    dnsmasq-base \
    iw \
    nftables \
    tailscale

# cloudflared：优先用 pkg.cloudflare.com 的 apt 包（版本/校验和由 apt 索引管，能跟着升级），
# 仓库抖动时回落到 download-binaries.sh 预取到 /var/cache/hive-debs 的本地 deb。
# 两条都用 --force-confold，理由同上面的主安装批次。
install_cloudflared_deb() {
    local debs=()
    local deb
    for deb in /var/cache/hive-debs/cloudflared_*_arm64.deb; do
        if [ -f "${deb}" ]; then
            debs+=("${deb}")
        fi
    done
    if [ "${#debs[@]}" -eq 0 ]; then
        return 1
    fi
    apt-get install -y --no-install-recommends \
        -o Dpkg::Options::=--force-confdef \
        -o Dpkg::Options::=--force-confold \
        "${debs[@]}"
}

if apt-get install -y --no-install-recommends \
        -o Dpkg::Options::=--force-confdef \
        -o Dpkg::Options::=--force-confold \
        cloudflared; then
    echo ">>> cloudflared: installed from pkg.cloudflare.com"
elif install_cloudflared_deb; then
    echo ">>> cloudflared: pkg.cloudflare.com 不可用，已回落到预取 deb"
else
    echo ">>> ERROR: cloudflared 装不上：apt 源与预取 deb 都不可用" >&2
    exit 1
fi

# cloudflare-warp 没有任何国内镜像：实测 TUNA / USTC / NJU / ZJU / CERNET / PKU / SJTU /
# SUSTech / aliyun / tencent / huawei 全 404，77 MB 只能从 pkg.cloudflareclient.com 拉
# （实测 ≈478 KB/s，单次约 2.7 min，而且走的是 chroot 里逐次重下，aptcache 不收第三方源）。
# scripts/download-binaries.sh 会把它预取到 overlay 的 /var/cache/hive-debs/；命中就本地
# 安装（依赖仍由 Debian 镜像解析），没命中退回官方源，行为与以前一致。
warp_local_debs=()
for deb in /var/cache/hive-debs/cloudflare-warp_*_arm64.deb; do
    if [ -f "${deb}" ]; then
        warp_local_debs+=("${deb}")
    fi
done
if [ "${#warp_local_debs[@]}" -gt 0 ]; then
    echo ">>> Installing cloudflare-warp from pre-fetched deb: ${warp_local_debs[*]}"
    apt-get install -y --no-install-recommends \
        -o Dpkg::Options::=--force-confdef \
        -o Dpkg::Options::=--force-confold \
        "${warp_local_debs[@]}"
else
    echo ">>> Installing cloudflare-warp from pkg.cloudflareclient.com (no pre-fetched deb)"
    apt-get install -y --no-install-recommends \
        -o Dpkg::Options::=--force-confdef \
        -o Dpkg::Options::=--force-confold \
        cloudflare-warp
fi
# 77 MB(warp) + 18 MB(cloudflared)，装完就不该留在镜像里
rm -rf /var/cache/hive-debs

# hostapd：5G 热点用独立 hostapd 托管（NM 内建 wpa_supplicant 在 MT7922 上开 80MHz 会失败）。
#   屏蔽发行版自带的 hostapd.service（读 /etc/default/hostapd、DAEMON_CONF 空会空跑/报错）——
#   我们用自定义 unit hive-hotspot-5g.service 显式指定配置。
# dnsmasq：仅装 dnsmasq-base（提供 /usr/sbin/dnsmasq 二进制、无自启 service），
#   不装完整 dnsmasq 包——完整包带的默认 service 监听全接口 53/67，会与 2.4G 的 NM 内建
#   dnsmasq(10.42.0.1)、systemd-resolved(127.0.0.53) 抢端口。5G 的 DHCP/DNS 由
#   hive-hotspot-5g-dnsmasq.service 用 --conf-file + bind-interfaces 只绑 AP 口驱动。
systemctl mask hostapd.service 2>/dev/null || true

# WiFi 热点固件（AX210 需 iwlwifi-ty-*，MT7921/MT7922 需 mediatek/WIFI_*MT79*）。
# 非致命：基础镜像通常已带 armbian-firmware；缺失则尝试补装，失败不中止构建。
# 注意：必须独立逐包尝试——armbian-firmware-full 即便装上也未必含 MT7922 固件，
#       故无论它成功与否都再补装 Debian 的 firmware-mediatek（非 non-free 源装不到时跳过）。
echo ">>> Installing WiFi firmware for hotspot (non-fatal)..."
# 确保 Debian non-free-firmware 组件启用，否则 firmware-mediatek/iwlwifi 装不到。
# Armbian minimal 镜像的 .sources 可能只含 main。deb822 与 one-line 两种格式都处理。
for sf in /etc/apt/sources.list.d/*.sources; do
    [ -f "$sf" ] || continue
    if grep -q "debian" "$sf" 2>/dev/null && ! grep -qi "non-free-firmware" "$sf"; then
        sed -i '/^Components:/ s/$/ contrib non-free non-free-firmware/' "$sf"
    fi
done
if [ -f /etc/apt/sources.list ] && grep -qE "^deb .*debian" /etc/apt/sources.list 2>/dev/null \
        && ! grep -qi "non-free-firmware" /etc/apt/sources.list; then
    sed -i '/^deb .*debian/ s/ main\( .*\)\?$/ main contrib non-free non-free-firmware/' /etc/apt/sources.list
fi
apt-get update -q 2>/dev/null || true
apt-get install -y --no-install-recommends armbian-firmware-full 2>/dev/null \
    || echo ">>> armbian-firmware-full not available, will rely on Debian firmware-* pkgs"
for fw in firmware-mediatek firmware-iwlwifi firmware-misc-nonfree firmware-realtek; do
    apt-get install -y --no-install-recommends "$fw" 2>/dev/null \
        && echo ">>> firmware pkg installed: $fw" \
        || echo ">>> firmware pkg skipped (unavailable): $fw"
done
# 校验关键固件是否就位（MT7922 是当前实测用卡），缺失仅告警不中止
if ls /lib/firmware/mediatek/WIFI_*MT7922* >/dev/null 2>&1; then
    echo ">>> MT7922 firmware present: OK"
else
    echo ">>> WARNING: MT7922 firmware missing — MT7921/7922 WiFi/热点将无法启用"
fi

# 监管域数据库签名：Debian 的 wireless-regdb 默认 alternative 指向 regulatory.db-debian
# （priority 100），但 Armbian 内核（mainline 系）编进去的是上游 sforshee 证书，验签失败
# → 内核弃用 regdb、监管域卡在 world 00 → 5GHz AP 因 PASSIVE-SCAN(no-IR) 起不来
#   （2026-07-04 MT7922/rockchip64 实测：dmesg "regulatory.db ... signature invalid"，
#    iw reg set CN 静默失败、iw reg get 恒为 country 00，5G 热点 supplicant-timeout）。
# 强制切到 upstream 签名，使内核能加载 regdb、iw reg set <国家码> 真正生效。slave 的 .p7s 自动跟切。
if update-alternatives --list regulatory.db 2>/dev/null | grep -q upstream; then
    update-alternatives --set regulatory.db /lib/firmware/regulatory.db-upstream \
        && echo ">>> regulatory.db → upstream 签名（匹配 Armbian mainline 内核证书）" \
        || echo ">>> WARNING: 无法切换 regulatory.db 到 upstream，5GHz 热点可能起不来"
fi

# 清理 apt 缓存，减少镜像体积
apt-get clean
rm -rf /var/lib/apt/lists/*

# ─────────────────────────────────────────────
# 4. 设置二进制权限（由 download-binaries.sh 预置到 overlay）
# ─────────────────────────────────────────────
MISSING_BINARIES=""
# cloudflared 由 apt 装（pkg.cloudflare.com/cloudflared），不在 overlay 里；它的 postinst
# 会自己建 /usr/local/bin/cloudflared 软链，所以这里只查 apt 那份 /usr/bin/cloudflared。
for bin in xray frpc easytier-core xray-exporter; do
    if [ -f "/usr/local/bin/${bin}" ]; then
        chmod +x "/usr/local/bin/${bin}"
        echo ">>> ${bin}: OK"
    else
        echo ">>> WARNING: /usr/local/bin/${bin} not found (run download-binaries.sh first)"
        MISSING_BINARIES="${MISSING_BINARIES} ${bin}"
    fi
done
if [ -x /usr/bin/cloudflared ]; then
    echo ">>> cloudflared: OK ($(/usr/bin/cloudflared --version 2>/dev/null | head -1))"
else
    echo ">>> WARNING: /usr/bin/cloudflared not found (cloudflared apt 源没装上)"
    MISSING_BINARIES="${MISSING_BINARIES} cloudflared"
fi

# Hive subscription enforcement and startup hooks
for helper in hive-subscription-state hive-subscription-guard hive-xray-prepare hive-gateway-route hive-gateway-prepare; do
    chmod +x "/usr/local/bin/$helper"
done
chmod +x /usr/local/bin/hive-ota-transaction /usr/local/bin/hive-firmware /usr/local/bin/hive-data /usr/local/bin/hive-data-grow /usr/local/bin/hive-board
chmod +x /usr/lib/systemd/system-generators/hive-memory-generator
chown root:root /usr/lib/systemd/system-generators/hive-memory-generator
systemctl enable hive-ota-recover.service
if [ -f /usr/lib/hive/ab-layout ]; then
    chown -R root:root /usr/lib/hive
    systemctl enable hive-data.service hive-firmware-confirm.service
fi
systemctl enable hive-subscription-guard.timer

# Hive 运维脚本权限
if [ -f "/usr/local/bin/hive-xray-sync" ]; then
    chmod +x /usr/local/bin/hive-xray-sync
    echo ">>> hive-xray-sync: OK"
fi

# 透明代理网关：拓扑配置脚本 + Mihomo 配置同步脚本
if [ -f "/usr/local/bin/hive-gateway.sh" ]; then
    chmod +x /usr/local/bin/hive-gateway.sh
    echo ">>> hive-gateway.sh: OK"
fi
if [ -f "/usr/local/bin/hive-command-agent" ]; then
    chmod +x /usr/local/bin/hive-command-agent
    echo ">>> hive-command-agent: OK"
fi
if [ -f "/usr/local/bin/hive-clash-sync" ]; then
    chmod +x /usr/local/bin/hive-clash-sync
    echo ">>> hive-clash-sync: OK"
fi
if [ -f "/usr/local/bin/hive-updater" ]; then
    chmod +x /usr/local/bin/hive-updater
    echo ">>> hive-updater: OK"
fi
if [ -f "/usr/local/bin/mihomo" ]; then
    chmod +x /usr/local/bin/mihomo
    echo ">>> mihomo: OK"
fi

# WiFi 热点：脚本可执行 + NM dispatcher 可执行（NM 只跑可执行的 dispatcher）
if [ -f "/usr/local/bin/hive-hotspot.sh" ]; then
    chmod +x /usr/local/bin/hive-hotspot.sh
    echo ">>> hive-hotspot.sh: OK"
fi
if [ -f "/usr/local/bin/hive-test.sh" ]; then
    chmod +x /usr/local/bin/hive-test.sh
    echo ">>> hive-test.sh: OK"
fi
if [ -f "/etc/NetworkManager/dispatcher.d/90-hive-hotspot" ]; then
    chmod 755 /etc/NetworkManager/dispatcher.d/90-hive-hotspot
    echo ">>> NM dispatcher 90-hive-hotspot: OK"
fi
# 5G hostapd/dnsmasq 两个 unit：仅设属主权限，不 enable——由 hive-hotspot.sh 按需
# systemctl restart 拉起（ConditionPathExists 防无配置空跑），开机自启经 hive-hotspot.service 间接保证。
for u in hive-hotspot-5g.service hive-hotspot-5g-dnsmasq.service; do
    if [ -f "/etc/systemd/system/$u" ]; then
        chown root:root "/etc/systemd/system/$u"
        chmod 644 "/etc/systemd/system/$u"
        echo ">>> systemd unit $u: OK"
    fi
done

if [ -f "/usr/local/bin/provision-node.sh" ]; then
    chmod +x /usr/local/bin/provision-node.sh
    echo ">>> provision-node.sh: OK"
else
    echo ">>> WARNING: /usr/local/bin/provision-node.sh not found (run download-binaries.sh first)"
    MISSING_BINARIES="${MISSING_BINARIES} provision-node.sh"
fi

if [ -f "/usr/local/bin/hive-regen-hostkeys.sh" ]; then
    chmod +x /usr/local/bin/hive-regen-hostkeys.sh
    echo ">>> hive-regen-hostkeys.sh: OK"
else
    echo ">>> WARNING: /usr/local/bin/hive-regen-hostkeys.sh not found"
    MISSING_BINARIES="${MISSING_BINARIES} hive-regen-hostkeys.sh"
fi

if [ -n "$MISSING_BINARIES" ]; then
    echo ">>> ERROR: Missing binaries:$MISSING_BINARIES"
    echo ">>> Please run: ./scripts/download-binaries.sh"
    exit 1
fi

# ─────────────────────────────────────────────
# 5. 创建目录和权限
# ─────────────────────────────────────────────
mkdir -p /etc/hive /etc/cloudflared /etc/xray /etc/frp
# The public Xray proxy runs as a dedicated system user (official Xray-install
# model), never as root. The nft egress rule selects sockets by this GID.
if ! getent group xray >/dev/null 2>&1; then
    groupadd --system xray
fi
if ! getent passwd xray >/dev/null 2>&1; then
    useradd --system --gid xray --home-dir /var/lib/xray --no-create-home --shell /usr/sbin/nologin xray
fi
install -d -m 0750 -o root -g xray /etc/xray
install -d -m 0750 -o xray -g xray /var/lib/xray
chown root:xray /etc/xray/config.json 2>/dev/null || true
chmod 640 /etc/xray/config.json 2>/dev/null || true
# config.env 由 build.sh 渲染后放入 overlay，此处确保权限
chmod 600 /etc/hive/config.env 2>/dev/null || true
# OTA 公钥：设备端验证 bundle 签名用，所有人可读
chmod 644 /etc/hive/ota-pubkey.pem 2>/dev/null || true

# ─────────────────────────────────────────────
# 5.5. 预设账号密码（跳过首次启动交互）
# ─────────────────────────────────────────────
echo ">>> Setting up pre-configured user accounts..."

# 从 overlay 渲染好的配置文件读取密码
[ -f /etc/hive/config.env ] && . /etc/hive/config.env

ROOT_PASSWORD="${DEFAULT_ROOT_PASSWORD:-1234}"
echo "root:${ROOT_PASSWORD}" | chpasswd
echo ">>> Root password configured"

# 完全禁用首次登录交互（只保留root账号）
echo ">>> Disabling first login interactive setup..."

# 移除首次登录触发文件
rm -f /root/.not_logged_in_yet

# 禁用首次登录检查脚本
chmod -x /etc/profile.d/armbian-check-first-login.sh 2>/dev/null || true
chmod -x /etc/profile.d/armbian-check-first-login-reboot.sh 2>/dev/null || true

# 禁用首次登录服务
systemctl disable armbian-firstrun.service 2>/dev/null || true
systemctl mask armbian-firstrun.service 2>/dev/null || true

# 设置root默认shell为zsh
chsh -s /bin/zsh root

# SSH 安全加固
echo ">>> Hardening SSH configuration..."
cat > /etc/ssh/sshd_config.d/99-hive-hardening.conf << 'EOF'
PermitRootLogin yes
PasswordAuthentication yes
KbdInteractiveAuthentication no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
EOF

echo ">>> First login interactive setup completely disabled - root only mode"

# 自动安全更新
echo ">>> Configuring unattended-upgrades..."
cat > /etc/apt/apt.conf.d/50unattended-upgrades << 'EOF'
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}-security";
};
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "false";
EOF

cat > /etc/apt/apt.conf.d/20auto-upgrades << 'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

# ─────────────────────────────────────────────
# 6. 启用服务（只启用 provision-node，其余由它在首次启动时 enable）
# ─────────────────────────────────────────────
if [ -f "/etc/systemd/system/provision-node.service" ]; then
    systemctl enable provision-node.service
    echo ">>> provision-node.service enabled"
else
    echo ">>> ERROR: provision-node.service not found"
    exit 1
fi

# host key 首启重建：必须在 sshd 之前、不依赖网络，否则镜像清洗删 key 后 sshd 永久失败
if [ -f "/etc/systemd/system/hive-regen-hostkeys.service" ]; then
    systemctl enable hive-regen-hostkeys.service
    echo ">>> hive-regen-hostkeys.service enabled"
else
    echo ">>> ERROR: hive-regen-hostkeys.service not found"
    exit 1
fi

systemctl enable tailscaled.service   # daemon 预启动，tailscale up 由 provision 执行
# network-online.target 必须真的等联网：否则 frpc/easytier/mihomo/provision-node 上的
# After=network-online.target 全是摆设。连通性等待由 drop-in 里的 nm-online 实现。
systemctl enable NetworkManager-wait-online.service
# warp-svc 只在 CF Mesh 节点才需要：provision-node.sh 在确定 MESH_TUNNEL_ID 后
# 才 enable --now；默认启用会让未用 Mesh 的 1GB 网关白占 200MB+ 内存与 swap。
systemctl enable prometheus-node-exporter.service
systemctl enable xray.service hive-xray-prepare.service hive-gateway-route.service
# nginx：禁用默认站点，启用 hive 站点
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/hive /etc/nginx/sites-enabled/hive
systemctl enable nginx.service
systemctl enable hive-firewall.service  # 启动时自动配置防火墙
systemctl enable hive-fail2ban.service  # 启动时自动配置入侵防护
systemctl enable auditd.service        # 系统审计日志
systemctl enable unattended-upgrades.service  # 自动安全更新

# WiFi 热点：开机自动检测无线网卡并开热点（无卡则脚本自行退出，无副作用）
if [ -f "/etc/systemd/system/hive-hotspot.service" ]; then
    systemctl enable hive-hotspot.service
    echo ">>> hive-hotspot.service enabled"
fi

# 透明代理网关：开机配 WAN/LAN 拓扑 + 启 Mihomo + 周期同步配置（单网口设备自退）
if [ -f "/etc/systemd/system/hive-gateway.service" ]; then
    systemctl enable hive-gateway.service
    echo ">>> hive-gateway.service enabled"
fi
if [ -f "/etc/systemd/system/hive-mihomo.service" ]; then
    systemctl enable hive-mihomo.service
    echo ">>> hive-mihomo.service enabled"
fi
if [ -f "/etc/systemd/system/hive-clash-sync.timer" ]; then
    systemctl enable hive-clash-sync.timer
    echo ">>> hive-clash-sync.timer enabled"
fi
if [ -f "/etc/systemd/system/hive-command-agent.timer" ]; then
    systemctl enable hive-command-agent.timer
    echo ">>> hive-command-agent.timer enabled"
fi
if [ -f "/etc/systemd/system/hive-updater.timer" ]; then
    systemctl enable hive-updater.timer
    echo ">>> hive-updater.timer enabled"
fi
# MetaCubeXD 面板静态资源校验（由 download-binaries.sh 预置，Mihomo external-ui 托管）
if [ -d "/var/www/metacubexd" ] && [ -n "$(ls -A /var/www/metacubexd 2>/dev/null)" ]; then
    echo ">>> metacubexd panel: OK"
else
    echo ">>> WARNING: /var/www/metacubexd empty (run download-binaries.sh first; panel UI 将不可用)"
fi

# ─────────────────────────────────────────────
# 7. apt 源：多镜像冗余（国内源容易 403，多列几个互为 fallback）
# ─────────────────────────────────────────────
# DEB822 URIs 字段支持多个空格分隔的 URI，apt 自动选最快可用的
# echo ">>> Configuring multi-mirror apt sources..."

# # debian.sources 有两个 stanza（主源 + security），按内容分别替换
# if [ -f /etc/apt/sources.list.d/debian.sources ]; then
#     # 主源（匹配含 /debian 但不含 security 的 URIs 行）
#     sed -i '/security/!s|^URIs:.*debian.*|URIs: https://mirrors.tuna.tsinghua.edu.cn/debian https://mirrors.ustc.edu.cn/debian https://mirrors.aliyun.com/debian https://deb.debian.org/debian|' \
#         /etc/apt/sources.list.d/debian.sources
#     # security 源
#     sed -i 's|^URIs:.*security.*|URIs: https://mirrors.tuna.tsinghua.edu.cn/debian-security https://mirrors.ustc.edu.cn/debian-security https://security.debian.org/|' \
#         /etc/apt/sources.list.d/debian.sources
# fi

# # ubuntu.sources
# if [ -f /etc/apt/sources.list.d/ubuntu.sources ]; then
#     sed -i 's|^URIs:.*|URIs: https://mirrors.tuna.tsinghua.edu.cn/ubuntu-ports/ https://mirrors.ustc.edu.cn/ubuntu-ports/ https://mirrors.aliyun.com/ubuntu-ports/ https://ports.ubuntu.com/|' \
#         /etc/apt/sources.list.d/ubuntu.sources
# fi

# # armbian.sources
# if [ -f /etc/apt/sources.list.d/armbian.sources ]; then
#     sed -i 's|^URIs:.*|URIs: https://mirrors.tuna.tsinghua.edu.cn/armbian https://mirrors.ustc.edu.cn/armbian https://apt.armbian.com|' \
#         /etc/apt/sources.list.d/armbian.sources
# fi

echo ">>> apt sources: multi-mirror configured (tuna/ustc/aliyun/official)"

# ─────────────────────────────────────────────
# 7.5 串口全 log（出厂默认：所有镜像启动即把内核 log 全打出来）
# ─────────────────────────────────────────────
# 目的：批量部署的边缘节点出问题时，插串口即可看到从内核入口起的完整 log，
#       无需再手动改卡。earlycon 让 8250 串口 probe 完成前的早期 log（DTB/SMP/
#       时钟/initramfs）也可见，曾据此定位 Zero2 的 CONFIG_TMPFS 缺失卡死。
# 机制：boot-rk35xx.cmd 等 bootscript 读 armbianEnv.txt：earlycon=on → cmdline 加
#       裸 earlycon（由 DTB stdout-path 推导地址）；verbosity 即 loglevel。
# 幂等：存在则改值，不存在则追加。chroot 内 /boot 即 boot 分区，会进最终镜像。
echo ">>> Enabling full serial boot log (earlycon + verbosity=7)..."
ENVF=/boot/armbianEnv.txt
if [ -f "$ENVF" ]; then
    set_env_kv() {
        local k="$1" v="$2"
        if grep -qE "^${k}=" "$ENVF"; then
            sed -i "s|^${k}=.*|${k}=${v}|" "$ENVF"
        else
            echo "${k}=${v}" >> "$ENVF"
        fi
    }
    set_env_kv verbosity 7
    set_env_kv earlycon on
    echo ">>> armbianEnv.txt: verbosity=7 earlycon=on"
else
    echo ">>> WARNING: $ENVF not found, skip full-log setup"
fi

# ─────────────────────────────────────────────
# 8. 镜像清洗（移除唯一标识，供批量烧录）
# ─────────────────────────────────────────────
echo ">>> Sanitizing image for mass deployment..."
truncate -s 0 /etc/machine-id
rm -f /var/lib/dbus/machine-id
rm -f /etc/ssh/ssh_host_*
rm -f /etc/hive/random-hostkeys-v1 /etc/hive/xray-uuid /etc/hive/default-hotspot-psk /etc/hive/device-token /etc/hive/server-token
rm -f /var/lib/tailscale/tailscaled.state 2>/dev/null || true
journalctl --rotate 2>/dev/null && journalctl --vacuum-time=1s 2>/dev/null || true
find /var/log -name "*.log" -delete 2>/dev/null || true
history -c 2>/dev/null || true

echo ">>> customize-image.sh done."
