import type { Locale } from '@/lib/locale';

/**
 * Public docs page content (`/docs`).
 *
 * Two user journeys share one guide:
 *  - Path A: no Hive device — plan + subscription link + proxy client.
 *  - Path B: owns a Hive gateway — plan + claimed device + gateway features.
 *
 * Both locales are typed by `DocsContent` so a missing translation is a
 * compile error rather than a silent fallback.
 */

export type DocsSectionId =
  | 'overview'
  | 'start'
  | 'plans'
  | 'subscription'
  | 'devices'
  | 'tickets'
  | 'account'
  | 'faq';

export type DocsPathKey = 'a' | 'b';

export interface DocsStep {
  title: string;
  body: string;
}

export interface DocsCard {
  title: string;
  body: string;
}

export interface DocsFaq {
  question: string;
  answer: string;
  /** Present for questions specific to one usage path. */
  path?: DocsPathKey;
}

export interface DocsScreenshot {
  src: string;
  alt: string;
  caption: string;
}

export interface DocsTocItem {
  id: DocsSectionId;
  label: string;
  /** Marks the two path-specific sections so the TOC can badge them. */
  path?: DocsPathKey;
}

export interface DocsPathCard {
  label: string;
  title: string;
  desc: string;
  points: string[];
  cta: string;
  href: string;
}

export interface DocsContent {
  meta: {
    title: string;
    description: string;
  };
  brand: string;
  paths: {
    aLabel: string;
    bLabel: string;
  };
  header: {
    pageName: string;
    customerLogin: string;
    language: string;
    skipToContent: string;
    tocLabel: string;
  };
  hero: {
    title: string;
    subtitle: string;
    portalCta: string;
    loginCta: string;
    illustrationAlt: string;
  };
  toc: DocsTocItem[];
  overview: {
    number: string;
    title: string;
    lead: string;
    pathsTitle: string;
    paths: { a: DocsPathCard; b: DocsPathCard };
    flowTitle: string;
    flowAriaLabel: string;
    flowFork: { label: string; a: string; b: string };
    flowCaption: string;
    flow: DocsStep[];
    stepsTitle: string;
    steps: DocsStep[];
    noteTitle: string;
    note: string;
  };
  start: {
    number: string;
    title: string;
    lead: string;
    stepsTitle: string;
    steps: DocsStep[];
    screenshots: {
      login: DocsScreenshot;
      register: DocsScreenshot;
    };
    rulesTitle: string;
    rules: string[];
  };
  plans: {
    number: string;
    title: string;
    lead: string;
    includedTitle: string;
    included: DocsCard[];
    purchaseTitle: string;
    purchaseSteps: DocsStep[];
    renewalTitle: string;
    renewalRules: string[];
    statusTitle: string;
    statusColumns: [string, string, string];
    statuses: { name: string; code: string; desc: string }[];
    detailTitle: string;
    detailFields: string[];
    paymentTitle: string;
    paymentBody: string;
  };
  subscription: {
    number: string;
    title: string;
    lead: string;
    cardTitle: string;
    cardFields: DocsCard[];
    directionTitle: string;
    directions: {
      name: string;
      badge: string;
      desc: string;
      clashPath: string;
      vlessPath: string;
    }[];
    clientsTitle: string;
    clients: DocsCard[];
    stepsTitle: string;
    stepsAriaLabel: string;
    steps: DocsStep[];
    securityTitle: string;
    securityBody: string;
    trafficTitle: string;
    trafficBody: string;
  };
  devices: {
    number: string;
    title: string;
    lead: string;
    claimTitle: string;
    claimSteps: DocsStep[];
    screenshot: DocsScreenshot;
    lifecycleTitle: string;
    lifecycleAriaLabel: string;
    lifecycle: string[];
    onceTitle: string;
    onceNote: string;
    fieldsTitle: string;
    fieldsColumns: [string, string];
    fields: DocsCard[];
    actionsTitle: string;
    actions: DocsCard[];
    hotspotTitle: string;
    hotspotBody: string;
    servicesTitle: string;
    servicesBody: string;
  };
  tickets: {
    number: string;
    title: string;
    lead: string;
    screenshot: DocsScreenshot;
    createTitle: string;
    createSteps: DocsStep[];
    toolbarTitle: string;
    toolbar: string[];
    shortcutsTitle: string;
    shortcuts: DocsCard[];
    statusTitle: string;
    statusColumns: [string, string, string];
    statuses: { name: string; code: string; desc: string }[];
    detailTitle: string;
    detailBody: string;
    tipsTitle: string;
    tips: string[];
  };
  account: {
    number: string;
    title: string;
    lead: string;
    cardsTitle: string;
    cards: DocsCard[];
    navHintsTitle: string;
    navHints: DocsCard[];
  };
  faq: {
    number: string;
    title: string;
    lead: string;
    items: DocsFaq[];
  };
  footer: {
    tagline: string;
    linksTitle: string;
    links: { label: string; href: string }[];
    copyright: string;
    note: string;
  };
}

/** Screenshot intrinsic dimensions (2x captures: 2560×1600). */
export const DOCS_SCREENSHOT_SIZE = { width: 2560, height: 1600 } as const;

export const DOCS_SCREENSHOT_SRC = {
  login: '/docs/portal-login.png',
  register: '/docs/portal-register.png',
  ticketEditor: '/docs/portal-ticket-editor.png',
  deviceClaim: '/docs/portal-device-claim.png',
} as const;

