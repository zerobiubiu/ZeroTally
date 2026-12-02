/**
 * 全应用图标目录（分类图标 + 账户图标 + icongo 双模式真实矢量品牌/银行扩展包）：
 * - 分类图标覆盖 13 大主题、340+ 精选图标（含生活细分场景与恒线框的商业消费 App 矢量图标）；
 * - 账户图标覆盖 10 个纯净分组（通用、支付与App、银行、国际卡与跨境、专户与理财各分全彩与线框两组，全量 1:1 一一对应）；
 * - 统一提供中英文关键词检索、展示名查询与兼容 `brand:` / `brand-line:` 及存量通用图标名的分组定位。
 */
import { IFONT_BANK_SEEDS, type IfontBankSeed } from './icongo-vectors';
import { getBrandIconSpec, toBrandIconVariant } from './brand-icons';

export interface IconCatalogGroup {
  key: string;
  label: string;
  icons: readonly string[];
}

export const CATEGORY_ICON_GROUPS: readonly IconCatalogGroup[] = [
  {
    key: 'food',
    label: '餐饮美食',
    icons: [
      'restaurant-outline',
      'fast-food-outline',
      'cafe-outline',
      'ice-cream-outline',
      'pizza-outline',
      'wine-outline',
      'beer-outline',
      'nutrition-outline',
      'mci:noodles',
      'mci:rice',
      'mci:food-outline',
      'mci:food-apple-outline',
      'mci:cup-outline',
      'mci:cake-variant-outline',
      'mci:silverware-fork-knife',
      'mci:pot-steam-outline',
      'mci:bread-slice-outline',
      'mci:cookie-outline',
      'mci:coffee-outline',
      'mci:coffee-to-go-outline',
      'mci:tea-outline',
      'mci:hamburger',
      'mci:food-hot-dog',
      'mci:french-fries',
      'mci:food-drumstick-outline',
      'mci:food-steak',
      'mci:fish',
      'mci:grill-outline',
      'mci:chili-mild-outline',
      'mci:fruit-cherries',
      'mci:carrot',
      'mci:bottle-soda-classic-outline',
      'mci:glass-cocktail',
      'mci:candy-outline',
    ],
  },
  {
    key: 'shopping',
    label: '购物服饰',
    icons: [
      'bag-handle-outline',
      'cart-outline',
      'basket-outline',
      'shirt-outline',
      'glasses-outline',
      'watch-outline',
      'diamond-outline',
      'storefront-outline',
      'mci:shopping-outline',
      'mci:tshirt-crew-outline',
      'mci:shoe-sneaker',
      'mci:shoe-heel',
      'mci:hat-fedora',
      'mci:sunglasses',
      'mci:lipstick',
      'mci:bag-personal-outline',
      'mci:hanger',
      'mci:package-variant-closed',
      'mci:truck-delivery-outline',
      'mci:tag-outline',
      'mci:sale-outline',
      'mci:barcode-scan',
      'mci:ring',
      'mci:necklace',
      'mci:spray-bottle',
      'mci:mirror-rectangle',
      'mci:gift-open-outline',
      'mci:cart-heart',
    ],
  },
  {
    key: 'transport',
    label: '交通出行',
    icons: [
      'bus-outline',
      'subway-outline',
      'car-outline',
      'bicycle-outline',
      'airplane-outline',
      'train-outline',
      'boat-outline',
      'walk-outline',
      'speedometer-outline',
      'mci:taxi',
      'mci:gas-station-outline',
      'mci:ev-station',
      'mci:parking',
      'mci:scooter',
      'mci:motorbike',
      'mci:moped-outline',
      'mci:highway',
      'mci:bag-suitcase-outline',
      'mci:car-wash',
      'mci:car-wrench',
      'mci:car-tire-alert',
      'mci:tram',
      'mci:ferry',
      'mci:airplane-takeoff',
      'mci:bicycle-electric',
      'mci:compass-outline',
      'mci:map-marker-path',
      'mci:road-variant',
    ],
  },
  {
    key: 'housing',
    label: '居家物业',
    icons: [
      'home-outline',
      'bed-outline',
      'key-outline',
      'water-outline',
      'flash-outline',
      'flame-outline',
      'construct-outline',
      'business-outline',
      'mci:sofa-outline',
      'mci:washing-machine',
      'mci:fridge-outline',
      'mci:air-conditioner',
      'mci:broom',
      'mci:lightbulb-outline',
      'mci:flower-outline',
      'mci:tools',
      'mci:television',
      'mci:microwave',
      'mci:vacuum-outline',
      'mci:fan',
      'mci:shower-head',
      'mci:toilet',
      'mci:chair-rolling',
      'mci:lamp-outline',
      'mci:cctv',
      'mci:home-city-outline',
      'mci:hammer-wrench',
      'mci:sprout-outline',
    ],
  },
  {
    key: 'entertainment',
    label: '休闲娱乐',
    icons: [
      'game-controller-outline',
      'film-outline',
      'musical-notes-outline',
      'camera-outline',
      'map-outline',
      'headset-outline',
      'mci:ticket-confirmation-outline',
      'mci:popcorn',
      'mci:tent',
      'mci:microphone-variant',
      'mci:palette-outline',
      'mci:guitar-acoustic',
      'mci:piano',
      'mci:cards-playing-outline',
      'mci:dice-multiple-outline',
      'mci:chess-knight',
      'mci:puzzle-outline',
      'mci:party-popper',
      'mci:balloon',
      'mci:beach',
      'mci:campfire',
      'mci:ferris-wheel',
      'mci:drama-masks',
      'mci:speaker',
      'mci:binoculars',
      'mci:book-open-page-variant-outline',
    ],
  },
  {
    key: 'sports',
    label: '运动户外',
    icons: [
      'barbell-outline',
      'basketball-outline',
      'football-outline',
      'tennisball-outline',
      'bicycle-outline',
      'fitness-outline',
      'mci:dumbbell',
      'mci:run',
      'mci:swim',
      'mci:badminton',
      'mci:table-tennis',
      'mci:volleyball',
      'mci:baseball',
      'mci:golf',
      'mci:ski',
      'mci:skateboard',
      'mci:hiking',
      'mci:meditation',
      'mci:boxing-glove',
      'mci:bowling',
      'mci:billiards',
      'mci:kayaking',
    ],
  },
  {
    key: 'health',
    label: '医疗美容',
    icons: [
      'medkit-outline',
      'medical-outline',
      'bandage-outline',
      'pulse-outline',
      'heart-outline',
      'shield-checkmark-outline',
      'cut-outline',
      'color-palette-outline',
      'mci:stethoscope',
      'mci:pill',
      'mci:hospital-building',
      'mci:tooth-outline',
      'mci:spa-outline',
      'mci:needle',
      'mci:eye-outline',
      'mci:brain',
      'mci:thermometer',
      'mci:ambulance',
      'mci:doctor',
      'mci:content-cut',
      'mci:hair-dryer-outline',
      'mci:lotion-outline',
      'mci:face-woman-shimmer-outline',
      'mci:medical-bag',
    ],
  },
  {
    key: 'pet_family',
    label: '宠物育儿',
    icons: [
      'paw-outline',
      'happy-outline',
      'mci:cat',
      'mci:dog',
      'mci:dog-side',
      'mci:bone',
      'mci:bird',
      'mci:fishbowl-outline',
      'mci:rabbit',
      'mci:turtle',
      'mci:baby-carriage',
      'mci:baby-bottle-outline',
      'mci:baby-face-outline',
      'mci:cradle-outline',
      'mci:teddy-bear',
      'mci:toy-brick-outline',
      'mci:human-child',
      'mci:human-pregnant',
      'mci:family-tree',
      'mci:human-male-female-child',
    ],
  },
  {
    key: 'study_work',
    label: '办公学习',
    icons: [
      'book-outline',
      'school-outline',
      'briefcase-outline',
      'print-outline',
      'create-outline',
      'pencil-outline',
      'time-outline',
      'mci:pen',
      'mci:notebook-outline',
      'mci:calculator-variant-outline',
      'mci:book-education-outline',
      'mci:certificate-outline',
      'mci:translate',
      'mci:desk',
      'mci:clipboard-text-outline',
      'mci:folder-outline',
      'mci:file-document-outline',
      'mci:presentation',
      'mci:chart-box-outline',
      'mci:account-tie-outline',
      'mci:calendar-clock-outline',
      'mci:compass-rose',
      'mci:microscope',
      'mci:flask-outline',
    ],
  },
  {
    key: 'digital',
    label: '数码订阅',
    icons: [
      'laptop-outline',
      'phone-portrait-outline',
      'tablet-portrait-outline',
      'wifi-outline',
      'call-outline',
      'globe-outline',
      'cloud-outline',
      'ribbon-outline',
      'mci:keyboard-outline',
      'mci:mouse-outline',
      'mci:monitor',
      'mci:cellphone',
      'mci:sim-outline',
      'mci:watch-variant',
      'mci:earbuds-outline',
      'mci:router-wireless',
      'mci:server-outline',
      'mci:database-outline',
      'mci:usb-flash-drive-outline',
      'mci:sd',
      'mci:robot-outline',
      'mci:code-tags',
      'mci:chip',
      'mci:television-play',
    ],
  },
  {
    key: 'finance',
    label: '金融理财',
    icons: [
      'wallet-outline',
      'card-outline',
      'cash-outline',
      'trending-up-outline',
      'stats-chart-outline',
      'pie-chart-outline',
      'receipt-outline',
      'trophy-outline',
      'return-down-back-outline',
      'repeat-outline',
      'mci:piggy-bank-outline',
      'mci:bank-outline',
      'mci:hand-coin-outline',
      'mci:cash-multiple',
      'mci:chart-line',
      'mci:scale-balance',
      'mci:percent-outline',
      'mci:gold',
      'mci:safe-square-outline',
      'mci:currency-cny',
      'mci:currency-usd',
      'mci:bitcoin',
      'mci:gavel',
      'ant:red-envelope',
      'ant:insurance',
      'ant:stock',
    ],
  },
  {
    key: 'social',
    label: '人情生活',
    icons: [
      'gift-outline',
      'people-outline',
      'mail-outline',
      'mail-open-outline',
      'star-outline',
      'sparkles-outline',
      'sunny-outline',
      'moon-outline',
      'pricetag-outline',
      'hand-left-outline',
      'alert-circle-outline',
      'add-circle-outline',
      'ellipsis-horizontal-circle-outline',
      'mci:cake',
      'mci:handshake-outline',
      'mci:heart-multiple-outline',
      'mci:email-outline',
      'mci:charity',
      'mci:crown-outline',
      'mci:clover-outline',
      'mci:flower-tulip-outline',
      'mci:smoking',
      'mci:account-group-outline',
      'mci:dots-horizontal-circle-outline',
    ],
  },
  {
    key: 'brands',
    label: '商业与App',
    icons: [
      'brand-line:wechat-pay',
      'brand-line:alipay',
      'brand-line:taobao',
      'brand-line:jd',
      'brand-line:pdd',
      'brand-line:meituan',
      'brand-line:eleme',
      'brand-line:douyin',
      'brand-line:kuaishou',
      'brand-line:xiaohongshu',
      'brand-line:bilibili',
      'brand-line:didi',
      'brand-line:trip',
      'brand-line:qq-pay',
      'brand-line:weibo',
      'brand-line:zhihu',
      'brand-line:baidu',
      'brand-line:dingtalk',
      'brand-line:luckin',
      'brand-line:starbucks',
      'brand-line:mcdonalds',
      'brand-line:kfc',
      'brand-line:hema',
      'brand-line:netease-music',
      'brand-line:ai-service',
      'brand-line:apple',
      'brand-line:google',
      'brand-line:microsoft',
      'brand-line:amazon',
      'brand-line:netflix',
      'brand-line:spotify',
      'brand-line:youtube',
      'brand-line:steam',
      'brand-line:playstation',
      'brand-line:xbox',
      'brand-line:switch',
      'brand-line:discord',
      'brand-line:github',
      'brand-line:dropbox',
      'brand-line:notion',
      'brand-line:figma',
      'brand-line:uber',
      'brand-line:airbnb',
      'brand-line:tesla',
      'brand-line:paypal',
      'brand-line:unionpay',
    ],
  },
] as const;

