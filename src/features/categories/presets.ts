import type { CategoryType } from './types';

export interface PresetCategorySeed {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  /** 上级预设分类 ID；一级为 null */
  parentId: string | null;
  sortOrder: number;
}

interface PresetChildDef {
  /** 拼接到上级 ID 后形成稳定 ID（如 cat_exp_food_breakfast） */
  key: string;
  name: string;
  icon: string;
}

interface PresetRootDef {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  children: readonly PresetChildDef[];
}

/**
 * 预设分类树。一级 ID 与 v0.1.0 保持一致（历史账目引用不变），二级 ID 由一级 ID + key 组成。
 * 二级分类继承一级的颜色。
 */
const PRESET_TREE: readonly PresetRootDef[] = [
  // 支出分类
  {
    id: 'cat_exp_food',
    name: '餐饮饮食',
    type: 'expense',
    icon: 'restaurant-outline',
    color: '#D97706',
    children: [
      { key: 'lunch', name: '堂食外卖', icon: 'mci:silverware-fork-knife' },
      { key: 'drinks', name: '水果零饮', icon: 'mci:fruit-grapes' },
      { key: 'dinner', name: '食材调料', icon: 'mci:carrot' },
    ],
  },
  {
    id: 'cat_exp_housing',
    name: '居家住房',
    type: 'expense',
    icon: 'home-outline',
    color: '#0F766E',
    children: [
      { key: 'mortgage', name: '房贷', icon: 'fa6:house' },
      { key: 'water', name: '水费', icon: 'water-outline' },
      { key: 'electricity', name: '电费', icon: 'flash-outline' },
      { key: 'gas', name: '燃气费', icon: 'flame-outline' },
      { key: 'property', name: '物业费', icon: 'mci:home-city-outline' },
      { key: 'heating', name: '取暖费', icon: 'mci:fireplace' },
      { key: 'cleaning', name: '家政保洁', icon: 'mci:broom' },
      { key: 'repair', name: '维修装修', icon: 'mci:tools' },
      { key: 'rent', name: '房租', icon: 'feather:key' },
    ],
  },
  {
    id: 'cat_exp_clothing',
    name: '服饰个护',
    type: 'expense',
    icon: 'mci:tshirt-crew-outline',
    color: '#DB2777',
    children: [
      { key: 'haircut', name: '美发理发', icon: 'cut-outline' },
      { key: 'clothes', name: '衣帽鞋靴', icon: 'mci:hanger' },
      { key: 'beauty', name: '洗护美妆', icon: 'mci:spray-bottle' },
      { key: 'accessory', name: '配饰珠宝', icon: 'diamond-outline' },
    ],
  },
  {
    id: 'cat_exp_baby',
    name: '母婴育儿',
    type: 'expense',
    icon: 'mci:baby-face-outline',
    color: '#E11D48',
    children: [
      { key: 'supplies', name: '母婴用品', icon: 'mci:baby-carriage' },
      { key: 'formula', name: '奶粉辅食', icon: 'mci:baby-bottle-outline' },
      { key: 'toys', name: '玩具绘本', icon: 'mci:teddy-bear' },
      { key: 'edu', name: '早教托育', icon: 'mci:human-child' },
    ],
  },
  {
    id: 'cat_exp_shopping',
    name: '综合购物',
    type: 'expense',
    icon: 'cart-outline',
    color: '#65A30D',
    children: [
      { key: 'daily', name: '日用百货', icon: 'bag-handle-outline' },
      { key: 'furniture', name: '家居家纺', icon: 'bed-outline' },
      { key: 'digital', name: '数码电器', icon: 'mci:washing-machine' },
      { key: 'hardware', name: '五金工具', icon: 'mci:hammer-wrench' },
      { key: 'stationery', name: '办公文具', icon: 'mci:notebook-outline' },
    ],
  },
  {
    id: 'cat_exp_vehicle',
    name: '用车消费',
    type: 'expense',
    icon: 'car-outline',
    color: '#2563EB',
    children: [
      { key: 'fuel', name: '加油充电', icon: 'mci:gas-station-outline' },
      { key: 'parking', name: '停车过路', icon: 'mci:parking' },
      { key: 'maintenance', name: '保养维修', icon: 'mci:car-wrench' },
      { key: 'wash', name: '洗车美容', icon: 'mci:car-wash' },
      { key: 'insurance', name: '车辆保险', icon: 'ant:insurance' },
      { key: 'fine', name: '违章年检', icon: 'mci:clipboard-text-outline' },
      { key: 'parking_mgmt', name: '车位租管', icon: 'mci:garage' },
    ],
  },
  {
    id: 'cat_exp_transport',
    name: '交通出行',
    type: 'expense',
    icon: 'bus-outline',
    color: '#0EA5E9',
    children: [
      { key: 'taxi', name: '滴滴打车', icon: 'mci:taxi' },
      { key: 'metro', name: '公交地铁', icon: 'subway-outline' },
      { key: 'bike', name: '共享单车', icon: 'bicycle-outline' },
      { key: 'trip', name: '火车飞机', icon: 'airplane-outline' },
    ],
  },
  {
    id: 'cat_exp_telecom',
    name: '通讯数字',
    type: 'expense',
    icon: 'wifi-outline',
    color: '#4F46E5',
    children: [
      { key: 'phone', name: '话费流量', icon: 'call-outline' },
      { key: 'broadband', name: '网络消费', icon: 'mci:web' },
      { key: 'subscription', name: '会员订阅', icon: 'mci:calendar-clock-outline' },
      { key: 'cloud', name: '云服务费', icon: 'mci:server-outline' },
    ],
  },
  {
    id: 'cat_exp_medical',
    name: '医疗健康',
    type: 'expense',
    icon: 'medkit-outline',
    color: '#DC2626',
    children: [
      { key: 'clinic', name: '挂号门诊', icon: 'medical-outline' },
      { key: 'medicine', name: '医药用品', icon: 'bandage-outline' },
      { key: 'hospital', name: '住院花销', icon: 'mci:hospital-building' },
      { key: 'massage', name: '保健按摩', icon: 'mci:spa-outline' },
      { key: 'vaccine', name: '疫苗体检', icon: 'mci:needle' },
    ],
  },
  {
    id: 'cat_exp_entertainment',
    name: '休闲娱乐',
    type: 'expense',
    icon: 'game-controller-outline',
    color: '#7C3AED',
    children: [
      { key: 'movie', name: '电影演出', icon: 'film-outline' },
      { key: 'game', name: '游戏娱乐', icon: 'game-controller-outline' },
      { key: 'sport', name: '运动健身', icon: 'barbell-outline' },
      { key: 'travel', name: '旅游度假', icon: 'map-outline' },
    ],
  },
  {
    id: 'cat_exp_education',
    name: '学习教育',
    type: 'expense',
    icon: 'book-outline',
    color: '#15803D',
    children: [
      { key: 'tuition', name: '学费杂费', icon: 'mci:book-education-outline' },
      { key: 'exam', name: '考试报名', icon: 'create-outline' },
      { key: 'course', name: '课外培训', icon: 'school-outline' },
      { key: 'books', name: '书籍资料', icon: 'mci:bookshelf' },
    ],
  },
  {
    id: 'cat_exp_social',
    name: '人情往来',
    type: 'expense',
    icon: 'gift-outline',
    color: '#EA580C',
    children: [
      { key: 'redpacket', name: '红包礼金', icon: 'ant:red-envelope' },
      { key: 'gift', name: '赠送礼物', icon: 'gift-outline' },
      { key: 'treat', name: '请客聚餐', icon: 'beer-outline' },
    ],
  },
  {
    id: 'cat_exp_insurance',
    name: '保险金融',
    type: 'expense',
    icon: 'shield-checkmark-outline',
    color: '#059669',
    children: [
      { key: 'commercial', name: '商业保险', icon: 'ant:insurance' },
      { key: 'social_sec', name: '社保医保', icon: 'mci:hospital-box-outline' },
      { key: 'fee', name: '利息手续费', icon: 'mci:percent-outline' },
      { key: 'tax', name: '税费滞纳', icon: 'mci:scale-balance' },
    ],
  },
  {
    id: 'cat_exp_other',
    name: '其他支出',
    type: 'expense',
    icon: 'ellipsis-horizontal-circle-outline',
    color: '#64748B',
    children: [
      { key: 'convenience', name: '便民杂务', icon: 'mci:hand-coin-outline' },
      { key: 'express', name: '快递邮寄', icon: 'mci:truck-delivery-outline' },
      { key: 'loss', name: '意外损失', icon: 'alert-circle-outline' },
      { key: 'adjust', name: '支出平账', icon: 'mci:calculator-variant-outline' },
    ],
  },

  // 收入分类
  {
    id: 'cat_inc_salary',
    name: '职业薪酬',
    type: 'income',
    icon: 'briefcase-outline',
    color: '#059669',
    children: [
      { key: 'base', name: '工资薪水', icon: 'cash-outline' },
      { key: 'bonus', name: '奖金绩效', icon: 'trophy-outline' },
      { key: 'subsidy', name: '补贴退税', icon: 'mci:cash-refund' },
      { key: 'parttime', name: '兼职劳务', icon: 'laptop-outline' },
    ],
  },
  {
    id: 'cat_inc_invest',
    name: '理财收益',
    type: 'income',
    icon: 'trending-up-outline',
    color: '#0F766E',
    children: [
      { key: 'interest', name: '存款利息', icon: 'mci:piggy-bank-outline' },
      { key: 'fund', name: '投资理财', icon: 'mci:chart-areaspline' },
    ],
  },
  {
    id: 'cat_inc_redpacket',
    name: '人情礼往',
    type: 'income',
    icon: 'mci:gift-open-outline',
    color: '#E11D48',
    children: [
      { key: 'redpacket', name: '红包礼金', icon: 'ant:red-envelope' },
      { key: 'family', name: '家人给付', icon: 'mci:heart-multiple-outline' },
    ],
  },
  {
    id: 'cat_inc_refund',
    name: '退款报销',
    type: 'income',
    icon: 'return-down-back-outline',
    color: '#2563EB',
    children: [
      { key: 'refund', name: '其他退款', icon: 'mci:cash-refund' },
      { key: 'reimburse', name: '垫资报销', icon: 'receipt-outline' },
      { key: 'claim', name: '保险理赔', icon: 'shield-checkmark-outline' },
      { key: 'deposit', name: '押金退回', icon: 'key-outline' },
    ],
  },
  {
    id: 'cat_inc_other',
    name: '其他收入',
    type: 'income',
    icon: 'add-circle-outline',
    color: '#64748B',
    children: [
      { key: 'resale', name: '二手转卖', icon: 'mci:tag-outline' },
      { key: 'cashback', name: '返现优惠', icon: 'mci:sale-outline' },
      { key: 'lottery', name: '中奖抽奖', icon: 'sparkles-outline' },
      { key: 'adjust', name: '收入平账', icon: 'mci:calculator-variant-outline' },
    ],
  },
];

