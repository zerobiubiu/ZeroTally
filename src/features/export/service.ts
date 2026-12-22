import { markCategoriesSeeded } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import type { ThemePreference } from '../../theme/theme-context';
import { findAllAccounts, insertAccountRow } from '../accounts/repository';
import { findCategories } from '../categories/repository';
import { findAllQuickTemplates } from '../quick-record/repository';
import {
  EXPORTABLE_SETTING_KEYS,
  getThemePreferenceSetting,
  readExportableAppSettings,
  setAppSetting,
  setThemePreferenceSetting,
} from '../settings/repository';
import { findAllTransactionsForExport } from '../transactions/repository';
import {
  buildExportFilename,
  buildLedgerExportPayload,
  serializeLedgerToJson,
  validateLedgerImportJson,
} from './formatter';
import { isEncryptedBackupText, openBackup, protectBackup } from './protection';
import {
  readLedgerRollbackPayload,
  saveLedgerRollbackSnapshot,
} from './rollback';
import type { GeneratedExportArtifact, LedgerExportPayload, ValidatedLedgerImport } from './types';

/**
 * 从 SQLite 读取全量账本数据与应用配置，生成附带完整性校验指纹的标准可读 JSON 备份产物。
 */
export async function generateLedgerExport(
  db: SqlExecutor,
  now: Date = new Date(),
  options?: { mergeInto?: TraceStep }
): Promise<GeneratedExportArtifact> {
  let counts: Record<string, number> = {};
  return traceWriteOperation({
    module: 'export',
    event: 'ledger_export_generated',
    message: '生成全量账本导出',
    mergeInto: options?.mergeInto,
    context: () => ({ after: counts }),
    run: async (step) => {
      const [accounts, categories, transactions, quickTemplates, themePreference, appSettings] =
        await Promise.all([
          findAllAccounts(db, true),
          findCategories(db, { includeArchived: true }),
          findAllTransactionsForExport(db),
          findAllQuickTemplates(db),
          getThemePreferenceSetting(db),
          readExportableAppSettings(db),
        ]);
      step('读取全量账本与配置', {
        accountCount: accounts.length,
        transactionCount: transactions.length,
      });

      const payload = buildLedgerExportPayload({
        accounts,
        categories,
        transactions,
        quickTemplates,
        themePreference,
        appSettings,
        exportedAt: now.toISOString(),
      });
      step('构建导出产物');

      const protectedContent = await protectBackup(db, serializeLedgerToJson(payload));
      counts = {
        accountCount: payload.accounts.length,
        categoryCount: payload.categories.length,
        transactionCount: payload.transactions.length,
        quickTemplateCount: payload.quickTemplates.length,
        settingCount: Object.keys(payload.settings.appSettings).length,
      };
      return {
        filename: buildExportFilename(now),
        mimeType: 'application/json',
        content: protectedContent,
        encrypted: isEncryptedBackupText(protectedContent),
        transactionCount: payload.transactions.length,
        accountCount: payload.accounts.length,
        categoryCount: payload.categories.length,
        quickTemplateCount: payload.quickTemplates.length,
      };
    },
  });
}

/**
 * 校验待导入的全量 JSON 文本，返回规范化预览结果与完整性提示。
 */
export function parseAndValidateFullBackup(rawText: string): ValidatedLedgerImport {
  return validateLedgerImportJson(rawText);
}

/**
 * 读取本地或云端备份文本：兼容旧版明文与加密信封，加密文件使用显式密码或本机设备密钥解锁。
 * 通过后执行完整结构、外键与校验指纹验证，不修改本地数据库。
 */
export async function readLedgerBackup(
  db: SqlExecutor,
  content: string,
  password?: string
): Promise<ValidatedLedgerImport> {
  const plainText = await openBackup(db, content, password);
  return parseAndValidateFullBackup(plainText);
}

/**
 * 在单一 SQLite 事务内原子恢复全量配置与账本数据（账户、分类、快捷模板、明细与外观主题）。
 * 任何写入错误均完整回滚，绝不损坏原有账本。
 */