/** 按分组语义把品牌图标目录拆为「全彩」「线框」两个纯净分组（同组内绝不混排两种变体） */
function splitBrandGroupByMode(group: {
  key: string;
  label: string;
  icons: readonly string[];
}): IconCatalogGroup[] {
  const colorIcons = group.icons.filter((name) => name.startsWith('brand:'));
  return [
    { key: group.key, label: `${group.label}·全彩`, icons: colorIcons },
    {
      key: `${group.key}_line`,
      label: `${group.label}·线框`,
      icons: colorIcons.map((name) => toBrandIconVariant(name, 'outline')),
    },
  ];
}

const ACCOUNT_GENERAL_GROUP: IconCatalogGroup = {
  key: 'general',
  label: '通用',
  icons: [
    'brand:general-wallet',
    'brand:general-cash',
    'brand:general-card',
    'brand:general-mobile-pay',
    'brand:general-invest',
    'brand:general-institution',
    'brand:general-bill',
    'brand:general-multi',
    'brand:general-piggy',
    'brand:general-bank',
    'brand:general-safe',
    'brand:general-banknotes',
    'brand:general-chip-card',
    'brand:general-member-card',
    'brand:general-gift-card',
    'brand:general-loan',
    'brand:general-cny',
    'brand:general-usd',
    'brand:general-eur',
    'brand:general-jpy',
    'brand:general-gbp',
    'brand:general-gold',
    'brand:general-stock',
    'brand:general-fund',
    'brand:general-insurance',
    'brand:general-property',
    'brand:general-trend',
    'brand:general-salary',
  ],
};

