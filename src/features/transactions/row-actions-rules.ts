/**
 * 明细行类型感知动作与长按滑选菜单纯规则：
 * - 固定全序「编辑 → 复制 → 删除 → 退款」，按账目类型过滤不可用项但保持相对顺序不变；
 * - 左滑菜单、长按滑选浮层与详情浮窗底部按钮排共用同一口径，杜绝三处顺序/可用性漂移；
 * - 长按滑选浮层的布局与命中几何独立于 React Native 运行时，供组件与 Vitest 单测共同复用。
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
 * - 编辑：全类型（refund / repayment 由交互 Hook 分流到退款编辑弹窗 / 还款页）；
 * - 复制：仅非 refund 且非 repayment（转账复制带双账户，由记一笔页承接）；
 * - 删除：全类型恒有；
 * - 退款：仅 expense（不受已退金额约束，与详情浮窗一致）。
 */
export function availableRowActionKeys(type: TransactionType): RowActionKey[] {
  return ROW_ACTION_ORDER.filter((key) => {
    if (key === 'copy') {
      return type !== 'refund' && type !== 'repayment';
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
export function buildRowActions<T extends { type: TransactionType }>(
  item: T,
  handlers: RowActionHandlers<T>
): RowAction[] {
  const handlerByKey: Record<RowActionKey, ((item: T) => void) | undefined> = {
    edit: handlers.onEdit,
    copy: handlers.onCopy,
    delete: handlers.onDelete,
    refund: handlers.onRefund,
  };
  return availableRowActionKeys(item.type)
    .filter((key) => Boolean(handlerByKey[key]))
    .map((key) => ({
      key,
      label: ROW_ACTION_META[key].label,
      icon: ROW_ACTION_META[key].icon,
      onPress: () => handlerByKey[key]?.(item),
    }));
}

/** 动作语义色（左滑按钮与长按浮层胶囊共用既有主题令牌） */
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
/* 长按滑选浮层：布局与命中几何（照 radial-menu-rules 的纯函数 + 单测范式） */
/* ------------------------------------------------------------------ */

export const PRESS_MENU_CAPSULE_WIDTH = 64;
export const PRESS_MENU_CAPSULE_HEIGHT = 52;
export const PRESS_MENU_GAP = 6;
export const PRESS_MENU_PADDING_X = 10;
export const PRESS_MENU_PADDING_Y = 8;
/** 浮层与行边缘的垂直间距：保证胶囊中心距行内任意按点 > 取消死区半径 */
export const PRESS_MENU_ROW_GAP = 16;
export const PRESS_MENU_EDGE_MARGIN = 12;
/** 命中带垂直容差：手指略越出胶囊上下缘仍算命中，单手滑选零费力 */
export const PRESS_MENU_HIT_TOLERANCE = 12;
/** 原点取消死区：按住不动或微动（< 42px）松手 = 取消，照 radial-menu-rules */
export const PRESS_MENU_CANCEL_RADIUS = 42;

export interface PressMenuRowRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PressMenuLayout {
  placement: 'above' | 'below';
  left: number;
  top: number;
  width: number;
  height: number;
  capsuleWidth: number;
  gap: number;
  paddingX: number;
  count: number;
}

/**
 * 按行屏幕坐标就近展开一排动作胶囊：优先行上方，顶部放不下则翻到行下方；
 * 水平以行中心对齐并钳位到屏幕安全边距内。
 */
export function computePressMenuLayout(
  row: PressMenuRowRect,
  screenWidth: number,
  screenHeight: number,
  count: number,
  safeInsets?: { top?: number; bottom?: number }
): PressMenuLayout {
  const width =
    PRESS_MENU_PADDING_X * 2 + count * PRESS_MENU_CAPSULE_WIDTH + Math.max(0, count - 1) * PRESS_MENU_GAP;
  const height = PRESS_MENU_CAPSULE_HEIGHT + PRESS_MENU_PADDING_Y * 2;
  const centerX = (row.left + row.right) / 2;
  const maxLeft = Math.max(PRESS_MENU_EDGE_MARGIN, screenWidth - PRESS_MENU_EDGE_MARGIN - width);
  const left = Math.max(PRESS_MENU_EDGE_MARGIN, Math.min(centerX - width / 2, maxLeft));
  const minTop = Math.max(PRESS_MENU_EDGE_MARGIN, (safeInsets?.top ?? 0) + PRESS_MENU_EDGE_MARGIN);
  const maxTop = Math.max(
    minTop,
    screenHeight - Math.max(PRESS_MENU_EDGE_MARGIN, (safeInsets?.bottom ?? 0) + PRESS_MENU_EDGE_MARGIN) - height
  );
  const aboveTop = row.top - PRESS_MENU_ROW_GAP - height;
  const placement: 'above' | 'below' = aboveTop >= minTop ? 'above' : 'below';
  const belowTop = row.bottom + PRESS_MENU_ROW_GAP;
  const top =
    placement === 'above'
      ? Math.min(aboveTop, maxTop)
      : Math.max(minTop, Math.min(belowTop, maxTop));
  return {
    placement,
    left,
    top,
    width,
    height,
    capsuleWidth: PRESS_MENU_CAPSULE_WIDTH,
    gap: PRESS_MENU_GAP,
    paddingX: PRESS_MENU_PADDING_X,
    count,
  };
}

/**
 * 根据手指屏幕坐标判定命中的胶囊索引：
 * - 距长按原点 < 42px（取消死区）返回 null，松手即取消；
 * - 滑出菜单命中带（含垂直容差）返回 null；
 * - 带内按横向 stride 取索引并钳位，胶囊间隙也宽容命中相邻项。
 */
export function hitTestPressMenuOption(
  fingerX: number,
  fingerY: number,
  layout: PressMenuLayout,
  originX: number,
  originY: number,
  cancelRadius: number = PRESS_MENU_CANCEL_RADIUS
): number | null {
  if (layout.count <= 0) {
    return null;
  }
  if (Math.hypot(fingerX - originX, fingerY - originY) < cancelRadius) {
    return null;
  }
  const withinX = fingerX >= layout.left && fingerX <= layout.left + layout.width;
  const withinY =
    fingerY >= layout.top - PRESS_MENU_HIT_TOLERANCE &&
    fingerY <= layout.top + layout.height + PRESS_MENU_HIT_TOLERANCE;
  if (!withinX || !withinY) {
    return null;
  }
  const stride = layout.capsuleWidth + layout.gap;
  const rel = fingerX - layout.left - layout.paddingX;
  const index = Math.floor(rel / stride);
  return Math.max(0, Math.min(layout.count - 1, index));
}