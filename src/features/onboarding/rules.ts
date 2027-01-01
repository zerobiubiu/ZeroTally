export const ONBOARDING_TIPS_SETTING_KEY = 'onboarding_tips_seen_v1';

export type GestureTipGroup = 'navigation' | 'quick-record' | 'ledger';

export interface GestureTipItem {
  id: string;
  group: GestureTipGroup;
  icon: string;
  title: string;
  gesture: string;
  summary: string;
}

export interface FirstLaunchCard {
  id: string;
  icon: string;
  title: string;
  summary: string;
}

/** 首次启动 3 要素卡片：只讲最重要的事，不再一次性灌输手势清单 */
export const FIRST_LAUNCH_CARDS: readonly FirstLaunchCard[] = [
  {
    id: 'local-first',
    icon: 'shield-checkmark-outline',
    title: '数据只存本机，可随时加密云备份',
    summary: '无需注册账号；需要多端留存时可在设置开启云备份与独立密码保护。',
  },
  {
    id: 'record-first',
    icon: 'add-circle-outline',
    title: '点击底部 + 开始记账',
    summary: '记完即回到明细。上滑底栏点右上角编辑图标即可抖动拖动快捷卡片、点击红杠删除。退款默认计入收入，也可在高级设置中改为冲减原支出。',
  },
  {
    id: 'import-bills',
    icon: 'document-attach-outline',
    title: '已有微信 / 支付宝账单可直接导入',
    summary: '在设置 › 账务工具 › 账单导入选择文件，本机解析、自动查重并推荐分类。',
  },
];

export const GESTURE_TIP_GROUP_LABELS: Record<GestureTipGroup, string> = {
  navigation: '导航与视图',
  'quick-record': '极速与批量记账',
  ledger: '明细与账户管理',
};

