/**
 * 商业 App、主流电子支付、国内商业银行、国际卡组织与专户双模式矢量品牌扩展包。
 * - 境内银行全彩 logo 采用 iconfont 合集 23316，其余真实 SVG 矢量路径驱动（来源：jaywcjlove/icongo 的 @icongo/bl、@icongo/lg、@icongo/ccp、@icongo/si 以及 24×24 原生双模式几何矢量），彻底杜绝单字文字替代；
 * - 支持双前缀存储与渲染：
 *   1. `brand:<id>`：全彩官方矢量风格；
 *   2. `brand-line:<id>`：与 ZeroTally 默认 UI 一致的透明极简线框风格；
 * - 分类图标恒以线框展示（存量 `brand:` 数据由 `toCategoryLineIcon` 仅在分类渲染语境映射，不改存储）；账户图标按各自选择的全彩/线框渲染。
 */
import { BRAND_VECTOR_ASSETS, IFONT_BANK_SEEDS, type BrandVectorAsset } from './icongo-vectors';

export const BRAND_ICON_PREFIX = 'brand:';
export const BRAND_LINE_ICON_PREFIX = 'brand-line:';

export type BrandIconRenderMode = 'color' | 'outline';

export interface BrandIconSpec {
  /** 不含前缀的唯一标识（对应 BRAND_VECTOR_ASSETS 键名） */
  id: string;
  /** 标准全彩图标名（`brand:<id>`） */
  name: string;
  /** 线框变体图标名（`brand-line:<id>`） */
  lineName: string;
  /** 选择器内短名称 */
  label: string;
  /** 中英文与缩写检索关键词 */
  keywords: string;
}

type BrandSeed = Omit<BrandIconSpec, 'name' | 'lineName'>;

