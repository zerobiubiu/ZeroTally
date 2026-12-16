/**
 * 主界面底栏（变体 2A：扎实贴底通栏 + 顶边短指示条 + 居中无环纯圆略凸 8dp）纯几何与交互规则：
 * - 单一权威定义底栏主体高度、居中纯圆「+」尺寸与略凸高度、顶边指示条尺寸、长按扇形圆心高度与二次点按回顶阈值；
 * - 独立于 React Native 运行时，供底栏组件、主壳层与 Vitest 单元测试共同复用。
 */

/** 贴底通栏主体内容高度（dp，不含底部系统安全区） */
export const TAB_BAR_BODY_HEIGHT = 60;
/** 无手势指示条设备的最小底部安全留白（dp） */
export const TAB_BAR_MIN_BOTTOM_INSET = 4;
/** 居中纯圆形「+」主操作按钮直径（dp）：满足 Android 48×48dp 最小触控标准且手感饱满 */
export const TAB_FAB_SIZE = 52;
/** 居中圆钮顶边略突出于底栏顶边的高度（dp） */
export const TAB_FAB_PROTRUSION = 8;
/** 底栏居中为「+」圆钮预留的对称槽位宽度（dp） */
export const TAB_CENTER_SLOT_WIDTH = 76;
/** 选中 Tab 顶部玉青短指示条宽度与厚度（dp） */
export const TAB_INDICATOR_WIDTH = 28;
export const TAB_INDICATOR_HEIGHT = 2.5;
/** 再次点按当前已选中 Tab 时触发「平滑滚回顶部」的最小已滚动距离（dp） */
export const TAB_SCROLL_TOP_THRESHOLD = 24;

export interface BottomBarMetrics {
  /** 生效底部安全区留白（dp） */
  effectiveBottomInset: number;
  /** 实心通栏背景总高度（dp）：主体 60dp + 底部安全区 */
  barTotalHeight: number;
  /** 底栏外层容器总高度（dp）：背景总高 + 圆钮略凸 8dp */
  containerHeight: number;
  /** 居中圆钮底边距离底部安全区上缘的垂直偏移（dp） */
  fabBottomOffset: number;
  /** 长按「+」扇形快捷菜单圆心距屏幕底边的精确高度（dp） */
  radialOriginBottom: number;
  /** 启动一次性绿色向上箭头提示距屏幕底边的高度（dp） */
  swipeHintBottom: number;
}

/**
 * 计算扎实贴底通栏在不同系统底部安全区下的完整几何参数。
 */
export function computeBottomBarMetrics(bottomInset: number): BottomBarMetrics {
  const safeBottom = Number.isFinite(bottomInset) ? Math.max(0, bottomInset) : 0;
  const effectiveBottomInset = Math.max(safeBottom, TAB_BAR_MIN_BOTTOM_INSET);
  const barTotalHeight = TAB_BAR_BODY_HEIGHT + effectiveBottomInset;
  const containerHeight = barTotalHeight + TAB_FAB_PROTRUSION;
  const fabBottomOffset = TAB_BAR_BODY_HEIGHT + TAB_FAB_PROTRUSION - TAB_FAB_SIZE;
  const radialOriginBottom = effectiveBottomInset + fabBottomOffset + TAB_FAB_SIZE / 2;
  const swipeHintBottom = containerHeight + 6;

  return {
    effectiveBottomInset,
    barTotalHeight,
    containerHeight,
    fabBottomOffset,
    radialOriginBottom,
    swipeHintBottom,
  };
}

/**
 * 判断再次点按当前已选中 Tab 时是否应触发回顶动作（已在顶部附近时不打扰）。
 */
export function shouldScrollTabToTop(currentScrollOffsetY: number): boolean {
  return Number.isFinite(currentScrollOffsetY) && currentScrollOffsetY > TAB_SCROLL_TOP_THRESHOLD;
}
