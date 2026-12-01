import { describe, expect, it } from 'vitest';
import {
  availableRowActionKeys,
  buildRowActions,
  computePressMenuLayout,
  hitTestPressMenuOption,
  PRESS_MENU_CANCEL_RADIUS,
  PRESS_MENU_CAPSULE_HEIGHT,
  PRESS_MENU_CAPSULE_WIDTH,
  PRESS_MENU_EDGE_MARGIN,
  PRESS_MENU_GAP,
  PRESS_MENU_HIT_TOLERANCE,
  PRESS_MENU_PADDING_X,
  PRESS_MENU_PADDING_Y,
  PRESS_MENU_ROW_GAP,
  ROW_ACTION_ORDER,
  type PressMenuRowRect,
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

  it('五种类型按可用性过滤且保持相对顺序：expense 四项全有，income/transfer 无退款，refund/repayment 仅编辑+删除', () => {
    expect(availableRowActionKeys('expense')).toEqual(['edit', 'copy', 'delete', 'refund']);
    expect(availableRowActionKeys('income')).toEqual(['edit', 'copy', 'delete']);
    expect(availableRowActionKeys('transfer')).toEqual(['edit', 'copy', 'delete']);
    expect(availableRowActionKeys('refund')).toEqual(['edit', 'delete']);
    expect(availableRowActionKeys('repayment')).toEqual(['edit', 'delete']);
  });

  it('buildRowActions 五种类型输出与可用性矩阵一致的 key 序列（回调齐全时）', () => {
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
});

describe('长按滑选浮层布局与命中几何', () => {
  const screenW = 393;
  const screenH = 852;
  const row: PressMenuRowRect = { left: 16, top: 300, right: 377, bottom: 362 };

  it('空间充足时优先展开在行上方，水平以行中心对齐', () => {
    const layout = computePressMenuLayout(row, screenW, screenH, 4);
    const expectedWidth =
      PRESS_MENU_PADDING_X * 2 + 4 * PRESS_MENU_CAPSULE_WIDTH + 3 * PRESS_MENU_GAP;
    const expectedHeight = PRESS_MENU_CAPSULE_HEIGHT + PRESS_MENU_PADDING_Y * 2;
    expect(layout.placement).toBe('above');
    expect(layout.width).toBe(expectedWidth);
    expect(layout.height).toBe(expectedHeight);
    expect(layout.top).toBe(row.top - PRESS_MENU_ROW_GAP - expectedHeight);
    expect(layout.left + layout.width / 2).toBeCloseTo((row.left + row.right) / 2, 5);
  });

  it('行贴近屏幕顶部时翻到行下方；贴近左右边缘时钳位到安全边距内', () => {
    const topRow: PressMenuRowRect = { left: 16, top: 20, right: 377, bottom: 82 };
    const layout = computePressMenuLayout(topRow, screenW, screenH, 4);
    expect(layout.placement).toBe('below');
    expect(layout.top).toBe(topRow.bottom + PRESS_MENU_ROW_GAP);

    const leftRow: PressMenuRowRect = { left: 0, top: 300, right: 120, bottom: 362 };
    const leftLayout = computePressMenuLayout(leftRow, screenW, screenH, 4);
    expect(leftLayout.left).toBe(PRESS_MENU_EDGE_MARGIN);

    const rightRow: PressMenuRowRect = { left: 300, top: 300, right: 393, bottom: 362 };
    const rightLayout = computePressMenuLayout(rightRow, screenW, screenH, 4);
    expect(rightLayout.left + rightLayout.width).toBeLessThanOrEqual(screenW - PRESS_MENU_EDGE_MARGIN);
  });

  it('原点取消死区内（< 42px）松手命中恒为 null', () => {
    const layout = computePressMenuLayout(row, screenW, screenH, 4);
    const originX = (row.left + row.right) / 2;
    const originY = (row.top + row.bottom) / 2;
    expect(
      hitTestPressMenuOption(originX + 10, originY - 10, layout, originX, originY)
    ).toBeNull();
    expect(
      hitTestPressMenuOption(originX, originY - (PRESS_MENU_CANCEL_RADIUS - 1), layout, originX, originY)
    ).toBeNull();
  });

  it('滑入各胶囊中心精准命中对应索引，间隙宽容命中相邻项', () => {
    const layout = computePressMenuLayout(row, screenW, screenH, 4);
    const originX = (row.left + row.right) / 2;
    const originY = (row.top + row.bottom) / 2;
    const centerY = layout.top + layout.height / 2;
    const stride = PRESS_MENU_CAPSULE_WIDTH + PRESS_MENU_GAP;
    for (let i = 0; i < 4; i += 1) {
      const centerX = layout.left + PRESS_MENU_PADDING_X + i * stride + PRESS_MENU_CAPSULE_WIDTH / 2;
      expect(hitTestPressMenuOption(centerX, centerY, layout, originX, originY)).toBe(i);
    }
    // 第 0、1 项之间的间隙中心宽容命中第 0 项（stride 向下取整）
    const gapX = layout.left + PRESS_MENU_PADDING_X + PRESS_MENU_CAPSULE_WIDTH + PRESS_MENU_GAP / 2;
    expect(hitTestPressMenuOption(gapX, centerY, layout, originX, originY)).toBe(0);
  });

  it('滑出命中带（含垂直容差）返回 null，垂直容差内仍命中', () => {
    const layout = computePressMenuLayout(row, screenW, screenH, 4);
    const originX = (row.left + row.right) / 2;
    const originY = (row.top + row.bottom) / 2;
    const centerX = layout.left + PRESS_MENU_PADDING_X + PRESS_MENU_CAPSULE_WIDTH / 2;
    expect(
      hitTestPressMenuOption(centerX, layout.top - PRESS_MENU_HIT_TOLERANCE - 1, layout, originX, originY)
    ).toBeNull();
    expect(
      hitTestPressMenuOption(centerX, layout.top - PRESS_MENU_HIT_TOLERANCE + 1, layout, originX, originY)
    ).toBe(0);
    expect(
      hitTestPressMenuOption(layout.left - 1, layout.top + layout.height / 2, layout, originX, originY)
    ).toBeNull();
    expect(
      hitTestPressMenuOption(centerX, layout.top + layout.height + PRESS_MENU_HIT_TOLERANCE + 1, layout, originX, originY)
    ).toBeNull();
  });

  it('零动作布局命中恒为 null', () => {
    const layout = computePressMenuLayout(row, screenW, screenH, 0);
    expect(hitTestPressMenuOption(row.left + 40, row.top - 60, layout, 200, 330)).toBeNull();
  });

  it('回归：computePressMenuLayout 遵守 safeInsets 顶部与底部安全区约束', () => {
    const nearHeaderRow: PressMenuRowRect = { left: 16, top: 130, right: 377, bottom: 192 };
    // 若无 top inset，130px 上方足够放下浮层；带 top: 96 后上方空间不足应翻到行下方
    const withoutInset = computePressMenuLayout(nearHeaderRow, screenW, screenH, 4);
    expect(withoutInset.placement).toBe('above');

    const withInset = computePressMenuLayout(nearHeaderRow, screenW, screenH, 4, {
      top: 96,
      bottom: 84,
    });
    expect(withInset.placement).toBe('below');
    expect(withInset.top).toBe(nearHeaderRow.bottom + PRESS_MENU_ROW_GAP);

    // 行贴近底栏时，浮层底部不得侵入底部安全区
    const bottomRow: PressMenuRowRect = { left: 16, top: 720, right: 377, bottom: 782 };
    const bottomLayout = computePressMenuLayout(bottomRow, screenW, screenH, 4, {
      top: 96,
      bottom: 84,
    });
    expect(bottomLayout.placement).toBe('above');
    expect(bottomLayout.top + bottomLayout.height).toBeLessThanOrEqual(
      screenH - 84 - PRESS_MENU_EDGE_MARGIN
    );
  });
});