const BRAND_SEEDS: readonly BrandSeed[] = [
  // ==================== 通用账户（28 项全彩与线框一一对应） ====================
  { id: 'general-wallet', label: '钱包', keywords: '钱包 通用 零钱 wallet general' },
  { id: 'general-cash', label: '现金', keywords: '现金 纸币 钞票 cash general' },
  { id: 'general-card', label: '银行卡', keywords: '银行卡 储蓄卡 借记卡 信用卡 card debit credit' },
  { id: 'general-mobile-pay', label: '移动支付', keywords: '移动支付 手机支付 扫码 mobile phone pay' },
  { id: 'general-invest', label: '理财', keywords: '理财 投资 收益 增长 invest wealth' },
  { id: 'general-institution', label: '机构', keywords: '机构 公司 企业 单位 institution business' },
  { id: 'general-bill', label: '账单借据', keywords: '账单 借据 欠款 凭证 bill receipt loan' },
  { id: 'general-multi', label: '综合账户', keywords: '综合账户 其他 多账户 layers multi other' },
  { id: 'general-piggy', label: '存钱罐', keywords: '存钱罐 储蓄 存款 攒钱 piggy savings' },
  { id: 'general-bank', label: '银行', keywords: '银行 通用银行 储蓄 bank general' },
  { id: 'general-safe', label: '保险箱', keywords: '保险箱 定期 储备 备用金 safe vault' },
  { id: 'general-banknotes', label: '现钞', keywords: '现钞 现金 备用金 banknotes cash' },
  { id: 'general-chip-card', label: '芯片卡', keywords: '芯片卡 信用卡 银行卡 chip card credit' },
  { id: 'general-member-card', label: '会员卡', keywords: '会员卡 储值卡 VIP member card' },
  { id: 'general-gift-card', label: '礼品卡', keywords: '礼品卡 购物卡 储值卡 礼券 gift card stored' },
  { id: 'general-loan', label: '借款', keywords: '借款 借出 欠款 借贷 loan lent debt' },
  { id: 'general-cny', label: '人民币', keywords: '人民币 货币 现金 rmb cny yuan' },
  { id: 'general-usd', label: '美元', keywords: '美元 外币 美金 usd dollar' },
  { id: 'general-eur', label: '欧元', keywords: '欧元 外币 eur euro' },
  { id: 'general-jpy', label: '日元', keywords: '日元 外币 jpy yen' },
  { id: 'general-gbp', label: '英镑', keywords: '英镑 外币 gbp pound' },
  { id: 'general-gold', label: '黄金', keywords: '黄金 贵金属 积存金 gold' },
  { id: 'general-stock', label: '股票', keywords: '股票 证券 投资 stock equity' },
  { id: 'general-fund', label: '基金', keywords: '基金 定投 理财 fund' },
  { id: 'general-insurance', label: '保险', keywords: '保险 保障 理财险 insurance' },
  { id: 'general-property', label: '房产资产', keywords: '房产 固定资产 房子 不动产 property house' },
  { id: 'general-trend', label: '收益趋势', keywords: '收益 趋势 理财 曲线 trend chart' },
  { id: 'general-salary', label: '薪酬账户', keywords: '薪酬 工资卡 收入 办公 salary briefcase' },

  // ==================== 电子支付与金融 App ====================
  { id: 'wechat-pay', label: '微信支付', keywords: '微信 零钱 支付 wechat weixin wx pay' },
  { id: 'wechat-lqt', label: '零钱通', keywords: '微信 零钱通 理财 货币基金 wechat lqt' },
  { id: 'alipay', label: '支付宝', keywords: '支付宝 阿里 alipay zfb pay' },
  { id: 'yuebao', label: '余额宝', keywords: '余额宝 支付宝 理财 基金 yuebao' },
  { id: 'huabei', label: '花呗', keywords: '花呗 支付宝 信用付 负债 huabei' },
  { id: 'jiebei', label: '借呗', keywords: '借呗 支付宝 借款 信用贷 jiebei' },
  { id: 'unionpay', label: '云闪付', keywords: '云闪付 银联 闪付 unionpay' },
  { id: 'ecny', label: '数字人民币', keywords: '数字人民币 数币 央行 ecny cny rmb pbc' },
  { id: 'jd', label: '京东', keywords: '京东 京东金融 购物 小金库 jd jingdong' },
  { id: 'jd-baitiao', label: '京东白条', keywords: '白条 京东白条 信用付 负债 baitiao jd' },
  { id: 'meituan', label: '美团', keywords: '美团 外卖 团购 生活 meituan mt' },
  { id: 'meituan-pay', label: '美团月付', keywords: '美团月付 信用付 负债 meituan' },
  { id: 'douyin', label: '抖音', keywords: '抖音 抖音支付 抖音月付 短视频 douyin tiktok' },
  { id: 'kuaishou', label: '快手', keywords: '快手 短视频 直播 购物 kuaishou ks' },
  { id: 'pdd', label: '拼多多', keywords: '拼多多 多多钱包 网购 pdd pinduoduo' },
  { id: 'taobao', label: '淘宝', keywords: '淘宝 天猫 阿里 购物 taobao tmall' },
  { id: 'qq-pay', label: 'QQ钱包', keywords: 'qq 钱包 腾讯 财付通 tenpay' },
  { id: 'apple-pay', label: 'Apple Pay', keywords: '苹果 钱包 支付 apple pay iphone' },
  { id: 'huawei-pay', label: '华为钱包', keywords: '华为 钱包 支付 huawei pay' },
  { id: 'mi-pay', label: '小米钱包', keywords: '小米 钱包 天星金融 xiaomi mipay' },
  { id: 'bestpay', label: '翼支付', keywords: '翼支付 电信 支付 bestpay' },
  { id: 'google-pay', label: 'Google Pay', keywords: '谷歌 支付 google pay gpay' },
  { id: 'amazon-pay', label: 'Amazon Pay', keywords: '亚马逊 支付 amazon pay' },
  { id: 'paypal', label: 'PayPal', keywords: '贝宝 跨境 支付 paypal' },
  { id: 'stripe', label: 'Stripe', keywords: '跨境 收单 支付 stripe' },
  { id: 'wise', label: 'Wise', keywords: '跨境 汇款 换汇 外币 wise transferwise' },
  { id: 'revolut', label: 'Revolut', keywords: '跨境 数字银行 外币卡 revolut' },

  // ==================== 国内主流商业银行（33 家，真实官方矢量行徽） ====================
  { id: 'bank-icbc', label: '工商银行', keywords: '工商银行 工行 宇宙行 银行 储蓄卡 信用卡 icbc bank' },
  { id: 'bank-ccb', label: '建设银行', keywords: '建设银行 建行 银行 储蓄卡 信用卡 ccb bank' },
  { id: 'bank-abc', label: '农业银行', keywords: '农业银行 农行 银行 储蓄卡 信用卡 abc bank' },
  { id: 'bank-boc', label: '中国银行', keywords: '中国银行 中行 银行 储蓄卡 信用卡 boc bank' },
  { id: 'bank-bocom', label: '交通银行', keywords: '交通银行 交行 银行 储蓄卡 信用卡 bocom bank' },
  { id: 'bank-psbc', label: '邮储银行', keywords: '邮储银行 邮政 邮政储蓄 银行 储蓄卡 psbc bank' },
  { id: 'bank-cmb', label: '招商银行', keywords: '招商银行 招行 掌上生活 银行 储蓄卡 信用卡 cmb bank' },
  { id: 'bank-spdb', label: '浦发银行', keywords: '浦发银行 浦东发展 银行 spdb bank' },
  { id: 'bank-cib', label: '兴业银行', keywords: '兴业银行 兴业 银行 cib bank' },
  { id: 'bank-citic', label: '中信银行', keywords: '中信银行 中信 银行 citic bank' },
  { id: 'bank-ceb', label: '光大银行', keywords: '光大银行 光大 银行 ceb bank' },
  { id: 'bank-cmbc', label: '民生银行', keywords: '民生银行 民生 银行 cmbc bank' },
  { id: 'bank-pab', label: '平安银行', keywords: '平安银行 平安 口袋银行 pab bank pingan' },
  { id: 'bank-cgb', label: '广发银行', keywords: '广发银行 广发 发现精彩 cgb bank' },
  { id: 'bank-hxb', label: '华夏银行', keywords: '华夏银行 华夏 银行 hxb bank' },
  { id: 'bank-czb', label: '浙商银行', keywords: '浙商银行 浙商 银行 czb bank' },
  { id: 'bank-egb', label: '恒丰银行', keywords: '恒丰银行 恒丰 银行 egb hfbank bank' },
  { id: 'bank-cbhb', label: '渤海银行', keywords: '渤海银行 渤海 银行 cbhb bank' },
  { id: 'bank-bob', label: '北京银行', keywords: '北京银行 京卡 城商行 bob bank' },
  { id: 'bank-bos', label: '上海银行', keywords: '上海银行 城商行 bos bosc bank' },
  { id: 'bank-nbcb', label: '宁波银行', keywords: '宁波银行 城商行 nbcb bank' },
  { id: 'bank-jsb', label: '江苏银行', keywords: '江苏银行 城商行 jsb bank' },
  { id: 'bank-njcb', label: '南京银行', keywords: '南京银行 城商行 njcb bank' },
  { id: 'bank-hsb', label: '徽商银行', keywords: '徽商银行 城商行 hsbank bank' },
  { id: 'bank-hzb', label: '杭州银行', keywords: '杭州银行 城商行 hzbank bank' },
  { id: 'bank-bocd', label: '成都银行', keywords: '成都银行 城商行 bocd bank' },
  { id: 'bank-cqcb', label: '重庆银行', keywords: '重庆银行 城商行 cqcbank bank' },
  { id: 'bank-gzcb', label: '广州银行', keywords: '广州银行 城商行 gzcb bank' },
  { id: 'bank-szb', label: '苏州银行', keywords: '苏州银行 城商行 suzhoubank bank' },
  { id: 'bank-rcb', label: '农商银行', keywords: '农商银行 农村信用社 北京农商 农信社 rcb bank' },
  { id: 'bank-srcb', label: '上海农商', keywords: '上海农商银行 农商行 srcb bank' },
  { id: 'bank-webank', label: '微众银行', keywords: '微众银行 微粒贷 互联网银行 webank' },
  { id: 'bank-mybank', label: '网商银行', keywords: '网商银行 蚂蚁 互联网银行 mybank' },

  // ==================== 国际卡组织与外资银行 ====================
  { id: 'visa', label: 'Visa', keywords: '维萨 国际卡 信用卡 外币 visa' },
  { id: 'mastercard', label: 'Mastercard', keywords: '万事达 国际卡 信用卡 外币 mastercard' },
  { id: 'amex', label: '运通 Amex', keywords: '美国运通 国际卡 信用卡 amex american express' },
  { id: 'jcb', label: 'JCB', keywords: '日本卡 国际卡 信用卡 jcb' },
  { id: 'discover', label: 'Discover', keywords: '发现卡 国际卡 信用卡 discover' },
  { id: 'bank-hsbc', label: '汇丰银行', keywords: '汇丰 外资银行 港卡 hsbc bank' },
  { id: 'bank-sc', label: '渣打银行', keywords: '渣打 外资银行 港卡 standard chartered bank' },
  { id: 'bank-citi', label: '花旗银行', keywords: '花旗 外资银行 美卡 港卡 citibank citi bank' },
  { id: 'bank-dbs', label: '星展银行', keywords: '星展 新加坡 港卡 外资银行 dbs bank' },
  { id: 'bank-hangseng', label: '恒生银行', keywords: '恒生 香港 港卡 外资银行 hangseng bank' },
  { id: 'bank-boa', label: '美国银行', keywords: '美国银行 美卡 外资银行 boa bank of america' },
  { id: 'bank-jpmorgan', label: '摩根大通', keywords: '摩根大通 大通 美卡 chase jpmorgan bank' },
  { id: 'bank-ubs', label: '瑞银 UBS', keywords: '瑞银 瑞士银行 外资银行 ubs bank' },
  { id: 'bitcoin', label: 'Bitcoin', keywords: '比特币 加密货币 btc bitcoin crypto' },
  { id: 'ethereum', label: 'Ethereum', keywords: '以太坊 加密货币 eth ethereum crypto' },

  // ==================== 民生专户与投资专户 ====================
  { id: 'medicare', label: '医保卡', keywords: '医保 医疗保险 社保 medicare insurance' },
  { id: 'social-security', label: '社保卡', keywords: '社保 社会保障 养老金 social security' },
  { id: 'housing-fund', label: '公积金', keywords: '住房公积金 买房 房贷 housing fund' },
  { id: 'securities', label: '证券账户', keywords: '证券 股票 炒股 A股 美股 港股 stock' },
  { id: 'fund-account', label: '基金账户', keywords: '基金 理财 定投 fund' },
  { id: 'campus-card', label: '校园卡', keywords: '校园卡 饭卡 一卡通 学生卡 campus' },
  { id: 'transit-card', label: '交通卡', keywords: '交通卡 公交卡 地铁卡 一卡通 ETC transit' },

  // ==================== 商业消费、内容与数字服务 App ====================
  { id: 'eleme', label: '饿了么', keywords: '饿了么 外卖 餐饮 eleme' },
  { id: 'didi', label: '滴滴出行', keywords: '滴滴 打车 网约车 出行 didi taxi' },
  { id: 'xiaohongshu', label: '小红书', keywords: '小红书 种草 购物 社区 xhs red' },
  { id: 'bilibili', label: '哔哩哔哩', keywords: 'b站 哔哩哔哩 大会员 视频 bilibili' },
  { id: 'weibo', label: '微博', keywords: '微博 会员 社交 weibo' },
  { id: 'zhihu', label: '知乎', keywords: '知乎 盐选 会员 阅读 zhihu' },
  { id: 'baidu', label: '百度网盘', keywords: '百度 网盘 云盘 会员 baidu' },
  { id: 'dingtalk', label: '钉钉', keywords: '钉钉 办公 效率 dingtalk' },
  { id: 'luckin', label: '瑞幸咖啡', keywords: '瑞幸 咖啡 饮品 奶茶 luckin coffee' },
  { id: 'hema', label: '盒马生鲜', keywords: '盒马 买菜 超市 生鲜 hema' },
  { id: 'netease-music', label: '网易云', keywords: '网易云音乐 黑胶 会员 音乐 music' },
  { id: 'ai-service', label: 'AI 订阅', keywords: 'ai chatgpt openai claude gemini 会员 订阅 工具' },
  { id: 'trip', label: '携程旅行', keywords: '携程 机票 酒店 火车票 旅游 trip ctrip' },
  { id: 'starbucks', label: '星巴克', keywords: '星巴克 咖啡 饮品 starbucks coffee' },
  { id: 'mcdonalds', label: '麦当劳', keywords: '麦当劳 汉堡 快餐 餐饮 mcdonalds' },
  { id: 'kfc', label: '肯德基', keywords: '肯德基 炸鸡 快餐 餐饮 kfc' },
  { id: 'apple', label: 'Apple', keywords: '苹果 icloud app store 订阅 apple' },
  { id: 'google', label: 'Google', keywords: '谷歌 google one play drive 订阅' },
  { id: 'microsoft', label: 'Microsoft', keywords: '微软 office 365 onedrive 订阅 microsoft' },
  { id: 'amazon', label: 'Amazon', keywords: '亚马逊 prime 购物 海淘 amazon' },
  { id: 'netflix', label: 'Netflix', keywords: '奈飞 网飞 流媒体 会员 电影 netflix' },
  { id: 'spotify', label: 'Spotify', keywords: '声破天 音乐 订阅 spotify' },
  { id: 'youtube', label: 'YouTube', keywords: '油管 视频 会员 订阅 youtube' },
  { id: 'steam', label: 'Steam', keywords: '蒸汽 游戏 购买 steam game' },
  { id: 'playstation', label: 'PlayStation', keywords: 'ps5 psn 索尼 游戏 playstation' },
  { id: 'xbox', label: 'Xbox', keywords: 'xgp 微软 游戏 xbox' },
  { id: 'switch', label: 'Switch', keywords: '任天堂 游戏机 switch nintendo' },
  { id: 'discord', label: 'Discord', keywords: 'nitro 社区 聊天 订阅 discord' },
  { id: 'github', label: 'GitHub', keywords: '代码 copilot 开发者 订阅 github' },
  { id: 'dropbox', label: 'Dropbox', keywords: '云盘 网盘 备份 dropbox' },
  { id: 'uber', label: 'Uber', keywords: '优步 打车 出行 外卖 uber' },
  { id: 'airbnb', label: 'Airbnb', keywords: '爱彼迎 民宿 酒店 旅游 airbnb' },
  { id: 'notion', label: 'Notion', keywords: '笔记 效率 订阅 notion' },
  { id: 'figma', label: 'Figma', keywords: '设计 工具 订阅 figma' },
  { id: 'tesla', label: 'Tesla', keywords: '特斯拉 充电 新能源 汽车 tesla' },
];

