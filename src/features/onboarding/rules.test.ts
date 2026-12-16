import { describe, expect, it } from 'vitest';
import {
  FIRST_LAUNCH_CARDS,
  GESTURE_TIPS_CATALOG,
  getGroupedGestureTips,
  parseContextualTipsSeen,
  shouldShowContextualTip,
  shouldShowFirstLaunchGuide,
} from './rules';

describe('onboarding 首次引导与手势技巧纯规则', () => {
  it('仅在未记录已读标记时弹出首次启动轻量引导', () => {
    expect(shouldShowFirstLaunchGuide(null)).toBe(true);
    expect(shouldShowFirstLaunchGuide('')).toBe(true);
    expect(shouldShowFirstLaunchGuide('0')).toBe(true);
    expect(shouldShowFirstLaunchGuide('1')).toBe(false);
  });

  it('首次引导收敛为 3 要素卡片，分组目录覆盖完整技巧清单', () => {
    expect(FIRST_LAUNCH_CARDS).toHaveLength(3);
    expect(FIRST_LAUNCH_CARDS.map((card) => card.id)).toEqual([
      'local-first',
      'record-first',
      'import-bills',
    ]);

    const groups = getGroupedGestureTips();
    expect(groups).toHaveLength(3);
    const totalCount = groups.reduce((sum, g) => sum + g.items.length, 0);
    expect(totalCount).toBe(GESTURE_TIPS_CATALOG.length);
  });

  it('情景提示已读集合兼容对象/数组并保证每条只展示一次', () => {
    expect(parseContextualTipsSeen(null)).toEqual({});
    expect(parseContextualTipsSeen('not-json')).toEqual({});
    expect(parseContextualTipsSeen('["a","b"]')).toEqual({ a: true, b: true });
    expect(parseContextualTipsSeen('{"a":true,"b":false}')).toEqual({ a: true });

    const seen = parseContextualTipsSeen('["ledger-analytics"]');
    expect(shouldShowContextualTip('ledger-analytics', true, seen)).toBe(false);
    expect(shouldShowContextualTip('ledger-quick-sheet', true, seen)).toBe(true);
    expect(shouldShowContextualTip('ledger-quick-sheet', false, seen)).toBe(false);
  });
});
