import { describe, expect, it } from 'vitest';
import { buildTheme } from '../../theme/tokens';
import { buildTransactionRowPresentation } from './components/transaction-row-presentation';
import {
  collectCascadeRemovals,
  checkAccountTransactionRestriction,
  computeBalanceDeltas,
  computeMonthlySummary,
  EMPTY_CATEGORY_ACCOUNT_MEMORY,
  formatAdjustmentKindLabel,
  formatCompactYuan,
  formatLocalTimeOrBackdate,
  groupTransactionsByDay,
  invertBalanceDeltas,
  isAccountSelectableForTxType,
  mergeBalanceDeltas,
  normalizeRepaymentInput,
  normalizeTransactionInput,
  recordCategoryAccountMemory,
  resolveRememberedAccountId,
  validateRepaymentFeeCents,
  sortForDeletion,
} from './rules';
import type { TransactionListItem , Transaction } from './types';

function makeTxItem(overrides: Partial<TransactionListItem>): TransactionListItem {
  return {
    id: 'tx_1',
    type: 'expense',
    amountCents: 1000,
    categoryId: 'cat_exp_food',
    accountId: 'acc_wechat',
    toAccountId: null,
    refundOfId: null,
    feeOfId: null,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: null,
    adjustmentDeltaCents: null,
    balanceBeforeCents: null,
    balanceAfterCents: null,
    occurredOn: '2026-11-25',
    note: '',
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
    categoryName: '餐饮美食',
    categoryIcon: 'restaurant-outline',
    categoryColor: '#D97706',
    categoryParentId: null,
    categoryParentName: null,
    categoryParentIcon: null,
    categoryParentColor: null,
    accountName: '微信零钱',
    toAccountName: null,
    refundedCents: 0,
    ...overrides,
  };
}