export const GESTURE_TIPS_CATALOG: readonly GestureTipItem[] = [
  {
    id: 'open-drawer',
    group: 'navigation',
    icon: 'menu-outline',
    title: '打开设置侧栏与搜索',
    gesture: '点标题 / 右滑',
    summary:
      '点击顶部标题，或在明细页主体及底栏向右轻滑即可跟手拉出设置侧栏；搜索账单、分类管理、账单导入与账户对账等入口集中在设置侧栏内，顶栏保持纯粹统一。',
  },
  {
    id: 'swipe-tabs',
    group: 'navigation',
    icon: 'swap-horizontal-outline',
    title: '切换明细与资产',
    gesture: '页面或底栏左右滑',
    summary: '在页面主体或底栏左右滑动，在「明细」与「资产」两页间跟手切换（顶边指示条与图标文字实时联动并轻震确认，明细页底栏右滑同样可跟手拉出设置侧栏）；再次点按当前已选中 Tab 可平滑滚回顶部。',
  },
  {
    id: 'asset-drag-sort',
    group: 'navigation',
    icon: 'reorder-three-outline',
    title: '资产长按拖拽排序',
    gesture: '长按账户行拖动',
    summary: '资产页长按账户行约 0.26 秒浮起，可在本分组内拖动排序、松手即保存；信用账户固定置顶，记账条按近 90 天使用优先 + 手动顺序呈现。',
  },
  {
    id: 'asset-trend',
    group: 'navigation',
    icon: 'trending-up-outline',
    title: '资产变化趋势',
    gesture: '点按净资产卡',
    summary:
      '点击资产页净资产总览卡任意位置，查看近 6 月 / 近 12 月 / 全部历史的净资产走势、环比与增长率、资产负债率及当月变化来源拆解（右上角小眼睛独立控制金额隐藏）。',
  },
  {
    id: 'account-icon-groups',
    group: 'navigation',
    icon: 'color-palette-outline',
    title: '账户图标分组横滑',
    gesture: '图标浮窗左右滑',
    summary: '账户图标提供通用、支付、221 家境内银行、国际卡与理财 5 类全彩/线框一对一分组，上下流畅滚动并支持跟手左右滑动切组与中英文搜索。',
  },
  {
    id: 'privacy-and-diagnostics',
    group: 'navigation',
    icon: 'shield-checkmark-outline',
    title: '隐私隐藏与隐藏诊断日志',
    gesture: '连点版本号 5 次',
    summary:
      '可在隐私与安全开启金额隐藏、防截屏与启动锁（更改安全锁与 PIN 需先校验当前身份，应用锁与云备份配置仅存本机不随备份迁移）；备份保护支持独立密码加密导出与云端备份；在设置底部或关于页连点版本号 5 次可直达诊断日志排查问题。',
  },
  {
    id: 'pull-quick-sheet',
    group: 'quick-record',
    icon: 'flash-outline',
    title: '唤出快捷记账面板',
    gesture: '底部栏向上滑动',
    summary: '在底栏任意位置向上滑动即可拉出快捷记账面板；打开应用时居中「+」上方会短暂闪烁向上箭头作为手势提示。',
  },
  {
    id: 'radial-fab',
    group: 'quick-record',
    icon: 'radio-button-on-outline',
    title: '扇形极速一键记账',
    gesture: '点按 / 长按「+」并滑选',
    summary: '点按底栏居中纯「+」圆钮直接进入完整记账；长按「+」绽放常用扇形菜单（模板优先、常用推荐补位），滑到对应项松手即刻入账。',
  },
  {
    id: 'scrub-quick-tile',
    group: 'quick-record',
    icon: 'options-outline',
    title: '快捷卡免打字微调',
    gesture: '长按卡片上下/左右滑',
    summary: '长按快捷卡片上下滑快速调金额、左右滑切换账户；轻点入账 3 秒内可原地撤销。',
  },
  {
    id: 'quick-card-order',
    group: 'quick-record',
    icon: 'apps-outline',
    title: '原地编辑快捷卡片',
    gesture: '点右上角编辑图标',
    summary: '上滑底栏，左侧「+」新建快捷卡片，右侧编辑图标进入抖动模式（平滑切换为对号完成图标）：按下卡片即刻浮起并震动反馈，拖动排序（停靠左右边缘自动翻页），松手吸附落座保存；点右上角红色减号确认删除。长按底栏「+」优先显示前 5 张，推荐项先点「常驻」再整理。',
  },
  {
    id: 'recommend-promote',
    group: 'quick-record',
    icon: 'pin-outline',
    title: '常用推荐一键常驻',
    gesture: '点推荐行 / 点「常驻」',
    summary: '面板下方常驻展示近 30 天常用记账推荐（近 7 天权重更高），尚无高频记录时给出推荐模板：点行即刻入账并可撤销，点「常驻」把这笔固化成快捷模板。',
  },
  {
    id: 'recurring-quick-post',
    group: 'quick-record',
    icon: 'repeat-outline',
    title: '首页待入账与扣款方式',
    gesture: '总览下点「记一笔」',
    summary:
      '主界面总览卡下方列出已到日、尚未入账的固定支出与房贷，点「记一笔」即可入账并当场撤回。在设置 › 周期账单编辑固定支出或房贷时，可为每个项目单独选择「仅单账户」「按顺序」（添加同币种账户并排顺序，余额/可用额度不足时手动与自动入账均整笔切至下一账户，全部不足跳过不入账）或「每次手动」（不预设账户并关闭自动入账，到期入账时再现选扣款账户）。',
  },
  {
    id: 'batch-record',
    group: 'quick-record',
    icon: 'copy-outline',
    title: '批量连记复制与继承',
    gesture: '设置侧栏 › 批量记账',
    summary: '在设置侧栏「账务工具 › 批量记账」进入；顶部横滑条一键追加模板，选分类即定收支，支持单行独立日期（适合旅行多日补记）、误删 4 秒撤销、错误自动定位与返回防丢草稿，「复制」整行照抄、「下一笔」继承并自动求值，一次原子入账全部。',
  },
  {
    id: 'record-account-expand',
    group: 'quick-record',
    icon: 'grid-outline',
    title: '账户横滑条上下滑展开分组面板',
    gesture: '在账户横滑条上滑或下滑',
    summary:
      '记一笔、转账、还款与快捷卡片的账户横滑条保持 60dp 白卡直选；在横滑条向上或向下滑均可展开「选择账户」面板（紧凑抬头 + 账户大类分组 3 列白卡，选中卡带右上角对勾）；展开后可安心上下滑动浏览而不误收起；点选账户自动居中并收起，点击右上角 ×、面板空白/卡缝、上方区域或返回键即可收起并保留原账户。',
  },
  {
    id: 'credit-billing-cycle',
    group: 'ledger',
    icon: 'card-outline',
    title: '信用账期滑动切期与账期详情',
    gesture: '账期卡左右滑 / 点开详情',
    summary:
      '在信用账户详情页的账期卡左右滑动或点左右箭头即可切换历期账单，点击账期卡进入「账期详情」查看消费/退款/还款明细、切换「出账日当天消费」归属（计入下一期/计入本期）并发起「去还这一期」；大卡及吸顶小卡均快捷支持还款与记一笔，底部恒留「记一笔」。信用还款页采用免滚动紧凑布局：上方为单行目标账单卡（右侧并排当前待还与还款后结果）、全额/按账期/提前分段切换（含紧凑两行切期条）及「本次还款 | 手续费」并排双输入框（默认「无手续费」，空值聚焦时光标位于占位字符左侧，点按直接复用底部计算键盘录入）；底部与「记一笔」完全一致（左备注右金额 + 横滑付款账户条支持上滑展开 + 右侧日期 + 4×4 计算键盘）。',
  },
  {
    id: 'mortgage-schedule-undo',
    group: 'ledger',
    icon: 'calendar-outline',
    title: '房贷还款计划与月供撤回',
    gesture: '点「还款计划 ›」/ 撤回图标',
    summary:
      '房贷卡片可查看剩余全部期数的还款计划并设置分段利率调整（保存前后月供与总利息历史对照）；记本期月供时若同月重复或已过还款日会先提醒，入账后可从卡片撤回图标或 Toast 撤回，流水、账户余额与剩余本金/期数一并恢复。',
  },
  {
    id: 'unified-ledger-adjustments',
    group: 'ledger',
    icon: 'git-compare-outline',
    title: '单源明细与按需平账记录',
    gesture: '平账默认调余额 / 勾选入明细',
    summary:
      '在账户详情中发起的记一笔、还款、转账以及勾选「生成平账记录」生成的收支流水均与总明细同源同步；平账勾选生成记录后，点「平账分类」进入记一笔同款二级分类网格选择并自动记住上次收/支分类；新建账户的期初余额与未勾选的平账仅调整余额，不写多余记录。',
  },
  {
    id: 'account-dashboard',
    group: 'ledger',
    icon: 'stats-chart-outline',
    title: '单账户统计看板',
    gesture: '详情右上角看板图标',
    summary: '在任意账户详情标题栏右上角点击看板图标，查看该账户累计流入/流出、近 30 天与近 12 月柱图及支出分类 Top 5。',
  },
  {
    id: 'multi-currency',
    group: 'ledger',
    icon: 'cash-outline',
    title: '多货币账户与交易时汇率',
    gesture: '设置 › 货币与汇率',
    summary:
      '新建或编辑账户可点按「结算货币」摘要行选择账户币种（已有余额、流水、快捷模板或周期计划时锁定并显示原因）；记账、跨币种转账/还款按账户币种输入并保存交易时汇率快照，金额区可点按手动改汇率，交易详情也能随时修改；设置 › 货币与汇率可切换基准货币、刷新实时汇率、按币种手动覆盖或恢复自动汇率。',
  },
  {
    id: 'card-info-copy',
    group: 'ledger',
    icon: 'clipboard-outline',
    title: '账户信息二级页与一键复制',
    gesture: '点详情右上角「账户信息 ›」',
    summary:
      '点击账户详情大卡右上角「账户信息 ›」文字链接进入完整账户信息页，集中查看卡号、开户行、额度、出账日规则、利率、备注与账务状态；点按任意信息行可单独复制，点「复制全部」可一键汇总复制到剪贴板。',
  },
  {
    id: 'counterparty-ledger',
    group: 'ledger',
    icon: 'people-outline',
    title: '转账双卡预览与多人往来',
    gesture: '点行选户 / 点右缘互换',
    summary:
      '转账页上方采用无框双行路由卡（点按切换正在选哪一端、右缘一键互换，底部横滑账户条直选并支持上滑展开网格），下方附独立「本次变动预览」卡片（跨币种切换为并排双输入卡与参考汇率入口，空值聚焦光标在占位左侧）。涉及欠款或借出账户时可填对方，账户详情按人拆分余额并跨账户同名合计。',
  },
  {
    id: 'swipe-period',
    group: 'ledger',
    icon: 'calendar-outline',
    title: '切期与本月单日财务分析',
    gesture: '滑顶部日期行 / 点卡',
    summary: '按月或按年模式下左右滑动总览卡顶部日期行可切换周期，点击总览卡直达财务分析，按月视图支持「本月单日分析」逐日点选与下钻明细。',
  },
  {
    id: 'daily-balance-toggle',
    group: 'ledger',
    icon: 'swap-vertical-outline',
    title: '单日结余点按切换',
    gesture: '点按日头小计',
    summary: '明细页与账户详情页均支持点按日头小计，在「支 / 收」与当日「结余」间来回切换；逐日独立且离开页面自动复原。',
  },
  {
    id: 'press-row-menu',
    group: 'ledger',
    icon: 'hand-left-outline',
    title: '明细行长按竖向菜单',
    gesture: '按住滑选或松手定格点选',
    summary: '长按明细行在手指按下位置弹出竖向菜单（自动避让屏幕边缘），可直接不松手滑到「修改 / 复制 / 删除 / 退款」松手执行；若未滑动直接松手，菜单会定格保留供点选，点空白处关闭。',
  },
  {
    id: 'swipe-tx-row',
    group: 'ledger',
    icon: 'return-up-back-outline',
    title: '单笔左滑与关联退款',
    gesture: '流水行左滑 / 点按',
    summary: '流水向左滑出「修改 → 复制 → 删除 → 退款/追加退款」菜单；常规单笔删除直接执行，底栏上方会让出一条撤销提示，打开其他页面时由新页面盖住它；含关联退款/手续费/报销的记录仍保留二次确认；明细行最小 60dp，备注在时间后轻量回显（高级设置可关闭）。',
  },
  {
    id: 'refund-accounting',
    group: 'ledger',
    icon: 'return-down-back-outline',
    title: '退款处理',
    gesture: '设置 › 高级设置',
    summary: '默认按到账日计入收入。选择「冲减原支出」后，支出 100 元、退款 30 元，原账单记支出 70 元，到账日不计收入。跨月退款也按原账单日期计算，切换不改余额。',
  },
  {
    id: 'calculator-keypad',
    group: 'ledger',
    icon: 'calculator-outline',
    title: '内置键盘实时加减计算',
    gesture: '输入「+ / -」表达式',
    summary: '记账、批量记账、还款与平账均内置整数「分」精度加减计算键盘。算式不用先按等号，保存、下一笔或确认会直接按结果入账。',
  },
  {
    id: 'statement-import',
    group: 'ledger',
    icon: 'document-attach-outline',
    title: '外部账单本地导入与批次撤销',
    gesture: '设置 › 账单导入',
    summary:
      '在设置「账务工具 › 账单导入」按三步完成：选择文件 → 核对分类（可按全部 / 疑似重复 / 需确认分类筛选）→ 确认入账；本地解析微信支付 / 支付宝 / 银行 XLSX 与 CSV 流水并自动查重，导入批次可在历史中安全撤销。',
  },
  {
    id: 'account-reconciliation',
    group: 'ledger',
    icon: 'scale-outline',
    title: '账户对账与差额定位',
    gesture: '设置 › 账户对账',
    summary:
      '在设置「账务工具 › 账户对账」选择账户并录入实际余额/欠款（带正负号），对照账面余额计算差额，并列出上次对账后新增或修改的流水；对账记录不改余额，可一键前往账户详情「平账」。',
  },
  {
    id: 'cashflow-forecast',
    group: 'navigation',
    icon: 'trending-up-outline',
    title: '现金流与订阅预测',
    gesture: '设置 › 现金流与订阅',
    summary:
      '在「现金流与订阅」集中管理月度 / 季度 / 年度订阅续费，查看未来 12 个月预计收支与累计净现金流、展开每月明细，并按当前自然年汇总固定支出构成（含订阅与房贷，自动跳过已入账周期）。',
  },
  {
    id: 'backup-protection-rollback',
    group: 'navigation',
    icon: 'lock-closed-outline',
    title: '备份加密与本机回滚点',
    gesture: '设置 › 备份保护 / 高级设置',
    summary:
      '开启备份保护后本地导出与云端备份自动使用独立密码加密（AES-256-GCM，历史加密备份仍可用旧密码解锁）；覆盖恢复导入或清空账本前自动保存仅存本机的回滚点，可在高级设置一键恢复并来回切换。',
  },
];

