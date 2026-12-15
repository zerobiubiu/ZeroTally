/**
 * 明细行类型感知动作与长按竖向滑选菜单纯规则：
 * - 固定全序「修改 → 复制 → 删除 → 退款」，按账目类型过滤不可用项但保持相对顺序不变；
 * - 左滑菜单、长按竖向浮层与详情浮窗底部按钮排共用同一口径，杜绝三处顺序/可用性漂移；
 * - 长按竖向菜单以手指按点为锚，严格按「左上 > 右上 > 左下 > 右下」顺序选择展开角点，支持不松手滑选及松手停留点选。
 */
import type { SemanticColors } from '../../theme/tokens';
import type { TransactionType } from './types';

export type RowActionKey = 'edit' | 'copy' | 'delete' | 'refund';

/** 用户点名的固定全序：过滤后保持相对顺序不变 */
export const ROW_ACTION_ORDER: readonly RowActionKey[] = ['edit', 'copy', 'delete', 'refund'];

export const ROW_ACTION_META: Record<RowActionKey, { label: string; icon: string }> = {
  edit: { label: '修改', icon: 'create-outline' },
  copy: { label: '复制', icon: 'copy-outline' },
  delete: { label: '删除', icon: 'trash-outline' },
  refund: { label: '退款', icon: 'return-down-back-outline' },
};

/**
 * 类型 × 动作可用性（与详情浮窗既有 gating 完全一致）：
 * - 修改：除 adjustment 外的全部类型（refund / repayment 由交互 Hook 分流到退款编辑弹窗 / 还款页）；
 * - 复制：仅 expense / income / transfer（排除 refund / repayment / adjustment）；
 * - 删除：全类型恒有；
 * - 退款：仅 expense（不受已退金额约束，与详情浮窗一致；已退满时文案改为追加退款）。
 */
export function availableRowActionKeys(type: TransactionType): RowActionKey[] {
  return ROW_ACTION_ORDER.filter((key) => {
    if (key === 'edit') {
      return type !== 'adjustment';
    }
    if (key === 'copy') {
      return type !== 'refund' && type !== 'repayment' && type !== 'adjustment';
    }
    if (key === 'refund') {
      return type === 'expense';
    }
    return true;
  });
}

export interface RowActionHandlers<T> {
  onEdit?: (item: T) => void;
  onCopy?: (item: T) => void;
  onDelete?: (item: T) => void;
  onRefund?: (item: T) => void;
}

export interface RowAction {
  key: RowActionKey;
  label: string;
  icon: string;
  onPress: () => void;
}

/** 按类型过滤 + 按回调提供情况过滤，输出固定全序的动作列表（末项贴行右缘、左滑最先露出） */
export function buildRowActions<
  T extends { type: TransactionType; amountCents?: number; refundedCents?: number },
>(item: T, handlers: RowActionHandlers<T>): RowAction[] {
  const handlerByKey: Record<RowActionKey, ((item: T) => void) | undefined> = {
    edit: handlers.onEdit,
    copy: handlers.onCopy,
    delete: handlers.onDelete,
    refund: handlers.onRefund,
  };
  // 已退满仍允许退款（运费/补偿），文案改为「追加退款」，避免被读成不可用
  const refundExhausted =
    (item.refundedCents ?? 0) > 0 && (item.refundedCents ?? 0) >= (item.amountCents ?? 0);
  return availableRowActionKeys(item.type)
    .filter((key) => Boolean(handlerByKey[key]))
    .map((key) => ({
      key,
      label:
        key === 'refund' && refundExhausted ? '追加退款' : ROW_ACTION_META[key].label,
      icon: ROW_ACTION_META[key].icon,
      onPress: () => handlerByKey[key]?.(item),
    }));
}