describe('transactions 领域规则', () => {
  it('校验非正金额、非法日期与相同账户自转账', () => {
    expect(() =>
      normalizeTransactionInput({
        type: 'expense',
        amountCents: 0,
        categoryId: 'cat_exp_food',
        accountId: 'acc_wechat',
        toAccountId: null,
        occurredOn: '2026-11-25',
      })
    ).toThrow('大于 0');

    expect(() =>
      normalizeTransactionInput({
        type: 'transfer',
        amountCents: 5000,
        categoryId: null,
        accountId: 'acc_wechat',
        toAccountId: 'acc_wechat',
        occurredOn: '2026-11-25',
      })
    ).toThrow('不能相同');
  });

  it('正确计算、取反与合并余额增量', () => {
    const oldTx = {
      type: 'expense' as const,
      amountCents: 5000,
      accountId: 'acc_wechat',
      toAccountId: null,
      refundOfId: null,
    };
    const newTx = {
      type: 'expense' as const,
      amountCents: 8000,
      accountId: 'acc_wechat',
      toAccountId: null,
      refundOfId: null,
    };

    const merged = mergeBalanceDeltas([
      ...invertBalanceDeltas(computeBalanceDeltas(oldTx)),
      ...computeBalanceDeltas(newTx),
    ]);
    expect(merged).toEqual([{ accountId: 'acc_wechat', deltaCents: -3000 }]);

    const transferDeltas = computeBalanceDeltas({
      type: 'transfer',
      amountCents: 20000,
      accountId: 'acc_bank',
      toAccountId: 'acc_credit',
    });
    expect(transferDeltas).toEqual([
      { accountId: 'acc_bank', deltaCents: -20000 },
      { accountId: 'acc_credit', deltaCents: 20000 },
    ]);
  });

  it('月度汇总不把转账计入支出或收入，并按日正确分组', () => {
    const items: TransactionListItem[] = [
      makeTxItem({ id: 't1', type: 'expense', amountCents: 4500, occurredOn: '2026-11-25' }),
      makeTxItem({ id: 't2', type: 'income', amountCents: 100000, occurredOn: '2026-11-25' }),
      makeTxItem({
        id: 't3',
        type: 'transfer',
        amountCents: 50000,
        categoryId: null,
        toAccountId: 'acc_alipay',
        occurredOn: '2026-11-24',
      }),
    ];

    const summary = computeMonthlySummary(items);
    expect(summary).toEqual({
      expenseCents: 4500,
      incomeCents: 100000,
      balanceCents: 95500,
      transferCents: 50000,
      refundCents: 0,
      transactionCount: 3,
    });

    const sections = groupTransactionsByDay(items);
    expect(sections).toHaveLength(2);
    expect(sections[0]?.occurredOn).toBe('2026-11-25');
    expect(sections[0]?.expenseCents).toBe(4500);
    expect(sections[0]?.incomeCents).toBe(100000);
    expect(sections[1]?.occurredOn).toBe('2026-11-24');
    expect(sections[1]?.expenseCents).toBe(0);
  });

  it('默认将退款计入到账日收入，日小计与月汇总都保留原支出', () => {
    const items: TransactionListItem[] = [
      makeTxItem({ id: 'e1', type: 'expense', amountCents: 900, occurredOn: '2026-11-27' }),
      makeTxItem({ id: 'i1', type: 'income', amountCents: 2000, occurredOn: '2026-11-27' }),
      makeTxItem({
        id: 'r1',
        type: 'refund',
        amountCents: 100,
        refundOfId: 'e1',
        occurredOn: '2026-11-27',
      }),
      makeTxItem({
        id: 'r2',
        type: 'refund',
        amountCents: 500,
        refundOfId: 'e1',
        occurredOn: '2026-11-26',
      }),
    ];

    const summary = computeMonthlySummary(items);
    expect(summary.expenseCents).toBe(900);
    expect(summary.incomeCents).toBe(2600);
    expect(summary.refundCents).toBe(600);
    expect(summary.balanceCents).toBe(1700);

    // 单日分组小计：只算收和支，退款归入当日收入
    const sections = groupTransactionsByDay(items);
    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({
      occurredOn: '2026-11-27',
      expenseCents: 900,
      incomeCents: 2100,
      refundCents: 100,
    });
    expect(sections[1]).toMatchObject({
      occurredOn: '2026-11-26',
      expenseCents: 0,
      incomeCents: 500,
      refundCents: 500,
    });
  });

  it('冲减时原单显示实付、全退归零、超退单列，隐私模式不泄露原额或已退额', () => {
    const theme = buildTheme('light');
    const item = makeTxItem({ amountCents: 10_000, refundedCents: 3_000, offsetRefunds: true });
    const row = buildTransactionRowPresentation(item, theme, false);
    expect(row.displayAmountText).toBe('-¥70.00');
    expect(row.leftSlot).toContain('原额¥100');
    expect(row.leftSlot).toContain('已退¥30');
    expect(buildTransactionRowPresentation(item, theme, true).accessibilityLabel).not.toMatch(/100|70|30/);
    expect(buildTransactionRowPresentation(item, theme, false, item.accountId, {
      showOriginalAmount: true,
    }).displayAmountText).toBe('-¥100.00');

    const full = { ...item, refundedCents: 10_000 };
    expect(buildTransactionRowPresentation(full, theme, false).displayAmountText).toBe('¥0.00');
    expect(groupTransactionsByDay([full])[0]?.expenseCents).toBe(0);
    const extra = { ...item, refundedCents: 10_500 };
    expect(buildTransactionRowPresentation(extra, theme, false).displayAmountText).toBe('多退 ¥5.00');
    expect(groupTransactionsByDay([extra])[0]?.expenseCents).toBe(-500);

    const refund = makeTxItem({ type: 'refund', amountCents: 3_000, refundOfOccurredOn: '2026-11-02' });
    expect(buildTransactionRowPresentation(refund, theme, false).displayAmountText).toBe('+¥30.00');
    expect(buildTransactionRowPresentation({ ...refund, offsetRefunds: true }, theme, false))
      .toMatchObject({ displayAmountText: '¥30.00', leftSlot: '冲减原支出 11月02日' });
  });

  it('分类账户记忆按精确分类 -> 所属大类 -> 同收支类型 -> 默认首活跃账户四层回退', () => {
    const categories = [
      { id: 'cat_food', parentId: null },
      { id: 'cat_food_lunch', parentId: 'cat_food' },
      { id: 'cat_food_coffee', parentId: 'cat_food' },
      { id: 'cat_health', parentId: null },
      { id: 'cat_salary', parentId: null },
    ];
    const accounts = [
      { id: 'acc_cash', isArchived: false, isSelectable: true },
      { id: 'acc_wechat', isArchived: false, isSelectable: true },
      { id: 'acc_alipay', isArchived: false, isSelectable: true },
      { id: 'acc_bank', isArchived: false, isSelectable: true },
      { id: 'acc_old_card', isArchived: true, isSelectable: true },
      { id: 'acc_hidden', isArchived: false, isSelectable: false },
    ];
    const memory = {
      byCategoryId: {
        cat_food_lunch: 'acc_wechat',
        cat_salary: 'acc_old_card', // 已停用，需跳过
      },
      byRootCategoryId: {
        cat_food: 'acc_alipay',
      },
      byType: {
        expense: 'acc_bank',
      },
    };

    // 第 1 层：精确分类记忆命中
    expect(
      resolveRememberedAccountId({
        txType: 'expense',
        categoryId: 'cat_food_lunch',
        categories,
        accounts,
        memory,
      })
    ).toBe('acc_wechat');

    // 第 2 层：新二级分类自动回退到所属一级大类记忆
    expect(
      resolveRememberedAccountId({
        txType: 'expense',
        categoryId: 'cat_food_coffee',
        categories,
        accounts,
        memory,
      })
    ).toBe('acc_alipay');

    // 第 2 层：一级大类自身无直接记录时，回退至其大类聚合记忆
    expect(
      resolveRememberedAccountId({
        txType: 'expense',
        categoryId: 'cat_food',
        categories,
        accounts,
        memory,
      })
    ).toBe('acc_alipay');

    // 第 3 层：从未记账的新大类回退到同收支类型最近账户
    expect(
      resolveRememberedAccountId({
        txType: 'expense',
        categoryId: 'cat_health',
        categories,
        accounts,
        memory,
      })
    ).toBe('acc_bank');

    // 第 4 层：记忆命中已停用账户且收入无其他历史记录时，退回首个活跃账户
    expect(
      resolveRememberedAccountId({
        txType: 'income',
        categoryId: 'cat_salary',
        categories,
        accounts,
        memory,
      })
    ).toBe('acc_cash');

    // 乐观更新：保存并再记后立即刷新精确分类、所属大类与收支类型记忆
    const updated = recordCategoryAccountMemory(EMPTY_CATEGORY_ACCOUNT_MEMORY, {
      txType: 'expense',
      categoryId: 'cat_food_coffee',
      accountId: 'acc_alipay',
      categories,
    });
    expect(updated.byCategoryId.cat_food_coffee).toBe('acc_alipay');
    expect(updated.byRootCategoryId.cat_food).toBe('acc_alipay');
    expect(updated.byType.expense).toBe('acc_alipay');
  });

  it('负债还款余额增量与统计口径：资产转入双边联动、无账户直接还款仅减债，且均不计入月度与单日收支', () => {
    const assetRepayDeltas = computeBalanceDeltas({
      type: 'repayment',
      amountCents: 100_000,
      accountId: 'acc_credit',
      toAccountId: 'acc_bank',
    });
    expect(assetRepayDeltas).toEqual([
      { accountId: 'acc_credit', deltaCents: 100_000 },
      { accountId: 'acc_bank', deltaCents: -100_000 },
    ]);

    const directRepayDeltas = computeBalanceDeltas({
      type: 'repayment',
      amountCents: 50_000,
      accountId: 'acc_credit',
      toAccountId: null,
    });
    expect(directRepayDeltas).toEqual([
      { accountId: 'acc_credit', deltaCents: 50_000 },
    ]);

    const items: TransactionListItem[] = [
      makeTxItem({ id: 'e1', type: 'expense', amountCents: 20_000, occurredOn: '2026-11-27' }),
      makeTxItem({
        id: 'rep1',
        type: 'repayment',
        amountCents: 100_000,
        categoryId: null,
        accountId: 'acc_credit',
        toAccountId: 'acc_bank',
        occurredOn: '2026-11-27',
      }),
      makeTxItem({
        id: 'rep2',
        type: 'repayment',
        amountCents: 50_000,
        categoryId: null,
        accountId: 'acc_credit',
        toAccountId: null,
        occurredOn: '2026-11-27',
      }),
    ];

    const summary = computeMonthlySummary(items);
    expect(summary.expenseCents).toBe(20_000);
    expect(summary.incomeCents).toBe(0);
    expect(summary.transferCents).toBe(0);
    expect(summary.transactionCount).toBe(3);

    const sections = groupTransactionsByDay(items);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.expenseCents).toBe(20_000);
    expect(sections[0]?.incomeCents).toBe(0);
  });
});

