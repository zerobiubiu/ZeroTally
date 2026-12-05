import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlExecutor } from '../../../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../../shared/diagnostics/logger';
import { archiveAccount, getAccountById } from '../../accounts/service';
import {
  createTransaction,
  deleteTransaction,
  getAllLedger,
  listAccountTransactions,
  settleAccountBalance,
  updateTransaction,
} from '../service';
import { createTransactionsTestContext } from './test-helpers';

describe('transactions 平账与诊断日志集成测试（真实 SQLite）', () => {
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

  it('平账默认仅调整余额不生成记录；勾选生成平账记录时写入分类收支并在总明细与账户详情同步可见', async () => {
    // 1. 默认平账（未勾选生成平账记录）：10000 -> 11070.45 元，仅调整账户余额，不写入任何明细
    const plain = await settleAccountBalance(db, 'acc_bank', 1_107_045);
    expect(plain.deltaCents).toBe(107_045);
    expect(plain.record).toBeNull();
    expect(plain.account.balanceCents).toBe(1_107_045);
    expect(await listAccountTransactions(db, 'acc_bank')).toHaveLength(0);
    const allAfterPlain = await getAllLedger(db);
    expect(allAfterPlain.summary.transactionCount).toBe(0);
    expect(allAfterPlain.summary.incomeCents).toBe(0);
    expect(allAfterPlain.summary.expenseCents).toBe(0);

    // 2. 勾选生成平账记录：向上平账 99631 元，落「其他收入」，备注含旧新余额，明细与账户详情单源可见
    const up = await settleAccountBalance(db, 'acc_bank', 11_070_145, { generateRecord: true });
    expect(up.deltaCents).toBe(9_963_100);
    expect(up.record?.type).toBe('income');
    expect(up.record?.categoryId).toBe('cat_inc_other');
    expect(up.record?.note).toBe('平账(11,070.45 ~ 110,701.45)');
    expect(up.account.balanceCents).toBe(11_070_145);
    expect((await listAccountTransactions(db, 'acc_bank')).map((item) => item.id)).toContain(
      up.record!.id
    );
    expect((await getAllLedger(db)).summary.incomeCents).toBe(9_963_100);

    // 3. 勾选生成平账记录：向下平账 1000 元，落「其他支出」；删除后余额精准回滚
    const down = await settleAccountBalance(db, 'acc_bank', 10_970_145, { generateRecord: true });
    expect(down.record?.type).toBe('expense');
    expect(down.record?.categoryId).toBe('cat_exp_other');
    await deleteTransaction(db, down.record!.id);
    expect((await getAccountById(db, 'acc_bank'))?.balanceCents).toBe(11_070_145);

    // 4. 指定已归档分类被拒绝
    await db.run('UPDATE categories SET is_archived = 1 WHERE id = ?', ['cat_inc_other']);
    await expect(
      settleAccountBalance(db, 'acc_bank', 12_000_000, {
        generateRecord: true,
        categoryId: 'cat_inc_other',
      })
    ).rejects.toThrow('平账分类不可用');

    // 5. 已归档账户禁止平账
    await archiveAccount(db, 'acc_bank');
    await expect(settleAccountBalance(db, 'acc_bank', 10_000_000)).rejects.toThrow(
      '已归档账户不可平账'
    );
  });

  it('平账与编辑账目各聚合为一条日志：before/after 状态、步骤链与耗时齐备，失败另发一条 error 终态', async () => {
    __resetDiagnosticsForTests();

    // 平账（生成记录）：10000 -> 10500 元，一条 info 终态
    const settled = await settleAccountBalance(db, 'acc_bank', 1_050_000, {
      generateRecord: true,
    });
    const settleEntries = getDiagnosticEntries().filter((e) => e.event === 'balance_settled');
    expect(settleEntries).toHaveLength(1);
    const settleData = settleEntries[0]!.data!;
    expect(settleEntries[0]!.level).toBe('info');
    expect(settleData.before).toEqual({ accountId: 'acc_bank', balanceCents: 1_000_000 });
    expect(settleData.after).toEqual({ accountId: 'acc_bank', balanceCents: 1_050_000 });
    expect(settleData.deltaCents).toBe(50_000);
    expect(settleData.generatedRecord).toMatchObject({
      id: settled.record!.id,
      type: 'income',
      amountCents: 50_000,
      categoryId: 'cat_inc_other',
    });
    expect((settleData.steps as { step: string; ok: boolean }[]).map((s) => s.step)).toEqual([
      '读取账户快照',
      '生成平账记录',
      '写入目标余额',
    ]);
    expect(typeof settleData.durationMs).toBe('number');

    // 编辑账目：金额 300 -> 450 元，before/after 快照与账户余额前后成对
    __resetDiagnosticsForTests();
    const expense = await createTransaction(db, {
      type: 'expense',
      amountCents: 30_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-20',
    });
    await updateTransaction(db, expense.id, {
      type: 'expense',
      amountCents: 45_000,
      categoryId: 'cat_exp_food',
      accountId: 'acc_bank',
      toAccountId: null,
      occurredOn: '2026-11-20',
    });
    const updateEntries = getDiagnosticEntries().filter((e) => e.event === 'transaction_updated');
    expect(updateEntries).toHaveLength(1);
    const updateData = updateEntries[0]!.data!;
    expect(updateData.before).toMatchObject({ id: expense.id, amountCents: 30_000 });
    expect(updateData.after).toMatchObject({ id: expense.id, amountCents: 45_000 });
    expect(updateData.accountBalances).toEqual({
      before: ['acc_bank', 1_020_000],
      after: ['acc_bank', 1_005_000],
    });
    expect((updateData.steps as { step: string }[]).map((s) => s.step)).toEqual([
      '读取账目快照',
      '校验引用',
      '写入流水行',
      '回滚旧增量并应用新增量',
    ]);

    // 失败路径：归档账户平账被拒，仅一条 error 终态且带失败步骤
    __resetDiagnosticsForTests();
    await archiveAccount(db, 'acc_wechat');
    __resetDiagnosticsForTests();
    await expect(settleAccountBalance(db, 'acc_wechat', 100)).rejects.toThrow(
      '已归档账户不可平账'
    );
    const failed = getDiagnosticEntries();
    expect(failed).toHaveLength(1);
    expect(failed[0]!.level).toBe('error');
    expect(failed[0]!.event).toBe('balance_settled_failed');
    expect(failed[0]!.data?.failedStep).toBe('start');
    expect(failed[0]!.data?.steps).toEqual([
      { step: 'start', ok: false, error: '已归档账户不可平账，请先恢复归档' },
    ]);
    __resetDiagnosticsForTests();
  });
});
