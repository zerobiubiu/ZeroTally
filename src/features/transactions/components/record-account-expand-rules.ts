/**
 * 记一笔账户「上滑抬升 · 双向原地撑满全输入区（Plan A 共享卡片各归各位 FLIP）」纯规则：
 * - 保留已验证几何/弹簧：stiffness 190 / damping 25 / mass 1 / overshootClamping、
 *   方向锁 8dp、拖拽行程 175dp、速度阈值 ±420、吸附阈值 0.32、减弱动态效果 140ms
 * - 收起态横滑快照：按横滑视口横向交集 >=25% 判定共享卡，统一换算到 DockRect 坐标系
 * - 固定 3 列网格槽位：col=i%3, row=floor(i/3)；共享卡沿 p_flip=clamp(p/0.78) 线性飞入槽位，
 *   非共享卡按行错峰窗口延迟净空后上浮淡入
 * - p_w=clamp(p/0.42) 先宽后高、radius14→0、底色 p≤0.25 显影；所有曲线线性，不叠加 easeOutCubic
 */

export interface DockBloomGeometryInput {
  dockWidth: number;
  /** 整个底部输入区高度（备注/金额栏顶边到键盘底缘含底部安全区） */
  dockHeight: number;
  /** 首位特殊选项也计入卡片数量 */
  cardCount: number;
  /** 收起态右侧「今天」按钮实测宽度 */
  todayWidth: number;
  hideDateButton: boolean;
}

export interface DockBloomGeometry {
  collapsedWidth: number;
  expandedWidth: number;
  collapsedHeight: number;
  expandedHeight: number;
  gridContentHeight: number;
  cardWidth: number;
  rows: number;
  canScroll: boolean;
  dragDistance: number;
  paddingX: number;
  paddingTop: number;
  paddingBottom: number;
  columnGap: number;
  rowGap: number;
}

export interface DockBloomSnapDecision {
  open: boolean;
}

export interface DockAccountLayout {
  id: string;
  /** 横滑条内容坐标系中的左偏移 */
  x: number;
  width: number;
}

export interface DockSnapshotCard {
  index: number;
  id: string;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  targetX: number;
  targetY: number;
  targetW: number;
  targetH: number;
  rowIndex: number;
  isShared: boolean;
}

export interface DockBloomSnapshot {
  scrollX: number;
  cards: DockSnapshotCard[];
}

export interface DockFlipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DOCK_BLOOM_COLUMNS = 3;
export const DOCK_BLOOM_STRIP_LEFT = 12;
export const DOCK_BLOOM_STRIP_RIGHT = 12;
export const DOCK_BLOOM_GAP_TO_TODAY = 8;
export const DOCK_BLOOM_RADIUS = 14;
export const DOCK_BLOOM_FEATHER_WIDTH = 28;
export const DOCK_BLOOM_CARD_HEIGHT = 60;
export const DOCK_BLOOM_COLUMN_GAP = 8;
export const DOCK_BLOOM_ROW_GAP = 10;
export const DOCK_BLOOM_PADDING_X = 12;
export const DOCK_BLOOM_PADDING_TOP = 14;
export const DOCK_BLOOM_PADDING_BOTTOM = 14;
export const DOCK_BLOOM_DEFAULT_TODAY_WIDTH = 64;
export const DOCK_BLOOM_DRAG_DISTANCE = 175;
export const DOCK_BLOOM_DIRECTION_LOCK = 8;
export const DOCK_BLOOM_OPEN_THRESHOLD = 0.32;
export const DOCK_BLOOM_VELOCITY_THRESHOLD = 420;
export const DOCK_BLOOM_MAX_SPRING_VELOCITY = 6;
export const DOCK_BLOOM_REDUCED_MOTION_DURATION = 140;
export const DOCK_BLOOM_SPRING = {
  stiffness: 190,
  damping: 25,
  mass: 1,
  overshootClamping: true,
} as const;

export const DOCK_BLOOM_REMARK_END = 0.26;
export const DOCK_BLOOM_REMARK_TRANSLATE_Y = 10;
export const DOCK_BLOOM_TODAY_END = 0.22;
export const DOCK_BLOOM_TODAY_EXIT_SCALE = 0.9;
export const DOCK_BLOOM_KEYPAD_END = 0.32;
export const DOCK_BLOOM_KEYPAD_EXIT_SCALE = 0.96;
export const DOCK_BLOOM_WIDTH_PROGRESS_END = 0.42;
export const DOCK_BLOOM_BG_FADE_END = 0.25;
export const DOCK_BLOOM_SHARED_OVERLAP_MIN = 0.25;
export const DOCK_BLOOM_FLIP_END = 0.78;
export const DOCK_BLOOM_NON_SHARED_TRANSLATE_Y = 14;
export const DOCK_BLOOM_NON_SHARED_SCALE_FROM = 0.96;
export const DOCK_BLOOM_SHELL_FADE_START = 0.2;
export const DOCK_BLOOM_SHELL_FADE_END = 0.32;

