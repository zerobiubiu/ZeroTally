import { describe, expect, it } from 'vitest';
import {
  computeNetWorthSummary,
  describeAccountBalance,
  enforceSwitchHierarchy,
  formatAccountCardCopyText,
  groupForTemplate,
  kindForCategory,
  kindForTemplate,
  normalizeAccountExtraInfo,
  normalizeCreateAccountInput,
  normalizeUpdateAccountInput,
  templateForCategory,
  validateTemplateCategoryMatch,
} from './rules';
import type { Account } from './types';

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: 'acc_test',
    name: '测试账户',
    kind: 'asset',
    category: 'bank',
    templateType: 'funds',
    balanceCents: 0,
    includeInNetWorth: true,
    includeInTotalAssets: true,
    isSelectable: true,
    icon: 'card-outline',
    color: '#0F766E',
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
    sortOrder: 10,
    createdAt: '2026-11-25T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
    ...overrides,
  };
}

describe('accounts 净资产汇总与余额展示规则', () => {
  it('三开关层级（净资产 ⊆ 总资产）：总资产 / 净资产 / 总负债按各自开关统计，归档一律排除', () => {
    const accounts: Account[] = [
      makeAccount({ id: 'a1', kind: 'asset', balanceCents: 100000 }), // +1000 元
      makeAccount({ id: 'a2', kind: 'asset', balanceCents: 25000 }), // +250 元
      makeAccount({ id: 'l1', kind: 'liability', balanceCents: -30000 }), // 欠 300 元
      makeAccount({ id: 'l2', kind: 'liability', balanceCents: 5000 }), // 溢缴款 +50 元
      makeAccount({
        id: 'a3',
        kind: 'asset',
        balanceCents: 500000,
        includeInNetWorth: false,
        includeInTotalAssets: false,
      }), // 双关：完全不计入
      makeAccount({ id: 'a4', kind: 'asset', balanceCents: 80000, isArchived: true }), // 已归档
      makeAccount({
        id: 'a5',
        kind: 'asset',
        balanceCents: 40000,
        includeInTotalAssets: false,
        includeInNetWorth: false,
      }), // 关总资产 ⇒ 净资产联动关闭：完全不计入
    ];

    const summary = computeNetWorthSummary(accounts);
    expect(summary.totalAssetsCents).toBe(130000);
    expect(summary.totalLiabilitiesCents).toBe(30000);
    expect(summary.netWorthCents).toBe(100000);
    expect(summary.includedCount).toBe(4);
    expect(summary.excludedCount).toBe(2);
  });

  it('资产账户透支时自动归入总负债', () => {
    const summary = computeNetWorthSummary([
      makeAccount({ id: 'a1', kind: 'asset', balanceCents: -15000 }),
    ]);
    expect(summary.totalAssetsCents).toBe(0);
    expect(summary.totalLiabilitiesCents).toBe(15000);
    expect(summary.netWorthCents).toBe(-15000);
  });

  it('将负债欠款、溢缴款与正常余额转为清晰中文文案', () => {
    expect(describeAccountBalance({ kind: 'liability', balanceCents: -50000 })).toEqual({
      caption: '待还欠款',
      amountText: '¥500.00',
      isDebt: true,
    });
    expect(describeAccountBalance({ kind: 'liability', balanceCents: 1200 })).toEqual({
      caption: '溢缴款',
      amountText: '¥12.00',
      isDebt: false,
    });
    expect(describeAccountBalance({ kind: 'asset', balanceCents: 88800 })).toEqual({
      caption: '当前余额',
      amountText: '¥888.00',
      isDebt: false,
    });
  });
  it('账户信息一键复制文本按字段汇总并自动省略空项（含账期与对方）', () => {
    expect(
      formatAccountCardCopyText({
        name: '招商工资卡',
        templateType: 'funds',
        cardNumber: '6225 8801 2345 6789',
        bankName: '招商银行',
        bankBranch: '深圳科技园支行',
        openedOn: '2021-06-01',
        counterparty: null,
        statementDay: null,
        repaymentDay: null,
        creditLimitCents: null,
      })
    ).toBe(
      '名称：招商工资卡\n银行：招商银行\n开户行：深圳科技园支行\n卡号：6225 8801 2345 6789\n开户日期：2021-06-01'
    );

    expect(
      formatAccountCardCopyText({
        name: '招行信用卡',
        templateType: 'credit',
        cardNumber: '',
        bankName: '',
        bankBranch: '',
        openedOn: '',
        counterparty: null,
        statementDay: 20,
        repaymentDay: 10,
        creditLimitCents: 5_000_000,
      })
    ).toBe('名称：招行信用卡\n出账日：每月 20 日（当天消费计入下一期）\n还款日：每月 10 日\n额度：¥50,000.00');

    expect(
      formatAccountCardCopyText({
        name: '交行信用卡',
        templateType: 'credit',
        cardNumber: '',
        bankName: '',
        bankBranch: '',
        openedOn: '',
        counterparty: null,
        statementDay: 15,
        statementDayRule: 'current',
        repaymentDay: 5,
        creditLimitCents: null,
      })
    ).toBe('名称：交行信用卡\n出账日：每月 15 日（当天消费计入本期）\n还款日：每月 5 日');
  });
});

