export const ONBOARDING_TIPS_SETTING_KEY = 'onboarding_tips_seen_v1';

export type GestureTipGroup = 'navigation' | 'quick-record' | 'ledger';

export interface GestureTipItem {
  id: string;
  group: GestureTipGroup;
  icon: string;
  title: string;
  gesture: string;
  summary: string;
  highlightInFirstLaunch?: boolean;
}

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
    title: '打开设置侧栏',
    gesture: '点顶部标题 / 右滑',
    summary: '在明细或资产页点击顶部大标题，或在明细页向右轻滑即可拉出设置抽屉。',
  },
  {
    id: 'swipe-tabs',
    group: 'navigation',
    icon: 'swap-horizontal-outline',
    title: '切换明细与资产',
    gesture: '页面左右滑动',
    summary: '页面主体或底栏左右滑动，在「明细」与「资产」两页间跟手切换，翻页成功伴随一次轻震确认。',
  },
  {
    id: 'asset-drag-sort',
    group: 'navigation',
    icon: 'reorder-three-outline',
    title: '资产长按拖拽排序',
    gesture: '长按账户行拖动',
    summary: '资产页长按账户行约 0.26 秒浮起，可在本分组内拖动排序、松手即保存；信用账户固定置顶，透支一眼可见。',
    highlightInFirstLaunch: true,
  },
  {
    id: 'asset-trend',
    group: 'navigation',
    icon: 'trending-up-outline',
    title: '资产变化趋势',
    gesture: '点按净资产卡',
    summary: '点击资产页净资产总览卡数据区，查看近 6 月 / 近 12 月 / 全部历史的净资产走势与逐月环比。',
  },
  {
    id: 'account-icon-groups',
    group: 'navigation',
    icon: 'color-palette-outline',
    title: '账户图标分组横滑',
    gesture: '图标浮窗左右滑',
    summary: '账户图标选择浮窗把全彩与线框按分组分开罗列，左右横滑或点分组条切换，点选即按各自样式保存。',
  },
  {
    id: 'pull-quick-sheet',
    group: 'quick-record',
    icon: 'flash-outline',
    title: '唤出快捷记账面板',
    gesture: '底部栏向上滑动',
    summary: '在底栏任意位置上滑即可拉出常用模板面板，顶栏图标还可进入批量补录。',
    highlightInFirstLaunch: true,
  },
  {
    id: 'radial-fab',
    group: 'quick-record',
    icon: 'radio-button-on-outline',
    title: '扇形极速一键记账',
    gesture: '长按「+」并滑选',
    summary: '长按底部居中「+」号绽放常用扇形菜单（模板优先、常用推荐补位），手指滑到对应项松手即刻入账。',
    highlightInFirstLaunch: true,
  },
  {
    id: 'scrub-quick-tile',
    group: 'quick-record',
    icon: 'options-outline',
    title: '快捷卡免打字微调',
    gesture: '长按卡片上下/左右滑',
    summary: '长按快捷卡片上下滑快速调金额、左右滑切换账户；轻点入账 3 秒内可原地撤销。',
    highlightInFirstLaunch: true,
  },
  {
    id: 'recommend-promote',
    group: 'quick-record',
    icon: 'pin-outline',
    title: '常用推荐一键常驻',
    gesture: '点推荐行 / 点「常驻」',
    summary: '面板下方常驻展示近 30 天高频记账推荐：点行即刻入账并可撤销，点「常驻」把这笔固化成快捷模板。',
  },
  {
    id: 'batch-record',
    group: 'quick-record',
    icon: 'copy-outline',
    title: '批量连记复制与继承',
    gesture: '键盘「复制 / 下一笔」',
    summary: '批量记账选分类即定收支，「复制」整行照抄、「下一笔」继承类型分类账户只键入金额，一次原子入账全部。',
  },
  {
    id: 'credit-billing-cycle',
    group: 'quick-record',
    icon: 'card-outline',
    title: '信用卡分账期还款',
    gesture: '账户详情切账期',
    summary: '信用卡详情按出账日分期查看消费与待还（出账日当天消费计入下一期），可上一期/下一期切换并「去还这一期」；按账期与提前还款只抵所选账期，全额还款从最早账期抵起，手续费可选。',
  },
  {
    id: 'counterparty-ledger',
    group: 'ledger',
    icon: 'people-outline',
    title: '一个账户记多人往来',
    gesture: '转账时填「对方」',
    summary: '转账涉及欠款或借出账户时可填对方，账户详情按人拆分余额；同名对方在其他账户也有往来时自动合计。',
  },
  {
    id: 'swipe-period',
    group: 'ledger',
    icon: 'calendar-outline',
    title: '切期与进入财务分析',
    gesture: '汇总卡左右滑 / 点按',
    summary: '左右滑动明细顶部总览卡可切换月/年周期，点击卡片直达多维账务分析。',
  },
  {
    id: 'daily-balance-toggle',
    group: 'ledger',
    icon: 'swap-vertical-outline',
    title: '单日结余点按切换',
    gesture: '点按日头小计',
    summary: '点按某天的日头小计，在「支 / 收」与当日「结余」间切换；逐日独立、默认收支，离开页面自动复原。',
  },
  {
    id: 'press-row-menu',
    group: 'ledger',
    icon: 'hand-left-outline',
    title: '明细行长按滑选',
    gesture: '按住行滑到动作松手',
    summary: '按住明细行绽放动作胶囊，滑到「修改 / 复制 / 删除 / 退款」上松手即执行（按类型可用），原点附近松手取消。',
    highlightInFirstLaunch: true,
  },
  {
    id: 'swipe-tx-row',
    group: 'ledger',
    icon: 'return-up-back-outline',
    title: '单笔左滑与关联退款',
    gesture: '流水行左滑 / 点按',
    summary: '流水向左滑出「修改 → 复制 → 删除 → 退款」菜单（按类型显示可用项）；点击条目弹出可上拉展开的详情浮窗。',
  },
  {
    id: 'calculator-keypad',
    group: 'ledger',
    icon: 'calculator-outline',
    title: '键盘实时加减计算',
    gesture: '输入「+ / -」表达式',
    summary: '记账与还款键盘内置整数「分」精度加减运算，多笔合并无需切换系统计算器。',
  },
];

/** 判断是否需要展示首次启动轻量引导（仅当未记录已读标记时返回 true） */
export function shouldShowFirstLaunchGuide(savedRaw: string | null): boolean {
  return savedRaw !== '1';
}

/** 提取首次启动引导卡展示的核心高频手势（固定 5 条，克制不打扰） */
export function getFirstLaunchHighlightTips(): GestureTipItem[] {
  return GESTURE_TIPS_CATALOG.filter((item) => item.highlightInFirstLaunch);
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