const NON_SHARED_ROW_WINDOWS: readonly (readonly [number, number])[] = [
  [0.16, 0.5],
  [0.22, 0.58],
  [0.28, 0.68],
  [0.34, 0.8],
];

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 备注/金额栏线性退场进度：p∈[0,0.26] */
export function remarkExitProgress(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_REMARK_END);
}

export function remarkTranslateY(progress: number): number {
  return -DOCK_BLOOM_REMARK_TRANSLATE_Y * remarkExitProgress(progress);
}

export function remarkOpacity(progress: number): number {
  return 1 - remarkExitProgress(progress);
}

/** 「今天」按钮线性退场进度：p∈[0,0.22] */
export function todayExitProgress(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_TODAY_END);
}

export function todayExitScale(progress: number): number {
  return 1 - (1 - DOCK_BLOOM_TODAY_EXIT_SCALE) * todayExitProgress(progress);
}

export function todayExitOpacity(progress: number): number {
  return 1 - todayExitProgress(progress);
}

/** 数字键盘线性退场进度：p∈[0,0.32] */
export function keypadExitProgress(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_KEYPAD_END);
}

export function keypadExitScale(progress: number): number {
  return 1 - (1 - DOCK_BLOOM_KEYPAD_EXIT_SCALE) * keypadExitProgress(progress);
}

export function keypadExitOpacity(progress: number): number {
  return 1 - keypadExitProgress(progress);
}

/** ExpandDockShell 宽度扩张进度：p∈[0,0.42] 线性领先高度 */
export function dockWidthProgress(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_WIDTH_PROGRESS_END);
}

export function dockShellTop(stripTop: number, progress: number): number {
  return stripTop * (1 - clamp01(progress));
}

export function dockShellLeft(progress: number): number {
  return DOCK_BLOOM_STRIP_LEFT * (1 - dockWidthProgress(progress));
}

export function dockShellWidth(
  collapsedWidth: number,
  expandedWidth: number,
  progress: number
): number {
  return collapsedWidth + (expandedWidth - collapsedWidth) * dockWidthProgress(progress);
}

export function dockShellHeight(
  collapsedHeight: number,
  expandedHeight: number,
  progress: number
): number {
  return collapsedHeight + (expandedHeight - collapsedHeight) * clamp01(progress);
}

export function dockShellRadius(progress: number): number {
  return DOCK_BLOOM_RADIUS * (1 - clamp01(progress));
}

/** 展开底色显影进度：p∈[0,0.25] 由 0→1 */
export function dockBackgroundOpacity(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_BG_FADE_END);
}

/**
 * ExpandDockShell 右缘羽化遮罩不透明度：
 * - p≤0.20 保持 1，与收起态 28dp 右内壁羽化无缝衔接并柔化共享卡在壳右缘的裁切
 * - p∈[0.20,0.32] 线性淡出到 0，此时壳右缘已越过 5 字账户名的文字最右端
 */
export function dockShellEdgeFadeOpacity(progress: number): number {
  const t = clamp01(
    (progress - DOCK_BLOOM_SHELL_FADE_START) /
      (DOCK_BLOOM_SHELL_FADE_END - DOCK_BLOOM_SHELL_FADE_START)
  );
  return 1 - t;
}

/** 共享卡片 FLIP 空间插值进度：p∈[0,0.78] 线性 */
export function dockFlipProgress(progress: number): number {
  return clamp01(progress / DOCK_BLOOM_FLIP_END);
}

export function dockFlipLerp(start: number, target: number, progress: number): number {
  return start + (target - start) * dockFlipProgress(progress);
}

/** 共享卡片在某进度下的 DockRect 坐标与尺寸（纯函数校验用，与组件 Animated 插值一致） */
export function dockFlipRectAtProgress(
  card: DockSnapshotCard,
  progress: number
): DockFlipRect {
  return {
    x: dockFlipLerp(card.startX, card.targetX, progress),
    y: dockFlipLerp(card.startY, card.targetY, progress),
    width: dockFlipLerp(card.startW, card.targetW, progress),
    height: dockFlipLerp(card.startH, card.targetH, progress),
  };
}

/** 非共享卡片行错峰窗口：Row0 [.16,.50]、Row1 [.22,.58]、Row2 [.28,.68]、Row3+ [.34,.80] */
export function dockRowRevealWindow(rowIndex: number): readonly [number, number] {
  const safeRow = Math.max(0, Math.min(rowIndex, NON_SHARED_ROW_WINDOWS.length - 1));
  return NON_SHARED_ROW_WINDOWS[safeRow] ?? [0, 0];
}