/** 动作语义色（左滑按钮与长按浮层共用既有主题令牌） */
export function rowActionColors(
  key: RowActionKey,
  colors: SemanticColors
): { bg: string; fg: string } {
  switch (key) {
    case 'edit':
      return { bg: colors.actionSubtle, fg: colors.actionTextOnSubtle };
    case 'copy':
      return { bg: colors.chipInactive, fg: colors.textSecondary };
    case 'delete':
      return { bg: colors.expense, fg: colors.onAction };
    case 'refund':
      return { bg: colors.warningSubtle, fg: colors.warningTextOnSubtle };
  }
}

/* ------------------------------------------------------------------ */
/* 长按竖向菜单：手指锚点四角优先级布局与竖向滑选命中几何              */
/* ------------------------------------------------------------------ */

export const PRESS_MENU_WIDTH = 152;
export const PRESS_MENU_ITEM_HEIGHT = 46;
export const PRESS_MENU_PADDING_Y = 6;
export const PRESS_MENU_EDGE_MARGIN = 12;
/** 竖向滑选时的水平容差：手指略偏出菜单左右缘仍稳定跟踪对应选项 */
export const PRESS_MENU_HIT_TOLERANCE_X = 18;
/**
 * 静置滑选激活门槛：长按弹出瞬间手指位于菜单角点，位移 < 14px 视作未滑动（activeIndex 保持 null），
 * 防止未滑动松手误触发首/末项，并触发停留态供继续点选。
 */
export const PRESS_MENU_SLIDE_THRESHOLD = 14;

/** 菜单锚点角位（代表手指位于菜单的哪一角），优先级固定：左上 > 右上 > 左下 > 右下 */
export type PressMenuAnchorCorner =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface PressMenuLayout {
  anchorCorner: PressMenuAnchorCorner;
  left: number;
  top: number;
  width: number;
  height: number;
  itemHeight: number;
  paddingY: number;
  count: number;
}

/**
 * 以手指屏幕坐标 `(originX, originY)` 为起始锚点计算竖向菜单位置：
 * 严格按「左上 > 右上 > 左下 > 右下」顺序测试菜单是否完整落在屏幕安全区内：
 * - `top-left`：菜单左上角贴合按点（向右下方展开）；
 * - `top-right`：菜单右上角贴合按点（向左下方展开）；
 * - `bottom-left`：菜单左下角贴合按点（向右上方展开）；
 * - `bottom-right`：菜单右下角贴合按点（向左上方展开）；
 * 若四者因极端屏幕尺寸或按点越过安全区均无法精确容纳，则按同优先级选定最近方向并钳位至安全区。
 */