/** 存量旧版通用矢量图标名到新版双模式线框 ID 的映射，供历史账户打开图标选择器时精准定位分组 */
const LEGACY_GENERAL_ICON_ALIAS: Readonly<Record<string, string>> = {
  'wallet-outline': 'brand-line:general-wallet',
  'cash-outline': 'brand-line:general-cash',
  'card-outline': 'brand-line:general-card',
  'phone-portrait-outline': 'brand-line:general-mobile-pay',
  'trending-up-outline': 'brand-line:general-invest',
  'business-outline': 'brand-line:general-institution',
  'receipt-outline': 'brand-line:general-bill',
  'layers-outline': 'brand-line:general-multi',
  'gift-outline': 'brand-line:general-gift-card',
  'hand-left-outline': 'brand-line:general-loan',
  'mci:piggy-bank-outline': 'brand-line:general-piggy',
  'mci:bank-outline': 'brand-line:general-bank',
  'mci:safe-square-outline': 'brand-line:general-safe',
  'mci:cash-multiple': 'brand-line:general-banknotes',
  'mci:credit-card-chip-outline': 'brand-line:general-chip-card',
  'mci:wallet-membership': 'brand-line:general-member-card',
  'mci:wallet-giftcard': 'brand-line:general-gift-card',
  'mci:hand-coin-outline': 'brand-line:general-loan',
  'mci:currency-cny': 'brand-line:general-cny',
  'mci:currency-usd': 'brand-line:general-usd',
  'mci:currency-eur': 'brand-line:general-eur',
  'mci:currency-jpy': 'brand-line:general-jpy',
  'mci:currency-gbp': 'brand-line:general-gbp',
  'mci:gold': 'brand-line:general-gold',
  'ant:stock': 'brand-line:general-stock',
  'ant:fund': 'brand-line:general-fund',
  'ant:insurance': 'brand-line:general-insurance',
  'ant:property-safety': 'brand-line:general-property',
  'mci:chart-areaspline': 'brand-line:general-trend',
  'mci:briefcase-outline': 'brand-line:general-salary',
};