/** 非共享卡片行窗口线性进度 */
export function dockRowRevealProgress(progress: number, rowIndex: number): number {
  const [start, end] = dockRowRevealWindow(rowIndex);
  if (end <= start) return 1;
  return clamp01((progress - start) / (end - start));
}

/** 非共享卡片轻柔上浮：+14dp → 0 */
export function dockNonSharedTranslateY(progress: number, rowIndex: number): number {
  return DOCK_BLOOM_NON_SHARED_TRANSLATE_Y * (1 - dockRowRevealProgress(progress, rowIndex));
}

/** 非共享卡片缩放：0.96 → 1 */
export function dockNonSharedScale(progress: number, rowIndex: number): number {
  return (
    DOCK_BLOOM_NON_SHARED_SCALE_FROM +
    (1 - DOCK_BLOOM_NON_SHARED_SCALE_FROM) * dockRowRevealProgress(progress, rowIndex)
  );
}

/** 非共享卡片透明度：0 → 1 */
export function dockNonSharedOpacity(progress: number, rowIndex: number): number {
  return dockRowRevealProgress(progress, rowIndex);
}

/** 抓取收起态横滑快照：统一换算到 DockRect 坐标系并标记共享卡（交集占比 >=25%） */
export function captureDockBloomSnapshot(input: {
  layouts: readonly DockAccountLayout[];
  scrollX: number;
  geometry: DockBloomGeometry;
  stripTop: number;
}): DockBloomSnapshot {
  const { layouts, geometry, stripTop } = input;
  const scrollX = Math.max(0, input.scrollX);
  const viewLeft = DOCK_BLOOM_STRIP_LEFT;
  const viewRight = DOCK_BLOOM_STRIP_LEFT + geometry.collapsedWidth;
  const cards: DockSnapshotCard[] = layouts.map((layout, index) => {
    const col = index % DOCK_BLOOM_COLUMNS;
    const row = Math.floor(index / DOCK_BLOOM_COLUMNS);
    const targetW = geometry.cardWidth;
    const targetH = geometry.collapsedHeight;
    const startW = layout.width > 0 ? layout.width : targetW;
    const startH = geometry.collapsedHeight;
    const startX = DOCK_BLOOM_STRIP_LEFT + layout.x - scrollX;
    const startY = stripTop;
    const overlap =
      Math.min(startX + startW, viewRight) - Math.max(startX, viewLeft);
    const isShared = startW > 0 && overlap >= startW * DOCK_BLOOM_SHARED_OVERLAP_MIN;
    return {
      index,
      id: layout.id,
      startX,
      startY,
      startW,
      startH,
      targetX: geometry.paddingX + col * (targetW + geometry.columnGap),
      targetY: geometry.paddingTop + row * (targetH + geometry.rowGap),
      targetW,
      targetH,
      rowIndex: row,
      isShared,
    };
  });
  return { scrollX, cards };
}

/**
 * 点选新账户后计算横滑条静默居中目标滚动值：
 * nextScrollX = clamp(selectedCardCenter - viewportWidth / 2, 0, maxScrollX)
 */
export function computeDockSelectedScrollX(input: {
  layouts: readonly DockAccountLayout[];
  selectedId: string;
  viewportWidth: number;
  fallbackScrollX?: number;
}): number {
  const selected = input.layouts.find((layout) => layout.id === input.selectedId);
  if (!selected || input.viewportWidth <= 0) {
    return input.fallbackScrollX ?? 0;
  }
  const contentWidth = input.layouts.reduce(
    (max, layout) => Math.max(max, layout.x + layout.width),
    0
  );
  const maxScroll = Math.max(0, contentWidth - input.viewportWidth);
  const center = selected.x + selected.width / 2;
  return clampRange(center - input.viewportWidth / 2, 0, maxScroll);
}

/**
 * 双向手势展开位移 → 进度：
 * - 收起态上滑(负 Y)或下滑(正 Y)均增加展开进度；
 * - 展开后不再通过下滑收起，仅通过选户 / 关闭按钮 / 点击外部 / 返回键收起
 */
export function dockExpandProgressFromAnyVerticalDrag(
  startProgress: number,
  translationY: number,
  dragDistance: number
): number {
  const distance = Math.max(1, dragDistance);
  return clamp01(startProgress + Math.abs(translationY) / distance);
}

/** 双向展开松手速度 → 弹簧初始进度速度（始终正向推动） */
export function dockExpandOnlySpringVelocity(
  velocityY: number,
  dragDistance: number
): number {
  const distance = Math.max(1, dragDistance);
  return clampRange(Math.abs(velocityY) / distance, 0, DOCK_BLOOM_MAX_SPRING_VELOCITY);
}