function flattenPresetTree(tree: readonly PresetRootDef[]): PresetCategorySeed[] {
  const roots: PresetCategorySeed[] = [];
  const children: PresetCategorySeed[] = [];
  const rootOrder: Record<CategoryType, number> = { expense: 0, income: 0 };

  for (const root of tree) {
    rootOrder[root.type] += 10;
    roots.push({
      id: root.id,
      name: root.name,
      type: root.type,
      icon: root.icon,
      color: root.color,
      parentId: null,
      sortOrder: rootOrder[root.type],
    });
    root.children.forEach((child, index) => {
      children.push({
        id: `${root.id}_${child.key}`,
        name: child.name,
        type: root.type,
        icon: child.icon,
        color: root.color,
        parentId: root.id,
        sortOrder: (index + 1) * 10,
      });
    });
  }

  // 一级在前，保证插入二级时外键引用的上级已存在
  return [...roots, ...children];
}

export const PRESET_CATEGORIES: readonly PresetCategorySeed[] = flattenPresetTree(PRESET_TREE);

export const CUSTOM_CATEGORY_ICONS: readonly string[] = [
  'restaurant-outline',
  'cafe-outline',
  'bag-handle-outline',
  'cart-outline',
  'bus-outline',
  'car-outline',
  'home-outline',
  'game-controller-outline',
  'film-outline',
  'medkit-outline',
  'fitness-outline',
  'book-outline',
  'shirt-outline',
  'gift-outline',
  'paw-outline',
  'briefcase-outline',
  'trending-up-outline',
  'cash-outline',
  'star-outline',
  'pricetag-outline',
] as const;

export const CUSTOM_CATEGORY_COLORS: readonly string[] = [
  '#0F766E',
  '#059669',
  '#0284C7',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#DB2777',
  '#5C6479',
] as const;