const ACCOUNT_PAYMENT_GROUP: IconCatalogGroup = {
  key: 'payment_apps',
  label: '支付与App',
  icons: [
    'brand:wechat-pay',
    'brand:wechat-lqt',
    'brand:alipay',
    'brand:yuebao',
    'brand:huabei',
    'brand:jiebei',
    'brand:unionpay',
    'brand:ecny',
    'brand:jd',
    'brand:jd-baitiao',
    'brand:meituan',
    'brand:meituan-pay',
    'brand:douyin',
    'brand:kuaishou',
    'brand:pdd',
    'brand:taobao',
    'brand:qq-pay',
    'brand:apple-pay',
    'brand:huawei-pay',
    'brand:mi-pay',
    'brand:bestpay',
    'brand:google-pay',
    'brand:amazon-pay',
    'brand:paypal',
    'brand:stripe',
    'brand:wise',
    'brand:revolut',
  ],
};

/** 境内银行：合并国有/股份/互联网银行、城商行与农商农信，按主流优先排序，只按全彩与线框分两组 */
function bankIconNames(group: IfontBankSeed['group']): string[] {
  return IFONT_BANK_SEEDS.filter((seed) => seed.group === group).map((seed) => `brand:${seed.id}`);
}

const ACCOUNT_BANKS_CN_GROUP: IconCatalogGroup = {
  key: 'banks_cn',
  label: '银行',
  icons: [
    ...bankIconNames('national'),
    'brand:bank-webank',
    'brand:bank-mybank',
    ...bankIconNames('city'),
    ...bankIconNames('rural'),
  ],
};