/** 手工维护的主流银行保留既有名称与关键词，其余境内银行由 iconfont 目录补齐 */
const CURATED_IDS = new Set(BRAND_SEEDS.map((seed) => seed.id));
const ALL_BRAND_SEEDS: readonly BrandSeed[] = [
  ...BRAND_SEEDS,
  ...IFONT_BANK_SEEDS.filter((seed) => !CURATED_IDS.has(seed.id)).map((seed) => ({
    id: seed.id,
    label: seed.label,
    keywords: [seed.label, ...seed.aliases, '银行 储蓄卡 信用卡 bank'].join(' '),
  })),
];

export const BRAND_ICONS: readonly BrandIconSpec[] = ALL_BRAND_SEEDS.map((seed) => ({
  ...seed,
  name: `${BRAND_ICON_PREFIX}${seed.id}`,
  lineName: `${BRAND_LINE_ICON_PREFIX}${seed.id}`,
}));

export const BRAND_ICON_MAP: Readonly<Record<string, BrandIconSpec>> = Object.fromEntries(
  BRAND_ICONS.map((item) => [item.id, item])
);

export function isBrandIconName(iconName: string): boolean {
  return iconName.startsWith(BRAND_ICON_PREFIX) || iconName.startsWith(BRAND_LINE_ICON_PREFIX);
}

