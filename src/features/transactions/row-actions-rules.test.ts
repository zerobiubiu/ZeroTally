import { describe, expect, it } from 'vitest';
import {
  availableRowActionKeys,
  buildRowActions,
  computePressMenuLayout,
  hitTestPressMenuOption,
  PRESS_MENU_EDGE_MARGIN,
  PRESS_MENU_HIT_TOLERANCE_X,
  PRESS_MENU_ITEM_HEIGHT,
  PRESS_MENU_PADDING_Y,
  PRESS_MENU_SLIDE_THRESHOLD,
  PRESS_MENU_WIDTH,
  ROW_ACTION_ORDER,
} from './row-actions-rules';
import type { TransactionListItem, TransactionType } from './types';

function makeItem(type: TransactionType): TransactionListItem {
  return {
    id: `tx_${type}`,
    type,
    amountCents: 1000,
    categoryId: type === 'transfer' || type === 'repayment' ? null : 'cat_demo',
    accountId: 'acc_a',
    toAccountId: type === 'transfer' || type === 'repayment' ? 'acc_b' : null,
    refundOfId: type === 'refund' ? 'tx_origin' : null,
    feeOfId: null,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: type === 'adjustment' ? 'settle' : null,
    adjustmentDeltaCents: type === 'adjustment' ? 1000 : null,
    balanceBeforeCents: type === 'adjustment' ? 0 : null,
    balanceAfterCents: type === 'adjustment' ? 1000 : null,
    occurredOn: '2026-11-30',
    note: '',
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    categoryName: '演示分类',
    categoryIcon: null,
    categoryColor: null,
    categoryParentId: null,
    categoryParentName: null,
    categoryParentIcon: null,
    categoryParentColor: null,
    accountName: '账户A',
    toAccountName: null,
    refundedCents: 0,
  };
}

describe('明细行类型感知动作固定全序', () => {
  it('固定全序为 编辑 → 复制 → 删除 → 退款', () => {
    expect(ROW_ACTION_ORDER).toEqual(['edit', 'copy', 'delete', 'refund']);
  });

  it('六种类型按可用性过滤且保持相对顺序：expense 四项全有，income/transfer 无退款，refund/repayment 仅编辑+删除，adjustment 仅删除', () => {
    expect(availableRowActionKeys('expense')).toEqual(['edit', 'copy', 'delete', 'refund']);
    expect(availableRowActionKeys('income')).toEqual(['edit', 'copy', 'delete']);
    expect(availableRowActionKeys('transfer')).toEqual(['edit', 'copy', 'delete']);
    expect(availableRowActionKeys('refund')).toEqual(['edit', 'delete']);
    expect(availableRowActionKeys('repayment')).toEqual(['edit', 'delete']);
    expect(availableRowActionKeys('adjustment')).toEqual(['delete']);
  });

  it('buildRowActions 六种类型输出与可用性矩阵一致的 key 序列（回调齐全时）', () => {
    const handlers = {
      onEdit: () => {},
      onCopy: () => {},
      onDelete: () => {},
      onRefund: () => {},
    };
    const keysOf = (type: TransactionType) =>
      buildRowActions(makeItem(type), handlers).map((action) => action.key);
    expect(keysOf('expense')).toEqual(['edit', 'copy', 'delete', 'refund']);
    expect(keysOf('income')).toEqual(['edit', 'copy', 'delete']);
    expect(keysOf('transfer')).toEqual(['edit', 'copy', 'delete']);
    expect(keysOf('refund')).toEqual(['edit', 'delete']);
    expect(keysOf('repayment')).toEqual(['edit', 'delete']);
    expect(keysOf('adjustment')).toEqual(['delete']);
  });

  it('缺失回调的动作被剔除但剩余项相对顺序不变', () => {
    const item = makeItem('expense');
    expect(
      buildRowActions(item, { onEdit: () => {}, onDelete: () => {} }).map((a) => a.key)
    ).toEqual(['edit', 'delete']);
    expect(buildRowActions(item, { onDelete: () => {} }).map((a) => a.key)).toEqual(['delete']);
    expect(buildRowActions(item, {})).toEqual([]);
  });

  it('onPress 精确分发到对应回调并携带原账目', () => {
    const item = makeItem('expense');
    const calls: string[] = [];
    const actions = buildRowActions(item, {
      onEdit: (tx) => calls.push(`edit:${tx.id}`),
      onCopy: (tx) => calls.push(`copy:${tx.id}`),
      onDelete: (tx) => calls.push(`delete:${tx.id}`),
      onRefund: (tx) => calls.push(`refund:${tx.id}`),
    });
    actions.forEach((action) => action.onPress());
    expect(calls).toEqual([
      'edit:tx_expense',
      'copy:tx_expense',
      'delete:tx_expense',
      'refund:tx_expense',
    ]);
  });

  it('已退满的支出把退款动作改名为「追加退款」，未退满仍是「退款」', () => {
    const handlers = { onRefund: () => {} };
    const refundLabel = (refundedCents: number) =>
      buildRowActions({ ...makeItem('expense'), refundedCents }, handlers).find(
        (action) => action.key === 'refund'
      )?.label;
    expect(refundLabel(0)).toBe('退款');
    expect(refundLabel(400)).toBe('退款');
    expect(refundLabel(1000)).toBe('追加退款');
    expect(refundLabel(1200)).toBe('追加退款');
  });
});

