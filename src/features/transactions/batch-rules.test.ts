import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import {
  batchRowCents,
  buildBatchInputs,
  copyBatchRow,
  createInheritedRow,
  insertRowAfter,
  isBatchRowEmpty,
  resolveBatchCategoryLabel,
  settleRowAmountExpr,
  summarizeBatchRows,
  type BatchDraftRow,
} from './batch-rules';

function row(patch: Partial<BatchDraftRow> = {}): BatchDraftRow {
  return {
    localId: 'r1',
    type: 'expense',
    amountExpr: '',
    categoryId: 'cat_food',
    accountId: 'acc_cash',
    note: '',
    ...patch,
  };
}

describe('批量行金额口径', () => {
  it('按整数分求值，非正 / 空 / 超上限一律无效', () => {
    expect(batchRowCents(row({ amountExpr: '12.34' }))).toBe(1234);
    expect(batchRowCents(row({ amountExpr: '0.1+0.2' }))).toBe(30);
    expect(batchRowCents(row({ amountExpr: '5-8' }))).toBeNull();
    expect(batchRowCents(row({ amountExpr: '0' }))).toBeNull();
    expect(batchRowCents(row())).toBeNull();
    expect(batchRowCents(row({ amountExpr: '999999999.99' }))).toBe(MAX_AMOUNT_CENTS);
  });

  it('空行判定只看金额与备注，分类账户不影响', () => {
    expect(isBatchRowEmpty(row())).toBe(true);
    expect(isBatchRowEmpty(row({ note: '早餐' }))).toBe(false);
    expect(isBatchRowEmpty(row({ amountExpr: '1' }))).toBe(false);
  });
});

describe('批量合计', () => {
  it('分支出 / 收入累计有效笔数，忽略空行与无效行', () => {
    const rows = [
      row({ localId: 'a', amountExpr: '10' }),
      row({ localId: 'b', type: 'income', amountExpr: '200.5' }),
      row({ localId: 'c', amountExpr: '' }),
      row({ localId: 'd', amountExpr: '3-5' }),
      row({ localId: 'e', type: 'income', amountExpr: '0.5+1' }),
    ];
    expect(summarizeBatchRows(rows)).toEqual({
      validCount: 3,
      expenseCents: 1000,
      incomeCents: 20200,
    });
  });

  it('空列表合计为零', () => {
    expect(summarizeBatchRows([])).toEqual({ validCount: 0, expenseCents: 0, incomeCents: 0 });
  });
});

describe('新增行继承', () => {
  it('继承上一行类型 / 分类 / 账户，金额与备注清空', () => {
    const prev = row({
      type: 'income',
      amountExpr: '88',
      categoryId: 'cat_salary',
      accountId: 'acc_bank',
      note: '工资',
    });
    const created = createInheritedRow({
      newId: 'new',
      previous: prev,
      fallbackCategoryId: 'fb_cat',
      fallbackAccountId: 'fb_acc',
    });
    expect(created).toEqual({
      localId: 'new',
      type: 'income',
      amountExpr: '',
      categoryId: 'cat_salary',
      accountId: 'acc_bank',
      note: '',
    });
  });

  it('无上一行时用首行默认值并固定为支出', () => {
    const created = createInheritedRow({
      newId: 'first',
      previous: null,
      fallbackCategoryId: 'fb_cat',
      fallbackAccountId: 'fb_acc',
    });
    expect(created.type).toBe('expense');
    expect(created.categoryId).toBe('fb_cat');
    expect(created.accountId).toBe('fb_acc');
    expect(created.amountExpr).toBe('');
  });

  it('上一行分类 / 账户为空时回退默认值', () => {
    const created = createInheritedRow({
      newId: 'new',
      previous: row({ categoryId: '', accountId: '' }),
      fallbackCategoryId: 'fb_cat',
      fallbackAccountId: 'fb_acc',
    });
    expect(created.categoryId).toBe('fb_cat');
    expect(created.accountId).toBe('fb_acc');
  });
});

