import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { upsertRecurringPlan } from '../recurring/service';
import { createTransaction } from '../transactions/service';
import {
  adjustAccountBalance,
  archiveAccount,
  createAccount,
  getAccountCurrencyLockInfo,
  getAssetOverview,
  listAccounts,
  reorderAccounts,
  restoreAccount,
  updateAccount,
  updateAccountStatementDayRule,
} from './service';

describe('accounts 服务层（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('被周期计划引用的空账户也不允许修改结算货币', async () => {
    const account = await createAccount(db, {
      name: '周期扣款卡',
      category: 'bank',
      initialBalanceCents: 0,
      icon: 'card-outline',
      color: '#0284C7',
    });
    expect(await getAccountCurrencyLockInfo(db, account.id)).toEqual({
      locked: false,
      reason: '',
    });
    await upsertRecurringPlan(db, {
      name: '视频会员',
      kind: 'fixed_expense',
      frequency: 'monthly',
      dayOfCycle: 10,
      amountCents: 2500,
      accountId: account.id,
      categoryId: 'cat_exp_housing',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
    });
    expect(await getAccountCurrencyLockInfo(db, account.id)).toEqual({
      locked: true,
      reason: '已被周期计划引用，不可更改',
    });
    await expect(
      updateAccount(db, account.id, {
        name: account.name,
        currency: 'USD',
        includeInNetWorth: true,
        includeInTotalAssets: true,
        isSelectable: true,
        icon: account.icon,
        color: account.color,
        note: '',
        cardNumber: '',
        bankName: '',
        bankBranch: '',
        openedOn: '',
      })
    ).rejects.toThrow('周期计划');
  });

  it('类型唯一决定性质，支持银行卡信息、三独立开关与资产总览计算', async () => {
    const saving = await createAccount(db, {
      name: '招商工资卡',
      category: 'bank',
      initialBalanceCents: 500000,
      icon: 'card-outline',
      color: '#0284C7',
      note: '尾号 8810',
      cardNumber: '6225880123456789',
      bankName: '招商银行',
      bankBranch: '深圳分行科技园支行',
      openedOn: '2020-05-01',
    });
    expect(saving.kind).toBe('asset');
    expect(saving.cardNumber).toBe('6225880123456789');
    expect(saving.includeInTotalAssets).toBe(true);
    expect(saving.isSelectable).toBe(true);

    // 信用卡类型自动判为负债，无需手动指定性质
    const credit = await createAccount(db, {
      name: '招行信用卡',
      category: 'credit',
      initialBalanceCents: -120000,
      icon: 'card-outline',
      color: '#E11D48',
    });
    expect(credit.kind).toBe('liability');

    const updated = await updateAccount(db, saving.id, {
      name: '招商储蓄卡',
      includeInNetWorth: true,
      includeInTotalAssets: false,
      isSelectable: false,
      icon: 'card-outline',
      color: '#0F766E',
      note: '工资主卡',
      cardNumber: '6225880123456789',
      bankName: '招商银行',
      bankBranch: '',
      openedOn: '',
    });
    expect(updated.name).toBe('招商储蓄卡');
    expect(updated.includeInTotalAssets).toBe(false);
    // 三开关层级：关总资产 ⇒ 净资产联动关闭
    expect(updated.includeInNetWorth).toBe(false);
    expect(updated.isSelectable).toBe(false);
    expect(updated.bankBranch).toBe('');
    // 分类锁定：编辑沿用原模板与子类型
    expect(updated.templateType).toBe('funds');
    expect(updated.category).toBe('bank');

    const adjusted = await adjustAccountBalance(db, credit.id, -80000);
    expect(adjusted.deltaCents).toBe(40000);
    expect(adjusted.account.balanceCents).toBe(-80000);

    // 储蓄卡双关后完全不计入；信用卡欠款计入总负债；净资产仅含信用卡 -800 元
    const overview = await getAssetOverview(db);
    expect(overview.summary.totalAssetsCents).toBe(0);
    expect(overview.summary.totalLiabilitiesCents).toBe(80000);
    expect(overview.summary.netWorthCents).toBe(-80000);
  });

  it('账户信息全模板可填（数字账户不再清空），非法开户日期被拒绝', async () => {
    const wechat = await createAccount(db, {
      name: '微信零钱',
      category: 'digital',
      initialBalanceCents: 0,
      icon: 'wallet-outline',
      color: '#059669',
      cardNumber: '1234',
      bankName: '微信支付',
    });
    expect(wechat.cardNumber).toBe('1234');
    expect(wechat.bankName).toBe('微信支付');
    expect(wechat.templateType).toBe('funds');

    await expect(
      createAccount(db, {
        name: '坏日期卡',
        category: 'bank',
        initialBalanceCents: 0,
        icon: 'card-outline',
        color: '#0284C7',
        openedOn: '2020-13-99',
      })
    ).rejects.toThrow('开户日期格式无效');
  });

  it('归档后不参与统计与可选列表，恢复后回归；保护最后一个可用账户', async () => {
    const wechat = await createAccount(db, {
      name: '微信零钱',
      category: 'digital',
      initialBalanceCents: 10000,
      icon: 'wallet-outline',
      color: '#059669',
    });

    await createTransaction(db, {
      type: 'expense',
      amountCents: 3500,
      categoryId: 'cat_exp_food',
      accountId: wechat.id,
      toAccountId: null,
      occurredOn: '2026-11-25',
      note: '午饭',
    });

    const archived = await archiveAccount(db, wechat.id);
    expect(archived.isArchived).toBe(true);

    const overviewArchived = await getAssetOverview(db);
    expect(overviewArchived.archivedAccounts.some((a) => a.id === wechat.id)).toBe(true);
    // 归档账户余额（6500 分）不再计入任何统计
    expect(overviewArchived.summary.totalAssetsCents).toBe(0);
    expect(overviewArchived.summary.netWorthCents).toBe(0);

    const restored = await restoreAccount(db, wechat.id);
    expect(restored.isArchived).toBe(false);
    const overviewRestored = await getAssetOverview(db);
    expect(overviewRestored.summary.netWorthCents).toBe(6500);

    // 仅剩默认唯一「钱包」时禁止归档
    await archiveAccount(db, wechat.id);
    await expect(archiveAccount(db, DEFAULT_WALLET_ACCOUNT_ID)).rejects.toThrow(
      '至少需要保留一个可用账户'
    );
  });

  it('关闭最后一个可选账户或归档最后一个可选账户被拒绝', async () => {
    // 默认钱包是唯一可选账户：关闭其可选开关被拒绝
    await expect(
      updateAccount(db, DEFAULT_WALLET_ACCOUNT_ID, {
        name: '钱包',
        includeInNetWorth: true,
        includeInTotalAssets: true,
        isSelectable: false,
        icon: 'wallet-outline',
        color: '#017853',
        note: '',
        cardNumber: '',
        bankName: '',
        bankBranch: '',
        openedOn: '',
      })
    ).rejects.toThrow('至少需要保留一个可选账户');

    // 新增一个不可选账户后，归档唯一可选的钱包同样被拒绝
    await createAccount(db, {
      name: '收藏卡',
      category: 'bank',
      initialBalanceCents: 0,
      isSelectable: false,
      icon: 'card-outline',
      color: '#0284C7',
    });
    await expect(archiveAccount(db, DEFAULT_WALLET_ACCOUNT_ID)).rejects.toThrow(
      '至少需要保留一个可选账户'
    );
  });

  it('六模板创建与分类锁定：debt/lent/stored 落库正确，编辑忽略分类变更', async () => {
    const debt = await createAccount(db, {
      name: '张三借款',
      category: 'loan',
      initialBalanceCents: -200000,
      icon: 'receipt-outline',
      color: '#C25A00',
      counterparty: '张三',
      interestRateBp: 360,
      interestStartDate: '2026-01-01',
      repaymentDay: 15,
      reminderDaysBefore: 3,
    });
    expect(debt.templateType).toBe('debt');
    expect(debt.kind).toBe('liability');
    expect(debt.counterparty).toBe('张三');
    expect(debt.interestRateBp).toBe(360);

    const lent = await createAccount(db, {
      name: '借给李四',
      category: 'lent',
      initialBalanceCents: 100000,
      icon: 'hand-left-outline',
      color: '#0284C7',
      counterparty: '李四',
    });
    expect(lent.templateType).toBe('lent');
    expect(lent.kind).toBe('asset');

    const stored = await createAccount(db, {
      name: '星巴克储值卡',
      category: 'stored',
      initialBalanceCents: 30000,
      icon: 'gift-outline',
      color: '#7C3AED',
    });
    expect(stored.templateType).toBe('stored');
    expect(stored.kind).toBe('asset');

    const credit = await createAccount(db, {
      name: '招行信用卡',
      category: 'credit',
      initialBalanceCents: -50000,
      icon: 'card-outline',
      color: '#E11D48',
      statementDay: 20,
      repaymentDay: 10,
      creditLimitCents: 5_000_000,
    });
    expect(credit.templateType).toBe('credit');
    expect(credit.statementDay).toBe(20);
    expect(credit.statementDayRule).toBe('next');
    expect(credit.creditLimitCents).toBe(5_000_000);

    // 单独切换信用账户出账日消费归属规则，非信用账户被拒绝
    const switchedCredit = await updateAccountStatementDayRule(db, credit.id, 'current');
    expect(switchedCredit.statementDayRule).toBe('current');
    await expect(updateAccountStatementDayRule(db, stored.id, 'current')).rejects.toThrow(
      '仅信用账户支持设置出账日消费归属规则'
    );

    // 编辑：模板专属字段可改，未显式传入 statementDayRule 时沿用原规则；分类锁定沿用原值
    const updatedCredit = await updateAccount(db, credit.id, {
      name: '招行信用卡',
      includeInNetWorth: true,
      includeInTotalAssets: true,
      isSelectable: true,
      icon: 'card-outline',
      color: '#E11D48',
      note: '',
      cardNumber: '',
      bankName: '',
      bankBranch: '',
      openedOn: '',
      statementDay: 25,
      repaymentDay: 15,
    });
    expect(updatedCredit.templateType).toBe('credit');
    expect(updatedCredit.category).toBe('credit');
    expect(updatedCredit.statementDay).toBe(25);
    expect(updatedCredit.statementDayRule).toBe('current');
    expect(updatedCredit.creditLimitCents).toBeNull();

    // 模板与子类型错配被拒绝
    await expect(
      createAccount(db, {
        name: '错配',
        templateType: 'funds',
        category: 'credit',
        initialBalanceCents: 0,
        icon: 'card-outline',
        color: '#E11D48',
      })
    ).rejects.toThrow('不属于');
  });

  it('reorderAccounts 单事务批量重排 sort_order，非法列表被拒绝', async () => {
    const a = await createAccount(db, {
      name: '账户A',
      category: 'cash',
      initialBalanceCents: 0,
      icon: 'cash-outline',
      color: '#059669',
    });
    const b = await createAccount(db, {
      name: '账户B',
      category: 'cash',
      initialBalanceCents: 0,
      icon: 'cash-outline',
      color: '#059669',
    });
    await reorderAccounts(db, [b.id, a.id, DEFAULT_WALLET_ACCOUNT_ID]);
    const ordered = await listAccounts(db);
    expect(ordered.map((acc) => acc.id)).toEqual([b.id, a.id, DEFAULT_WALLET_ACCOUNT_ID]);
    expect(ordered.map((acc) => acc.sortOrder)).toEqual([10, 20, 30]);

    await expect(reorderAccounts(db, [a.id, a.id])).rejects.toThrow('重复');
    await expect(reorderAccounts(db, ['acc_not_exist'])).rejects.toThrow('不存在');
  });
});