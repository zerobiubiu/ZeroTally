import type { SqlExecutor } from '../../db/types';
import { findAllAccounts } from '../accounts/repository';
import { findCategories } from '../categories/repository';
import { findAllQuickTemplates } from '../quick-record/repository';
import {
  getThemePreferenceSetting,
  readExportableAppSettings,
} from '../settings/repository';
import { findAllTransactionsForExport } from '../transactions/repository';
import {
  buildExportFilename,
  buildLedgerExportPayload,
  serializeLedgerToJson,
} from './formatter';

export interface PlainLedgerBackup {
  filename: string;
  content: string;
  accountCount: number;
  categoryCount: number;
  quickTemplateCount: number;
  transactionCount: number;
  settingCount: number;
}

/**
 * 只读构建未加密的完整账本 JSON（内部用于覆盖前本机回滚点与统一导出）。
 * 调用方按场景决定是否加密或施加体积上限。
 */
export async function buildPlainLedgerBackup(
  db: SqlExecutor,
  now: Date = new Date()
): Promise<PlainLedgerBackup> {
  const [accounts, categories, transactions, quickTemplates, themePreference, appSettings] =
    await Promise.all([
      findAllAccounts(db, true),
      findCategories(db, { includeArchived: true }),
      findAllTransactionsForExport(db),
      findAllQuickTemplates(db),
      getThemePreferenceSetting(db),
      readExportableAppSettings(db),
    ]);
  const payload = buildLedgerExportPayload({
    accounts,
    categories,
    transactions,
    quickTemplates,
    themePreference,
    appSettings,
    exportedAt: now.toISOString(),
  });
  return {
    filename: buildExportFilename(now),
    content: serializeLedgerToJson(payload),
    accountCount: payload.accounts.length,
    categoryCount: payload.categories.length,
    quickTemplateCount: payload.quickTemplates.length,
    transactionCount: payload.transactions.length,
    settingCount: Object.keys(payload.settings.appSettings).length,
  };
}
