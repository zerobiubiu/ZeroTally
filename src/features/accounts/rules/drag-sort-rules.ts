/**
 * 资产页账户长按拖拽排序纯逻辑（配方与分类管理 drag-sort-rules 完全一致）：
 * 组内命中槽位、其余行让位位移、锁定手指的有效位移与边缘追随自动滚动速度。
 * 拖动仅限「信用 / 资金 / 投资理财 / 储值」各自分组内进行，跨组拖动不允许。
 */

export const DRAG_AUTO_SCROLL_EDGE_ZONE = 92;
export const DRAG_AUTO_SCROLL_MIN_SPEED = 2.5;
export const DRAG_AUTO_SCROLL_MAX_SPEED = 14;
export const DRAG_OVERSCROLL_ALLOWANCE = 16;

/** 账户行基准步距（minHeight 72；大字号下按实际测量高度动态计算） */
export const ACCOUNT_ROW_HEIGHT = 72;
export const ACCOUNT_DRAG_STRIDE = ACCOUNT_ROW_HEIGHT;

/** 按组内账户行的实际测量高度计算拖拽步距；无有效测量时回退基准 72 */
export function resolveGroupRowStride(
  measuredHeights: readonly (number | undefined)[],
  fallback: number = ACCOUNT_DRAG_STRIDE
): number {
  const valid = measuredHeights.filter(
    (height): height is number => typeof height === 'number' && Number.isFinite(height) && height > 0
  );
  if (valid.length === 0) return fallback;
  const total = valid.reduce((sum, height) => sum + height, 0);
  return Math.round((total / valid.length) * 10) / 10;
}

/** 长按激活拖拽的毫秒数（与分类管理一致；不配 minDistance:0，避免 0027 单击误拦截教训） */
export const ACCOUNT_DRAG_ACTIVATE_AFTER_MS = 260;

export function moveItemInArray<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) {
    copy.splice(to, 0, moved);
  }
  return copy;
}

/** 计算非拖拽行的让位位移：拖拽项下移时途经行上移一行，反之亦然 */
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
 * 计算拖拽项在滚动容器内的有效视觉纵向偏移：手指位移 + 容器累计滚动增量，并限制在本组队列边界内。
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
  const maxOffset =
    Math.max(0, params.activeCount - 1 - params.fromIndex) * params.rowStride + allowance;
  return Math.max(minOffset, Math.min(maxOffset, raw));
}

/** 由有效位移映射本组内目标槽位（四舍五入吸附，钳制在组内合法区间） */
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