describe('长按竖向浮层手指锚点布局（左上 > 右上 > 左下 > 右下）与滑选命中几何', () => {
  const screenW = 393;
  const screenH = 852;
  const expectedHeight4 = PRESS_MENU_PADDING_Y * 2 + 4 * PRESS_MENU_ITEM_HEIGHT;

  it('优先级 1：空间充足时以菜单左上角贴合手指按点（向右下方展开）', () => {
    const layout = computePressMenuLayout(120, 260, screenW, screenH, 4, { top: 44, bottom: 84 });
    expect(layout.anchorCorner).toBe('top-left');
    expect(layout.width).toBe(PRESS_MENU_WIDTH);
    expect(layout.height).toBe(expectedHeight4);
    expect(layout.left).toBe(120);
    expect(layout.top).toBe(260);
  });

  it('优先级 2：右侧放不下但下方放得下时切换菜单右上角贴合按点（向左下方展开）', () => {
    const layout = computePressMenuLayout(320, 260, screenW, screenH, 4, { top: 44, bottom: 84 });
    expect(layout.anchorCorner).toBe('top-right');
    expect(layout.left).toBe(320 - PRESS_MENU_WIDTH);
    expect(layout.top).toBe(260);
  });

  it('优先级 3：下方放不下但右侧放得下时切换菜单左下角贴合按点（向右上方展开）', () => {
    const layout = computePressMenuLayout(120, 700, screenW, screenH, 4, { top: 44, bottom: 84 });
    expect(layout.anchorCorner).toBe('bottom-left');
    expect(layout.left).toBe(120);
    expect(layout.top).toBe(700 - expectedHeight4);
  });

  it('优先级 4：右侧与下方均放不下时切换菜单右下角贴合按点（向左上方展开）', () => {
    const layout = computePressMenuLayout(320, 700, screenW, screenH, 4, { top: 44, bottom: 84 });
    expect(layout.anchorCorner).toBe('bottom-right');
    expect(layout.left).toBe(320 - PRESS_MENU_WIDTH);
    expect(layout.top).toBe(700 - expectedHeight4);
  });

  it('极端靠边按点仍遵守安全边距钳位，不溢出屏幕边界与安全区', () => {
    const topLeftEdge = computePressMenuLayout(4, 20, screenW, screenH, 4, { top: 44, bottom: 84 });
    expect(topLeftEdge.anchorCorner).toBe('top-left');
    expect(topLeftEdge.left).toBe(PRESS_MENU_EDGE_MARGIN);
    expect(topLeftEdge.top).toBe(44 + PRESS_MENU_EDGE_MARGIN);

    const bottomRightEdge = computePressMenuLayout(390, 840, screenW, screenH, 4, {
      top: 44,
      bottom: 84,
    });
    expect(bottomRightEdge.anchorCorner).toBe('bottom-right');
    expect(bottomRightEdge.left + bottomRightEdge.width).toBeLessThanOrEqual(
      screenW - PRESS_MENU_EDGE_MARGIN
    );
    expect(bottomRightEdge.top + bottomRightEdge.height).toBeLessThanOrEqual(
      screenH - 84 - PRESS_MENU_EDGE_MARGIN
    );
  });

  it('静置未滑动（距按点 < 14px）命中恒为 null，防止刚弹出就误触发首项', () => {
    const originX = 120;
    const originY = 260;
    const layout = computePressMenuLayout(originX, originY, screenW, screenH, 4);
    expect(hitTestPressMenuOption(originX, originY, layout, originX, originY)).toBeNull();
    expect(
      hitTestPressMenuOption(
        originX + 6,
        originY + PRESS_MENU_SLIDE_THRESHOLD - 4,
        layout,
        originX,
        originY
      )
    ).toBeNull();
  });

  it('竖向滑入各项中心精准命中 0..3，左右容差内有效、越界返回 null', () => {
    const originX = 120;
    const originY = 260;
    const layout = computePressMenuLayout(originX, originY, screenW, screenH, 4);
    const centerX = layout.left + layout.width / 2;

    for (let i = 0; i < 4; i += 1) {
      const centerY =
        layout.top + PRESS_MENU_PADDING_Y + i * PRESS_MENU_ITEM_HEIGHT + PRESS_MENU_ITEM_HEIGHT / 2;
      expect(hitTestPressMenuOption(centerX, centerY, layout, originX, originY)).toBe(i);
    }

    const row2Y =
      layout.top + PRESS_MENU_PADDING_Y + 2 * PRESS_MENU_ITEM_HEIGHT + PRESS_MENU_ITEM_HEIGHT / 2;
    expect(
      hitTestPressMenuOption(layout.left - PRESS_MENU_HIT_TOLERANCE_X + 2, row2Y, layout, originX, originY)
    ).toBe(2);
    expect(
      hitTestPressMenuOption(layout.left - PRESS_MENU_HIT_TOLERANCE_X - 2, row2Y, layout, originX, originY)
    ).toBeNull();
    expect(
      hitTestPressMenuOption(
        layout.left + layout.width + PRESS_MENU_HIT_TOLERANCE_X + 2,
        row2Y,
        layout,
        originX,
        originY
      )
    ).toBeNull();
    expect(hitTestPressMenuOption(centerX, layout.top - 1, layout, originX, originY)).toBeNull();
    expect(
      hitTestPressMenuOption(centerX, layout.top + layout.height + 1, layout, originX, originY)
    ).toBeNull();
  });

  it('零动作布局命中恒为 null', () => {
    const layout = computePressMenuLayout(120, 260, screenW, screenH, 0);
    expect(hitTestPressMenuOption(150, 300, layout, 120, 260)).toBeNull();
  });
});