export interface ImportFullBackupOptions {
  source?: {
    channel: 'local' | 'webdav' | 'google-drive';
    filename?: string;
  };
}

export async function importFullLedgerBackup(
  db: SqlExecutor,
  payload: LedgerExportPayload,
  options?: ImportFullBackupOptions
): Promise<{
  themePreference: ThemePreference;
  accountCount: number;
  categoryCount: number;
  quickTemplateCount: number;
  transactionCount: number;
}> {
  const now = new Date().toISOString();
  let beforeCounts: Record<string, number> = {};

  await traceWriteOperation({
    module: 'export',
    event: 'full_backup_imported',
    message: '全量账本 JSON 导入恢复',
    level: 'warn',
    context: () => ({
      source: options?.source ?? { channel: 'local' },
      before: beforeCounts,
      after: {
        accountCount: payload.accounts.length,
        categoryCount: payload.categories.length,
        quickTemplateCount: payload.quickTemplates.length,
        transactionCount: payload.transactions.length,
        settingCount: Object.keys(payload.settings.appSettings).length,
      },
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const rollback = await saveLedgerRollbackSnapshot(tx, new Date(now));
        step('保存覆盖前本机回滚点', { saved: rollback.saved });
        const [localAccounts, localCategories, localTransactions, localTemplates] =
          await Promise.all([
            findAllAccounts(tx, true),
            findCategories(tx, { includeArchived: true }),
            findAllTransactionsForExport(tx),
            findAllQuickTemplates(tx),
          ]);
        beforeCounts = {
          accountCount: localAccounts.length,
          categoryCount: localCategories.length,
          quickTemplateCount: localTemplates.length,
          transactionCount: localTransactions.length,
        };
        step('读取本地账本快照', beforeCounts);

        // 1. 按外键依赖逆序清空
        await tx.run('DELETE FROM transactions');
        await tx.run('DELETE FROM quick_templates');
        await tx.run('DELETE FROM accounts');
        await tx.run('DELETE FROM categories');
        step('清空本地账本');

        // 2. 写入账户
        for (const acc of payload.accounts) {
          await insertAccountRow(tx, {
            id: acc.id,
            name: acc.name,
            kind: acc.kind,
            templateType: acc.templateType,
            category: acc.category,
            currency: acc.currency,
            balanceCents: acc.balanceCents,
            includeInNetWorth: acc.includeInNetWorth,
            includeInTotalAssets: acc.includeInTotalAssets,
            isSelectable: acc.isSelectable,
            icon: acc.icon,
            color: acc.color,
            note: acc.note,
            cardNumber: acc.cardNumber,
            bankName: acc.bankName,
            bankBranch: acc.bankBranch,
            openedOn: acc.openedOn,
            statementDay: acc.statementDay,
            statementDayRule: acc.statementDayRule ?? 'next',
            repaymentDay: acc.repaymentDay,
            creditLimitCents: acc.creditLimitCents,
            counterparty: acc.counterparty,
            interestRateBp: acc.interestRateBp,
            interestStartDate: acc.interestStartDate,
            depositTermMonths: acc.depositTermMonths,
            depositStartDate: acc.depositStartDate,
            reminderDaysBefore: acc.reminderDaysBefore,
            isArchived: acc.isArchived,
            sortOrder: acc.sortOrder,
            createdAt: acc.createdAt,
            updatedAt: acc.updatedAt,
          });
        }
        step('写入账户', { count: payload.accounts.length });

        // 3. 写入分类（严格先一级后二级，满足 parent_id 外键）
        const rootCats = payload.categories.filter((c) => c.parentId === null);
        const childCats = payload.categories.filter((c) => c.parentId !== null);
        for (const cat of [...rootCats, ...childCats]) {
          await tx.run(
            `INSERT INTO categories (
               id, name, type, icon, color, parent_id, is_system, is_archived, sort_order, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              cat.id,
              cat.name,
              cat.type,
              cat.icon,
              cat.color,
              cat.parentId,
              cat.isSystem ? 1 : 0,
              cat.isArchived ? 1 : 0,
              cat.sortOrder,
              cat.createdAt,
            ]
          );
        }
        step('写入分类', { count: payload.categories.length });

        // 4. 写入快捷模板
        for (const tpl of payload.quickTemplates) {
          await tx.run(
            `INSERT INTO quick_templates (
               id, name, type, amount_cents, category_id, account_id, note, sort_order, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tpl.id,
              tpl.name,
              tpl.type,
              tpl.amountCents,
              tpl.categoryId,
              tpl.accountId,
              tpl.note,
              tpl.sortOrder,
              tpl.createdAt,
              tpl.updatedAt,
            ]
          );
        }
        step('写入快捷模板', { count: payload.quickTemplates.length });

        // 5. 写入交易（普通交易 → 手续费 → 退款，满足自引用外键）
        const rank = (t: { refundOfId: string | null; feeOfId: string | null }) =>
          t.refundOfId ? 2 : t.feeOfId ? 1 : 0;
        for (const txRow of [...payload.transactions].sort((a, b) => rank(a) - rank(b))) {
          await tx.run(
            `INSERT INTO transactions (
               id, type, amount_cents, currency, exchange_rate, base_amount_minor, to_amount_minor,
               category_id, account_id, to_account_id, refund_of_id,
               fee_of_id, cycle_statement_date, counterparty,
               adjustment_kind, adjustment_delta_cents, balance_before_cents, balance_after_cents,
               occurred_on, note, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              txRow.id,
              txRow.type,
              txRow.amountCents,
              txRow.currency ?? 'CNY',
              txRow.exchangeRate ?? 1,
              txRow.baseAmountMinor ?? txRow.amountCents,
              txRow.toAmountMinor ?? null,
              txRow.categoryId,
              txRow.accountId,
              txRow.toAccountId,
              txRow.refundOfId,
              txRow.feeOfId,
              txRow.cycleStatementDate,
              txRow.counterparty,
              txRow.adjustmentKind,
              txRow.adjustmentDeltaCents,
              txRow.balanceBeforeCents,
              txRow.balanceAfterCents,
              txRow.occurredOn,
              txRow.note,
              txRow.createdAt,
              txRow.updatedAt,
            ]
          );
        }
        step('写入交易', { count: payload.transactions.length });

        // 6. 写入应用配置（外观 / 诊断 / 预算 / 周期 / 报销 / 提醒 / 安全开关等非敏感项）并锁定分类种子完成标记
        // 先清空全部可备份白名单旧键，避免导入缺省配置备份或旧版备份时残留本机已修改的旧设置
        const exportablePlaceholders = EXPORTABLE_SETTING_KEYS.map(() => '?').join(', ');
        await tx.run(`DELETE FROM app_settings WHERE key IN (${exportablePlaceholders})`, [
          ...EXPORTABLE_SETTING_KEYS,
        ]);
        for (const [key, value] of Object.entries(payload.settings.appSettings)) {
          await setAppSetting(tx, key, value, now, { silent: true });
        }
        await setThemePreferenceSetting(tx, payload.settings.themePreference, now, { silent: true });
        await markCategoriesSeeded(tx, now);
        step('写入应用配置', { settingCount: Object.keys(payload.settings.appSettings).length });
      }),
  });

  return {
    themePreference: payload.settings.themePreference,
    accountCount: payload.accounts.length,
    categoryCount: payload.categories.length,
    quickTemplateCount: payload.quickTemplates.length,
    transactionCount: payload.transactions.length,
  };
}

/**
 * 一键恢复“上一次覆盖前”的本机回滚点。恢复前会把当前账本再保存为新的回滚点，便于来回切换。
 */
export async function restoreLedgerRollback(db: SqlExecutor): Promise<{
  themePreference: ThemePreference;
  accountCount: number;
  categoryCount: number;
  quickTemplateCount: number;
  transactionCount: number;
}> {
  const raw = await readLedgerRollbackPayload(db);
  if (!raw) {
    throw new Error('没有可恢复的本机回滚点');
  }
  const validated = parseAndValidateFullBackup(raw);
  return importFullLedgerBackup(db, validated.payload, {
    source: { channel: 'local', filename: '覆盖前本机回滚点.json' },
  });
}
