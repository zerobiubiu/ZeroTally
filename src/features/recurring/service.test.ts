import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { createAccount, getAccountById } from '../accounts/service';
import { findTransactionById } from '../transactions/repository';
import {
  executeMortgagePrepayment,
  getRecurringPostingWarnings,
  listRecurringPlans,
  postFixedExpensePlan,
  postMortgageInstallment,
  postSalaryPlan,
  processAutoDueRecurringPlans,
  undoLastRecurringPosting,
  upsertRecurringPlan,
} from './service';

describe('recurring 周期账单、弹性月薪与房贷服务（真实 SQLite）', () => {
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

  it('固定支出自动入账具备周期幂等性，弹性月薪支持扣款延时入账', async () => {
    await upsertRecurringPlan(db, {
      name: '家庭宽带',
      kind: 'fixed_expense',
      frequency: 'monthly',
      dayOfCycle: 10,
      amountCents: 12_900,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      categoryId: 'cat_exp_housing',
      autoPost: true,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '千兆宽带',
    });

    const run1 = await processAutoDueRecurringPlans(db, '2026-11-12');
    expect(run1.postedCount).toBe(1);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))!.balanceCents).toBe(-12_900);

    // 同月再次运行严格幂等，不重复扣款
    const run2 = await processAutoDueRecurringPlans(db, '2026-11-20');
    expect(run2.postedCount).toBe(0);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))!.balanceCents).toBe(-12_900);

    // 弹性月薪：延时发放 + 扣款 200 元 + 补贴 500 元
    const salary = await upsertRecurringPlan(db, {
      name: '月薪',
      kind: 'salary',
      frequency: 'monthly',
      dayOfCycle: 10,
      amountCents: 1_000_000,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      categoryId: 'cat_inc_salary',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
    });

    const posted = await postSalaryPlan(db, salary.id, {
      occurredOn: '2026-11-15',
      deductionCents: 20_000,
      bonusCents: 50_000,
    });
    expect(posted.transaction.amountCents).toBe(1_030_000);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))!.balanceCents).toBe(
      1_030_000 - 12_900
    );
  });

  it('房贷按期扣款与提前还款同步更新剩余本金、剩余期数与账户余额', async () => {
    const mortgagePlan = await upsertRecurringPlan(db, {
      name: '首套房贷',
      kind: 'mortgage',
      frequency: 'monthly',
      dayOfCycle: 20,
      amountCents: 0,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      categoryId: 'cat_exp_housing',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
      mortgage: {
        method: 'equal_installment',
        originalPrincipalCents: 100_000_000,
        remainingPrincipalCents: 80_000_000,
        annualRateBps: 360,
        totalMonths: 360,
        remainingMonths: 240,
        lastPaymentDate: '2026-10-20',
      },
    });

    // 1. 记 1 期月供
    const p1 = await postMortgageInstallment(db, mortgagePlan.id, '2026-11-20');
    expect(p1.plan.mortgage!.remainingMonths).toBe(239);
    expect(p1.plan.mortgage!.remainingPrincipalCents).toBeLessThan(80_000_000);

    // 2. 执行提前还款 20 万（缩短期限，占用 10 天利息）
    const prepay = await executeMortgagePrepayment(db, mortgagePlan.id, {
      prepayPrincipalCents: 20_000_000,
      interestDays: 10,
      mode: 'shorten_term',
      occurredOn: '2026-11-30',
    });
    expect(prepay.simulation.accruedInterestCents).toBe(20_000);
    expect(prepay.transaction.amountCents).toBe(20_020_000);
    expect(prepay.plan.mortgage!.remainingMonths).toBeLessThan(200);

    const savedPlans = await listRecurringPlans(db);
    expect(savedPlans[0]?.mortgage?.remainingPrincipalCents).toBe(
      prepay.simulation.newRemainingPrincipalCents
    );
    // 提前还款改写了本金/期数，月供撤回快照必须失效，避免撤回抹掉提前还款效果
    expect(prepay.plan.lastPosting).toBeUndefined();
    await expect(undoLastRecurringPosting(db, mortgagePlan.id)).rejects.toThrow('没有可撤回');
  });

  it('房贷月供可撤回：删除流水、回滚余额并恢复剩余本金与期数', async () => {
    const plan = await upsertRecurringPlan(db, {
      name: '二套房贷',
      kind: 'mortgage',
      frequency: 'monthly',
      dayOfCycle: 20,
      amountCents: 0,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      categoryId: 'cat_exp_housing',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
      mortgage: {
        method: 'equal_installment',
        originalPrincipalCents: 100_000_000,
        remainingPrincipalCents: 80_000_000,
        annualRateBps: 360,
        totalMonths: 360,
        remainingMonths: 240,
        lastPaymentDate: '2026-10-20',
      },
    });
    const balanceBefore = (await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))!.balanceCents;

    const posted = await postMortgageInstallment(db, plan.id, '2026-11-20');
    expect(posted.plan.lastPosting?.transactionId).toBe(posted.transaction.id);
    expect(posted.plan.mortgage!.remainingMonths).toBe(239);

    const undone = await undoLastRecurringPosting(db, plan.id);
    expect(undone.plan.mortgage!.remainingMonths).toBe(240);
    expect(undone.plan.mortgage!.remainingPrincipalCents).toBe(80_000_000);
    expect(undone.plan.lastPostedPeriod).toBeNull();
    expect(undone.plan.lastPosting).toBeUndefined();
    expect(await findTransactionById(db, posted.transaction.id)).toBeNull();
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))!.balanceCents).toBe(balanceBefore);

    await expect(undoLastRecurringPosting(db, plan.id)).rejects.toThrow('没有可撤回');
  });

  it('入账前提醒识别本期已入账与本账户本月已有同类支出', async () => {
    const baseInput = {
      kind: 'mortgage' as const,
      frequency: 'monthly' as const,
      dayOfCycle: 20,
      amountCents: 0,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      categoryId: 'cat_exp_housing',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
      mortgage: {
        method: 'equal_installment' as const,
        originalPrincipalCents: 100_000_000,
        remainingPrincipalCents: 80_000_000,
        annualRateBps: 360,
        totalMonths: 360,
        remainingMonths: 240,
      },
    };
    const plan = await upsertRecurringPlan(db, { ...baseInput, name: '首套房贷' });

    const beforePosting = await getRecurringPostingWarnings(db, plan, '2026-11-25');
    expect(beforePosting.map((item) => item.code)).toEqual(['past_due']);

    await postMortgageInstallment(db, plan.id, '2026-11-20');
    const postedPlan = (await listRecurringPlans(db))[0]!;
    const afterPosting = await getRecurringPostingWarnings(db, postedPlan, '2026-11-26');
    expect(afterPosting.map((item) => item.code)).toContain('already_posted_period');

    // 新建计划（本月已通过其他方式还过）未入账，应提示本月已有同类支出
    const fresh = await upsertRecurringPlan(db, { ...baseInput, name: '新建房贷' });
    const freshWarnings = await getRecurringPostingWarnings(db, fresh, '2026-11-26');
    expect(freshWarnings.map((item) => item.code)).toContain('same_month_expense');
  });

  it('回归：周期计划按模板限制拦截非法账户（信用卡日历拒欠款，支出/房贷拒理财与虚拟户，月薪拒虚拟户）', async () => {
    const debt = await createAccount(db, {
      name: '个人欠款',
      category: 'loan',
      initialBalanceCents: -20_000,
      icon: 'receipt-outline',
      color: '#C25A00',
    });
    const lent = await createAccount(db, {
      name: '借出款项',
      category: 'lent',
      initialBalanceCents: 20_000,
      icon: 'hand-left-outline',
      color: '#0284C7',
    });
    const invest = await createAccount(db, {
      name: '定期理财',
      category: 'investment',
      initialBalanceCents: 100_000,
      icon: 'trending-up-outline',
      color: '#D97706',
    });

    await expect(
      upsertRecurringPlan(db, {
        name: '欠款日历',
        kind: 'credit_card',
        frequency: 'monthly',
        dayOfCycle: 10,
        amountCents: 0,
        accountId: debt.id,
        categoryId: null,
        autoPost: false,
        enabled: true,
        lastPostedPeriod: null,
        lastPostedDate: null,
        note: '',
        creditCard: { statementDay: 5, dueDay: 25 },
      })
    ).rejects.toThrow('信用账户');

    await expect(
      upsertRecurringPlan(db, {
        name: '理财扣宽带',
        kind: 'fixed_expense',
        frequency: 'monthly',
        dayOfCycle: 10,
        amountCents: 9_900,
        accountId: invest.id,
        categoryId: 'cat_exp_housing',
        autoPost: false,
        enabled: true,
        lastPostedPeriod: null,
        lastPostedDate: null,
        note: '',
      })
    ).rejects.toThrow('不支持直接支出');

    await expect(
      upsertRecurringPlan(db, {
        name: '借出户发薪',
        kind: 'salary',
        frequency: 'monthly',
        dayOfCycle: 10,
        amountCents: 500_000,
        accountId: lent.id,
        categoryId: 'cat_inc_salary',
        autoPost: false,
        enabled: true,
        lastPostedPeriod: null,
        lastPostedDate: null,
        note: '',
      })
    ).rejects.toThrow('仅支持转账');
  });

  it('顺序扣款：余额不足整笔切换备选账户、撤回精准回滚备选卡，全部不足不入账', async () => {
    const primary = await createAccount(db, {
      name: '招行主卡',
      templateType: 'funds',
      category: 'bank',
      initialBalanceCents: 5_000,
      icon: 'card-outline',
      color: '#0D9488',
    });
    const backup = await createAccount(db, {
      name: '微信零钱',
      templateType: 'funds',
      category: 'digital',
      initialBalanceCents: 40_000,
      icon: 'chatbubbles-outline',
      color: '#059669',
    });
    const credit = await createAccount(db, {
      name: '浦发信用卡',
      templateType: 'credit',
      category: 'credit',
      initialBalanceCents: -80_000,
      creditLimitCents: 100_000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    const usd = await createAccount(db, {
      name: '美元卡',
      templateType: 'funds',
      category: 'bank',
      currency: 'USD',
      initialBalanceCents: 100_000,
      icon: 'card-outline',
      color: '#494E62',
    });

    // 跨币种混入顺位被服务边界拒绝
    await expect(
      upsertRecurringPlan(db, {
        name: '跨币种订阅',
        kind: 'fixed_expense',
        frequency: 'monthly',
        dayOfCycle: 10,
        amountCents: 10_000,
        accountId: primary.id,
        deductMode: 'ordered',
        deductAccountIds: [primary.id, usd.id],
        categoryId: 'cat_exp_housing',
        autoPost: false,
        enabled: true,
        lastPostedPeriod: null,
        lastPostedDate: null,
        note: '',
      })
    ).rejects.toThrow('币种一致');

    // 1. 手动入账：主卡 50 < 200，自动整笔切至微信零钱 400 -> 200
    const plan = await upsertRecurringPlan(db, {
      name: '物业费',
      kind: 'fixed_expense',
      frequency: 'monthly',
      dayOfCycle: 10,
      amountCents: 20_000,
      accountId: primary.id,
      deductMode: 'ordered',
      deductAccountIds: [primary.id, backup.id, credit.id],
      categoryId: 'cat_exp_housing',
      autoPost: false,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
    });

    const manual = await postFixedExpensePlan(db, plan.id, '2026-12-10');
    expect(manual.transaction.accountId).toBe(backup.id);
    expect(manual.switchedAccount).toEqual({ fromName: '招行主卡', toName: '微信零钱' });
    expect(manual.transaction.note).toContain('改扣微信零钱');
    expect((await getAccountById(db, primary.id))!.balanceCents).toBe(5_000);
    expect((await getAccountById(db, backup.id))!.balanceCents).toBe(20_000);

    // 同月警告查询覆盖备选账户
    const warnings = await getRecurringPostingWarnings(db, { ...manual.plan, lastPostedPeriod: null }, '2026-12-10');
    expect(warnings.some((w) => w.code === 'same_month_expense')).toBe(true);

    // 撤回精准回滚备选卡微信零钱余额
    await undoLastRecurringPosting(db, plan.id);
    expect((await getAccountById(db, backup.id))!.balanceCents).toBe(40_000);

    // 2. 自动入账：全部不足时跳过且不标记 lastPostedPeriod
    const tightPlan = await upsertRecurringPlan(db, {
      name: '高额年费',
      kind: 'fixed_expense',
      frequency: 'monthly',
      dayOfCycle: 5,
      amountCents: 50_000,
      accountId: primary.id,
      deductMode: 'ordered',
      deductAccountIds: [primary.id, backup.id, credit.id], // 可用分别为 50/400/200 元
      categoryId: 'cat_exp_housing',
      autoPost: true,
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
    });
    const skipped = await processAutoDueRecurringPlans(db, '2026-12-10');
    expect(skipped.postedCount).toBe(0);
    const afterSkip = (await listRecurringPlans(db)).find((p) => p.id === tightPlan.id)!;
    expect(afterSkip.lastPostedPeriod).toBeNull();

    // 手动入账同样明确报错拒绝
    await expect(postFixedExpensePlan(db, tightPlan.id, '2026-12-10')).rejects.toThrow(
      '所有扣款账户余额不足'
    );

    // 3. 信用账户未设额度时可作为兜底自动扣款成功
    const unlimitedCredit = await createAccount(db, {
      name: '兜底白金卡',
      templateType: 'credit',
      category: 'credit',
      initialBalanceCents: -10_000,
      creditLimitCents: null,
      icon: 'card-outline',
      color: '#7C3AED',
    });
    await upsertRecurringPlan(db, {
      ...tightPlan,
      deductAccountIds: [primary.id, unlimitedCredit.id],
    });
    const runOk = await processAutoDueRecurringPlans(db, '2026-12-11');
    expect(runOk.postedCount).toBe(1);
    expect((await getAccountById(db, unlimitedCredit.id))!.balanceCents).toBe(-60_000);
  });

  it('每次手动选户模式：不绑账户并强制关闭自动入账，按所选账户入账/警告/撤回', async () => {
    const picked = await createAccount(db, {
      name: '工行储蓄卡',
      templateType: 'funds',
      category: 'bank',
      initialBalanceCents: 50_000,
      icon: 'card-outline',
      color: '#0D9488',
    });

    const plan = await upsertRecurringPlan(db, {
      name: '水电燃气费',
      kind: 'fixed_expense',
      frequency: 'monthly',
      dayOfCycle: 5,
      amountCents: 12_000,
      accountId: picked.id, // 即便传入也应在 manual 下清空
      deductMode: 'manual',
      autoPost: true, // 即便传入 true 也应强制关闭
      categoryId: 'cat_exp_housing',
      enabled: true,
      lastPostedPeriod: null,
      lastPostedDate: null,
      note: '',
    });

    expect(plan.accountId).toBe('');
    expect(plan.deductMode).toBe('manual');
    expect(plan.deductAccountIds).toBeUndefined();
    expect(plan.autoPost).toBe(false);

    // 自动入账必须跳过 manual 计划
    const autoRes = await processAutoDueRecurringPlans(db, '2026-12-10');
    expect(autoRes.postedCount).toBe(0);

    // 不传 overrideAccountId 时直接阻断
    await expect(postFixedExpensePlan(db, plan.id, '2026-12-10')).rejects.toThrow(
      '请选择本次扣款账户'
    );

    // 传入本次所选账户后精准扣款
    const posted = await postFixedExpensePlan(
      db,
      plan.id,
      '2026-12-10',
      undefined,
      'manual',
      picked.id
    );
    expect(posted.transaction.accountId).toBe(picked.id);
    expect(posted.switchedAccount).toBeUndefined();
    expect((await getAccountById(db, picked.id))!.balanceCents).toBe(38_000);

    // 同月警告查询按本次所选账户检测
    const warnings = await getRecurringPostingWarnings(
      db,
      { ...posted.plan, lastPostedPeriod: null },
      '2026-12-10',
      picked.id
    );
    expect(warnings.some((w) => w.code === 'same_month_expense')).toBe(true);

    // 撤回精准回滚所选账户余额
    await undoLastRecurringPosting(db, plan.id);
    expect((await getAccountById(db, picked.id))!.balanceCents).toBe(50_000);
  });
});
