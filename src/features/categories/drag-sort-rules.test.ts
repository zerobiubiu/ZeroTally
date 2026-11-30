import { describe, expect, it } from 'vitest';
import {
  computeAutoScrollStep,
  computeCollapsedHeightAbove,
  computeDragTargetIndex,
  computeEffectiveDragOffset,
  computeRowShiftOffset,
  moveItemInArray,
} from './drag-sort-rules';

describe('categories 拖拽排序与边缘追随滚动规则', () => {
  it('手指靠近顶部或底部边缘时按距离二次曲线加速滚动，中部保持静止且不越界', () => {
    // 视口中部：不滚动
    expect(
      computeAutoScrollStep({
        pointerAbsoluteY: 400,
        viewportTop: 100,
        viewportHeight: 600,
        currentScrollY: 200,
        maxScrollY: 500,
        canScrollUp: true,
        canScrollDown: true,
      })
    ).toBe(0);

    // 接近顶部边缘：向上滚动（负值），越靠边缘越快
    const slowUp = computeAutoScrollStep({
      pointerAbsoluteY: 165,
      viewportTop: 100,
      viewportHeight: 600,
      currentScrollY: 200,
      maxScrollY: 500,
      canScrollUp: true,
      canScrollDown: true,
    });
    const fastUp = computeAutoScrollStep({
      pointerAbsoluteY: 105,
      viewportTop: 100,
      viewportHeight: 600,
      currentScrollY: 200,
      maxScrollY: 500,
      canScrollUp: true,
      canScrollDown: true,
    });
    expect(slowUp).toBeLessThan(0);
    expect(fastUp).toBeLessThan(slowUp);

    // 已到顶（currentScrollY=0）：不再向上滚
    expect(
      computeAutoScrollStep({
        pointerAbsoluteY: 105,
        viewportTop: 100,
        viewportHeight: 600,
        currentScrollY: 0,
        maxScrollY: 500,
        canScrollUp: true,
        canScrollDown: true,
      })
    ).toBe(0);

    // 接近底部边缘：向下滚动（正值），且不超出 maxScrollY
    const downStep = computeAutoScrollStep({
      pointerAbsoluteY: 695,
      viewportTop: 100,
      viewportHeight: 600,
      currentScrollY: 496,
      maxScrollY: 500,
      canScrollUp: true,
      canScrollDown: true,
    });
    expect(downStep).toBe(4);
  });

  it('有效位移融合容器滚动增量并精准映射目标槽位与相邻项让位', () => {
    // 起始 index=2，手指下拖 100px 且容器同步向下滚动了 156px -> 有效位移 256px（4 行）
    const effective = computeEffectiveDragOffset({
      fingerTranslationY: 100,
      startScrollY: 0,
      currentScrollY: 156,
      fromIndex: 2,
      activeCount: 10,
      rowStride: 64,
    });
    expect(effective).toBe(256);

    const target = computeDragTargetIndex({
      effectiveOffsetY: effective,
      fromIndex: 2,
      activeCount: 10,
      rowStride: 64,
    });
    expect(target).toBe(6);

    expect(computeRowShiftOffset(3, 64, 2, 6)).toBe(-64);
    expect(computeRowShiftOffset(6, 64, 2, 6)).toBe(-64);
    expect(computeRowShiftOffset(7, 64, 2, 6)).toBe(0);
    expect(moveItemInArray(['a', 'b', 'c', 'd'], 1, 3)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('长按合拢上方已展开二级面板时准确统计折叠高度', () => {
    const collapsed = computeCollapsedHeightAbove({
      roots: [
        { id: 'r0', childCount: 3 },
        { id: 'r1', childCount: 2 },
        { id: 'r2', childCount: 4 },
      ],
      expandedRootIds: { r0: true, r1: false, r2: true },
      targetIndex: 2,
      childRowHeight: 50,
      panelVerticalExtra: 12,
    });
    // 仅统计 targetIndex(2) 之上的已展开项 r0：3 * 50 + 12 = 162
    expect(collapsed).toBe(162);
  });
});