describe('复制行', () => {
  it('完整副本仅换新 localId，金额表达式与备注保留', () => {
    const source = row({ amountExpr: '12+3', note: '午餐' });
    const copied = copyBatchRow(source, 'copy1');
    expect(copied).toEqual({ ...source, localId: 'copy1' });
    expect(source.localId).toBe('r1');
  });

  it('副本插入被复制行下一行且不改其他行；目标缺失时追加到末尾', () => {
    const a = row({ localId: 'a' });
    const b = row({ localId: 'b' });
    const c = row({ localId: 'c' });
    const copied = copyBatchRow(a, 'a2');
    expect(insertRowAfter([a, b, c], 'a', copied).map((r) => r.localId)).toEqual([
      'a',
      'a2',
      'b',
      'c',
    ]);
    expect(insertRowAfter([a, b], 'missing', copied).map((r) => r.localId)).toEqual([
      'a',
      'b',
      'a2',
    ]);
  });

  it('连续复制同一行得到多个独立副本', () => {
    const a = row({ localId: 'a', amountExpr: '5' });
    let rows: BatchDraftRow[] = [a];
    rows = insertRowAfter(rows, 'a', copyBatchRow(a, 'a2'));
    rows = insertRowAfter(rows, 'a', copyBatchRow(a, 'a3'));
    expect(rows.map((r) => r.localId)).toEqual(['a', 'a3', 'a2']);
    expect(rows.every((r) => r.amountExpr === '5')).toBe(true);
  });
});

describe('入账装配', () => {
  it('跳过空行，表达式求值为整数分并修剪备注', () => {
    const result = buildBatchInputs({
      rows: [
        row({ localId: 'a', amountExpr: '12.34', note: ' 午餐 ' }),
        row({ localId: 'b' }),
        row({ localId: 'c', type: 'income', amountExpr: '100-0.5', categoryId: 'cat_other' }),
      ],
      occurredOn: '2026-11-30',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inputs).toEqual([
        {
          type: 'expense',
          amountCents: 1234,
          categoryId: 'cat_food',
          accountId: 'acc_cash',
          toAccountId: null,
          occurredOn: '2026-11-30',
          note: '午餐',
        },
        {
          type: 'income',
          amountCents: 9950,
          categoryId: 'cat_other',
          accountId: 'acc_cash',
          toAccountId: null,
          occurredOn: '2026-11-30',
          note: '',
        },
      ]);
    }
  });

  it('支持单行覆盖日期，复制行保留独立日期', () => {
    const customDay = row({ localId: 'x', amountExpr: '25', occurredOn: '2026-11-28' });
    const copied = copyBatchRow(customDay, 'x2');
    const result = buildBatchInputs({
      rows: [row({ localId: 'a', amountExpr: '10' }), customDay, copied],
      occurredOn: '2026-11-30',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inputs.map((item) => item.occurredOn)).toEqual([
        '2026-11-30',
        '2026-11-28',
        '2026-11-28',
      ]);
    }
  });

  it('金额无效按行号报错并返回 errorLocalId，不装配任何输入', () => {
    const result = buildBatchInputs({
      rows: [row({ amountExpr: '10' }), row({ localId: 'b', amountExpr: '5-8' })],
      occurredOn: '2026-11-30',
    });
    expect(result).toEqual({
      ok: false,
      message: '第 2 行金额无效，请输入大于 0 且不超过上限的金额',
      errorLocalId: 'b',
    });
  });

  it('缺分类或账户按行号报错并返回 errorLocalId；全空整批拒绝', () => {
    expect(
      buildBatchInputs({
        rows: [row({ localId: 'c1', amountExpr: '1', categoryId: '' })],
        occurredOn: '2026-11-30',
      })
    ).toEqual({ ok: false, message: '第 1 行缺少分类或账户', errorLocalId: 'c1' });
    expect(
      buildBatchInputs({ rows: [row(), row({ localId: 'b' })], occurredOn: '2026-11-30' })
    ).toEqual({ ok: false, message: '请至少填写一笔有效金额' });
  });
});

describe('下一笔行内规整', () => {
  it('待计算表达式求值写回，普通表达式原样保留', () => {
    expect(settleRowAmountExpr(row({ amountExpr: '0.1+0.2' }))).toBe('0.3');
    expect(settleRowAmountExpr(row({ amountExpr: '12.34' }))).toBe('12.34');
    expect(settleRowAmountExpr(row({ amountExpr: '5-8' }))).toBeNull();
    expect(settleRowAmountExpr(row())).toBeNull();
  });
});

describe('分类展示标签', () => {
  const cats = [
    { id: 'food', name: '餐饮', parentId: null },
    { id: 'lunch', name: '午餐', parentId: 'food' },
    { id: 'orphan', name: '孤儿', parentId: 'gone' },
  ];

  it('一级直显、二级拼「一级 · 二级」、父缺失只显示自身', () => {
    expect(resolveBatchCategoryLabel(cats, 'food')).toBe('餐饮');
    expect(resolveBatchCategoryLabel(cats, 'lunch')).toBe('餐饮 · 午餐');
    expect(resolveBatchCategoryLabel(cats, 'orphan')).toBe('孤儿');
    expect(resolveBatchCategoryLabel(cats, 'missing')).toBe('');
  });
});