export function computePressMenuLayout(
  originX: number,
  originY: number,
  screenWidth: number,
  screenHeight: number,
  count: number,
  safeInsets?: { top?: number; bottom?: number }
): PressMenuLayout {
  const width = PRESS_MENU_WIDTH;
  const height = PRESS_MENU_PADDING_Y * 2 + Math.max(0, count) * PRESS_MENU_ITEM_HEIGHT;

  const minLeft = PRESS_MENU_EDGE_MARGIN;
  const maxRight = Math.max(minLeft + width, screenWidth - PRESS_MENU_EDGE_MARGIN);
  const maxLeft = maxRight - width;

  const minTop = Math.max(PRESS_MENU_EDGE_MARGIN, (safeInsets?.top ?? 0) + PRESS_MENU_EDGE_MARGIN);
  const maxBottom = Math.max(
    minTop + height,
    screenHeight - Math.max(PRESS_MENU_EDGE_MARGIN, (safeInsets?.bottom ?? 0) + PRESS_MENU_EDGE_MARGIN)
  );
  const maxTop = maxBottom - height;

  const clampX = (x: number) => Math.max(minLeft, Math.min(x, maxLeft));
  const clampY = (y: number) => Math.max(minTop, Math.min(y, maxTop));

  const fits = (left: number, top: number): boolean =>
    left >= minLeft && left + width <= maxRight && top >= minTop && top + height <= maxBottom;

  const candidates: readonly { corner: PressMenuAnchorCorner; left: number; top: number }[] = [
    { corner: 'top-left', left: originX, top: originY },
    { corner: 'top-right', left: originX - width, top: originY },
    { corner: 'bottom-left', left: originX, top: originY - height },
    { corner: 'bottom-right', left: originX - width, top: originY - height },
  ];

  for (const candidate of candidates) {
    if (fits(candidate.left, candidate.top)) {
      return {
        anchorCorner: candidate.corner,
        left: candidate.left,
        top: candidate.top,
        width,
        height,
        itemHeight: PRESS_MENU_ITEM_HEIGHT,
        paddingY: PRESS_MENU_PADDING_Y,
        count,
      };
    }
  }

  // 按点本身靠近屏幕边缘（如 originX < minLeft）时，仍严格遵循 左上 > 右上 > 左下 > 右下 选择可容纳方向并钳位边界
  const canExpandRight = Math.max(minLeft, originX) + width <= maxRight;
  const canExpandDown = Math.max(minTop, originY) + height <= maxBottom;
  const fallbackCorner: PressMenuAnchorCorner = canExpandDown
    ? canExpandRight
      ? 'top-left'
      : 'top-right'
    : canExpandRight
      ? 'bottom-left'
      : 'bottom-right';
  const rawLeft =
    fallbackCorner === 'top-left' || fallbackCorner === 'bottom-left'
      ? originX
      : originX - width;
  const rawTop =
    fallbackCorner === 'top-left' || fallbackCorner === 'top-right'
      ? originY
      : originY - height;

  return {
    anchorCorner: fallbackCorner,
    left: clampX(rawLeft),
    top: clampY(rawTop),
    width,
    height,
    itemHeight: PRESS_MENU_ITEM_HEIGHT,
    paddingY: PRESS_MENU_PADDING_Y,
    count,
  };
}

/**
 * 根据手指屏幕坐标判定命中的竖向菜单项索引：
 * - 距长按原点 < 14px（静置未滑动）返回 null，避免弹出即误选，并支持松手保持菜单展开；
 * - 滑出菜单竖向区间或水平容差区返回 null；
 * - 区间内按竖向 itemHeight 取索引并钳位。
 */
export function hitTestPressMenuOption(
  fingerX: number,
  fingerY: number,
  layout: PressMenuLayout,
  originX: number,
  originY: number,
  slideThreshold: number = PRESS_MENU_SLIDE_THRESHOLD
): number | null {
  if (layout.count <= 0) {
    return null;
  }
  if (Math.hypot(fingerX - originX, fingerY - originY) < slideThreshold) {
    return null;
  }
  const withinX =
    fingerX >= layout.left - PRESS_MENU_HIT_TOLERANCE_X &&
    fingerX <= layout.left + layout.width + PRESS_MENU_HIT_TOLERANCE_X;
  const withinY = fingerY >= layout.top && fingerY <= layout.top + layout.height;
  if (!withinX || !withinY) {
    return null;
  }
  const relY = fingerY - layout.top - layout.paddingY;
  const index = Math.floor(relY / layout.itemHeight);
  return Math.max(0, Math.min(layout.count - 1, index));
}

/** 长按竖向滑选菜单的顶层浮层状态（下沉至纯规则层，避免 Hook 与 Overlay 循环依赖及 navigation 反向渗透） */
export interface TransactionPressMenuState {
  actions: RowAction[];
  layout: PressMenuLayout;
  /** 长按激活瞬间的手指屏幕坐标（锚点与静置门槛原点） */
  originX: number;
  originY: number;
  activeIndex: number | null;
  /** 长按未滑选直接松手后进入停留态，保留菜单供点选动作或点遮罩关闭 */
  pinned: boolean;
  onSelectAction: (index: number) => void;
  onDismiss: () => void;
}

/** 行上长按 PanGesture 与浮层之间的控制通道 */
export interface TransactionPressMenuControls {
  open: (actions: RowAction[], originX: number, originY: number) => void;
  update: (fingerX: number, fingerY: number) => void;
  finish: (commit: boolean) => void;
}