describe('账户模板交易限制矩阵（debt/lent 仅转账；投资理财禁支出）', () => {
  it('debt / lent：禁支出 / 收入 / 退款 / 还款（两端），转账放行', () => {
    for (const templateType of ['debt', 'lent'] as const) {
      for (const txType of ['expense', 'income', 'refund', 'repayment'] as const) {
        expect(
          checkAccountTransactionRestriction({ templateType, accountName: '虚拟户', txType, role: 'account' })
        ).toContain('仅支持转账');
      }
      expect(
        checkAccountTransactionRestriction({ templateType, accountName: '虚拟户', txType: 'transfer', role: 'account' })
      ).toBeNull();
      expect(
        checkAccountTransactionRestriction({ templateType, accountName: '虚拟户', txType: 'transfer', role: 'transferTarget' })
      ).toBeNull();
      expect(
        checkAccountTransactionRestriction({ templateType, accountName: '虚拟户', txType: 'repayment', role: 'repaymentSource' })
      ).toContain('仅支持转账');
    }
  });

  it('投资理财禁支出，收入 / 转账 / 退款 / 还款来源放行；其余模板不受限', () => {
    expect(
      checkAccountTransactionRestriction({ templateType: 'investment', accountName: '基金', txType: 'expense', role: 'account' })
    ).toContain('不支持直接支出');
    for (const txType of ['income', 'transfer', 'refund', 'repayment'] as const) {
      expect(
        checkAccountTransactionRestriction({ templateType: 'investment', accountName: '基金', txType, role: 'account' })
      ).toBeNull();
    }
    for (const templateType of ['credit', 'funds', 'stored'] as const) {
      for (const txType of ['expense', 'income', 'transfer', 'refund', 'repayment'] as const) {
        expect(
          checkAccountTransactionRestriction({ templateType, accountName: '户', txType, role: 'account' })
        ).toBeNull();
      }
    }
  });

  it('账户条过滤口径与限制矩阵一致', () => {
    expect(isAccountSelectableForTxType({ templateType: 'debt' }, 'transfer')).toBe(true);
    expect(isAccountSelectableForTxType({ templateType: 'lent' }, 'transfer')).toBe(true);
    expect(isAccountSelectableForTxType({ templateType: 'debt' }, 'expense')).toBe(false);
    expect(isAccountSelectableForTxType({ templateType: 'lent' }, 'income')).toBe(false);
    expect(isAccountSelectableForTxType({ templateType: 'debt' }, 'repayment')).toBe(false);
    expect(isAccountSelectableForTxType({ templateType: 'investment' }, 'expense')).toBe(false);
    expect(isAccountSelectableForTxType({ templateType: 'investment' }, 'income')).toBe(true);
    expect(isAccountSelectableForTxType({ templateType: 'funds' }, 'expense')).toBe(true);
    expect(isAccountSelectableForTxType({ templateType: 'credit' }, 'expense')).toBe(true);
  });
});

