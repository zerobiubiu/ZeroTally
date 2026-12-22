import { describe, expect, it } from 'vitest';
import type { Account } from '../accounts/types';
import {
  ALL_ACCOUNTS_INSUFFICIENT_MESSAGE,
  MANUAL_ACCOUNT_REQUIRED_MESSAGE,
  NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE,
  formatDeductOrderSummary,
  getAccountAvailableDebitCents,
  getEffectiveDeductAccountIds,
  isAccountSufficientForDebit,
  normalizeDeductAccountIds,
  resolveOrderedDebitAccount,
} from './deduct-order-rules';

function makeAccount(overrides: Partial<Account> & Pick<Account, 'id' | 'name'>): Account {
  return {
    kind: 'asset',
    templateType: 'funds',
    category: 'bank',
    currency: 'CNY',
    balanceCents: 0,
    includeInNetWorth: true,
    includeInTotalAssets: true,
    isSelectable: true,
    icon: 'card-outline',
    color: '#0D9488',
    note: '',
    cardNumber: '',
    bankName: '',
    bankBranch: '',
    openedOn: '',
    statementDay: null,
    statementDayRule: 'next',
    repaymentDay: null,
    creditLimitCents: null,
    counterparty: null,
    interestRateBp: null,
    interestStartDate: null,
    depositTermMonths: null,
    depositStartDate: null,
    reminderDaysBefore: null,
    isArchived: false,
    sortOrder: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('recurring/deduct-order-rules 顺序扣款纯规则', () => {
  it('规范化去重与单账户兼容', () => {
    expect(normalizeDeductAccountIds(['a', ' ', 'b', 'a'], 'fallback')).toEqual(['a', 'b']);
    expect(normalizeDeductAccountIds([], 'fallback')).toEqual(['fallback']);
    expect(getEffectiveDeductAccountIds({ accountId: 'a', deductMode: 'single', deductAccountIds: ['b'] })).toEqual(['a']);
    expect(getEffectiveDeductAccountIds({ accountId: 'a', deductMode: 'ordered', deductAccountIds: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(getEffectiveDeductAccountIds({ accountId: 'a', deductMode: 'manual', deductAccountIds: ['b'] })).toEqual([]);
  });

  it('信用账户可用额度与兜底判定', () => {
    const limitedCredit = makeAccount({
      id: 'c1',
      name: '信用卡1',
      kind: 'liability',
      templateType: 'credit',
      category: 'credit',
      balanceCents: -30_000,
      creditLimitCents: 100_000,
    });
    expect(getAccountAvailableDebitCents(limitedCredit)).toBe(70_000);
    expect(isAccountSufficientForDebit(limitedCredit, 70_000)).toBe(true);
    expect(isAccountSufficientForDebit(limitedCredit, 70_001)).toBe(false);

    const overpaidCredit = makeAccount({
      id: 'c2',
      name: '溢缴卡',
      kind: 'liability',
      templateType: 'credit',
      category: 'credit',
      balanceCents: 20_000,
      creditLimitCents: 100_000,
    });
    expect(getAccountAvailableDebitCents(overpaidCredit)).toBe(120_000);

    const unlimitedCredit = makeAccount({
      id: 'c3',
      name: '不限额卡',
      kind: 'liability',
      templateType: 'credit',
      category: 'credit',
      balanceCents: -500_000,
      creditLimitCents: null,
    });
    expect(getAccountAvailableDebitCents(unlimitedCredit)).toBeNull();
    expect(isAccountSufficientForDebit(unlimitedCredit, 999_999)).toBe(true);
  });

  it('单账户模式直接放行主账户，顺序模式整笔切换、跳过无效账户与全部不足阻断', () => {
    const a = makeAccount({ id: 'a', name: '招行卡', balanceCents: 10_000 });
    const b = makeAccount({ id: 'b', name: '微信钱包', balanceCents: 50_000 });
    const archived = makeAccount({ id: 'arch', name: '旧卡', balanceCents: 999_999, isArchived: true });
    const usd = makeAccount({ id: 'usd', name: '美元卡', currency: 'USD', balanceCents: 999_999 });
    const credit = makeAccount({
      id: 'cc',
      name: '浦发信用卡',
      kind: 'liability',
      templateType: 'credit',
      category: 'credit',
      balanceCents: -80_000,
      creditLimitCents: 100_000,
    });
    const map = new Map([a, b, archived, usd, credit].map((item) => [item.id, item]));

    // 单账户模式不拦余额
    const single = resolveOrderedDebitAccount({
      plan: { accountId: 'a', deductMode: 'single' },
      amountCents: 50_000,
      accountsById: map,
    });
    expect(single.account.id).toBe('a');
    expect(single.switched).toBe(false);

    // ordered：招行不够、跳过归档卡和美元卡，整笔切至微信
    const switched = resolveOrderedDebitAccount({
      plan: { accountId: 'a', deductMode: 'ordered', deductAccountIds: ['a', 'arch', 'usd', 'b'] },
      amountCents: 30_000,
      accountsById: map,
    });
    expect(switched.account.id).toBe('b');
    expect(switched.switched).toBe(true);
    expect(switched.switchedFromName).toBe('招行卡');

    // ordered：全部余额/可用额度不足时抛出明确错误
    expect(() =>
      resolveOrderedDebitAccount({
        plan: { accountId: 'a', deductMode: 'ordered', deductAccountIds: ['a', 'cc'] },
        amountCents: 30_000,
        accountsById: map,
      })
    ).toThrow(ALL_ACCOUNTS_INSUFFICIENT_MESSAGE);

    // ordered：全部失效时报错
    expect(() =>
      resolveOrderedDebitAccount({
        plan: { accountId: 'arch', deductMode: 'ordered', deductAccountIds: ['arch'] },
        amountCents: 1_000,
        accountsById: map,
      })
    ).toThrow(NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE);

    // 摘要文案
    expect(
      formatDeductOrderSummary(
        { accountId: 'a', deductMode: 'ordered', deductAccountIds: ['a', 'b'] },
        map
      )
    ).toBe('顺位：招行卡 → 微信钱包');
    expect(
      formatDeductOrderSummary(
        { accountId: 'a', deductMode: 'ordered', deductAccountIds: ['a', 'b', 'cc'] },
        map
      )
    ).toBe('顺位：招行卡 → 微信钱包 等 3 户');
    expect(formatDeductOrderSummary({ accountId: '', deductMode: 'manual' }, map)).toBe(
      '扣款：每次手动选'
    );
  });

  it('每次手动选户模式：未选账户阻断、传入有效账户放行、失效/受限账户拦截', () => {
    const wallet = makeAccount({ id: 'w', name: '零钱', balanceCents: 1_000 });
    const archived = makeAccount({ id: 'arch', name: '已归档卡', isArchived: true });
    const invest = makeAccount({
      id: 'inv',
      name: '理财账户',
      templateType: 'investment',
      category: 'investment',
    });
    const map = new Map([wallet, archived, invest].map((item) => [item.id, item]));

    expect(() =>
      resolveOrderedDebitAccount({
        plan: { accountId: '', deductMode: 'manual' },
        amountCents: 5_000,
        accountsById: map,
      })
    ).toThrow(MANUAL_ACCOUNT_REQUIRED_MESSAGE);

    const chosen = resolveOrderedDebitAccount({
      plan: { accountId: '', deductMode: 'manual' },
      amountCents: 5_000,
      accountsById: map,
      overrideAccountId: 'w',
    });
    expect(chosen.account.id).toBe('w');
    expect(chosen.switched).toBe(false);

    expect(() =>
      resolveOrderedDebitAccount({
        plan: { accountId: '', deductMode: 'manual' },
        amountCents: 5_000,
        accountsById: map,
        overrideAccountId: 'arch',
      })
    ).toThrow(NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE);

    expect(() =>
      resolveOrderedDebitAccount({
        plan: { accountId: '', deductMode: 'manual' },
        amountCents: 5_000,
        accountsById: map,
        overrideAccountId: 'inv',
      })
    ).toThrow('不支持直接支出');
  });
});
