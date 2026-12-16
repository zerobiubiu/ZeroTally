import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_DRAG_STRIDE,
  resolveGroupRowStride,
  computeAutoScrollStep,
  computeDragTargetIndex,
  computeEffectiveDragOffset,
  computeRowShiftOffset,
  moveItemInArray,
} from './rules/drag-sort-rules';

describe('accounts 组内拖拽排序与边缘追随滚动规则', () => {
  it('按实测行高计算拖拽步距，无有效数据回退 72', () => {
    expect(resolveGroupRowStride([])).toBe(ACCOUNT_DRAG_STRIDE);
    expect(resolveGroupRowStride([undefined, NaN, 0])).toBe(ACCOUNT_DRAG_STRIDE);
    expect(resolveGroupRowStride([72, 80, 88])).toBe(80);
    expect(resolveGroupRowStride([73.5, 74.5])).toBe(74);
  });
  it('手指靠近顶部或底部边缘时按距离二次曲线加速滚动，中部保持静止且不越界', () => {
    // 视口中部：不滚动
    expect(
      computeAutoScrollStep({
        pointerAbsoluteY: 500,
        viewportTop: 100,
        viewportHeight: 800,
        currentScrollY: 300,
        maxScrollY: 600,
        canScrollUp: true,
        canScrollDown: true,
      })
    ).toBe(0);

    // 接近顶部边缘：向上滚动（负值），越靠边缘越快
    const slowUp = computeAutoScrollStep({
      pointerAbsoluteY: 170,
      viewportTop: 100,
      viewportHeight: 800,
      currentScrollY: 300,
      maxScrollY: 600,
      canScrollUp: true,
      canScrollDown: true,
    });
    const fastUp = computeAutoScrollStep({
      pointerAbsoluteY: 110,
      viewportTop: 100,
      viewportHeight: 800,
      currentScrollY: 300,
      maxScrollY: 600,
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
        viewportHeight: 800,
        currentScrollY: 0,
        maxScrollY: 600,
        canScrollUp: true,
        canScrollDown: true,
      })
    ).toBe(0);

    // 接近底部边缘：向下滚动（正值），且不超出 maxScrollY
    const downStep = computeAutoScrollStep({
      pointerAbsoluteY: 895,
      viewportTop: 100,
      viewportHeight: 800,
      currentScrollY: 598,
      maxScrollY: 600,
      canScrollUp: true,
      canScrollDown: true,
    });
    expect(downStep).toBe(2);
  });

  it('有效位移融合容器滚动增量并精准映射组内目标槽位与相邻项让位', () => {
    // 组内起始 index=1，手指下拖 100px 且容器同步向下滚动了 44px -> 有效位移 144px（2 行）
    const effective = computeEffectiveDragOffset({
      fingerTranslationY: 100,
      startScrollY: 200,
      currentScrollY: 244,
      fromIndex: 1,
      activeCount: 4,
      rowStride: ACCOUNT_DRAG_STRIDE,
    });
    expect(effective).toBe(144);

    const target = computeDragTargetIndex({
      effectiveOffsetY: effective,
      fromIndex: 1,
      activeCount: 4,
      rowStride: ACCOUNT_DRAG_STRIDE,
    });
    expect(target).toBe(3);

    // 组内越界钳制：位移再大也不会拖出本组
    expect(
      computeDragTargetIndex({
        effectiveOffsetY: 9999,
        fromIndex: 1,
        activeCount: 4,
        rowStride: ACCOUNT_DRAG_STRIDE,
      })
    ).toBe(3);
    expect(
      computeEffectiveDragOffset({
        fingerTranslationY: -9999,
        startScrollY: 0,
        currentScrollY: 0,
        fromIndex: 1,
        activeCount: 4,
        rowStride: ACCOUNT_DRAG_STRIDE,
      })
    ).toBe(-ACCOUNT_DRAG_STRIDE - 16);

    // 让位位移：拖拽项从 1 → 3，行 2、3 各上移一行，行 0 不动
    expect(computeRowShiftOffset(0, ACCOUNT_DRAG_STRIDE, 1, 3)).toBe(0);
    expect(computeRowShiftOffset(2, ACCOUNT_DRAG_STRIDE, 1, 3)).toBe(-ACCOUNT_DRAG_STRIDE);
    expect(computeRowShiftOffset(3, ACCOUNT_DRAG_STRIDE, 1, 3)).toBe(-ACCOUNT_DRAG_STRIDE);
    expect(computeRowShiftOffset(2, ACCOUNT_DRAG_STRIDE, 3, 1)).toBe(ACCOUNT_DRAG_STRIDE);
    expect(computeRowShiftOffset(1, ACCOUNT_DRAG_STRIDE, 1, 3)).toBe(0);

    expect(moveItemInArray(['a', 'b', 'c', 'd'], 1, 3)).toEqual(['a', 'c', 'd', 'b']);
    expect(moveItemInArray(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('单账户组不产生目标位移，高刷帧率按倍率缩放滚动速度', () => {
    expect(
      computeDragTargetIndex({
        effectiveOffsetY: 500,
        fromIndex: 0,
        activeCount: 1,
        rowStride: ACCOUNT_DRAG_STRIDE,
      })
    ).toBe(0);

    const base = {
      pointerAbsoluteY: 105,
      viewportTop: 100,
      viewportHeight: 800,
      currentScrollY: 300,
      maxScrollY: 600,
      canScrollUp: true,
      canScrollDown: true,
    };
    const at60 = computeAutoScrollStep(base);
    const at120 = computeAutoScrollStep({ ...base, frameScale: 0.5 });
    expect(at120).toBeCloseTo(at60 / 2, 5);
  });
});