describe('账户模板类型与分类锁定规则', () => {
  it('子类型唯一推导模板与性质，六模板分组归属正确', () => {
    expect(templateForCategory('credit')).toBe('credit');
    expect(templateForCategory('loan')).toBe('debt');
    expect(templateForCategory('investment')).toBe('investment');
    expect(templateForCategory('stored')).toBe('stored');
    expect(templateForCategory('lent')).toBe('lent');
    expect(templateForCategory('cash')).toBe('funds');
    expect(templateForCategory('bank')).toBe('funds');
    expect(templateForCategory('digital')).toBe('funds');
    expect(templateForCategory('other')).toBe('funds');

    expect(kindForTemplate('credit')).toBe('liability');
    expect(kindForTemplate('debt')).toBe('liability');
    expect(kindForTemplate('funds')).toBe('asset');
    expect(kindForTemplate('investment')).toBe('asset');
    expect(kindForTemplate('stored')).toBe('asset');
    expect(kindForTemplate('lent')).toBe('asset');
    expect(kindForCategory('loan')).toBe('liability');
    expect(kindForCategory('lent')).toBe('asset');

    expect(groupForTemplate('credit')).toBe('credit');
    expect(groupForTemplate('debt')).toBe('credit');
    expect(groupForTemplate('funds')).toBe('funds');
    expect(groupForTemplate('investment')).toBe('investment');
    expect(groupForTemplate('lent')).toBe('investment');
    expect(groupForTemplate('stored')).toBe('stored');
  });

  it('模板与子类型不匹配被拒绝；新建缺省模板按子类型推导', () => {
    expect(() => validateTemplateCategoryMatch('credit', 'loan')).toThrow('不属于');
    expect(() => validateTemplateCategoryMatch('funds', 'credit')).toThrow('不属于');
    expect(() => validateTemplateCategoryMatch('debt', 'loan')).not.toThrow();

    const normalized = normalizeCreateAccountInput({
      name: '张三借款',
      category: 'loan',
      initialBalanceCents: -100000,
      icon: 'receipt-outline',
      color: '#C25A00',
    });
    expect(normalized.templateType).toBe('debt');

    expect(() =>
      normalizeCreateAccountInput({
        name: '错配账户',
        templateType: 'stored',
        category: 'bank',
        initialBalanceCents: 0,
        icon: 'card-outline',
        color: '#0284C7',
      })
    ).toThrow('不属于');
  });

  it('三开关层级规整：关总资产强制关净资产；编辑沿用原模板与子类型', () => {
    expect(enforceSwitchHierarchy({ includeInTotalAssets: false, includeInNetWorth: true })).toEqual({
      includeInTotalAssets: false,
      includeInNetWorth: false,
    });
    expect(enforceSwitchHierarchy({ includeInTotalAssets: true, includeInNetWorth: false })).toEqual({
      includeInTotalAssets: true,
      includeInNetWorth: false,
    });

    const created = normalizeCreateAccountInput({
      name: '层级账户',
      category: 'bank',
      initialBalanceCents: 0,
      includeInTotalAssets: false,
      includeInNetWorth: true,
      icon: 'card-outline',
      color: '#0284C7',
    });
    expect(created.includeInNetWorth).toBe(false);

    const updated = normalizeUpdateAccountInput(
      { templateType: 'credit', category: 'credit' },
      {
        name: '信用卡',
        includeInTotalAssets: false,
        includeInNetWorth: true,
        isSelectable: true,
        icon: 'card-outline',
        color: '#E11D48',
        note: '',
        cardNumber: '',
        bankName: '',
        bankBranch: '',
        openedOn: '',
        statementDay: 20,
      }
    );
    expect(updated.includeInNetWorth).toBe(false);
    expect(updated.statementDay).toBe(20);
  });

  it('模板专属字段按模板裁剪：非开放模板一律归 null，越界值被拒绝', () => {
    const funds = normalizeAccountExtraInfo('funds', {
      statementDay: 20,
      repaymentDay: 10,
      creditLimitCents: 100000,
      interestRateBp: 350,
      interestStartDate: '2026-01-01',
      depositTermMonths: 12,
      depositStartDate: '2026-01-01',
      reminderDaysBefore: 3,
      counterparty: ' 张三 ',
    });
    expect(funds).toEqual({
      statementDay: null,
      statementDayRule: 'next',
      repaymentDay: null,
      creditLimitCents: null,
      counterparty: '张三',
      interestRateBp: null,
      interestStartDate: null,
      depositTermMonths: null,
      depositStartDate: null,
      reminderDaysBefore: null,
    });

    const credit = normalizeAccountExtraInfo('credit', {
      statementDay: 31,
      statementDayRule: 'current',
      repaymentDay: 10,
      creditLimitCents: 5_000_000,
      reminderDaysBefore: 7,
    });
    expect(credit.statementDay).toBe(31);
    expect(credit.statementDayRule).toBe('current');
    expect(credit.repaymentDay).toBe(10);
    expect(credit.creditLimitCents).toBe(5_000_000);
    expect(credit.reminderDaysBefore).toBe(7);
    expect(credit.interestRateBp).toBeNull();

    const lent = normalizeAccountExtraInfo('lent', {
      repaymentDay: 15,
      interestRateBp: 360,
      interestStartDate: '2026-01-01',
      reminderDaysBefore: 1,
    });
    expect(lent.repaymentDay).toBe(15);
    expect(lent.interestRateBp).toBe(360);
    expect(lent.interestStartDate).toBe('2026-01-01');
    expect(lent.statementDay).toBeNull();

    const investment = normalizeAccountExtraInfo('investment', {
      interestRateBp: 250,
      depositTermMonths: 6,
      depositStartDate: '2026-01-31',
      interestStartDate: '2026-01-01',
    });
    expect(investment.depositTermMonths).toBe(6);
    expect(investment.depositStartDate).toBe('2026-01-31');
    expect(investment.interestStartDate).toBeNull();

    expect(() => normalizeAccountExtraInfo('credit', { statementDay: 32 })).toThrow('1-31');
    expect(() => normalizeAccountExtraInfo('credit', { statementDay: 0 })).toThrow('1-31');
    expect(() => normalizeAccountExtraInfo('debt', { interestRateBp: 10001 })).toThrow('基点');
    expect(() => normalizeAccountExtraInfo('debt', { interestStartDate: '2026-02-30' })).toThrow('起息日');
    expect(() => normalizeAccountExtraInfo('credit', { reminderDaysBefore: 8 })).toThrow('0-7');
    expect(() => normalizeAccountExtraInfo('investment', { depositTermMonths: 0 })).toThrow('存期');
  });
});