const ACCOUNT_GLOBAL_CARDS_GROUP: IconCatalogGroup = {
  key: 'global_cards',
  label: '国际卡与跨境',
  icons: [
    'brand:visa',
    'brand:mastercard',
    'brand:amex',
    'brand:jcb',
    'brand:discover',
    'brand:bank-hsbc',
    'brand:bank-sc',
    'brand:bank-citi',
    'brand:bank-dbs',
    'brand:bank-hangseng',
    'brand:bank-boa',
    'brand:bank-jpmorgan',
    'brand:bank-ubs',
    'brand:wise',
    'brand:revolut',
    'brand:bitcoin',
    'brand:ethereum',
  ],
};

const ACCOUNT_SPECIAL_GROUP: IconCatalogGroup = {
  key: 'special',
  label: '专户与理财',
  icons: [
    'brand:medicare',
    'brand:social-security',
    'brand:housing-fund',
    'brand:securities',
    'brand:fund-account',
    'brand:campus-card',
    'brand:transit-card',
  ],
};

export const ACCOUNT_ICON_GROUPS: readonly IconCatalogGroup[] = [
  ...splitBrandGroupByMode(ACCOUNT_GENERAL_GROUP),
  ...splitBrandGroupByMode(ACCOUNT_PAYMENT_GROUP),
  ...splitBrandGroupByMode(ACCOUNT_BANKS_CN_GROUP),
  ...splitBrandGroupByMode(ACCOUNT_GLOBAL_CARDS_GROUP),
  ...splitBrandGroupByMode(ACCOUNT_SPECIAL_GROUP),
];

export const ALL_CATALOG_ICONS: readonly string[] = CATEGORY_ICON_GROUPS.flatMap((g) => g.icons);
export const ALL_ACCOUNT_CATALOG_ICONS: readonly string[] = ACCOUNT_ICON_GROUPS.flatMap(
  (g) => g.icons
);