/** 判断是否需要展示首次启动轻量引导（仅当未记录已读标记时返回 true） */
export function shouldShowFirstLaunchGuide(savedRaw: string | null): boolean {
  return savedRaw !== '1';
}

/** 宽松解析情景提示已读集合（JSON 对象或字符串数组均兼容） */
export function parseContextualTipsSeen(raw: string | null): Record<string, boolean> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    const out: Record<string, boolean> = {};
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item.trim()) out[item.trim()] = true;
      }
      return out;
    }
    if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (value === true) out[key] = true;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** 情景提示仅在其触发条件成立且从未展示过时出现（每条全局一次） */
export function shouldShowContextualTip(
  tipId: string,
  enabled: boolean,
  seen: Readonly<Record<string, boolean>>
): boolean {
  return enabled && !seen[tipId];
}

/** 按功能分组输出全部手势与快捷技巧 */
export function getGroupedGestureTips(): {
  group: GestureTipGroup;
  title: string;
  items: GestureTipItem[];
}[] {
  const order: GestureTipGroup[] = ['quick-record', 'navigation', 'ledger'];
  return order.map((group) => ({
    group,
    title: GESTURE_TIP_GROUP_LABELS[group],
    items: GESTURE_TIPS_CATALOG.filter((item) => item.group === group),
  }));
}
