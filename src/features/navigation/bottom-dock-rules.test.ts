import { describe, expect, it } from 'vitest';
import {
  computeBottomBarMetrics,
  shouldScrollTabToTop,
  TAB_BAR_BODY_HEIGHT,
  TAB_BAR_MIN_BOTTOM_INSET,
  TAB_FAB_PROTRUSION,
  TAB_FAB_SIZE,
  TAB_INDICATOR_HEIGHT,
  TAB_INDICATOR_WIDTH,
  TAB_SCROLL_TOP_THRESHOLD,
} from './bottom-dock-rules';

describe('底栏（变体 2A：贴底通栏 + 顶边指示条 + 无环纯圆略凸 8dp）几何与交互规则', () => {
  it('底栏与主按钮常量符合 60dp 通栏、52dp 纯圆略凸 8dp 与 28×2.5dp 顶边指示条规格', () => {
    expect(TAB_BAR_BODY_HEIGHT).toBe(60);
    expect(TAB_FAB_SIZE).toBe(52);
    expect(TAB_FAB_PROTRUSION).toBe(8);
    expect(TAB_INDICATOR_WIDTH).toBe(28);
    expect(TAB_INDICATOR_HEIGHT).toBe(2.5);
  });

  it('全面屏手势条（24dp）下精确输出背景高、容器高、圆钮偏移与扇形圆心坐标', () => {
    const m = computeBottomBarMetrics(24);
    expect(m.effectiveBottomInset).toBe(24);
    expect(m.barTotalHeight).toBe(84);
    expect(m.containerHeight).toBe(92);
    expect(m.fabBottomOffset).toBe(16);
    // 圆钮中心 = 24 + 16 + 26 = 66dp，顶边 = 24 + 16 + 52 = 92dp（恰好高出 84dp 顶边 8dp）
    expect(m.radialOriginBottom).toBe(66);
    expect(m.effectiveBottomInset + m.fabBottomOffset + TAB_FAB_SIZE - m.barTotalHeight).toBe(
      TAB_FAB_PROTRUSION,
    );
    expect(m.swipeHintBottom).toBe(98);
  });

  it('无手势条设备（0dp）或异常负值安全区自动钳制至最小留白不产生非法坐标', () => {
    const zero = computeBottomBarMetrics(0);
    expect(zero.effectiveBottomInset).toBe(TAB_BAR_MIN_BOTTOM_INSET);
    expect(zero.barTotalHeight).toBe(TAB_BAR_BODY_HEIGHT + TAB_BAR_MIN_BOTTOM_INSET);
    expect(zero.radialOriginBottom).toBe(TAB_BAR_MIN_BOTTOM_INSET + 16 + TAB_FAB_SIZE / 2);

    const negative = computeBottomBarMetrics(-12);
    expect(negative).toEqual(zero);
  });

  it('再次点按已选中 Tab 仅在滚离顶部超过阈值时触发回顶，避免顶部无意义震动', () => {
    expect(shouldScrollTabToTop(0)).toBe(false);
    expect(shouldScrollTabToTop(TAB_SCROLL_TOP_THRESHOLD)).toBe(false);
    expect(shouldScrollTabToTop(TAB_SCROLL_TOP_THRESHOLD + 1)).toBe(true);
    expect(shouldScrollTabToTop(Number.NaN)).toBe(false);
  });
});