export function isBrandLineIconName(iconName: string): boolean {
  return iconName.startsWith(BRAND_LINE_ICON_PREFIX);
}

/**
 * 分类语境专用：将存量 `brand:<id>` 全彩图标映射为线框变体用于展示；
 * 仅改写内存中的渲染名，不落库、不影响导出，账户图标的全彩选择不受影响。
 */
export function toCategoryLineIcon(iconName: string): string {
  return iconName.startsWith(BRAND_ICON_PREFIX)
    ? `${BRAND_LINE_ICON_PREFIX}${iconName.slice(BRAND_ICON_PREFIX.length)}`
    : iconName;
}

export function getBrandIconId(iconName: string): string | null {
  if (iconName.startsWith(BRAND_ICON_PREFIX)) {
    return iconName.slice(BRAND_ICON_PREFIX.length);
  }
  if (iconName.startsWith(BRAND_LINE_ICON_PREFIX)) {
    return iconName.slice(BRAND_LINE_ICON_PREFIX.length);
  }
  return null;
}

/**
 * 将品牌图标名在全彩（`brand:<id>`）与线框（`brand-line:<id>`）变体间无损切换；非品牌图标原样返回。
 */
export function toBrandIconVariant(iconName: string, mode: BrandIconRenderMode): string {
  const id = getBrandIconId(iconName);
  if (!id) {
    return iconName;
  }
  return `${mode === 'outline' ? BRAND_LINE_ICON_PREFIX : BRAND_ICON_PREFIX}${id}`;
}

export function getBrandIconSpec(iconName: string): BrandIconSpec | undefined {
  const id = getBrandIconId(iconName);
  if (!id) {
    return undefined;
  }
  return BRAND_ICON_MAP[id];
}

/** 判断是否为全彩品牌图标（`brand:<id>`，不含线框 `brand-line:`） */
export function isFullColorBrandIconName(name: string): boolean {
  return isBrandIconName(name) && !isBrandLineIconName(name);
}

export function getBrandVectorAsset(iconName: string): BrandVectorAsset | undefined {
  const id = getBrandIconId(iconName);
  if (!id) {
    return undefined;
  }
  return BRAND_VECTOR_ASSETS[id];
}
