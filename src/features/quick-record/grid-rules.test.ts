import { describe, expect, it } from 'vitest';
import {
  DELETE_BADGE_OFFSET,
  DELETE_BADGE_SIZE,
  GRID_GAP,
  ITEMS_PER_PAGE,
  QUICK_TILE_HEIGHT,
  isQuickDeleteBadgeHit,
  previewQuickGridIndex,
  quickGridEdgePage,
  quickGridIndex,
  quickGridLayout,
  quickGridPosition,
} from './grid-rules';

describe('快捷卡片原地编辑网格几何规则', () => {
  const layout = quickGridLayout(360, 16, 12);

  it('按 2×3 计算卡片尺寸与跨页绝对坐标，与普通网格一致', () => {
    expect(layout.cardWidth).toBe((360 - 32 - GRID_GAP) / 2);
    const p0 = quickGridPosition(layout, 0);
    const p1 = quickGridPosition(layout, 1);
    const p2 = quickGridPosition(layout, 2);
    const p6 = quickGridPosition(layout, ITEMS_PER_PAGE);

    expect(p0).toEqual({ x: 16, y: 12 });
    expect(p1.x).toBe(16 + layout.cardWidth + GRID_GAP);
    expect(p1.y).toBe(12);
    expect(p2).toEqual({ x: 16, y: 12 + QUICK_TILE_HEIGHT + GRID_GAP });
    expect(p6).toEqual({ x: 360 + 16, y: 12 });
  });

  it('起拖仅命中真实卡片，落点吸附到最近格子并钳制在末尾', () => {
    expect(quickGridIndex(layout, 0, 7, 10, 20, 'start')).toBeNull();
    expect(quickGridIndex(layout, 0, 7, 40, 40, 'start')).toBe(0);
    expect(quickGridIndex(layout, 1, 7, 40, 40, 'start')).toBe(6);
    // 第 2 页只有 1 张卡时，空白槽位不能起拖，但拖放会吸附到最后一张
    expect(quickGridIndex(layout, 1, 7, 300, 200, 'start')).toBeNull();
    expect(quickGridIndex(layout, 1, 7, 300, 200, 'drop')).toBe(6);
    expect(quickGridIndex(layout, 0, 4, 300, 250, 'drop')).toBe(3);
  });

  it('让位预览按顺序挪移中间卡片，不直接对调首尾', () => {
    const order = [0, 1, 2, 3, 4].map((i) => previewQuickGridIndex(i, 0, 3));
    expect(order).toEqual([3, 0, 1, 2, 4]);
    const backward = [0, 1, 2, 3, 4].map((i) => previewQuickGridIndex(i, 4, 1));
    expect(backward).toEqual([0, 2, 3, 4, 1]);
  });

  it('识别卡片右上角红色减号热区与边缘自动翻页', () => {
    const p0 = quickGridPosition(layout, 0);
    const badgeX = p0.x + layout.cardWidth + DELETE_BADGE_OFFSET - DELETE_BADGE_SIZE / 2;
    const badgeY = p0.y - DELETE_BADGE_OFFSET + DELETE_BADGE_SIZE / 2;
    expect(isQuickDeleteBadgeHit(layout, 0, 7, badgeX, badgeY)).toBe(true);
    expect(isQuickDeleteBadgeHit(layout, 0, 7, p0.x + 20, p0.y + 40)).toBe(false);
    // 第 2 页仅第 1 张卡有减号，第 2 槽位为空
    expect(isQuickDeleteBadgeHit(layout, 1, 7, badgeX, badgeY)).toBe(true);
    const p1 = quickGridPosition(layout, 1);
    const secondBadgeX = p1.x + layout.cardWidth + DELETE_BADGE_OFFSET - DELETE_BADGE_SIZE / 2;
    expect(isQuickDeleteBadgeHit(layout, 1, 7, secondBadgeX, badgeY)).toBe(false);

    expect(quickGridEdgePage(10, 360, 0, 2)).toBe(0);
    expect(quickGridEdgePage(10, 360, 1, 2)).toBe(0);
    expect(quickGridEdgePage(350, 360, 0, 2)).toBe(1);
    expect(quickGridEdgePage(350, 360, 1, 2)).toBe(1);
    expect(quickGridEdgePage(180, 360, 0, 2)).toBe(0);
  });
});