const zh: DocsContent = {
  meta: {
    title: 'Hive 使用文档 · 使用指南',
    description:
      'Hive 使用文档：注册登录、套餐与订单、订阅链接与代理客户端、Hive 网关设备认领与使用、工单支持、账户与邀请、常见问题。',
  },
  brand: 'Hive',
  paths: {
    aLabel: '路径 A',
    bLabel: '路径 B',
  },
  header: {
    pageName: '使用文档',
    customerLogin: '客户登录',
    language: '语言',
    skipToContent: '跳到正文',
    tocLabel: '目录',
  },
  hero: {
    title: 'Hive 使用指南',
    subtitle:
      '注册、套餐、订阅链接、设备认领与工单支持 —— 按你的使用方式，找到对应的上手路径。',
    portalCta: '进入客户门户',
    loginCta: '客户登录',
    illustrationAlt: 'Hive 节点网络示意图',
  },
  toc: [
    { id: 'overview', label: '总览与两条路径' },
    { id: 'start', label: '注册与登录' },
    { id: 'plans', label: '套餐与订单' },
    { id: 'subscription', label: '订阅链接与客户端', path: 'a' },
    { id: 'devices', label: '设备认领与网关使用', path: 'b' },
    { id: 'tickets', label: '工单支持' },
    { id: 'account', label: '账户、公告与邀请' },
    { id: 'faq', label: '常见问题' },
  ],
  overview: {
    number: '01',
    title: '总览与两条路径',
    lead: 'Hive 有两条上手路径：不买设备，用订阅链接配合代理客户端；或者使用 Hive 网关设备，让整个网络自动分流。先看看你属于哪一种。',
    pathsTitle: '先选一条路径',
    paths: {
      a: {
        label: '路径 A',
        title: '我没有购买 Hive 设备',
        desc: '只购买套餐，用自己喜欢的代理客户端接入：复制订阅链接，导入 Clash 系或 VLESS 客户端即可。',
        points: [
          '复制 Clash / VLESS 订阅链接',
          '导入 Clash Verge、Mihomo、Shadowrocket、v2rayN 等客户端',
          '续费或换套餐后在客户端刷新订阅',
        ],
        cta: '查看订阅链接与客户端用法',
        href: '#subscription',
      },
      b: {
        label: '路径 B',
        title: '我已有 Hive 网关设备',
        desc: '用设备内置网关让整个网络自动分流：认领设备、下发订阅，再按需调整出口、分流方向和热点。',
        points: [
          '用认领码（XXXX-XXXX）把设备绑定到账户',
          '下发有效订阅，设备自动同步网关配置',
          '开启出口、切换分流方向、打开 Mihomo 面板与远程命令',
        ],
        cta: '查看设备认领与网关使用',
        href: '#devices',
      },
    },
    flowTitle: '整体流程',
    flowAriaLabel: '从用户到节点的使用流程示意图，第 4 步分出两条路径',
    flowFork: {
      label: '从第 4 步开始分叉：',
      a: '路径 A → 订阅链接 → 代理客户端',
      b: '路径 B → 认领设备 → Hive 网关',
    },
    flowCaption: '从下单到出网：客服确认付款后订阅生效，客户端或网关设备即可拉取配置。',
    flow: [
      { title: '用户 / 浏览器', body: '打开 Hive 门户，在浏览器里完成注册和下单。' },
      { title: 'Hive 门户', body: '客户门户：套餐、订阅、设备、订单、工单。' },
      { title: '套餐下单', body: '选择套餐并创建订单，等待客服确认付款。' },
      { title: '订阅 / 认领设备', body: '路径 A 复制订阅链接；路径 B 输入认领码绑定网关设备。' },
      { title: '客户端 / 网关', body: 'Clash / VLESS 客户端或 Hive 网关设备拉取配置。' },
      { title: '全球节点', body: '流量经对应方向的节点出口访问目标网络。' },
    ],
    stepsTitle: '三步开始',
    steps: [
      { title: '注册并登录', body: '用邮箱注册客户门户账号，登录后进入仪表盘。' },
      { title: '选购套餐', body: '在「套餐」页选择时长与流量，创建订单后联系客服确认付款。' },
      {
        title: '开始使用',
        body: '路径 A 复制订阅链接导入代理客户端；路径 B 在「我的设备」认领网关并下发订阅。',
      },
    ],
    noteTitle: '说明',
    note: '本页面仅作使用说明，不会创建订单或修改账户。',
  },
  start: {
    number: '02',
    title: '注册与登录',
    lead: '客户门户使用邮箱加密码登录。注册成功后会自动登录并进入客户门户仪表盘。',
    stepsTitle: '注册与登录步骤',
    steps: [
      { title: '打开注册页', body: '从客户登录页点击注册链接，或直接访问 /portal/register。' },
      {
        title: '填写邮箱、昵称和密码',
        body: '密码至少 8 位；注册时昵称需为 2–20 个字符（之后可在账户中心修改，最长 40 个字符）。',
      },
      {
        title: '邀请链接自动填推荐码',
        body: '通过邀请链接 /portal/register?ref=XXXX 打开注册页时，推荐码会自动填入，也可以手动移除。',
      },
      { title: '登录门户', body: '在 /portal/login 输入邮箱和密码；登录成功后进入 /portal/dashboard。' },
    ],
    screenshots: {
      login: {
        src: DOCS_SCREENSHOT_SRC.login,
        alt: 'Hive 客户门户登录页截图：邮箱、密码输入框和登录按钮',
        caption: '客户登录页：使用邮箱和密码登录。',
      },
      register: {
        src: DOCS_SCREENSHOT_SRC.register,
        alt: 'Hive 客户门户注册页截图：邮箱、昵称、密码和推荐码输入框',
        caption: '注册页：填写邮箱、昵称、密码，邀请链接会自动填好推荐码。',
      },
    },
    rulesTitle: '账号规则与安全',
    rules: [
      '密码至少 8 位；忘记密码时在登录页使用「忘记密码」，通过注册邮箱接收验证码后重置。',
      '验证码重发有 60 秒冷却时间。',
      '登录状态保存在浏览器中，在共享设备上使用完毕请从用户菜单退出登录。',
    ],
  },
  plans: {
    number: '03',
    title: '套餐与订单',
    lead: '两条路径都需要先购买套餐：套餐定义了时长、流量额度、同时在线设备数和可用节点。每个套餐在套餐页以卡片展示，点击购买会先弹出确认弹窗。',
    includedTitle: '套餐卡片包含哪些信息',
    included: [
      { title: '价格', body: '以人民币（¥）显示套餐价格。' },
      { title: '时长', body: '套餐的有效天数。' },
      { title: '流量额度', body: '套餐周期内可用的流量总量，不限量时显示为不限量。' },
      { title: '同时在线设备数', body: '同一订阅可同时在线的设备数量。' },
      { title: '不限速', body: '套餐内是否全程不限速。' },
      { title: '全部节点', body: '是否包含该方向下的全部可用节点。' },
    ],
    purchaseTitle: '购买与下单流程',
    purchaseSteps: [
      { title: '选择套餐', body: '在「套餐」页比较各套餐，点击目标套餐的「购买套餐」。' },
      { title: '确认弹窗', body: '弹窗显示所选套餐的名称与金额；取消则不会创建订单。' },
      { title: '创建订单', body: '确认后创建订单，状态为「待支付」，并跳转到「我的订单」页。' },
      {
        title: '确认付款',
        body: '联系客服确认付款；客服确认后订单变为「已支付」，订阅生效。',
      },
    ],
    renewalTitle: '续费规则',
    renewalRules: [
      '同一套餐续费，会续到原订阅上。',
      '订阅未到期时，新有效期从原到期日顺延。',
      '订阅已到期时，新有效期从付款日开始计算。',
      '续费保留当前流量额度和已用流量。',
    ],
    statusTitle: '订单状态',
    statusColumns: ['状态', '代码', '说明'],
    statuses: [
      { name: '待支付', code: 'pending', desc: '订单已创建，等待客服确认付款。' },
      { name: '已支付', code: 'paid', desc: '付款已确认，对应订阅生效。' },
      { name: '已取消', code: 'cancelled', desc: '订单已取消，不会生效。' },
      { name: '已过期', code: 'expired', desc: '订单超时未支付而过期。' },
    ],
    detailTitle: '订单详情',
    detailFields: ['订单号', '原价', '优惠码', '支付时间（未支付时显示未支付）', '创建时间与更新时间'],
    paymentTitle: '支付说明',
    paymentBody:
      '客户门户里的「去支付」按钮目前处于禁用状态（支付入口即将开放），门户内暂不支持在线支付。下单后请联系客服确认付款；客服确认后订单变为「已支付」，订阅立即生效。请勿向任何人发送账号密码或验证码。',
  },
  subscription: {
    number: '04',
    title: '路径 A：没有购买设备｜订阅链接与客户端',
    lead: '只需购买套餐，不需要任何设备：在仪表盘复制订阅链接，导入你常用的代理客户端即可使用。',
    cardTitle: '当前订阅卡片',
    cardFields: [
      { title: '状态', body: '生效中或已过期。' },
      { title: '剩余天数', body: '距离当前到期日还剩多少天。' },
      { title: '设备数', body: '套餐允许的同时在线设备数。' },
      { title: '流量配额与进度条', body: '以进度条展示已用流量占总量的比例。' },
      { title: '已用 / 总量', body: '精确的已用流量与总量数字。' },
    ],
    directionTitle: '两组独立的订阅链接：出海 / 回国',
    directions: [
      {
        name: '出海订阅',
        badge: '国内直连，其余流量走出海节点',
        desc: '适合访问境外服务：国内站点直连，其余流量走出海节点。',
        clashPath: '/api/c/<token>',
        vlessPath: '/api/c/<token>/vless',
      },
      {
        name: '回国订阅',
        badge: '国内走回国节点，其余流量直连',
        desc: '适合在境外访问国内服务：国内流量走回国节点，其余流量直连。',
        clashPath: '/api/c/<token>/domestic',
        vlessPath: '/api/c/<token>/domestic/vless',
      },
    ],
    clientsTitle: '客户端选择',
    clients: [
      {
        title: '复制 Clash 链接',
        body: '适用于 Mihomo、Clash Verge、ClashX、Shadowrocket 等 Clash 系客户端。',
      },
      {
        title: '复制 VLESS 链接',
        body: '适用于 v2rayN、NekoBox 等支持 VLESS 订阅的客户端。',
      },
    ],
    stepsTitle: '在客户端里使用订阅',
    stepsAriaLabel: '复制链接、导入客户端、刷新订阅的步骤示意图',
    steps: [
      {
        title: '复制链接',
        body: '在仪表盘对应方向上点击「复制 Clash 链接」或「复制 VLESS 链接」。',
      },
      {
        title: '导入客户端',
        body: '把链接粘贴到客户端的新建订阅 / 远程配置里，客户端会拉取节点。',
      },
      {
        title: '刷新订阅',
        body: '续费、换套餐或节点调整后，在客户端手动刷新订阅即可看到最新配置。',
      },
    ],
    securityTitle: '订阅链接等同凭证',
    securityBody:
      '任何拿到订阅链接的人都能使用你的套餐流量。请勿把链接发到群聊、截图或公开仓库；怀疑泄露时请联系客服重置。',
    trafficTitle: '流量用尽会限速',
    trafficBody:
      '达到套餐流量额度后，仪表盘会提示「流量已用尽，可能已被限速」，连接可能被限速。续费或升级套餐后恢复；续费保留当前流量额度和已用流量。',
  },
  devices: {
    number: '05',
    title: '路径 B：已购买设备｜设备认领与网关使用',
    lead: '已购买或准备使用 Hive 网关设备？用设备内置网关让整个网络自动分流：先认领设备并下发订阅，再按需调整出口、分流方向、热点与远程命令。',
    claimTitle: '认领设备',
    claimSteps: [
      {
        title: '开机获取认领码',
        body: '设备开机后屏幕（MOTD）或机身贴纸会显示形如 XXXX-XXXX 的认领码。',
      },
      { title: '在门户输入认领码', body: '打开「我的设备」→「认领设备」，输入认领码并提交。' },
      {
        title: '设备出现在列表',
        body: '认领成功后，设备出现在设备列表中，可继续管理或绑定订阅。',
      },
    ],
    screenshot: {
      src: DOCS_SCREENSHOT_SRC.deviceClaim,
      alt: 'Hive 客户门户认领设备弹窗截图：输入设备 MOTD 或贴纸上的认领码',
      caption: '认领设备弹窗：输入设备 MOTD 或贴纸上显示的认领码（形如 XXXX-XXXX）。',
    },
    lifecycleTitle: '设备生命周期',
    lifecycleAriaLabel: '设备从开机到绑定订阅的生命周期示意图',
    lifecycle: ['开机显示认领码', '门户输入认领码', '设备出现在列表', '管理 / 下发配置', '绑定订阅生效'],
    onceTitle: '认领规则',
    onceNote:
      '一台设备只能被认领一次；认领后只属于当前账户，需要更换归属时可先解绑，认领码会重新生效。',
    fieldsTitle: '设备列表字段',
    fieldsColumns: ['字段', '说明'],
    fields: [
      { title: '主机名', body: '设备上报的主机名，便于识别是哪一台。' },
      { title: 'MAC', body: '设备网卡的 MAC 地址，作为设备的唯一标识。' },
      { title: '在线状态', body: '在线或离线，由设备心跳与服务端探活维护。' },
      { title: '是否作为出口', body: '该设备当前是否作为代理出口开启。' },
      { title: '订阅', body: '设备当前绑定的订阅，未绑定时显示未绑定。' },
      { title: '分流方向', body: '设备当前的分流策略与节点位置。' },
      { title: '最近在线', body: '设备最近一次上报心跳的时间。' },
      { title: '认领时间', body: '设备被认领到当前账户的时间。' },
    ],
    actionsTitle: '设备操作',
    actions: [
      {
        title: '出口开关',
        body: '把设备作为代理出口开启或关闭。',
      },
      {
        title: '分流方向',
        body: '可选自动（按位置）、境内分流（出海）、境外分流（回国）、全局代理、全部直连；同时显示节点位置。',
      },
      {
        title: '设备地址',
        body: '查看设备上报的 LAN、WAN 与热点等访问地址，用于打开面板或接入管理。',
      },
      {
        title: '免费订阅',
        body: '为单台设备生成独立的 Clash / VLESS 链接，免费使用这台设备，不扣付费套餐流量；设备出口需保持开启，解绑后链接立即失效。',
      },
      {
        title: '订阅配置',
        body: '选择当前有效且未超量的订阅下发给网关，设备会在下一个同步周期拉取；也可解除绑定。',
      },
      {
        title: 'Mihomo 面板',
        body: '打开设备上的 Mihomo 控制面板并查看实时流量；需要与设备处在同一 WAN / LAN / 热点网络。',
      },
      {
        title: '远程命令',
        body: '重启设备、控制软件服务（Mihomo、Wi-Fi 热点、有线网关）以及修改 Wi-Fi 热点配置。',
      },
      {
        title: '解绑设备',
        body: '把设备从账户解绑，设备恢复未认领状态，认领码重新生效。',
      },
    ],
    hotspotTitle: 'Wi-Fi 热点配置',
    hotspotBody:
      '可设置 2.4G / 5G SSID、热点密码、国家/地区码、5G 信道与频宽、单网卡优先频段（优先 2.4G / 优先 5G）。留空 SSID 或密码可恢复设备默认值。',
    servicesTitle: '软件服务控制',
    servicesBody: '支持对 hive-mihomo、hive-hotspot、hive-gateway 执行启动、停止、重启和查看状态。',
  },
  tickets: {
    number: '06',
    title: '工单支持',
    lead: '遇到订阅、设备或付款问题？在「工单」页提交工单，客服会在工单里回复。',
    screenshot: {
      src: DOCS_SCREENSHOT_SRC.ticketEditor,
      alt: 'Hive 新建工单弹窗截图：包含主题输入框和带工具栏的富文本编辑器',
      caption: '新建工单弹窗：主题 + 富文本编辑器，工具栏支持常见格式。',
    },
    createTitle: '新建工单',
    createSteps: [
      { title: '打开工单页', body: '在客户门户进入「工单」，点击「新建工单」。' },
      { title: '填写主题和正文', body: '主题简洁描述问题；正文用富文本编辑器填写，可粘贴截图或链接。' },
      {
        title: '提交',
        body: '点击「提交工单」或按 ⌘/Ctrl+Enter 提交；提交后工单状态为「待处理」。',
      },
    ],
    toolbarTitle: '富文本编辑器工具栏',
    toolbar: [
      '加粗',
      '斜体',
      '下划线',
      '删除线',
      '无序列表',
      '有序列表',
      '引用',
      '行内代码',
      '插入链接',
      '清除格式',
    ],
    shortcutsTitle: '编辑体验',
    shortcuts: [
      {
        title: '快捷提交',
        body: '在编辑器中按 ⌘ + Enter（macOS）或 Ctrl + Enter 提交当前表单。',
      },
      {
        title: '字数计数',
        body: '编辑器实时显示正文字数并限制上限（5000 字符）。',
      },
      {
        title: '草稿退出确认',
        body: '正文非空时关闭新建工单弹窗会弹出确认，避免误丢草稿。',
      },
    ],
    statusTitle: '工单状态',
    statusColumns: ['状态', '代码', '说明'],
    statuses: [
      { name: '待处理', code: 'open', desc: '已提交，等待客服处理。' },
      { name: '已回复', code: 'replied', desc: '客服已回复，进入工单详情查看并可在详情页继续用富文本回复。' },
      { name: '已关闭', code: 'closed', desc: '工单已关闭且只读；如需继续求助请提交新工单。' },
    ],
    detailTitle: '工单详情与回复',
    detailBody: '详情页展示工单正文与所有回复，回复同样使用富文本编辑器；已关闭的工单不可继续回复。',
    tipsTitle: '让客服更快定位问题',
    tips: [
      '附上订单号（订单详情里可查看）',
      '说明设备主机名或 MAC 地址（路径 B）',
      '附上报错截图或报错文字',
      '说明客户端类型（如 Mihomo / v2rayN）',
    ],
  },
  account: {
    number: '07',
    title: '账户、公告与邀请',
    lead: '账户中心管理个人资料与密码，公告页发布平台消息，邀请返佣记录你的推荐与佣金。',
    cardsTitle: '客户门户功能',
    cards: [
      {
        title: '账户中心',
        body: '查看邮箱、昵称、账户状态与注册时间；可以修改昵称，也可以修改密码。',
      },
      {
        title: '修改密码',
        body: '修改密码需要向注册邮箱发送验证码：先发送验证码，再输入验证码和新密码（至少 8 位）；验证码重发有 60 秒冷却。',
      },
      {
        title: '公告页与仪表盘横幅',
        body: '公告分为置顶公告与普通公告，级别有严重、警告、信息；置顶和重要公告会显示在仪表盘横幅里。',
      },
      {
        title: '邀请返佣',
        body: '在「邀请返佣」页查看专属邀请码与邀请链接（/portal/register?ref=CODE）、邀请记录、累计邀请、累计佣金和当前余额。',
      },
    ],
    navHintsTitle: '界面小提示',
    navHints: [
      {
        title: '语言切换',
        body: '顶栏的「中文 / EN」切换整个门户的语言，选择会保存在浏览器里。',
      },
      { title: '主题明暗', body: '顶栏的月亮 / 太阳按钮切换明暗主题。' },
      { title: '主题色', body: '调色板按钮可以选择整站主题色，同样会记住你的选择。' },
      {
        title: '导航',
        body: '客户门户导航包含仪表盘、套餐、我的设备、订单、工单、邀请返佣、公告与账户。',
      },
    ],
  },
  faq: {
    number: '08',
    title: '常见问题',
    lead: '按两条路径整理了客户最常遇到的问题与处理顺序。',
    items: [
      {
        path: 'a',
        question: '用客户端连不上节点，按什么顺序排查？',
        answer:
          '先确认订阅未过期且流量未用尽 → 在代理客户端里手动刷新订阅 → 确认客户端使用的是对应方向的订阅（出海 / 回国）→ 检查订阅链接是否被完整复制 → 仍未解决就提交工单，并附上报错截图。',
      },
      {
        path: 'b',
        question: '用 Hive 网关设备上网时连不上，按什么顺序排查？',
        answer:
          '先确认设备在线且「作为出口」已开启 → 检查分流方向是否符合预期 → 确认已向设备下发有效的订阅配置 → 订阅配置变更后等待设备下一个同步周期 → 仍未解决就提交工单，并附上主机名与报错截图。',
      },
      {
        question: '订阅过期或流量用尽会怎样？',
        answer:
          '订阅过期后链接失效；流量用尽会被限速，仪表盘会给出提示。续费或升级套餐后恢复；同套餐续费未到期从原到期日顺延，已到期从付款日开始，并保留当前流量额度和已用流量。',
      },
      {
        path: 'b',
        question: '设备显示离线怎么办？',
        answer:
          '检查设备电源、WAN 口或上游网络，以及 Wi-Fi 热点是否正常；设备重新上线后状态会自动刷新。如果长时间离线，请提交工单并提供设备主机名与 MAC 地址。',
      },
      {
        path: 'b',
        question: 'Mihomo 面板打不开？',
        answer:
          '打开面板需要能访问设备所在网络：WAN 地址要求与设备 WAN 口在同一上游局域网，LAN 地址要求接入设备 LAN，热点地址要求连接设备自己的 Wi-Fi 热点。这些不是公网链接，请勿把控制器 9090 端口开放到公网；一键打开链接里包含面板密钥，不要分享或存入共享书签。',
      },
      {
        path: 'b',
        question: '设备可以解绑或换绑吗？',
        answer:
          '可以在「我的设备」里解绑：解绑后设备恢复未认领状态，认领码重新生效，可被其他账户重新认领；免费订阅链接在解绑后立即失效，设备已下发的订阅配置也不再可用。一台设备同一时间只能被一个账户认领。',
      },
      {
        question: '续费什么时候生效？',
        answer:
          '客服确认付款后订单变为「已支付」，订阅随即生效。同一套餐续费会续到原订阅上：未到期从原到期日顺延，已到期从付款日开始，并保留当前流量额度和已用流量。',
      },
      {
        question: '页面显示旧内容或样式错乱？',
        answer:
          '门户是静态导出的单页应用，发布新版本后浏览器可能仍缓存旧资源。请刷新页面（必要时强制刷新 / 清缓存）后再试；仍异常可提交工单。',
      },
      {
        path: 'a',
        question: '订阅链接可以发给朋友吗？',
        answer:
          '不可以。订阅链接等同于账户凭证，任何人拿到链接都能使用你的套餐流量；请勿发到群聊、截图或公开仓库，怀疑泄露请联系客服重置。',
      },
      {
        question: '忘记密码怎么办？',
        answer:
          '在客户登录页点击「忘记密码」，输入注册邮箱获取验证码，再设置新密码（至少 8 位）。已登录时也可以在「账户中心」用邮箱验证码修改密码。',
      },
    ],
  },
  footer: {
    tagline: 'Hive —— 自托管代理订阅与网关设备平台。',
    linksTitle: '快捷入口',
    links: [
      { label: '客户门户', href: '/portal' },
      { label: '客户登录', href: '/portal/login' },
      { label: '服务状态', href: '/status' },
    ],
    copyright: '© 2026 Hive. 保留所有权利。',
    note: '本页为使用文档，内容随产品更新。',
  },
};

