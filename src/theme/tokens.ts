import type { ViewStyle } from 'react-native';
import { DARK_PALETTE, PALETTE } from './palette';

export type ThemeMode = 'light' | 'dark';

export interface SemanticColors {
  surface: string;
  surfaceRaised: string;
  surfaceSunken: string;
  surfaceOverlay: string;
  /** 分组表单画布浅灰底色（无边框卡片依赖此底色差建立层级） */
  surfaceGrouped: string;

  text: string;
  textSecondary: string;
  textMuted: string;
  /** 输入框占位符弱化文字色（与已输入 text 显著拉开对比度） */
  placeholder: string;

  border: string;
  borderStrong: string;
  /** 卡片内部缩进极浅分割线 */
  divider: string;

  action: string;
  onAction: string;
  actionSubtle: string;
  /** 无描边选中态与图标徽章的柔和品牌主色浅底 */
  actionSurface: string;
  actionTextOnSubtle: string;
  /** 无描边未选中胶囊/选项块的柔和浅灰底 */
  chipInactive: string;

  heroBg: string;
  heroText: string;
  heroSubtext: string;
  heroDivider: string;

  expense: string;
  expenseSubtle: string;
  expenseTextOnSubtle: string;

  income: string;
  incomeSubtle: string;
  incomeTextOnSubtle: string;

  transfer: string;
  transferSubtle: string;
  transferTextOnSubtle: string;

  warning: string;
  warningSubtle: string;
  warningTextOnSubtle: string;

  /** 全局短暂提示条色板 */
  toastBg: string;
  toastText: string;
  toastAction: string;
  /** 骨架屏占位色（非文本图形，仅需与卡片表面可辨） */
  skeleton: string;
  skeletonHighlight: string;

  /** 双向 Dock Bloom：浅冷灰展开底色、纯白卡片、1px 描边与今天按钮配色 */
  accountPanelBg: string;
  accountCardBg: string;
  accountCardBorder: string;
  accountCardCollapsedBorder: string;
  accountTodayBg: string;
  accountTodayBorder: string;
  /** 账户直选卡片（白卡衬灰底、清晰 1px 描边与选中态薄荷绿） */
  accountCardTitle: string;
  accountCardBalance: string;
  accountCardSelectedBg: string;
  accountCardSelectedBorder: string;
  accountCardSelectedAmount: string;

  scrim: string;
}

export const LIGHT_COLORS: SemanticColors = {
  surface: PALETTE.neutral[100],
  surfaceRaised: PALETTE.white,
  surfaceSunken: PALETTE.neutral[50],
  surfaceOverlay: PALETTE.white,
  surfaceGrouped: '#f4f5f7',

  text: PALETTE.neutral[900],
  textSecondary: PALETTE.neutral[700],
  textMuted: PALETTE.neutral[600],
  placeholder: PALETTE.neutral[400],

  border: PALETTE.neutral[200],
  borderStrong: PALETTE.neutral[300],
  divider: PALETTE.neutral[200],

  action: PALETTE.primary[700],
  onAction: PALETTE.white,
  actionSubtle: PALETTE.primary[100],
  actionSurface: 'rgba(1, 120, 83, 0.10)',
  actionTextOnSubtle: PALETTE.primary[900],
  chipInactive: '#eaedf1',

  heroBg: PALETTE.primary[900],
  heroText: PALETTE.neutral[50],
  heroSubtext: PALETTE.primary[200],
  heroDivider: PALETTE.primary[700],

  expense: PALETTE.expense[600],
  expenseSubtle: PALETTE.expense[100],
  expenseTextOnSubtle: PALETTE.expense[900],

  income: PALETTE.income[700],
  incomeSubtle: PALETTE.income[100],
  incomeTextOnSubtle: PALETTE.income[900],

  transfer: PALETTE.transfer[600],
  transferSubtle: PALETTE.transfer[100],
  transferTextOnSubtle: PALETTE.transfer[900],

  warning: PALETTE.warning[700],
  warningSubtle: PALETTE.warning[100],
  warningTextOnSubtle: PALETTE.warning[900],

  toastBg: PALETTE.primary[900],
  toastText: PALETTE.neutral[50],
  toastAction: PALETTE.primary[200],
  skeleton: '#e4e9ef',
  skeletonHighlight: '#f1f4f8',

  accountPanelBg: '#f0f2f6',
  accountCardBg: '#ffffff',
  accountCardBorder: '#dce1e8',
  accountCardCollapsedBorder: '#e5e8ee',
  accountTodayBg: '#f7f8fa',
  accountTodayBorder: '#e5e8ee',
  accountCardTitle: '#1f2937',
  accountCardBalance: '#6b7280',
  accountCardSelectedBg: '#ecf7f1',
  accountCardSelectedBorder: '#2b6e4f',
  accountCardSelectedAmount: '#2b6e4f',

  scrim: 'rgba(17, 18, 31, 0.5)',
};