/** 双向展开松手吸附：任意方向快速甩滑(|vy|>420)或进度超过 0.32 均展开 */
export function resolveDockExpandOnlySnap(
  progress: number,
  velocityY: number
): DockBloomSnapDecision {
  if (Math.abs(velocityY) > DOCK_BLOOM_VELOCITY_THRESHOLD) {
    return { open: true };
  }
  return { open: progress > DOCK_BLOOM_OPEN_THRESHOLD };
}

/** 纵向手势位移 → 进度：向上拖动 translationY<0 时进度增加（保留兼容单测） */
export function dockProgressFromTranslationY(
  startProgress: number,
  translationY: number,
  dragDistance: number
): number {
  const distance = Math.max(1, dragDistance);
  return clamp01(startProgress - translationY / distance);
}

/** 松手速度 → 弹簧初始进度速度（clamp(-vy/DRAG_DISTANCE,-6,6)） */
export function dockSpringVelocityFromSwipe(
  velocityY: number,
  dragDistance: number
): number {
  const distance = Math.max(1, dragDistance);
  return clampRange(-velocityY / distance, -DOCK_BLOOM_MAX_SPRING_VELOCITY, DOCK_BLOOM_MAX_SPRING_VELOCITY);
}

/** 松手吸附：向上快速滑动(vy<-420)展开、向下快速滑动(vy>420)收起，否则 p>0.32 展开 */
export function resolveDockSnap(
  progress: number,
  velocityY: number
): DockBloomSnapDecision {
  if (velocityY < -DOCK_BLOOM_VELOCITY_THRESHOLD) {
    return { open: true };
  }
  if (velocityY > DOCK_BLOOM_VELOCITY_THRESHOLD) {
    return { open: false };
  }
  return { open: progress > DOCK_BLOOM_OPEN_THRESHOLD };
}

/**
 * 展开层内部内容高度：
 * - 可滚动（13+ 超出视口）时保持 gridContentHeight，空白随内容一起滚动
 * - 不可滚动时至少撑满整个展开输入区，并包含收起横滑条起点 stripTop + 卡高，
 *   确保 1–3 个账户时共享卡起点不被内容容器裁切，且卡片间隙与底部灰底空白均可点击收起
 */
export function computeDockBloomContentHeight(
  geometry: DockBloomGeometry,
  stripTop: number
): number {
  if (geometry.canScroll) {
    return geometry.gridContentHeight;
  }
  return Math.max(
    geometry.gridContentHeight,
    geometry.expandedHeight,
    stripTop + geometry.collapsedHeight
  );
}

/** 双向 Dock Bloom 几何：收起条矩形、展开全输入区尺寸与固定 3 列网格度量 */
export function computeDockBloomGeometry(
  input: DockBloomGeometryInput
): DockBloomGeometry {
  const dockWidth = Math.max(0, input.dockWidth);
  const dockHeight = Math.max(0, input.dockHeight);
  const todayWidth =
    input.hideDateButton || input.todayWidth <= 0
      ? DOCK_BLOOM_DEFAULT_TODAY_WIDTH
      : input.todayWidth;
  const expandedWidth = dockWidth;
  const collapsedWidth = input.hideDateButton
    ? Math.max(0, dockWidth - DOCK_BLOOM_STRIP_LEFT - DOCK_BLOOM_STRIP_RIGHT)
    : Math.max(
        0,
        dockWidth -
          DOCK_BLOOM_STRIP_LEFT -
          DOCK_BLOOM_GAP_TO_TODAY -
          todayWidth -
          DOCK_BLOOM_STRIP_RIGHT
      );
  const rows = Math.max(
    1,
    Math.ceil(Math.max(0, input.cardCount) / DOCK_BLOOM_COLUMNS)
  );
  const gridContentHeight =
    DOCK_BLOOM_PADDING_TOP +
    rows * DOCK_BLOOM_CARD_HEIGHT +
    (rows - 1) * DOCK_BLOOM_ROW_GAP +
    DOCK_BLOOM_PADDING_BOTTOM;
  const cardWidth = Math.max(
    0,
    (dockWidth - DOCK_BLOOM_PADDING_X * 2 - DOCK_BLOOM_COLUMN_GAP * 2) /
      DOCK_BLOOM_COLUMNS
  );
  const canScroll = gridContentHeight > dockHeight + 0.5;
  return {
    collapsedWidth,
    expandedWidth,
    collapsedHeight: DOCK_BLOOM_CARD_HEIGHT,
    expandedHeight: dockHeight,
    gridContentHeight,
    cardWidth,
    rows,
    canScroll,
    dragDistance: DOCK_BLOOM_DRAG_DISTANCE,
    paddingX: DOCK_BLOOM_PADDING_X,
    paddingTop: DOCK_BLOOM_PADDING_TOP,
    paddingBottom: DOCK_BLOOM_PADDING_BOTTOM,
    columnGap: DOCK_BLOOM_COLUMN_GAP,
    rowGap: DOCK_BLOOM_ROW_GAP,
  };
}