const en: DocsContent = {
  meta: {
    title: 'Hive User Guide · Documentation',
    description:
      'Hive documentation: sign-up and sign-in, plans and orders, subscription links and proxy clients, claiming and using a Hive gateway device, support tickets, account and referrals, and FAQ.',
  },
  brand: 'Hive',
  paths: {
    aLabel: 'Path A',
    bLabel: 'Path B',
  },
  header: {
    pageName: 'Documentation',
    customerLogin: 'Customer sign in',
    language: 'Language',
    skipToContent: 'Skip to content',
    tocLabel: 'On this page',
  },
  hero: {
    title: 'Hive User Guide',
    subtitle:
      'Signing up, plans, subscription links, device claiming and support — pick the path that matches how you use Hive.',
    portalCta: 'Open the customer portal',
    loginCta: 'Customer sign in',
    illustrationAlt: 'Hive node network illustration',
  },
  toc: [
    { id: 'overview', label: 'Overview & two paths' },
    { id: 'start', label: 'Sign up & sign in' },
    { id: 'plans', label: 'Plans & orders' },
    { id: 'subscription', label: 'Subscription links & clients', path: 'a' },
    { id: 'devices', label: 'Claiming & gateway use', path: 'b' },
    { id: 'tickets', label: 'Support tickets' },
    { id: 'account', label: 'Account, announcements & referrals' },
    { id: 'faq', label: 'FAQ' },
  ],
  overview: {
    number: '01',
    title: 'Overview & two paths',
    lead: 'Hive has two ways to get started: use subscription links with your own proxy client, or use a Hive gateway device to route a whole network. Pick the one that fits you.',
    pathsTitle: 'Pick your path',
    paths: {
      a: {
        label: 'Path A',
        title: 'I have no Hive device',
        desc: 'Just buy a plan and use your favourite proxy client: copy a subscription link and import it into a Clash-family or VLESS client.',
        points: [
          'Copy a Clash or VLESS subscription link',
          'Import it into Clash Verge, Mihomo, Shadowrocket, v2rayN or similar clients',
          'Refresh the subscription in your client after renewing or switching plans',
        ],
        cta: 'See subscription links & clients',
        href: '#subscription',
      },
      b: {
        label: 'Path B',
        title: 'I have a Hive gateway device',
        desc: 'Let the built-in gateway route your whole network: claim the device, deliver a subscription, then tune the exit, routing direction and hotspot.',
        points: [
          'Bind the device to your account with its claim code (XXXX-XXXX)',
          'Deliver an active subscription; the device syncs the gateway config automatically',
          'Toggle the exit, switch routing direction, open the Mihomo panel and send remote commands',
        ],
        cta: 'See device claiming & gateway use',
        href: '#devices',
      },
    },
    flowTitle: 'How it fits together',
    flowAriaLabel: 'Diagram of the flow from a user to exit nodes, branching into two paths at step 4',
    flowFork: {
      label: 'From step 4 the flow splits:',
      a: 'Path A → subscription link → proxy client',
      b: 'Path B → claim device → Hive gateway',
    },
    flowCaption:
      'From order to egress: after support confirms payment the subscription is active and clients or devices can pull the config.',
    flow: [
      { title: 'User / browser', body: 'Open the Hive portal in a browser to sign up and order.' },
      { title: 'Hive portal', body: 'Customer portal: plans, subscriptions, devices, orders and tickets.' },
      { title: 'Order a plan', body: 'Choose a plan and create an order; support confirms payment.' },
      { title: 'Subscription / device', body: 'Path A copies a subscription link; Path B claims a gateway with its claim code.' },
      { title: 'Client / gateway', body: 'A Clash or VLESS client, or a Hive gateway, fetches the config.' },
      { title: 'Exit nodes', body: 'Traffic exits through nodes matching the chosen direction.' },
    ],
    stepsTitle: 'Start in three steps',
    steps: [
      {
        title: 'Sign up and sign in',
        body: 'Create a customer portal account with your email and sign in to reach the dashboard.',
      },
      {
        title: 'Choose a plan',
        body: 'Pick duration and traffic on the Plans page, create an order, then contact support to confirm payment.',
      },
      {
        title: 'Get connected',
        body: 'Path A imports a subscription link into a client; Path B claims a gateway under My Devices and delivers a subscription.',
      },
    ],
    noteTitle: 'Note',
    note: 'This page is documentation only; it never creates orders or changes your account.',
  },
  start: {
    number: '02',
    title: 'Sign up & sign in',
    lead: 'The customer portal signs in with email and password. A successful registration signs you in automatically and opens the portal dashboard.',
    stepsTitle: 'Sign-up and sign-in steps',
    steps: [
      {
        title: 'Open the registration page',
        body: 'Follow the sign-up link on the customer sign-in page or open /portal/register directly.',
      },
      {
        title: 'Enter email, nickname and password',
        body: 'Passwords need at least 8 characters; at registration the nickname must be 2–20 characters (editable later in Account, up to 40 characters).',
      },
      {
        title: 'Referral codes are pre-filled',
        body: 'Opening /portal/register?ref=XXXX fills the referral code automatically; you can also remove it manually.',
      },
      {
        title: 'Sign in',
        body: 'Enter your email and password at /portal/login; on success you land on /portal/dashboard.',
      },
    ],
    screenshots: {
      login: {
        src: DOCS_SCREENSHOT_SRC.login,
        alt: 'Screenshot of the Hive customer portal sign-in page: email and password fields with a sign-in button',
        caption: 'Customer sign-in page: sign in with email and password.',
      },
      register: {
        src: DOCS_SCREENSHOT_SRC.register,
        alt: 'Screenshot of the Hive customer portal registration page: email, nickname, password and referral code fields',
        caption: 'Registration page: email, nickname, password, and a referral code pre-filled by invitation links.',
      },
    },
    rulesTitle: 'Account rules & security',
    rules: [
      'Passwords need at least 8 characters. Forgot your password? Use Forgot password on the sign-in page and reset it with the code sent to your registered email.',
      'Verification codes can be resent after a 60-second cooldown.',
      'Your session lives in the browser; sign out from the user menu when you are done on a shared device.',
    ],
  },
  plans: {
    number: '03',
    title: 'Plans & orders',
    lead: 'Both paths start by buying a plan: a plan defines duration, traffic quota, simultaneous devices and available nodes. Plans appear as cards on the Plans page; buying opens a confirmation dialog first.',
    includedTitle: 'What a plan card shows',
    included: [
      { title: 'Price', body: 'Shown in Chinese yuan (¥).' },
      { title: 'Duration', body: 'Validity in days.' },
      { title: 'Traffic quota', body: 'Total traffic for the period, shown as unlimited when not capped.' },
      { title: 'Simultaneous devices', body: 'How many devices a subscription may use at the same time.' },
      { title: 'No throttling', body: 'Whether speeds stay unthrottled for the plan.' },
      { title: 'All nodes', body: 'Whether every available node for that direction is included.' },
    ],
    purchaseTitle: 'Buying a plan',
    purchaseSteps: [
      { title: 'Pick a plan', body: 'Compare plans on the Plans page and click Buy on the one you want.' },
      { title: 'Confirm dialog', body: 'The dialog shows the plan name and amount; cancelling creates no order.' },
      {
        title: 'Order created',
        body: 'Confirming creates an order with status Pending payment and opens My Orders.',
      },
      {
        title: 'Confirm payment',
        body: 'Contact support to confirm payment; once confirmed, the order becomes Paid and the subscription is active.',
      },
    ],
    renewalTitle: 'Renewal rules',
    renewalRules: [
      'Renewing the same plan extends the existing subscription.',
      'If the subscription has not expired, the new term starts from the current expiry date.',
      'If the subscription has already expired, the new term starts from the payment date.',
      'Renewal keeps the current traffic quota and the traffic already used.',
    ],
    statusTitle: 'Order statuses',
    statusColumns: ['Status', 'Code', 'Meaning'],
    statuses: [
      { name: 'Pending payment', code: 'pending', desc: 'Order created; waiting for support to confirm payment.' },
      { name: 'Paid', code: 'paid', desc: 'Payment confirmed; the subscription is active.' },
      { name: 'Cancelled', code: 'cancelled', desc: 'Order cancelled; it will not take effect.' },
      { name: 'Expired', code: 'expired', desc: 'Order expired before payment.' },
    ],
    detailTitle: 'Order details',
    detailFields: [
      'Order number',
      'Original amount',
      'Promo code',
      'Payment time (Not paid until confirmed)',
      'Created and updated time',
    ],
    paymentTitle: 'Payment note',
    paymentBody:
      'The “Go to pay” button in the customer portal is currently disabled (online payment is coming soon), so the portal cannot take payments yet. After creating an order, contact support to confirm payment. Once support confirms it, the order becomes Paid and the subscription activates immediately. Never send anyone your password or verification codes.',
  },
  subscription: {
    number: '04',
    title: 'Path A: No device — subscription links & clients',
    lead: 'All you need is a plan — no device required. Copy a subscription link from the dashboard and import it into the proxy client you already use.',
    cardTitle: 'Current subscription card',
    cardFields: [
      { title: 'Status', body: 'Active or Expired.' },
      { title: 'Days remaining', body: 'Days left until the current expiry date.' },
      { title: 'Devices', body: 'How many devices the plan allows online at once.' },
      { title: 'Quota & progress bar', body: 'A progress bar showing used traffic against the quota.' },
      { title: 'Used / total', body: 'Exact numbers for traffic used and total traffic.' },
    ],
    directionTitle: 'Two independent link pairs: overseas and domestic',
    directions: [
      {
        name: 'Overseas subscription',
        badge: 'Domestic sites direct; everything else via overseas nodes',
        desc: 'For reaching services outside China: domestic sites go direct, other traffic uses overseas nodes.',
        clashPath: '/api/c/<token>',
        vlessPath: '/api/c/<token>/vless',
      },
      {
        name: 'Domestic subscription',
        badge: 'Chinese sites via domestic nodes; everything else direct',
        desc: 'For reaching Chinese services from abroad: Chinese traffic uses domestic nodes, other traffic goes direct.',
        clashPath: '/api/c/<token>/domestic',
        vlessPath: '/api/c/<token>/domestic/vless',
      },
    ],
    clientsTitle: 'Which client to use',
    clients: [
      {
        title: 'Copy Clash link',
        body: 'For Clash-family clients such as Mihomo, Clash Verge, ClashX and Shadowrocket.',
      },
      {
        title: 'Copy VLESS link',
        body: 'For clients that support VLESS subscriptions, such as v2rayN and NekoBox.',
      },
    ],
    stepsTitle: 'Use a subscription in your client',
    stepsAriaLabel: 'Diagram of the steps: copy the link, import it into a client, refresh the subscription',
    steps: [
      {
        title: 'Copy the link',
        body: 'On the dashboard, click Copy Clash link or Copy VLESS link for the direction you need.',
      },
      {
        title: 'Import into your client',
        body: 'Paste it into a new subscription or remote profile; the client fetches the nodes.',
      },
      {
        title: 'Refresh the subscription',
        body: 'After renewing, switching plans or node changes, refresh the subscription in your client to pull the latest config.',
      },
    ],
    securityTitle: 'Subscription links are credentials',
    securityBody:
      "Anyone with a subscription link can use your plan's traffic. Never post links in chat groups, screenshots or public repositories; contact support to rotate the link if you suspect a leak.",
    trafficTitle: 'Exhausting traffic throttles the line',
    trafficBody:
      'Once you reach the plan traffic quota, the dashboard warns that traffic is exhausted and the line may be throttled. Renewing or upgrading restores service; renewal keeps the current quota and traffic already used.',
  },
  devices: {
    number: '05',
    title: 'Path B: With a Hive device — claiming & gateway use',
    lead: 'Have a Hive gateway device? Let the built-in gateway route your whole network: first claim the device and deliver a subscription, then tune the exit, routing direction, hotspot and remote commands.',
    claimTitle: 'Claim a device',
    claimSteps: [
      {
        title: 'Get the claim code',
        body: 'After boot, the device screen (MOTD) or the sticker shows a claim code like XXXX-XXXX.',
      },
      {
        title: 'Enter it in the portal',
        body: 'Open My Devices → Claim device, type the claim code and submit.',
      },
      {
        title: 'Device appears',
        body: 'On success the device appears in the list, ready to manage or bind a subscription.',
      },
    ],
    screenshot: {
      src: DOCS_SCREENSHOT_SRC.deviceClaim,
      alt: 'Screenshot of the Hive claim device dialog: enter the claim code shown on the device MOTD or sticker',
      caption: 'Claim device dialog: enter the claim code shown on the device MOTD or sticker (XXXX-XXXX).',
    },
    lifecycleTitle: 'Device lifecycle',
    lifecycleAriaLabel: 'Diagram of the device lifecycle from boot to subscription binding',
    lifecycle: [
      'Boot shows claim code',
      'Enter code in portal',
      'Device appears in list',
      'Manage & configure',
      'Subscription applied',
    ],
    onceTitle: 'Claim rule',
    onceNote:
      'A device can only be claimed once. After claiming it belongs to that account; to move it, unbind it first so the claim code becomes valid again.',
    fieldsTitle: 'Device list columns',
    fieldsColumns: ['Column', 'Description'],
    fields: [
      { title: 'Hostname', body: 'Reported hostname so you can tell devices apart.' },
      { title: 'MAC', body: "The device NIC's MAC address, the unique device identifier." },
      { title: 'Online status', body: 'Online or offline, maintained by device heartbeats and probes.' },
      { title: 'Exit enabled', body: 'Whether the device currently acts as a proxy exit.' },
      { title: 'Subscription', body: 'The bound subscription, or Unbound when none is set.' },
      { title: 'Routing direction', body: 'The routing policy and node location.' },
      { title: 'Last seen', body: 'The last heartbeat time reported by the device.' },
      { title: 'Claimed at', body: 'When the device was claimed by this account.' },
    ],
    actionsTitle: 'Device actions',
    actions: [
      {
        title: 'Exit toggle',
        body: "Turn the device's proxy exit on or off.",
      },
      {
        title: 'Routing direction',
        body: 'Auto (by location), Domestic bypass (overseas), Overseas bypass (domestic), Global proxy or Direct only; the node location is shown alongside.',
      },
      {
        title: 'Device addresses',
        body: 'See the LAN, WAN and hotspot addresses reported by the device for opening its panel.',
      },
      {
        title: 'Free subscription',
        body: 'Generates per-device Clash / VLESS links that use this device for free without touching paid plan traffic. The exit must stay enabled; links stop working after unbinding.',
      },
      {
        title: 'Subscription config',
        body: 'Send an active, non-exhausted subscription to the gateway; the device pulls it on the next sync cycle. You can also unbind it.',
      },
      {
        title: 'Mihomo panel',
        body: "Open the device's Mihomo dashboard with live traffic; you must be on the same WAN / LAN / hotspot network.",
      },
      {
        title: 'Remote commands',
        body: 'Reboot the device, control services (Mihomo, Wi-Fi hotspot, LAN gateway) and change hotspot settings.',
      },
      {
        title: 'Unbind device',
        body: 'Remove the device from your account; it returns to unclaimed and its claim code works again.',
      },
    ],
    hotspotTitle: 'Wi-Fi hotspot settings',
    hotspotBody:
      'Configure 2.4G / 5G SSIDs, hotspot password, country/region code, 5G channel and width, and the preferred band on a single radio (prefer 2.4G / prefer 5G). Leaving SSID or password blank restores the device defaults.',
    servicesTitle: 'Service control',
    servicesBody: 'Start, stop, restart and check status for hive-mihomo, hive-hotspot and hive-gateway.',
  },
  tickets: {
    number: '06',
    title: 'Support tickets',
    lead: 'Trouble with a subscription, device or payment? Open a ticket from the Tickets page and support will reply there.',
    screenshot: {
      src: DOCS_SCREENSHOT_SRC.ticketEditor,
      alt: 'Screenshot of the new ticket dialog: subject field and a rich text editor with a formatting toolbar',
      caption: 'New ticket dialog: subject plus a rich text editor with a formatting toolbar.',
    },
    createTitle: 'Creating a ticket',
    createSteps: [
      { title: 'Open Tickets', body: 'In the customer portal go to Tickets and click New ticket.' },
      {
        title: 'Write the subject and body',
        body: 'Describe the issue briefly in the subject and use the rich text editor for the body; screenshots or links can be pasted.',
      },
      {
        title: 'Submit',
        body: 'Click Submit ticket or press ⌘/Ctrl+Enter; the ticket starts with status Open.',
      },
    ],
    toolbarTitle: 'Rich text toolbar',
    toolbar: [
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Bullet list',
      'Numbered list',
      'Quote',
      'Inline code',
      'Insert link',
      'Clear formatting',
    ],
    shortcutsTitle: 'Editing details',
    shortcuts: [
      {
        title: 'Quick submit',
        body: 'Press ⌘+Enter (macOS) or Ctrl+Enter inside the editor to submit the form.',
      },
      {
        title: 'Character count',
        body: 'The editor shows a live character count and enforces a limit of 5,000 characters.',
      },
      {
        title: 'Discard confirmation',
        body: 'Closing the new ticket dialog with content asks for confirmation so drafts are not lost by accident.',
      },
    ],
    statusTitle: 'Ticket statuses',
    statusColumns: ['Status', 'Code', 'Meaning'],
    statuses: [
      { name: 'Open', code: 'open', desc: 'Submitted and waiting for support.' },
      {
        name: 'Replied',
        code: 'replied',
        desc: 'Support has replied; open the ticket to read it and reply with rich text.',
      },
      {
        name: 'Closed',
        code: 'closed',
        desc: 'Closed and read-only; open a new ticket if you still need help.',
      },
    ],
    detailTitle: 'Ticket details & replies',
    detailBody:
      'The ticket page shows the original message and all replies; replies use the same rich text editor. Closed tickets cannot be replied to.',
    tipsTitle: 'Help support solve it faster',
    tips: [
      'Include the order number (shown in order details)',
      'Mention the device hostname or MAC address (Path B)',
      'Attach error screenshots or the exact error message',
      'Mention your client (e.g. Mihomo / v2rayN)',
    ],
  },
  account: {
    number: '07',
    title: 'Account, announcements & referrals',
    lead: 'Manage your profile and password in Account, read platform notices on Announcements, and track referrals and commissions under Referral.',
    cardsTitle: 'Portal features',
    cards: [
      {
        title: 'Account',
        body: 'See your email, nickname, account status and registration time; edit your nickname and change your password.',
      },
      {
        title: 'Change password',
        body: 'Changing your password requires an email code: send a code, then enter the code and a new password (at least 8 characters). Resending has a 60-second cooldown.',
      },
      {
        title: 'Announcements & dashboard banner',
        body: 'Announcements can be pinned and are leveled Critical, Warning or Info; pinned and important notices also appear in the dashboard banner.',
      },
      {
        title: 'Referral',
        body: 'Referral shows your personal referral code and invite link (/portal/register?ref=CODE), referral records, total invites, total commission and current balance.',
      },
    ],
    navHintsTitle: 'Interface tips',
    navHints: [
      {
        title: 'Language',
        body: 'The 中文 / EN toggle in the top bar switches the portal language and is remembered in your browser.',
      },
      { title: 'Light / dark', body: 'The moon / sun button in the top bar switches light and dark themes.' },
      { title: 'Theme color', body: 'The palette button picks a site-wide accent color and remembers your choice.' },
      {
        title: 'Navigation',
        body: 'Portal navigation covers Dashboard, Plans, My Devices, Orders, Tickets, Referral, Announcements and Account.',
      },
    ],
  },
  faq: {
    number: '08',
    title: 'FAQ',
    lead: 'The questions customers ask most, grouped by the two usage paths.',
    items: [
      {
        path: 'a',
        question: 'My proxy client cannot connect to a node — what should I check first?',
        answer:
          'Confirm the subscription is active and traffic is not exhausted → refresh the subscription in your proxy client → make sure the client uses the matching direction (overseas / domestic) → check the subscription link was copied in full → if it still fails, open a ticket with an error screenshot.',
      },
      {
        path: 'b',
        question: 'Browsing through my Hive gateway device fails — what should I check first?',
        answer:
          'Confirm the device is online with Exit enabled → check that the routing direction is what you expect → confirm an active subscription has been delivered to the device → after a subscription change, wait for the next sync cycle → if it still fails, open a ticket with the hostname and an error screenshot.',
      },
      {
        question: 'What happens when a subscription expires or runs out of traffic?',
        answer:
          'An expired subscription stops working; exhausting traffic throttles the connection and the dashboard warns you. Renew or upgrade to restore service; renewing the same plan extends from the current expiry date if still active, or starts from the payment date if expired, keeping the quota and already-used traffic.',
      },
      {
        path: 'b',
        question: 'My device shows offline — what now?',
        answer:
          'Check the device power, WAN port or upstream network and its Wi-Fi hotspot. Once it reconnects the status refreshes automatically. If it stays offline, open a ticket with the hostname and MAC address.',
      },
      {
        path: 'b',
        question: "Why won't the Mihomo panel open?",
        answer:
          "The panel is only reachable from the device's own network: the WAN address requires being on the same upstream LAN as the device WAN port, the LAN address requires being on the device LAN, and the hotspot address requires joining the device's Wi-Fi hotspot. These are not public URLs — never expose controller port 9090 to the internet, and never share the one-click link because it contains the panel secret.",
      },
      {
        path: 'b',
        question: 'Can I unbind or move a device?',
        answer:
          'Yes — unbind it under My Devices. The device returns to unclaimed, its claim code works again and another account can claim it; free subscription links stop working immediately and any delivered subscription config is no longer served. A device can belong to only one account at a time.',
      },
      {
        question: 'When does a renewal take effect?',
        answer:
          'Once support confirms payment the order becomes Paid and the subscription activates. Renewing the same plan extends the existing subscription: from the current expiry date if still active, or from the payment date if expired, keeping the quota and used traffic.',
      },
      {
        question: 'The page shows stale content or broken styles?',
        answer:
          'The portal is a static single-page app, so browsers can cache old assets after a release. Refresh the page (hard refresh or clear cache if needed); if it persists, open a ticket.',
      },
      {
        path: 'a',
        question: 'Can I share my subscription link?',
        answer:
          "No. Subscription links are credentials — anyone holding one can consume your plan's traffic. Never post them in groups, screenshots or public repositories; contact support to rotate the link if leaked.",
      },
      {
        question: 'I forgot my password.',
        answer:
          'Use Forgot password on the customer sign-in page, enter your registered email to get a code, then set a new password (at least 8 characters). While signed in you can also change it from Account using an email code.',
      },
    ],
  },
  footer: {
    tagline: 'Hive — self-hosted proxy subscriptions and gateway devices.',
    linksTitle: 'Quick links',
    links: [
      { label: 'Customer portal', href: '/portal' },
      { label: 'Customer sign in', href: '/portal/login' },
      { label: 'Service status', href: '/status' },
    ],
    copyright: '© 2026 Hive. All rights reserved.',
    note: 'User documentation; content is updated with the product.',
  },
};

export const DOCS_CONTENT: Record<Locale, DocsContent> = { zh, en };