export const DARK_COLORS: SemanticColors = {
  surface: DARK_PALETTE.neutral[950],
  surfaceRaised: DARK_PALETTE.neutral[900],
  surfaceSunken: DARK_PALETTE.neutral[850],
  surfaceOverlay: DARK_PALETTE.neutral[825],
  surfaceGrouped: DARK_PALETTE.neutral[950],

  text: DARK_PALETTE.neutral[50],
  textSecondary: DARK_PALETTE.neutral[200],
  textMuted: DARK_PALETTE.neutral[300],
  placeholder: DARK_PALETTE.neutral[500],

  border: DARK_PALETTE.neutral[750],
  borderStrong: DARK_PALETTE.neutral[650],
  divider: DARK_PALETTE.neutral[750],

  action: DARK_PALETTE.primary[400],
  onAction: DARK_PALETTE.primary[950],
  actionSubtle: DARK_PALETTE.primary[850],
  actionSurface: 'rgba(45, 212, 191, 0.14)',
  actionTextOnSubtle: DARK_PALETTE.primary[250],
  chipInactive: DARK_PALETTE.neutral[800],

  heroBg: DARK_PALETTE.primary[900],
  heroText: DARK_PALETTE.primary[50],
  heroSubtext: DARK_PALETTE.primary[200],
  heroDivider: DARK_PALETTE.primary[750],

  expense: DARK_PALETTE.expense[400],
  expenseSubtle: DARK_PALETTE.expense[900],
  expenseTextOnSubtle: DARK_PALETTE.expense[100],

  income: DARK_PALETTE.income[400],
  incomeSubtle: DARK_PALETTE.income[900],
  incomeTextOnSubtle: DARK_PALETTE.income[100],

  transfer: DARK_PALETTE.transfer[400],
  transferSubtle: DARK_PALETTE.transfer[900],
  transferTextOnSubtle: DARK_PALETTE.transfer[100],

  warning: DARK_PALETTE.warning[400],
  warningSubtle: DARK_PALETTE.warning[900],
  warningTextOnSubtle: DARK_PALETTE.warning[100],

  toastBg: DARK_PALETTE.primary[900],
  toastText: DARK_PALETTE.primary[50],
  toastAction: DARK_PALETTE.primary[200],
  skeleton: '#252c37',
  skeletonHighlight: '#2f3744',

  accountPanelBg: '#161920',
  accountCardBg: '#22262f',
  accountCardBorder: '#333946',
  accountCardCollapsedBorder: '#333946',
  accountTodayBg: '#1b1f28',
  accountTodayBorder: '#2c3240',
  accountCardTitle: DARK_PALETTE.neutral[50],
  accountCardBalance: DARK_PALETTE.neutral[300],
  accountCardSelectedBg: '#243636',
  accountCardSelectedBorder: '#3fa374',
  accountCardSelectedAmount: '#4cc38a',

  scrim: 'rgba(4, 7, 12, 0.72)',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const FONT_SIZE = {
  caption: 11,
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  xxl: 24,
  hero: 30,
  display: 36,
} as const;

/** 严格限制两档字重：常规 400、强调 600 */
export const FONT_WEIGHT = {
  regular: '400',
  semibold: '600',
} as const;

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 9999,
} as const;

export const BORDER_WIDTH = {
  hairline: 1,
  selection: 1.5,
  focus: 2,
} as const;

export const OPACITY = {
  disabled: 0.45,
  pressed: 0.78,
} as const;

export interface ElevationScale {
  card: ViewStyle;
  floating: ViewStyle;
}

export function getElevation(mode: ThemeMode): ElevationScale {
  if (mode === 'dark') {
    // 深色模式下以更浅的表面层级表达高度，仅保留轻量投影轮廓
    return {
      card: {
        elevation: 0,
      },
      floating: {
        elevation: 8,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 16,
      },
    };
  }

  return {
    card: {
      elevation: 1,
      shadowColor: '#11121f',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.06,
      shadowRadius: 3,
    },
    floating: {
      elevation: 5,
      shadowColor: '#00522f',
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: 0.2,
      shadowRadius: 12,
    },
  };
}

export interface AppTheme {
  mode: ThemeMode;
  colors: SemanticColors;
  spacing: typeof SPACING;
  fontSize: typeof FONT_SIZE;
  fontWeight: typeof FONT_WEIGHT;
  radius: typeof RADIUS;
  borderWidth: typeof BORDER_WIDTH;
  opacity: typeof OPACITY;
  elevation: ElevationScale;
}

export function buildTheme(mode: ThemeMode): AppTheme {
  return {
    mode,
    colors: mode === 'dark' ? DARK_COLORS : LIGHT_COLORS,
    spacing: SPACING,
    fontSize: FONT_SIZE,
    fontWeight: FONT_WEIGHT,
    radius: RADIUS,
    borderWidth: BORDER_WIDTH,
    opacity: OPACITY,
    elevation: getElevation(mode),
  };
}
