import antGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/AntDesign.json';
import entypoGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Entypo.json';
import evilGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/EvilIcons.json';
import featherGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Feather.json';
import fa4GlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/FontAwesome.json';
import fa5GlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/FontAwesome5Free.json';
import fa6GlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/FontAwesome6Free.json';
import fontistoGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Fontisto.json';
import foundationGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Foundation.json';
import ioniconsGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json';
import mciGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
import miGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json';
import octiconsGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Octicons.json';
import slGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/SimpleLineIcons.json';
import zocialGlyphMap from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Zocial.json';
import { describe, expect, it } from 'vitest';
import {
  BRAND_ICONS,
  getBrandIconSpec,
  getBrandVectorAsset,
  isBrandIconName,
  isBrandLineIconName,
  toBrandIconVariant,
  toCategoryLineIcon,
} from './brand-icons';
import {
  ACCOUNT_ICON_GROUPS,
  ALL_ACCOUNT_CATALOG_ICONS,
  ALL_CATALOG_ICONS,
  CATEGORY_ICON_GROUPS,
  ICON_SEARCH_ALIASES,
  findIconGroupKey,
  getIconDisplayLabel,
  searchIconsInGroups,
} from './icon-catalog';
import { BRAND_VECTOR_ASSETS, IFONT_BANK_SEEDS } from './icongo-vectors';

function isKnownVectorGlyph(icon: string): boolean {
  if (icon.startsWith('mci:')) {
    return icon.slice(4) in mciGlyphMap;
  }
  if (icon.startsWith('feather:')) {
    return icon.slice(8) in featherGlyphMap;
  }
  if (icon.startsWith('ant:')) {
    return icon.slice(4) in antGlyphMap;
  }
  if (icon.startsWith('fa5:')) {
    return icon.slice(4) in fa5GlyphMap;
  }
  if (icon.startsWith('fa6:')) {
    return icon.slice(4) in fa6GlyphMap;
  }
  if (icon.startsWith('mi:')) {
    return icon.slice(3) in miGlyphMap;
  }
  if (icon.startsWith('fi:')) {
    return icon.slice(3) in fontistoGlyphMap;
  }
  if (icon.startsWith('oct:')) {
    return icon.slice(4) in octiconsGlyphMap;
  }
  if (icon.startsWith('sl:')) {
    return icon.slice(3) in slGlyphMap;
  }
  if (icon.startsWith('ent:')) {
    return icon.slice(4) in entypoGlyphMap;
  }
  if (icon.startsWith('evil:')) {
    return icon.slice(5) in evilGlyphMap;
  }
  if (icon.startsWith('found:')) {
    return icon.slice(6) in foundationGlyphMap;
  }
  if (icon.startsWith('fa:')) {
    return icon.slice(3) in fa4GlyphMap;
  }
  if (icon.startsWith('zoc:')) {
    return icon.slice(4) in zocialGlyphMap;
  }
  return icon in ioniconsGlyphMap;
}

function isKnownIcon(icon: string): boolean {
  if (isBrandIconName(icon)) {
    const spec = getBrandIconSpec(icon);
    const asset = getBrandVectorAsset(icon);
    if (!spec || !asset) {
      return false;
    }
    return asset.color.elements.length > 0 && Boolean(asset.color.viewBox);
  }
  return isKnownVectorGlyph(icon);
}

