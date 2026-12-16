import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, resetDatabase, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../shared/diagnostics/logger';
import { adjustAccountBalance, createAccount, getAccountById } from '../accounts/service';
import { createCategory, listCategories } from '../categories/service';
import { createQuickTemplate, listAllQuickTemplates } from '../quick-record/service';
import {
  getAppSetting,
  getRefundAccountingMode,
  getSettleCategoryMemory,
  getThemePreferenceSetting,
  REFUND_ACCOUNTING_MODE_KEY,
  saveSettleCategoryMemory,
  setRefundAccountingMode,
  setThemePreferenceSetting,
} from '../settings/repository';
import { createRefundTransaction, createTransaction, getAllLedger } from '../transactions/service';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
  restoreLedgerRollback,
} from './service';

describe('export 完整 JSON 导出与原子导入恢复（真实 SQLite）', () => {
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

  it('完整导出外观、账户、分类、快捷模板与明细（含退款），清空后可无损原子恢复', async () => {
    await setThemePreferenceSetting(db, 'dark');
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 100000);
    const bank = await createAccount(db, {
      name: '招行卡',
      category: 'bank',
      initialBalanceCents: 50000,
      includeInTotalAssets: false,
      includeInNetWorth: false,
      isSelectable: true,
      icon: 'card-outline',
      color: '#0284C7',
      cardNumber: '6225 8801 2345 6789',
      bankName: '招商银行',
      bankBranch: '深圳分行科技园支行',
      openedOn: '2021-06-15',
    });
    const hiddenAcc = await createAccount(db, {
      name: '公积金',
      category: 'other',
      initialBalanceCents: 300000,
      includeInTotalAssets: true,
      includeInNetWorth: false,
      isSelectable: false,
      icon: 'business-outline',
      color: '#5C6479',
    });
    const customCat = await createCategory(db, {
      name: '宠物粮',
      type: 'expense',
      icon: 'mci:paw-outline',
      color: '#D97706',
      parentId: 'cat_exp_shopping',
    });
    await createQuickTemplate(db, {
      name: '买猫粮',
      type: 'expense',
      amountCents: 9900,
      categoryId: customCat.id,
      accountId: bank.id,
      note: '京东',
    });

    const exp = await createTransaction(db, {
      type: 'expense',
      amountCents: 12000,
      categoryId: customCat.id,
      accountId: bank.id,
      toAccountId: null,
      occurredOn: '2026-11-25',
      note: '猫粮两袋',
    });
    await createRefundTransaction(db, {
      originalTransactionId: exp.id,
      amountCents: 2000,
      accountId: bank.id,
      occurredOn: '2026-11-26',
      note: '价保退款',
    });
    await createTransaction(db, {
      type: 'transfer',
      amountCents: 20000,
      categoryId: null,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: bank.id,
      occurredOn: '2026-11-26',
      note: '存入银行',
    });

    await setRefundAccountingMode(db, 'offset');
    const artifact = await generateLedgerExport(db, new Date(2026, 10, 26));
    expect(artifact.filename).toBe('ZeroTally-2026-11-26.json');
    expect(artifact.mimeType).toBe('application/json');
    expect(artifact.transactionCount).toBe(3);
    expect(artifact.quickTemplateCount).toBe(1);

    // 清空账本并切回浅色，模拟新机或清空后恢复
    await resetDatabase(db);
    await setThemePreferenceSetting(db, 'light');
    await setRefundAccountingMode(db, 'income');
    // 模拟本机残留的旧账本实体配置与独立功能配置（导入备份中未包含），覆盖恢复后必须一并清理
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`,
      ['budget_config_v1', '{"enabled":true}', new Date().toISOString()]
    );
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`,
      ['daily_reminder_config_v1', '{"enabled":true,"hour":20,"minute":0,"body":"旧提醒"}', new Date().toISOString()]
    );
    expect((await getAllLedger(db)).summary.transactionCount).toBe(0);

    // 校验并执行完整恢复
    const validated = parseAndValidateFullBackup(artifact.content);
    expect(validated.checksumMatched).toBe(true);
    expect(validated.payload.transactions.find((tx) => tx.id === exp.id)?.amountCents).toBe(12000);
    expect(validated.payload.transactions.find((tx) => tx.refundOfId === exp.id)?.amountCents).toBe(2000);

    const imported = await importFullLedgerBackup(db, validated.payload);
    expect(imported.themePreference).toBe('dark');
    expect(imported.transactionCount).toBe(3);
    expect(imported.quickTemplateCount).toBe(1);

    expect(await getThemePreferenceSetting(db)).toBe('dark');
    expect(await getAppSetting(db, 'budget_config_v1')).toBeNull();
    expect(await getAppSetting(db, 'daily_reminder_config_v1')).toBeNull();
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(80000);
    const restoredBank = await getAccountById(db, bank.id);
    expect(restoredBank?.balanceCents).toBe(60000);
    expect(restoredBank?.includeInTotalAssets).toBe(false);
    expect(restoredBank?.includeInNetWorth).toBe(false);
    expect(restoredBank?.isSelectable).toBe(true);
    expect(restoredBank?.cardNumber).toBe('6225 8801 2345 6789');
    expect(restoredBank?.bankName).toBe('招商银行');
    expect(restoredBank?.bankBranch).toBe('深圳分行科技园支行');
    expect(restoredBank?.openedOn).toBe('2021-06-15');

    const restoredHidden = await getAccountById(db, hiddenAcc.id);
    expect(restoredHidden?.includeInTotalAssets).toBe(true);
    expect(restoredHidden?.includeInNetWorth).toBe(false);
    expect(restoredHidden?.isSelectable).toBe(false);

    const restoredCats = await listCategories(db, { includeArchived: true });
    expect(restoredCats.some((c) => c.id === customCat.id && c.icon === 'mci:paw-outline')).toBe(
      true
    );

    const restoredTemplates = await listAllQuickTemplates(db);
    expect(restoredTemplates).toHaveLength(1);
    expect(restoredTemplates[0]?.name).toBe('买猫粮');

    expect(await getRefundAccountingMode(db)).toBe('offset');
    const restoredLedger = await getAllLedger(db);
    expect(restoredLedger.summary.expenseCents).toBe(10000);
    expect(restoredLedger.summary.incomeCents).toBe(0);
    expect(restoredLedger.summary.refundCents).toBe(2000);
    expect(restoredLedger.summary.transferCents).toBe(20000);

    await setRefundAccountingMode(db, 'income');
    expect((await getAllLedger(db)).summary).toMatchObject({
      expenseCents: 12000,
      incomeCents: 2000,
    });
    expect((await getAccountById(db, bank.id))?.balanceCents).toBe(60000);

    const fkIssues = await db.getAll('PRAGMA foreign_key_check;');
    expect(fkIssues).toHaveLength(0);
  });

  it.each([
    { label: '旧备份缺少配置', value: undefined },
    { label: '模式值无效', value: 'offset ' },
    { label: '模式类型无效', value: true },
  ])('$label 时覆盖恢复不沿用本机冲减模式，回滚可找回原设置', async ({ value }) => {
    const artifact = await generateLedgerExport(db);
    const backup: { settings: { appSettings: Record<string, unknown> } } = JSON.parse(artifact.content);
    backup.settings.appSettings[REFUND_ACCOUNTING_MODE_KEY] = value;
    const validated = parseAndValidateFullBackup(JSON.stringify(backup));

    await setRefundAccountingMode(db, 'offset');
    await importFullLedgerBackup(db, validated.payload);
    expect(await getRefundAccountingMode(db)).toBe('income');
    expect(await getAppSetting(db, REFUND_ACCOUNTING_MODE_KEY)).toBeNull();

    await restoreLedgerRollback(db);
    expect(await getRefundAccountingMode(db)).toBe('offset');
  });

  it('导出生成与覆盖导入各聚合一条日志：导入 warn 含本地 before 快照且逐键配置写入不重复发事件', async () => {
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2500,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-25',
    });
    __resetDiagnosticsForTests();
    const artifact = await generateLedgerExport(db);
    const exportEntries = getDiagnosticEntries().filter(
      (e) => e.event === 'ledger_export_generated'
    );
    expect(exportEntries).toHaveLength(1);
    expect(exportEntries[0]!.level).toBe('info');
    expect(exportEntries[0]!.data?.after).toMatchObject({ transactionCount: 1 });

    // 覆盖导入：一条 warn 终态，before 为本地账本数量快照，逐键 setAppSetting 静默
    __resetDiagnosticsForTests();
    const validated = parseAndValidateFullBackup(artifact.content);
    await importFullLedgerBackup(db, validated.payload);
    const importEntries = getDiagnosticEntries().filter((e) => e.event === 'full_backup_imported');
    expect(importEntries).toHaveLength(1);
    expect(importEntries[0]!.level).toBe('warn');
    expect(importEntries[0]!.data?.before).toMatchObject({ transactionCount: 1 });
    expect(importEntries[0]!.data?.after).toMatchObject({ transactionCount: 1 });
    expect(
      (importEntries[0]!.data?.steps as { step: string }[]).map((s) => s.step)
    ).toEqual([
      '保存覆盖前本机回滚点',
      '读取本地账本快照',
      '清空本地账本',
      '写入账户',
      '写入分类',
      '写入快捷模板',
      '写入交易',
      '写入应用配置',
    ]);
    expect(getDiagnosticEntries().filter((e) => e.event === 'app_setting_written')).toHaveLength(0);
    __resetDiagnosticsForTests();
  });

  it('v8 全量备份往返保留历史 adjustment 调账流水与外键完整，且总明细隐藏期初项', async () => {
    const { findAllTransactions, insertTransactionRow } = await import(
      '../transactions/repository'
    );
    const card = await createAccount(db, {
      name: '建行卡',
      templateType: 'funds',
      category: 'bank',
      initialBalanceCents: 35_000,
      icon: 'card-outline',
      color: '#0284C7',
    });
    const now = new Date().toISOString();
    await insertTransactionRow(db, {
      id: 'tx_export_opening',
      type: 'adjustment',
      amountCents: 30_000,
      categoryId: null,
      accountId: card.id,
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: 'opening',
      adjustmentDeltaCents: 30_000,
      balanceBeforeCents: 0,
      balanceAfterCents: 30_000,
      occurredOn: '2026-11-01',
      note: '',
      createdAt: now,
      updatedAt: now,
    });
    await insertTransactionRow(db, {
      id: 'tx_export_settle',
      type: 'adjustment',
      amountCents: 5_000,
      categoryId: null,
      accountId: card.id,
      toAccountId: null,
      refundOfId: null,
      feeOfId: null,
      cycleStatementDate: null,
      counterparty: '',
      adjustmentKind: 'settle',
      adjustmentDeltaCents: 5_000,
      balanceBeforeCents: 30_000,
      balanceAfterCents: 35_000,
      occurredOn: '2026-11-02',
      note: '',
      createdAt: now,
      updatedAt: now,
    });

    const artifact = await generateLedgerExport(db);
    await resetDatabase(db);
    const validated = parseAndValidateFullBackup(artifact.content);
    await importFullLedgerBackup(db, validated.payload);

    // 底层导出表完整往返保留两条 adjustment 记录
    const rawAdj = (await findAllTransactions(db)).filter((i) => i.type === 'adjustment');
    expect(rawAdj).toHaveLength(2);
    expect(rawAdj.map((i) => i.adjustmentKind).sort()).toEqual(['opening', 'settle']);

    // 明细页展示自动隐藏历史 opening 期初项，仅展示 settle 且不计消费收支
    const ledger = await getAllLedger(db);
    const visibleAdj = ledger.sections
      .flatMap((s) => s.items)
      .filter((i) => i.type === 'adjustment');
    expect(visibleAdj).toHaveLength(1);
    expect(visibleAdj[0]?.adjustmentKind).toBe('settle');
    expect(ledger.summary.incomeCents).toBe(0);
    expect(ledger.summary.expenseCents).toBe(0);
    expect((await getAccountById(db, card.id))?.balanceCents).toBe(35_000);
    const fkIssues = await db.getAll('PRAGMA foreign_key_check;');
    expect(fkIssues).toHaveLength(0);
  });

  it('v8 全量备份往返保留信用账户出账日归属规则 statementDayRule 与平账分类记忆，且清空重置清除记忆', async () => {
    const credit = await createAccount(db, {
      name: '招行信用卡',
      templateType: 'credit',
      category: 'credit',
      initialBalanceCents: 0,
      statementDay: 20,
      statementDayRule: 'current',
      repaymentDay: 10,
      icon: 'card-outline',
      color: '#D97706',
    });
    await saveSettleCategoryMemory(db, {
      incomeCategoryId: 'cat_inc_other',
      expenseCategoryId: 'cat_exp_other',
    });

    const artifact = await generateLedgerExport(db);
    await resetDatabase(db);
    expect(await getSettleCategoryMemory(db)).toEqual({
      incomeCategoryId: null,
      expenseCategoryId: null,
    });

    const validated = parseAndValidateFullBackup(artifact.content);
    expect(validated.checksumMatched).toBe(true);
    await importFullLedgerBackup(db, validated.payload);

    const restoredCredit = await getAccountById(db, credit.id);
    expect(restoredCredit?.statementDayRule).toBe('current');
    expect(await getSettleCategoryMemory(db)).toEqual({
      incomeCategoryId: 'cat_inc_other',
      expenseCategoryId: 'cat_exp_other',
    });
  });
});
