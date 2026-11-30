/**
 * 分类拖拽排序纯逻辑：边缘追随自动滚动速度、锁定手指的有效位移、目标槽位与合拢高度补偿。
 */

export const DRAG_AUTO_SCROLL_EDGE_ZONE = 92;
export const DRAG_AUTO_SCROLL_MIN_SPEED = 2.5;
export const DRAG_AUTO_SCROLL_MAX_SPEED = 14;
export const DRAG_OVERSCROLL_ALLOWANCE = 16;

export function moveItemInArray<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) {
    copy.splice(to, 0, moved);
  }
  return copy;
}

export function computeRowShiftOffset(
  rowIndex: number,
  rowHeight: number,
  fromIndex: number,
  toIndex: number
): number {
  if (fromIndex === toIndex || rowIndex === fromIndex) {
    return 0;
  }
  if (fromIndex < toIndex && rowIndex > fromIndex && rowIndex <= toIndex) {
    return -rowHeight;
  }
  if (fromIndex > toIndex && rowIndex >= toIndex && rowIndex < fromIndex) {
    return rowHeight;
  }
  return 0;
}

export interface AutoScrollStepInput {
  pointerAbsoluteY: number;
  viewportTop: number;
  viewportHeight: number;
  currentScrollY: number;
  maxScrollY: number;
  canScrollUp: boolean;
  canScrollDown: boolean;
  /** 相对于 60fps（16.67ms）的帧时间倍率，确保高刷屏物理速度一致 */
  frameScale?: number;
  edgeZonePx?: number;
  minSpeedPx?: number;
  maxSpeedPx?: number;
}

/**
 * 根据手指在视口内的绝对纵坐标计算单帧自动滚动位移（负值向上滚，正值向下滚，0 表示不滚）。
 */
export function computeAutoScrollStep(input: AutoScrollStepInput): number {
  const {
    pointerAbsoluteY,
    viewportTop,
    viewportHeight,
    currentScrollY,
    maxScrollY,
    canScrollUp,
    canScrollDown,
  } = input;

  if (viewportHeight <= 0 || maxScrollY <= 0) {
    return 0;
  }

  const edgeZone = Math.min(
    input.edgeZonePx ?? DRAG_AUTO_SCROLL_EDGE_ZONE,
    viewportHeight * 0.35
  );
  const minSpeed = input.minSpeedPx ?? DRAG_AUTO_SCROLL_MIN_SPEED;
  const maxSpeed = input.maxSpeedPx ?? DRAG_AUTO_SCROLL_MAX_SPEED;
  const frameScale = Math.max(0.25, Math.min(2.5, input.frameScale ?? 1));

  const distFromTop = pointerAbsoluteY - viewportTop;
  if (distFromTop < edgeZone && canScrollUp && currentScrollY > 0) {
    const intensity = Math.max(0, Math.min(1, 1 - distFromTop / edgeZone));
    const speed = (minSpeed + (maxSpeed - minSpeed) * intensity * intensity) * frameScale;
    return -Math.min(currentScrollY, speed);
  }

  const viewportBottom = viewportTop + viewportHeight;
  const distFromBottom = viewportBottom - pointerAbsoluteY;
  if (distFromBottom < edgeZone && canScrollDown && currentScrollY < maxScrollY) {
    const intensity = Math.max(0, Math.min(1, 1 - distFromBottom / edgeZone));
    const speed = (minSpeed + (maxSpeed - minSpeed) * intensity * intensity) * frameScale;
    return Math.min(maxScrollY - currentScrollY, speed);
  }

  return 0;
}

/**
 * 计算拖拽项在滚动容器内的有效视觉纵向偏移：手指位移 + 容器累计滚动增量，并限制在合法队列边界内。
 */
export function computeEffectiveDragOffset(params: {
  fingerTranslationY: number;
  startScrollY: number;
  currentScrollY: number;
  fromIndex: number;
  activeCount: number;
  rowStride: number;
  overscrollAllowance?: number;
}): number {
  const allowance = params.overscrollAllowance ?? DRAG_OVERSCROLL_ALLOWANCE;
  const raw = params.fingerTranslationY + (params.currentScrollY - params.startScrollY);
  const minOffset = -params.fromIndex * params.rowStride - allowance;
  const maxOffset = Math.max(0, params.activeCount - 1 - params.fromIndex) * params.rowStride + allowance;
  return Math.max(minOffset, Math.min(maxOffset, raw));
}

export function computeDragTargetIndex(params: {
  effectiveOffsetY: number;
  fromIndex: number;
  activeCount: number;
  rowStride: number;
}): number {
  if (params.activeCount <= 1 || params.rowStride <= 0) {
    return 0;
  }
  const stepDelta = Math.round(params.effectiveOffsetY / params.rowStride);
  return Math.max(0, Math.min(params.activeCount - 1, params.fromIndex + stepDelta));
}

/**
 * 当长按某个一级分类自动合拢全部已展开二级面板时，计算其上方被折叠的总高度，便于同步修正滚动位置防止手指脱节。
 */
export function computeCollapsedHeightAbove(params: {
  roots: readonly { id: string; childCount: number }[];
  expandedRootIds: Readonly<Record<string, boolean>>;
  targetIndex: number;
  childRowHeight: number;
  panelVerticalExtra: number;
}): number {
  let collapsed = 0;
  const limit = Math.min(params.targetIndex, params.roots.length);
  for (let i = 0; i < limit; i += 1) {
    const node = params.roots[i]!;
    if (params.expandedRootIds[node.id] && node.childCount > 0) {
      collapsed += node.childCount * params.childRowHeight + params.panelVerticalExtra;
    }
  }
  return collapsed;
}
