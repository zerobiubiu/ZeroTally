import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import { createTransaction, getFrequentCategoryNotes } from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 分类高频备注查询（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = await createTransactionsTestContext();
    db = conn.db;
    close = conn.close;
  });

  afterEach(() => {
    close();
  });

  it('按近 30 天窗口统计频次并仅返回最高频的 4 条备注', async () => {
    const notes = ['午餐', '午餐', '午餐', '地铁', '地铁', '瑞幸', '公司食堂', '超市'];
    for (let i = 0; i < notes.length; i += 1) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 1_000,
        categoryId: 'cat_exp_food',
        accountId: 'acc_wechat',
        toAccountId: null,
        occurredOn: `2026-11-${String(10 + i).padStart(2, '0')}`,
        note: notes[i]!,
      });
    }
    await createTransaction(db, {
      type: 'expense',
      amountCents: 1_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_wechat',
      toAccountId: null,
      occurredOn: '2026-10-01',
      note: '过期备注',
    });

    const result = await getFrequentCategoryNotes(db, 'cat_exp_food', {
      sinceIso: '2026-11-01',
      limit: 4,
    });
    expect(result).toHaveLength(4);
    expect(result[0]).toBe('午餐');
    expect(result[1]).toBe('地铁');
    expect(result).not.toContain('过期备注');
  });
});
