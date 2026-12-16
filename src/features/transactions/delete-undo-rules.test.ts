import { describe, expect, it } from 'vitest';
import { canDeleteDirectlyWithUndo } from './delete-undo-rules';

describe('常规单笔删除直接撤销资格规则', () => {
  it('普通支出/收入/转账且无退款、无手续费关联时允许直接删除并撤销', () => {
    expect(canDeleteDirectlyWithUndo({ type: 'expense', refundedCents: 0, feeOfId: null })).toBe(true);
    expect(canDeleteDirectlyWithUndo({ type: 'income', refundedCents: 0, feeOfId: null })).toBe(true);
    expect(canDeleteDirectlyWithUndo({ type: 'transfer', refundedCents: 0, feeOfId: null })).toBe(true);
  });

  it('有关联退款、手续费、退款流水、还款或调账记录时保留二次确认', () => {
    expect(canDeleteDirectlyWithUndo({ type: 'expense', refundedCents: 3000, feeOfId: null })).toBe(false);
    expect(canDeleteDirectlyWithUndo({ type: 'expense', refundedCents: 0, feeOfId: 'rep_1' })).toBe(false);
    expect(canDeleteDirectlyWithUndo({ type: 'refund', refundedCents: 0, feeOfId: null })).toBe(false);
    expect(canDeleteDirectlyWithUndo({ type: 'repayment', refundedCents: 0, feeOfId: null })).toBe(false);
    expect(canDeleteDirectlyWithUndo({ type: 'adjustment', refundedCents: 0, feeOfId: null })).toBe(false);
  });
});