describe('还款手续费纯规则（独立支出流水，经 feeOfId 关联）', () => {
  it('手续费校验：>= 0 整数分；> 0 必须有付款来源账户', () => {
    expect(validateRepaymentFeeCents(undefined, null)).toBe(0);
    expect(validateRepaymentFeeCents(0, null)).toBe(0);
    expect(validateRepaymentFeeCents(1200, 'acc_bank')).toBe(1200);
    expect(() => validateRepaymentFeeCents(-1, 'acc_bank')).toThrow('不小于 0');
    expect(() => validateRepaymentFeeCents(1.5, 'acc_bank')).toThrow('不小于 0');
    expect(() => validateRepaymentFeeCents(1200, null)).toThrow('无账户直接还款不支持手续费');
  });

  it('normalizeRepaymentInput 透传并校验手续费，缺省归 0', () => {
    const base = {
      liabilityAccountId: 'acc_credit',
      sourceAccountId: 'acc_bank',
      amountCents: 50000,
      occurredOn: '2026-11-27',
    };
    expect(normalizeRepaymentInput(base).feeCents).toBe(0);
    expect(normalizeRepaymentInput({ ...base, feeCents: 1200 }).feeCents).toBe(1200);
    expect(() =>
      normalizeRepaymentInput({ ...base, sourceAccountId: null, feeCents: 1200 })
    ).toThrow('无账户直接还款不支持手续费');
  });

  it('级联清除逐层展开：还款 → 手续费 → 手续费退款，删除顺序满足自引用外键', () => {
    const base = {
      amountCents: 100,
      categoryId: null,
      accountId: 'a',
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: null,
      adjustmentDeltaCents: null,
      balanceBeforeCents: null,
      balanceAfterCents: null,
      occurredOn: '2026-11-20',
      note: '',
      createdAt: '',
      updatedAt: '',
    };
    const all: Transaction[] = [
      { ...base, id: 'refund', type: 'refund', refundOfId: 'fee' },
      { ...base, id: 'other', type: 'expense' },
      { ...base, id: 'fee', type: 'expense', feeOfId: 'rep' },
      { ...base, id: 'rep', type: 'repayment' },
    ];
    const removed = collectCascadeRemovals(all, (item) => item.id === 'rep');
    expect(sortForDeletion(removed).map((item) => item.id)).toEqual(['refund', 'fee', 'rep']);
  });

  it('adjustment 调账：余额增量遵循有符号差额、不计入月度/单日消费收支，子类型标签准确', () => {
    expect(formatAdjustmentKindLabel('settle')).toBe('平账');
    expect(formatAdjustmentKindLabel('interest')).toBe('利息入账');
    expect(formatAdjustmentKindLabel('opening')).toBe('期初余额');
    expect(formatAdjustmentKindLabel(null)).toBe('调账');

    expect(
      computeBalanceDeltas({
        type: 'adjustment',
        amountCents: 5000,
        accountId: 'acc_bank',
        toAccountId: null,
        adjustmentDeltaCents: -5000,
      })
    ).toEqual([{ accountId: 'acc_bank', deltaCents: -5000 }]);

    expect(() =>
      computeBalanceDeltas({
        type: 'adjustment',
        amountCents: 5000,
        accountId: 'acc_bank',
        toAccountId: null,
        adjustmentDeltaCents: 0,
      })
    ).toThrow('有效的变动差额');

    const adjItem = makeTxItem({
      id: 'tx_adj',
      type: 'adjustment',
      amountCents: 50000,
      categoryId: null,
      adjustmentKind: 'settle',
      adjustmentDeltaCents: 50000,
      balanceBeforeCents: 100000,
      balanceAfterCents: 150000,
    });
    const summary = computeMonthlySummary([adjItem]);
    expect(summary).toEqual({
      expenseCents: 0,
      incomeCents: 0,
      balanceCents: 0,
      transferCents: 0,
      refundCents: 0,
      transactionCount: 1,
    });
    const sections = groupTransactionsByDay([adjItem]);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.expenseCents).toBe(0);
    expect(sections[0]?.incomeCents).toBe(0);
    expect(sections[0]?.items).toHaveLength(1);
  });

  it('左下时间槽：同日显示 HH:mm，跨日补记与非法时间回退为「补记」', () => {
    const sameDay = new Date(2026, 11, 5, 13, 41, 7).toISOString();
    expect(formatLocalTimeOrBackdate('2026-12-05', sameDay)).toBe('13:41');

    const nextDay = new Date(2026, 11, 6, 0, 5, 0).toISOString();
    expect(formatLocalTimeOrBackdate('2026-12-05', nextDay)).toBe('补记');

    expect(formatLocalTimeOrBackdate('2026-12-05', 'not-a-date')).toBe('补记');
    expect(formatLocalTimeOrBackdate('2026-12-05', '')).toBe('补记');
  });

  it('左下时间槽：UTC 跨零点按本地日期判断，不按 UTC 日期', () => {
    const instant = new Date('2026-12-05T23:30:00.000Z');
    const localDate = `${instant.getFullYear()}-${String(instant.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(instant.getDate()).padStart(2, '0')}`;
    const localTime = `${String(instant.getHours()).padStart(2, '0')}:${String(
      instant.getMinutes()
    ).padStart(2, '0')}`;
    expect(formatLocalTimeOrBackdate(localDate, instant.toISOString())).toBe(localTime);
    expect(formatLocalTimeOrBackdate('2026-12-05', instant.toISOString())).toBe(
      localDate === '2026-12-05' ? localTime : '补记'
    );
  });

  it('退款紧凑金额：整数元省略 .00，非整数保留两位小数', () => {
    expect(formatCompactYuan(3000)).toBe('¥30');
    expect(formatCompactYuan(3050)).toBe('¥30.50');
    expect(formatCompactYuan(123456)).toBe('¥1,234.56');
    expect(formatCompactYuan(5)).toBe('¥0.05');
  });
});
