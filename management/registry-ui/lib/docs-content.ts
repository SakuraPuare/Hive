import type { Locale } from '@/lib/locale';

/**
 * Public docs page content (`/docs`).
 *
 * Everything here is presentation copy for the static, unauthenticated user
 * guide. Both locales are typed by `DocsContent` so a missing translation is a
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
  | 'faq'
  | 'admin';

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
}

export interface DocsScreenshot {
  src: string;
  alt: string;
  caption: string;
}

export interface DocsTocItem {
  id: DocsSectionId;
  label: string;
}

export interface DocsContent {
  meta: {
    title: string;
    description: string;
  };
  brand: string;
  header: {
    pageName: string;
    customerLogin: string;
    adminLogin: string;
    language: string;
    skipToContent: string;
    tocLabel: string;
  };
  hero: {
    badge: string;
    title: string;
    subtitle: string;
    portalCta: string;
    adminCta: string;
    highlights: string[];
    illustrationAlt: string;
  };
  toc: DocsTocItem[];
  overview: {
    number: string;
    title: string;
    lead: string;
    flowTitle: string;
    flowAriaLabel: string;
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
  admin: {
    number: string;
    title: string;
    lead: string;
    cardTitle: string;
    cardBody: string;
    menuTitle: string;
    menu: string[];
    noteTitle: string;
    note: string;
    cta: string;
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
      'Hive 使用文档：注册登录、套餐与订单、订阅链接、设备认领与管理、工单支持、账户与邀请、常见问题，一文读懂客户门户。',
  },
  brand: 'Hive',
  header: {
    pageName: '使用文档',
    customerLogin: '客户登录',
    adminLogin: '管理端',
    language: '语言',
    skipToContent: '跳到正文',
    tocLabel: '目录',
  },
  hero: {
    badge: '公开文档 · 无需登录',
    title: 'Hive 使用指南',
    subtitle:
      '从注册账号、选购套餐，到复制订阅链接、认领网关设备与提交工单 —— 一页读懂 Hive 客户门户和 Hive 网关的全部用法。',
    portalCta: '进入客户门户',
    adminCta: '管理端登录',
    highlights: ['无需登录即可阅读', '中文 / English 双语', '覆盖订阅、设备与工单'],
    illustrationAlt: 'Hive 节点网络示意图',
  },
  toc: [
    { id: 'overview', label: '总览' },
    { id: 'start', label: '注册与登录' },
    { id: 'plans', label: '套餐与订单' },
    { id: 'subscription', label: '仪表盘与订阅链接' },
    { id: 'devices', label: '设备管理' },
    { id: 'tickets', label: '工单支持' },
    { id: 'account', label: '账户、公告与邀请' },
    { id: 'faq', label: '常见问题' },
    { id: 'admin', label: '管理员入口' },
  ],
  overview: {
    number: '01',
    title: '总览',
    lead: 'Hive 是一套代理订阅与网关设备结合的服务平台：在客户门户选购套餐、复制订阅链接即可接入节点；也可以认领一台 Hive 网关设备，让家里的网络整体走代理。',
    flowTitle: '整体流程',
    flowAriaLabel: '从用户到节点的使用流程示意图',
    flowCaption: '从下单到出网：管理员确认付款后订阅生效，客户端或网关设备即可拉取配置。',
    flow: [
      { title: '用户 / 浏览器', body: '打开 Hive 门户，在浏览器里完成注册和下单。' },
      { title: 'Hive 门户', body: '客户门户：套餐、订阅、设备、订单、工单。' },
      { title: '套餐下单', body: '选择套餐并创建订单，等待管理员确认付款。' },
      { title: '订阅 / 认领设备', body: '复制订阅链接，或输入认领码把网关设备绑定到账户。' },
      { title: '客户端 / 网关', body: 'Clash / VLESS 客户端或 Hive 网关设备拉取配置。' },
      { title: '全球节点', body: '流量经对应方向的节点出口访问目标网络。' },
    ],
    stepsTitle: '三步开始',
    steps: [
      { title: '注册并登录', body: '用邮箱注册客户门户账号，登录后进入仪表盘。' },
      { title: '选购套餐', body: '在「套餐」页选择时长与流量，创建订单后联系管理员确认付款。' },
      { title: '开始使用', body: '复制订阅链接导入代理客户端，或在「我的设备」认领一台 Hive 网关。' },
    ],
    noteTitle: '说明',
    note: '本页面是纯静态的公开说明：无需登录浏览，也不会调用账户、下单或设备接口。',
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
      '管理员账号与客户账号是两套独立入口：客户走 /portal/login，管理员走 /login。',
    ],
  },
  plans: {
    number: '03',
    title: '套餐与订单',
    lead: '套餐定义了时长、流量额度、同时在线设备数和可用节点。每个套餐在套餐页以卡片展示，点击购买会先弹出确认弹窗。',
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
        body: '联系管理员或客服确认付款；管理员确认后订单变为「已支付」，订阅生效。',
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
      { name: '待支付', code: 'pending', desc: '订单已创建，等待管理员确认付款。' },
      { name: '已支付', code: 'paid', desc: '付款已确认，对应订阅生效。' },
      { name: '已取消', code: 'cancelled', desc: '订单已取消，不会生效。' },
      { name: '已过期', code: 'expired', desc: '订单超时未支付而过期。' },
    ],
    detailTitle: '订单详情',
    detailFields: ['订单号', '原价', '优惠码', '支付时间（未支付时显示未支付）', '创建时间与更新时间'],
    paymentTitle: '支付说明',
    paymentBody:
      '客户门户里的「去支付」按钮目前处于禁用状态（支付入口即将开放），门户内暂不支持在线支付。下单后请联系管理员或客服确认付款；管理员确认后订单变为「已支付」，订阅立即生效。请勿向任何人发送账号密码或验证码。',
  },
  subscription: {
    number: '04',
    title: '仪表盘与订阅链接',
    lead: '登录后的仪表盘展示当前订阅、剩余天数与流量用量，并为每个有效订阅提供两组独立的订阅链接。',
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
        body: '续费、换套餐或管理员调整节点后，在客户端手动刷新订阅即可看到最新配置。',
      },
    ],
    securityTitle: '订阅链接等同凭证',
    securityBody:
      '任何拿到订阅链接的人都能使用你的套餐流量。请勿把链接发到群聊、截图或公开仓库；怀疑泄露时请联系管理员重置。',
    trafficTitle: '流量用尽会限速',
    trafficBody:
      '达到套餐流量额度后，仪表盘会提示「流量已用尽，可能已被限速」，连接可能被限速。续费或升级套餐后恢复；续费保留当前流量额度和已用流量。',
  },
  devices: {
    number: '05',
    title: '设备管理',
    lead: '认领 Hive 网关设备后，可以在「我的设备」里查看在线状态、切换分流方向和订阅，并向设备下发远程命令。',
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
        body: '把设备作为代理出口开启或关闭；管理员也可以关闭出口。',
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
      '说明设备主机名或 MAC 地址',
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
    lead: '以下是客户最常遇到的问题与处理顺序。',
    items: [
      {
        question: '连不上节点时，应该按什么顺序排查？',
        answer:
          '先确认订阅未过期且流量未用尽 → 在代理客户端里手动刷新订阅 → 检查网关设备是否在线、出口是否开启 → 检查设备的分流方向是否选对 → 仍未解决就提交工单，并附上报错截图。',
      },
      {
        question: '订阅过期或流量用尽会怎样？',
        answer:
          '订阅过期后链接失效；流量用尽会被限速，仪表盘会给出提示。续费或升级套餐后恢复；同套餐续费未到期从原到期日顺延，已到期从付款日开始，并保留当前流量额度和已用流量。',
      },
      {
        question: '设备显示离线怎么办？',
        answer:
          '检查设备电源、WAN 口或上游网络，以及 Wi-Fi 热点是否正常；设备重新上线后状态会自动刷新。如果长时间离线，请提交工单并提供设备主机名与 MAC 地址。',
      },
      {
        question: 'Mihomo 面板打不开？',
        answer:
          '打开面板需要能访问设备所在网络：WAN 地址要求与设备 WAN 口在同一上游局域网，LAN 地址要求接入设备 LAN，热点地址要求连接设备自己的 Wi-Fi 热点。这些不是公网链接，请勿把控制器 9090 端口开放到公网；一键打开链接里包含面板密钥，不要分享或存入共享书签。',
      },
      {
        question: '设备可以解绑或换绑吗？',
        answer:
          '可以在「我的设备」里解绑：解绑后设备恢复未认领状态，认领码重新生效，可被其他账户重新认领；免费订阅链接在解绑后立即失效，设备已下发的订阅配置也不再可用。一台设备同一时间只能被一个账户认领。',
      },
      {
        question: '续费什么时候生效？',
        answer:
          '管理员确认付款后订单变为「已支付」，订阅随即生效。同一套餐续费会续到原订阅上：未到期从原到期日顺延，已到期从付款日开始，并保留当前流量额度和已用流量。',
      },
      {
        question: '页面显示旧内容或样式错乱？',
        answer:
          '门户是静态导出的单页应用，发布新版本后浏览器可能仍缓存旧资源。请刷新页面（必要时强制刷新 / 清缓存）后再试；仍异常可提交工单。',
      },
      {
        question: '订阅链接可以发给朋友吗？',
        answer:
          '不可以。订阅链接等同于账户凭证，任何人拿到链接都能使用你的套餐流量；请勿发到群聊、截图或公开仓库，怀疑泄露请联系管理员重置。',
      },
      {
        question: '忘记密码怎么办？',
        answer:
          '在客户登录页点击「忘记密码」，输入注册邮箱获取验证码，再设置新密码（至少 8 位）。已登录时也可以在「账户中心」用邮箱验证码修改密码。',
      },
    ],
  },
  admin: {
    number: '09',
    title: '管理员入口',
    lead: 'Hive 的管理端与客户端门户分离：客户使用 /portal/login，管理员与客服使用 /login。',
    cardTitle: '管理端',
    cardBody:
      '管理端按权限显示菜单，适合管理员、客服与运营处理节点、套餐、订单、客户和工单。具体操作以管理端页面为准，本指南不展开后台细节。',
    menuTitle: '权限化菜单',
    menu: [
      '节点',
      '我的设备',
      '节点状态',
      '网关',
      '订阅分组',
      '线路',
      '套餐',
      '客户',
      '订单',
      '优惠码',
      '工单',
      '公告',
      'OTA',
      '用户',
      '角色',
      '审计日志',
    ],
    noteTitle: '付款确认',
    note: '管理员确认客户付款后，对应订单变为「已支付」，客户订阅生效。',
    cta: '前往管理端登录',
  },
  footer: {
    tagline: 'Hive —— 自托管代理订阅与网关设备平台。',
    linksTitle: '快捷入口',
    links: [
      { label: '客户门户', href: '/portal' },
      { label: '客户登录', href: '/portal/login' },
      { label: '管理端', href: '/login' },
    ],
    copyright: '© 2026 Hive. 保留所有权利。',
    note: '本页为公开使用文档，内容随产品更新。',
  },
};

const en: DocsContent = {
  meta: {
    title: 'Hive User Guide · Documentation',
    description:
      'Hive documentation: sign-up and sign-in, plans and orders, subscription links, device claiming and management, support tickets, account and referrals, and FAQ.',
  },
  brand: 'Hive',
  header: {
    pageName: 'Documentation',
    customerLogin: 'Customer sign in',
    adminLogin: 'Admin',
    language: 'Language',
    skipToContent: 'Skip to content',
    tocLabel: 'On this page',
  },
  hero: {
    badge: 'Public docs · No sign-in required',
    title: 'Hive User Guide',
    subtitle:
      'From creating an account and choosing a plan to copying subscription links, claiming a gateway device and opening support tickets — everything you need to use the Hive customer portal and Hive gateways.',
    portalCta: 'Open the customer portal',
    adminCta: 'Admin sign in',
    highlights: ['Readable without signing in', 'Chinese / English', 'Covers subscriptions, devices & tickets'],
    illustrationAlt: 'Hive node network illustration',
  },
  toc: [
    { id: 'overview', label: 'Overview' },
    { id: 'start', label: 'Sign up & sign in' },
    { id: 'plans', label: 'Plans & orders' },
    { id: 'subscription', label: 'Dashboard & subscription links' },
    { id: 'devices', label: 'Device management' },
    { id: 'tickets', label: 'Support tickets' },
    { id: 'account', label: 'Account, announcements & referrals' },
    { id: 'faq', label: 'FAQ' },
    { id: 'admin', label: 'Admin entry' },
  ],
  overview: {
    number: '01',
    title: 'Overview',
    lead: 'Hive combines proxy subscriptions with gateway devices. Buy a plan in the customer portal and copy a subscription link to connect your clients, or claim a Hive gateway device to route a whole network through your nodes.',
    flowTitle: 'How it fits together',
    flowAriaLabel: 'Diagram of the flow from a user to exit nodes',
    flowCaption:
      'From order to egress: after an admin confirms payment the subscription is active and clients or devices can pull the config.',
    flow: [
      { title: 'User / browser', body: 'Open the Hive portal in a browser to sign up and order.' },
      { title: 'Hive portal', body: 'Customer portal: plans, subscriptions, devices, orders and tickets.' },
      { title: 'Order a plan', body: 'Choose a plan and create an order; an admin confirms payment.' },
      { title: 'Subscription / device', body: 'Copy a subscription link, or claim a gateway with its claim code.' },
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
        body: 'Pick duration and traffic on the Plans page, create an order, then contact an admin to confirm payment.',
      },
      {
        title: 'Connect',
        body: 'Import a subscription link into your proxy client, or claim a Hive gateway under My Devices.',
      },
    ],
    noteTitle: 'Note',
    note: 'This page is static and public: it needs no sign-in and never calls account, order or device APIs.',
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
      'Admin and customer accounts use separate entry points: customers at /portal/login, admins at /login.',
    ],
  },
  plans: {
    number: '03',
    title: 'Plans & orders',
    lead: 'A plan defines duration, traffic quota, simultaneous devices and available nodes. Plans appear as cards on the Plans page; buying opens a confirmation dialog first.',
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
        body: 'Contact an admin or support to confirm payment; once paid, the order becomes Paid and the subscription activates.',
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
      { name: 'Pending payment', code: 'pending', desc: 'Order created; waiting for an admin to confirm payment.' },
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
      'The “Go to pay” button in the customer portal is currently disabled (online payment is coming soon), so the portal cannot take payments yet. After creating an order, contact an admin or support to confirm payment. Once an admin confirms it, the order becomes Paid and the subscription activates immediately. Never send anyone your password or verification codes.',
  },
  subscription: {
    number: '04',
    title: 'Dashboard & subscription links',
    lead: 'After signing in, the dashboard shows your current subscription, remaining days and traffic usage, and gives every active subscription two independent link pairs.',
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
        body: 'After renewing, switching plans or an admin changing nodes, refresh the subscription in your client to pull the latest config.',
      },
    ],
    securityTitle: 'Subscription links are credentials',
    securityBody:
      "Anyone with a subscription link can use your plan's traffic. Never post links in chat groups, screenshots or public repositories; contact an admin to rotate the link if you suspect a leak.",
    trafficTitle: 'Exhausting traffic throttles the line',
    trafficBody:
      'Once you reach the plan traffic quota, the dashboard warns that traffic is exhausted and the line may be throttled. Renewing or upgrading restores service; renewal keeps the current quota and traffic already used.',
  },
  devices: {
    number: '05',
    title: 'Device management',
    lead: 'Once you claim a Hive gateway, My Devices shows its online state, routing direction and subscription, and lets you send remote commands to it.',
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
        body: "Turn the device's proxy exit on or off; admins can also disable it.",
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
      'Mention the device hostname or MAC address',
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
    lead: 'Answers to the questions customers ask most, in the order to check them.',
    items: [
      {
        question: 'I cannot connect to a node — what should I check first?',
        answer:
          "Confirm the subscription is active and traffic is not exhausted → refresh the subscription in your proxy client → check that the gateway device is online with its exit enabled → check the device's routing direction → if it still fails, open a ticket with an error screenshot.",
      },
      {
        question: 'What happens when a subscription expires or runs out of traffic?',
        answer:
          'An expired subscription stops working; exhausting traffic throttles the connection and the dashboard warns you. Renew or upgrade to restore service; renewing the same plan extends from the current expiry date if still active, or starts from the payment date if expired, keeping the quota and already-used traffic.',
      },
      {
        question: 'My device shows offline — what now?',
        answer:
          'Check the device power, WAN port or upstream network and its Wi-Fi hotspot. Once it reconnects the status refreshes automatically. If it stays offline, open a ticket with the hostname and MAC address.',
      },
      {
        question: "Why won't the Mihomo panel open?",
        answer:
          "The panel is only reachable from the device's own network: the WAN address requires being on the same upstream LAN as the device WAN port, the LAN address requires being on the device LAN, and the hotspot address requires joining the device's Wi-Fi hotspot. These are not public URLs — never expose controller port 9090 to the internet, and never share the one-click link because it contains the panel secret.",
      },
      {
        question: 'Can I unbind or move a device?',
        answer:
          'Yes — unbind it under My Devices. The device returns to unclaimed, its claim code works again and another account can claim it; free subscription links stop working immediately and any delivered subscription config is no longer served. A device can belong to only one account at a time.',
      },
      {
        question: 'When does a renewal take effect?',
        answer:
          'Once an admin confirms payment the order becomes Paid and the subscription activates. Renewing the same plan extends the existing subscription: from the current expiry date if still active, or from the payment date if expired, keeping the quota and used traffic.',
      },
      {
        question: 'The page shows stale content or broken styles?',
        answer:
          'The portal is a static single-page app, so browsers can cache old assets after a release. Refresh the page (hard refresh or clear cache if needed); if it persists, open a ticket.',
      },
      {
        question: 'Can I share my subscription link?',
        answer:
          "No. Subscription links are credentials — anyone holding one can consume your plan's traffic. Never post them in groups, screenshots or public repositories; contact an admin to rotate if leaked.",
      },
      {
        question: 'I forgot my password.',
        answer:
          'Use Forgot password on the customer sign-in page, enter your registered email to get a code, then set a new password (at least 8 characters). While signed in you can also change it from Account using an email code.',
      },
    ],
  },
  admin: {
    number: '09',
    title: 'Admin entry',
    lead: "Hive's admin console is separate from the customer portal: customers use /portal/login while admins and support use /login.",
    cardTitle: 'Admin console',
    cardBody:
      'The admin console shows menus based on permissions and is meant for admins, support and operations to manage nodes, plans, orders, customers and tickets. Refer to the console itself for exact procedures; this guide does not cover back-office details.',
    menuTitle: 'Permission-gated menus',
    menu: [
      'Nodes',
      'My devices',
      'Node status',
      'Gateway',
      'Subscription groups',
      'Lines',
      'Plans',
      'Customers',
      'Orders',
      'Promo codes',
      'Tickets',
      'Announcements',
      'OTA',
      'Users',
      'Roles',
      'Audit logs',
    ],
    noteTitle: 'Payment confirmation',
    note: "When an admin confirms a customer's payment, the order becomes Paid and the customer's subscription activates.",
    cta: 'Go to admin sign in',
  },
  footer: {
    tagline: 'Hive — self-hosted proxy subscriptions and gateway devices.',
    linksTitle: 'Quick links',
    links: [
      { label: 'Customer portal', href: '/portal' },
      { label: 'Customer sign in', href: '/portal/login' },
      { label: 'Admin', href: '/login' },
    ],
    copyright: '© 2026 Hive. All rights reserved.',
    note: 'Public documentation; content is updated with the product.',
  },
};

export const DOCS_CONTENT: Record<Locale, DocsContent> = { zh, en };