describe('icon-catalog 分类与账户扩展图标库及 icongo 双模式矢量校验', () => {
  it('全部商业品牌/App/银行图标均绑定真实 SVG 矢量路径且与注册表一一对齐（零文字替代）', () => {
    expect(BRAND_ICONS.length).toBeGreaterThanOrEqual(110);
    const seenIds = new Set<string>();
    const invalid: string[] = [];

    for (const item of BRAND_ICONS) {
      expect(seenIds.has(item.id)).toBe(false);
      seenIds.add(item.id);
      const asset = getBrandVectorAsset(item.name);
      const lineAsset = getBrandVectorAsset(item.lineName);
      if (!asset || !lineAsset || asset.color.elements.length === 0) {
        invalid.push(item.name);
      }
      if (asset?.outline && asset.outline.elements.length === 0) {
        invalid.push(`${item.lineName}:empty-outline`);
      }
    }

    expect(invalid).toEqual([]);
    // 注册表内不应残留未被 BRAND_ICONS 引用的孤立矢量
    const orphanKeys = Object.keys(BRAND_VECTOR_ASSETS).filter((k) => !seenIds.has(k));
    expect(orphanKeys).toEqual([]);
  });

  it('全彩与线框变体前缀互转无损且支持分组定位与展示名解析', () => {
    expect(toBrandIconVariant('brand:bank-cmb', 'outline')).toBe('brand-line:bank-cmb');
    expect(toBrandIconVariant('brand-line:bank-cmb', 'color')).toBe('brand:bank-cmb');
    expect(toBrandIconVariant('wallet-outline', 'outline')).toBe('wallet-outline');
    expect(isBrandLineIconName('brand-line:wechat-pay')).toBe(true);
    expect(isBrandLineIconName('brand:wechat-pay')).toBe(false);

    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand-line:bank-cmb')).toBe('banks_cn_line');
    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand:bank-cmb')).toBe('banks_cn');
    expect(findIconGroupKey(CATEGORY_ICON_GROUPS, 'brand-line:bilibili')).toBe('brands');
    // 存量全彩分类图标仍能定位到线框分组
    expect(findIconGroupKey(CATEGORY_ICON_GROUPS, 'brand:bilibili')).toBe('brands');
    expect(getIconDisplayLabel('brand-line:bank-icbc')).toBe('工商银行');
    expect(getIconDisplayLabel('brand:bank-icbc')).toBe('工商银行');
  });

  it('图标检索支持别名、分组同义词与字符子序列模糊匹配', () => {
    const coffee = searchIconsInGroups(CATEGORY_ICON_GROUPS, '咖啡');
    expect(coffee).toContain('feather:coffee');
    expect(coffee).toContain('mci:coffee-outline');
    expect(coffee).toContain('mci:coffee-maker-outline');

    const taxi = searchIconsInGroups(CATEGORY_ICON_GROUPS, '打车');
    expect(taxi).toContain('fa6:taxi');
    expect(taxi).toContain('mci:taxi');

    const hospital = searchIconsInGroups(CATEGORY_ICON_GROUPS, '医院');
    expect(hospital).toContain('fa6:hospital');
    expect(hospital).toContain('mi:local-hospital');

    const fuzzy = searchIconsInGroups(CATEGORY_ICON_GROUPS, '咖机');
    expect(fuzzy).toContain('mci:coffee-maker-outline');

    const multiToken = searchIconsInGroups(CATEGORY_ICON_GROUPS, '购物 车');
    expect(multiToken).toContain('fa6:cart-shopping');
    expect(multiToken).toContain('cart-outline');
  });

  it('搜索别名表无死键，且分组同义词只在无图标级命中时兜底', () => {
    const catalog = new Set(ALL_CATALOG_ICONS);
    const deadAliases = Object.keys(ICON_SEARCH_ALIASES).filter((key) => !catalog.has(key));
    expect(deadAliases).toEqual([]);

    const coffee = searchIconsInGroups(CATEGORY_ICON_GROUPS, '咖啡');
    expect(coffee.length).toBeLessThan(20);
    expect(coffee).toContain('mci:coffee-maker-outline');

    const transport = searchIconsInGroups(CATEGORY_ICON_GROUPS, '交通出行');
    expect(transport.length).toBeGreaterThan(20);
  });

  it('分类图标恒线框：目录零全彩条目，存量 brand: 仅在展示层映射', () => {
    for (const group of CATEGORY_ICON_GROUPS) {
      expect(group.icons.some((icon) => icon.startsWith('brand:'))).toBe(false);
    }
    expect(toCategoryLineIcon('brand:meituan')).toBe('brand-line:meituan');
    expect(toCategoryLineIcon('brand-line:meituan')).toBe('brand-line:meituan');
    expect(toCategoryLineIcon('restaurant-outline')).toBe('restaurant-outline');
    expect(toCategoryLineIcon('mci:gold')).toBe('mci:gold');
  });

  it('全彩/线框配对一一对应：全部品牌两侧 id 一致、线框图形非空、无单变体幽灵配对', () => {
    // 注册表与矢量资产一一对齐（无孤儿、无缺失），每个 id 同时具备 brand: 与 brand-line: 两个名字
    expect(BRAND_ICONS.length).toBe(Object.keys(BRAND_VECTOR_ASSETS).length);
    const unpaired: string[] = [];
    for (const item of BRAND_ICONS) {
      expect(item.name).toBe(`brand:${item.id}`);
      expect(item.lineName).toBe(`brand-line:${item.id}`);
      const asset = getBrandVectorAsset(item.name);
      const lineAsset = getBrandVectorAsset(item.lineName);
      if (!asset || !lineAsset || asset.color.elements.length === 0) {
        unpaired.push(item.id);
        continue;
      }
      // 线框图形来源：专属 outline 图形（ccp/si/手写）或全彩图形按 stroke-contour 描边派生，两者必有其一
      const outlineGraphic = asset.outline ?? asset.color;
      if (outlineGraphic.elements.length === 0) {
        unpaired.push(`${item.id}:empty-outline`);
      }
    }
    expect(unpaired).toEqual([]);
  });

  it('境内银行全部采用 iconfont 合集 23316，均可在账户选择器中选到', () => {
    expect(IFONT_BANK_SEEDS.length).toBe(219);
    const selectable = new Set(ALL_ACCOUNT_CATALOG_ICONS);
    for (const seed of IFONT_BANK_SEEDS) {
      expect(selectable.has(`brand:${seed.id}`)).toBe(true);
      expect(selectable.has(`brand-line:${seed.id}`)).toBe(true);
      const asset = getBrandVectorAsset(`brand:${seed.id}`);
      // 白色底板已剥离，且每条路径都有颜色
      expect(asset!.color.elements.length).toBeGreaterThan(0);
      expect(asset!.color.elements.every((el) => Boolean(el.d && el.fill))).toBe(true);
      expect(asset!.color.elements[0]!.fill!.toUpperCase()).not.toBe('#FFFFFF');
    }
  });

  it('全部分类图标均有效且无同组重复，规模覆盖 700+ 项', () => {
    expect(CATEGORY_ICON_GROUPS.length).toBeGreaterThanOrEqual(13);
    expect(ALL_CATALOG_ICONS.length).toBeGreaterThanOrEqual(700);

    const missing: string[] = [];
    for (const group of CATEGORY_ICON_GROUPS) {
      const seen = new Set<string>();
      for (const icon of group.icons) {
        expect(seen.has(icon)).toBe(false);
        seen.add(icon);
        if (!isKnownIcon(icon)) {
          missing.push(`${group.key}:${icon}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('账户图标按全彩/线框拆分纯净分组（含通用与统一银行组共 5 组双模式 10 组），全量 1:1 一一对应且无同组重复', () => {
    expect(ACCOUNT_ICON_GROUPS.length).toBe(10);
    expect(ALL_ACCOUNT_CATALOG_ICONS.length).toBeGreaterThanOrEqual(580);

    // 全部账户分组组内纯净：全彩组只含 brand:，线框组只含 brand-line:，绝不混排
    for (const group of ACCOUNT_ICON_GROUPS) {
      if (group.key.endsWith('_line')) {
        expect(group.label.endsWith('·线框')).toBe(true);
        expect(group.icons.every((icon) => isBrandLineIconName(icon))).toBe(true);
      } else {
        expect(group.label.endsWith('·全彩')).toBe(true);
        expect(group.icons.every((icon) => icon.startsWith('brand:'))).toBe(true);
      }
    }

    // 每个全彩分组都有同序 1:1 对应的线框分组（通用账户与统一银行均完整配对）
    for (const key of ['general', 'payment_apps', 'banks_cn', 'global_cards', 'special']) {
      const colorGroup = ACCOUNT_ICON_GROUPS.find((g) => g.key === key);
      const lineGroup = ACCOUNT_ICON_GROUPS.find((g) => g.key === `${key}_line`);
      expect(colorGroup).toBeDefined();
      expect(lineGroup).toBeDefined();
      expect(lineGroup!.icons).toEqual(
        colorGroup!.icons.map((name) => toBrandIconVariant(name, 'outline'))
      );
    }

    // 存量旧通用图标名定位到通用线框组
    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'wallet-outline')).toBe('general_line');
    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand:general-wallet')).toBe('general');
    // 城商行与农商行均归入统一银行分组（不再细分城商行/农商农信）
    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand:bank-hzb')).toBe('banks_cn');
    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand-line:bank-rcb')).toBe('banks_cn_line');

    const missing: string[] = [];
    for (const group of ACCOUNT_ICON_GROUPS) {
      const seen = new Set<string>();
      for (const icon of group.icons) {
        expect(seen.has(icon)).toBe(false);
        seen.add(icon);
        if (!isKnownIcon(icon)) {
          missing.push(`${group.key}:${icon}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('支持中英文关键词检索银行/App/分类图标与所属分组定位', () => {
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '招行')).toContain('brand:bank-cmb');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '招行')).toContain('brand-line:bank-cmb');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, 'icbc')).toContain('brand:bank-icbc');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '杭州')).toContain('brand:bank-hzb');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '花旗')).toContain('brand:bank-citi');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '微信')).toContain('brand:wechat-pay');
    expect(searchIconsInGroups(ACCOUNT_ICON_GROUPS, '花呗')).toContain('brand:huabei');
    expect(searchIconsInGroups(CATEGORY_ICON_GROUPS, '美团')).toContain('brand-line:meituan');
    expect(searchIconsInGroups(CATEGORY_ICON_GROUPS, '星巴克')).toContain('brand-line:starbucks');
    expect(searchIconsInGroups(CATEGORY_ICON_GROUPS, '咖啡')).toContain('cafe-outline');

    expect(findIconGroupKey(ACCOUNT_ICON_GROUPS, 'brand:bank-cmb')).toBe('banks_cn');
    expect(findIconGroupKey(CATEGORY_ICON_GROUPS, 'brand:bilibili')).toBe('brands');
    expect(getIconDisplayLabel('brand:bank-cmb')).toBe('招商银行');
    expect(getIconDisplayLabel('wallet-outline')).toBe('钱包');
  });
});
