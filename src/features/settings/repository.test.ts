import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../shared/diagnostics/logger';
import { saveBudgetConfig } from '../budgets/repository';
import { saveDailyReminderConfig } from '../reminders/repository';
import {
  EXPORTABLE_SETTING_KEYS,
  getAppSetting,
  getRefundAccountingMode,
  getSettleCategoryMemory,
  LEDGER_REFERENCING_SETTING_KEYS,
  parseSettleCategoryMemory,
  REFUND_ACCOUNTING_MODE_KEY,
  saveSettleCategoryMemory,
  setAppSetting,
  setDiagnosticConfig,
  setRefundAccountingMode,
  SETTLE_CATEGORY_MEMORY_KEY,
} from './repository';

describe('settings 配置写入单事件聚合日志（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
    __resetDiagnosticsForTests();
  });

  afterEach(() => {
    close();
    __resetDiagnosticsForTests();
  });

  it('setAppSetting 聚合 before/after 摘要与步骤链，一次写入只发一条终态', async () => {
    await setAppSetting(db, 'theme_preference', 'light');
    __resetDiagnosticsForTests();
    await setAppSetting(db, 'theme_preference', 'dark');

    const entries = getDiagnosticEntries();
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.module).toBe('settings');
    expect(entry.event).toBe('app_setting_written');
    expect(entry.level).toBe('info');
    expect(entry.data?.key).toBe('theme_preference');
    expect(entry.data?.before).toMatchObject({ present: true, value: 'light' });
    expect(entry.data?.after).toMatchObject({ present: true, value: 'dark' });
    expect((entry.data?.steps as { step: string }[]).map((s) => s.step)).toEqual([
      '读取旧配置',
      '写入配置行',
    ]);
    expect(typeof entry.data?.durationMs).toBe('number');
  });

  it('诊断配置写入记入 diagnostics 模块并提取关键字段', async () => {
    await setDiagnosticConfig(db, {
      unlocked: true,
      enabled: true,
      maxEntries: 500,
      retentionDays: 14,
      maxBytes: 1024 * 1024,
    });
    const entries = getDiagnosticEntries().filter((e) => e.event === 'config_updated');
    expect(entries).toHaveLength(1);
    expect(entries[0]!.module).toBe('diagnostics');
    expect(entries[0]!.data?.after).toMatchObject({
      enabled: true,
      unlocked: true,
      maxEntries: 500,
      retentionDays: 14,
      maxBytes: 1024 * 1024,
    });
  });

  it('业务配置写入按各自模块聚合：预算记金额、提醒记时刻', async () => {
    await saveBudgetConfig(db, {
      enabled: true,
      monthlyTotalCents: 300000,
      categoryBudgetsCents: { cat_exp_food: 100000 },
      subCategoryBudgetsCents: {},
      monthlyPlans: {},
      warningPercent: 80,
    });
    await saveDailyReminderConfig(db, {
      enabled: true,
      hour: 21,
      minute: 30,
      message: '记得记账',
    });

    const budget = getDiagnosticEntries().find((e) => e.event === 'budget_config_updated');
    expect(budget?.module).toBe('budgets');
    expect(budget?.data?.before).toMatchObject({ present: false });
    expect(budget?.data?.after).toMatchObject({
      enabled: true,
      monthlyTotalCents: 300000,
      categoryBudgetsCents: { cat_exp_food: 100000 },
    });

    const reminder = getDiagnosticEntries().find(
      (e) => e.event === 'daily_reminder_config_updated'
    );
    expect(reminder?.module).toBe('reminders');
    expect(reminder?.data?.after).toMatchObject({ enabled: true, hour: 21, minute: 30 });
  });

  it('silent 写入不发日志（供批量导入外层聚合）', async () => {
    await setAppSetting(db, 'theme_preference', 'dark', undefined, { silent: true });
    expect(getDiagnosticEntries()).toHaveLength(0);
    expect(await getAppSetting(db, 'theme_preference')).toBe('dark');
  });

  it('退款默认计入收入，可切换冲减并切回，无法识别的本机配置不启用冲减', async () => {
    expect(await getRefundAccountingMode(db)).toBe('income');
    await setRefundAccountingMode(db, 'offset');
    expect(await getRefundAccountingMode(db)).toBe('offset');
    await setRefundAccountingMode(db, 'income');
    expect(await getRefundAccountingMode(db)).toBe('income');

    await setAppSetting(db, REFUND_ACCOUNTING_MODE_KEY, 'offset ');
    expect(await getRefundAccountingMode(db)).toBe('income');
  });

  it('平账分类记忆分别持久化收入与支出分类并纳入备份/清空白名单', async () => {
    expect(EXPORTABLE_SETTING_KEYS).toContain(SETTLE_CATEGORY_MEMORY_KEY);
    expect(EXPORTABLE_SETTING_KEYS).toContain('category_recent_icons_v1');
    expect(EXPORTABLE_SETTING_KEYS).not.toContain('cloud_backup_config');
    expect(EXPORTABLE_SETTING_KEYS).not.toContain('privacy_security_config_v1');
    expect(LEDGER_REFERENCING_SETTING_KEYS).toContain(SETTLE_CATEGORY_MEMORY_KEY);
    expect(parseSettleCategoryMemory('invalid json')).toEqual({
      incomeCategoryId: null,
      expenseCategoryId: null,
    });
    expect(await getSettleCategoryMemory(db)).toEqual({
      incomeCategoryId: null,
      expenseCategoryId: null,
    });

    await saveSettleCategoryMemory(db, { expenseCategoryId: 'cat_exp_food_lunch' });
    expect(await getSettleCategoryMemory(db)).toEqual({
      incomeCategoryId: null,
      expenseCategoryId: 'cat_exp_food_lunch',
    });

    await saveSettleCategoryMemory(db, { incomeCategoryId: 'cat_inc_bonus' });
    expect(await getSettleCategoryMemory(db)).toEqual({
      incomeCategoryId: 'cat_inc_bonus',
      expenseCategoryId: 'cat_exp_food_lunch',
    });
  });
});