/** 常用通用图标中文短标，便于账户图标选择与关键词搜索 */
const GENERIC_ICON_LABELS: Record<string, string> = {
  'wallet-outline': '钱包',
  'cash-outline': '现金',
  'card-outline': '银行卡',
  'phone-portrait-outline': '移动支付',
  'trending-up-outline': '理财',
  'business-outline': '机构',
  'receipt-outline': '账单借据',
  'layers-outline': '综合账户',
  'mci:piggy-bank-outline': '存钱罐',
  'mci:bank-outline': '银行',
  'mci:safe-square-outline': '保险箱',
  'mci:cash-multiple': '现钞',
  'mci:credit-card-chip-outline': '芯片卡',
  'mci:wallet-membership': '会员卡',
  'mci:wallet-giftcard': '礼品卡',
  'mci:hand-coin-outline': '借款',
  'mci:currency-cny': '人民币',
  'mci:currency-usd': '美元',
  'mci:currency-eur': '欧元',
  'mci:currency-jpy': '日元',
  'mci:currency-gbp': '英镑',
  'mci:gold': '黄金',
  'ant:stock': '股票',
  'ant:fund': '基金',
  'ant:insurance': '保险',
  'ant:property-safety': '房产资产',
  'ant:red-envelope': '红包',
  'mci:chart-areaspline': '收益趋势',
  'mci:briefcase-outline': '薪酬账户',
  'restaurant-outline': '餐饮',
  'fast-food-outline': '快餐',
  'cafe-outline': '咖啡',
  'ice-cream-outline': '甜品',
  'pizza-outline': '披萨',
  'wine-outline': '酒水',
  'beer-outline': '啤酒',
  'nutrition-outline': '水果蔬菜',
  'mci:noodles': '面条',
  'mci:rice': '米饭',
  'mci:tea-outline': '奶茶茶饮',
  'mci:coffee-outline': '咖啡',
  'mci:hamburger': '汉堡',
  'mci:grill-outline': '烧烤火锅',
  'bag-handle-outline': '购物',
  'cart-outline': '购物车',
  'shirt-outline': '服饰',
  'mci:lipstick': '美妆',
  'mci:package-variant-closed': '快递包裹',
  'bus-outline': '公交',
  'subway-outline': '地铁',
  'car-outline': '汽车',
  'mci:taxi': '打车',
  'mci:gas-station-outline': '加油',
  'mci:ev-station': '充电',
  'airplane-outline': '飞机',
  'train-outline': '火车高铁',
  'home-outline': '居家房租',
  'water-outline': '水费',
  'flash-outline': '电费',
  'flame-outline': '燃气',
  'game-controller-outline': '游戏',
  'film-outline': '电影',
  'musical-notes-outline': '音乐',
  'barbell-outline': '健身',
  'medkit-outline': '医疗',
  'mci:pill': '药品',
  'mci:tooth-outline': '牙科',
  'paw-outline': '宠物',
  'mci:cat': '猫咪',
  'mci:dog': '狗狗',
  'mci:baby-carriage': '母婴',
  'book-outline': '书籍',
  'school-outline': '学习教育',
  'laptop-outline': '电脑办公',
  'wifi-outline': '宽带网络',
  'gift-outline': '礼物人情',
};

/**
 * 获取图标用于展示与无障碍朗读的简洁中文名称。
 */
export function getIconDisplayLabel(iconName: string): string {
  const brand = getBrandIconSpec(iconName);
  if (brand) {
    return brand.label;
  }
  return GENERIC_ICON_LABELS[iconName] ?? iconName.replace(/^[a-z0-9]+:/, '');
}

/** 将存量旧版通用矢量图标名归一为新版账户图标目录中的对应线框名（便于高亮当前图标） */
export function resolveAccountCatalogIconName(iconName: string): string {
  return LEGACY_GENERAL_ICON_ALIAS[iconName] ?? iconName;
}

/**
 * 查找指定图标所属的分组 key（兼容 `brand:` 与 `brand-line:` 变体，找不到时回退到第一组）。
 * 账户目录按变体拆分纯净分组：优先精确命中自身变体所在组，再回退另一变体（兼容存量数据定位）。
 */
export function findIconGroupKey(
  groups: readonly IconCatalogGroup[],
  iconName: string
): string {
  const candidates = [iconName];
  const legacyMapped = LEGACY_GENERAL_ICON_ALIAS[iconName];
  if (legacyMapped) {
    candidates.push(legacyMapped);
  }
  for (const candidate of candidates) {
    for (const group of groups) {
      if (group.icons.includes(candidate)) {
        return group.key;
      }
    }
  }
  const colorVariant = toBrandIconVariant(iconName, 'color');
  const lineVariant = toBrandIconVariant(iconName, 'outline');
  for (const group of groups) {
    if (group.icons.includes(colorVariant) || group.icons.includes(lineVariant)) {
      return group.key;
    }
  }
  return groups[0]?.key ?? '';
}

/**
 * 按中英文关键词在图标分组中检索匹配图标（自动去重）。
 */
export function searchIconsInGroups(
  groups: readonly IconCatalogGroup[],
  rawQuery: string
): string[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return [];
  }
  const tokens = query.split(/\s+/).filter(Boolean);
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const group of groups) {
    const groupHaystack = `${group.key} ${group.label}`.toLowerCase();
    for (const iconName of group.icons) {
      if (seen.has(iconName)) {
        continue;
      }
      const brand = getBrandIconSpec(iconName);
      const label = getIconDisplayLabel(iconName);
      const haystack = [
        iconName,
        label,
        brand?.keywords ?? '',
        groupHaystack,
      ]
        .join(' ')
        .toLowerCase();

      if (tokens.every((t) => haystack.includes(t))) {
        seen.add(iconName);
        matched.push(iconName);
      }
    }
  }

  return matched;
}
