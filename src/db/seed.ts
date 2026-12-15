import type { AccountCategory, AccountKind } from '../features/accounts/types';
import { PRESET_CATEGORIES } from '../features/categories/presets';
import { saveLedgerRollbackSnapshot } from '../features/export/rollback';
import { LEDGER_REFERENCING_SETTING_KEYS } from '../features/settings/repository';
import { logInfo, traceWriteOperation, type TraceStep } from '../shared/diagnostics/logger';
import { LEGACY_V2_BACKFILL_PENDING_KEY } from './schema';
import type { SqlExecutor } from './types';

interface DefaultAccountSeed {
  id: string;
  name: string;
  kind: AccountKind;
  category: AccountCategory;
  icon: string;
  color: string;
  sortOrder: number;
}

export const DEFAULT_WALLET_ACCOUNT_ID = 'acc_wallet';
/** 分类种子已完成初始化的持久化版本标记，防止冷启动重复灌入已被用户删除的预设分类 */
export const CATEGORIES_SEEDED_SETTING_KEY = 'categories_seeded_version';
export const CURRENT_CATEGORY_SEED_VERSION = '2';

/**
 * 全新安装或清空账本后的唯一默认账户：「钱包」（现金资产，初始余额 ¥0.00）
 */
export const DEFAULT_ACCOUNTS: readonly DefaultAccountSeed[] = [
  {
    id: DEFAULT_WALLET_ACCOUNT_ID,
    name: '钱包',
    kind: 'asset',
    category: 'cash',
    icon: 'wallet-outline',
    color: '#017853',
    sortOrder: 10,
  },
] as const;

interface CountRow {
  count: number;
}

interface SettingValueRow {
  value: string;
}

export interface DatabaseStats {
  transactionCount: number;
  activeAccountCount: number;
  archivedAccountCount: number;
  activeCategoryCount: number;
}

export interface SeedOptions {
  /** 仅在「清空账本重置」时显式传入，强制恢复全部系统预设分类 */
  forcePresetCategories?: boolean;
  /** 作为更大事件的一步执行时，结果并入外层步骤链而不单独发日志 */
  mergeInto?: TraceStep;
}

async function upsertSetting(
  tx: SqlExecutor,
  key: string,
  value: string,
  updatedAt: string
): Promise<void> {
  await tx.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, updatedAt]
  );
}

/**
 * 在写入或导入完整分类集后标记「预设分类已完成初始化」，确保后续冷启动绝不恢复已删除默认分类。
 */
export async function markCategoriesSeeded(
  tx: SqlExecutor,
  updatedAt: string = new Date().toISOString()
): Promise<void> {
  await upsertSetting(tx, CATEGORIES_SEEDED_SETTING_KEY, CURRENT_CATEGORY_SEED_VERSION, updatedAt);
  await tx.run('DELETE FROM app_settings WHERE key = ?', [LEGACY_V2_BACKFILL_PENDING_KEY]);
}

/**
 * 幂等初始化默认分类与默认账户：
 * - 预设分类仅在「全新空库」「显式清空重置」或「旧版 v1 首次升至 v2+ 一次性补齐」时写入；
 *   一旦已有分类并写入 `categories_seeded_version`，后续冷启动绝不再执行 `INSERT OR IGNORE`，彻底杜绝已删除默认分类被静默恢复；
 * - 默认账户仅在账户表为空时写入唯一的「钱包（¥0.00）」。
 */
export async function seedDefaultData(
  db: SqlExecutor,
  options?: SeedOptions
): Promise<void> {
  const now = new Date().toISOString();
  const forcePresetCategories = options?.forcePresetCategories === true;

  await db.withTransaction(async (tx) => {
    const catCountRow = await tx.getFirst<CountRow>('SELECT COUNT(*) AS count FROM categories');
    const existingCategoryCount = catCountRow?.count ?? 0;

    const seededRow = await tx.getFirst<SettingValueRow>(
      'SELECT value FROM app_settings WHERE key = ?',
      [CATEGORIES_SEEDED_SETTING_KEY]
    );
    const seededVersion = seededRow?.value ?? null;

    const pendingBackfillRow = await tx.getFirst<SettingValueRow>(
      'SELECT value FROM app_settings WHERE key = ?',
      [LEGACY_V2_BACKFILL_PENDING_KEY]
    );
    const needsLegacyV1Backfill = pendingBackfillRow?.value === '1';

    let seedAction: 'fresh_install' | 'force_reset' | 'v1_backfill' | 'skipped' = 'skipped';
    let insertedPresetCount = 0;

    if (forcePresetCategories || existingCategoryCount === 0 || needsLegacyV1Backfill) {
      seedAction = forcePresetCategories
        ? 'force_reset'
        : existingCategoryCount === 0
          ? 'fresh_install'
          : 'v1_backfill';

      for (const cat of PRESET_CATEGORIES) {
        // 二级预设继承上级的停用状态，避免在已停用一级下冒出启用的二级
        const res = await tx.run(
          `INSERT OR IGNORE INTO categories (id, name, type, icon, color, parent_id, is_system, is_archived, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, COALESCE((SELECT is_archived FROM categories WHERE id = ?), 0), ?, ?)`,
          [
            cat.id,
            cat.name,
            cat.type,
            cat.icon,
            cat.color,
            cat.parentId,
            cat.parentId,
            cat.sortOrder,
            now,
          ]
        );
        insertedPresetCount += res.changes;
      }

      await markCategoriesSeeded(tx, now);
    } else if (seededVersion !== CURRENT_CATEGORY_SEED_VERSION) {
      // 老用户（v2.0.0 及之前已有分类数据）首次升至本版：直接补记种子完成标记，绝不把已删默认分类重新灌回
      await markCategoriesSeeded(tx, now);
    }

    const accCount = await tx.getFirst<CountRow>('SELECT COUNT(*) AS count FROM accounts');
    let seededDefaultAccount = false;
    if ((accCount?.count ?? 0) === 0) {
      for (const acc of DEFAULT_ACCOUNTS) {
        await tx.run(
          `INSERT INTO accounts (
             id, name, kind, category, template_type, balance_cents, include_in_net_worth,
             icon, color, note, is_archived, sort_order, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'funds', 0, 1, ?, ?, '', 0, ?, ?, ?)`,
          [acc.id, acc.name, acc.kind, acc.category, acc.icon, acc.color, acc.sortOrder, now, now]
        );
      }
      seededDefaultAccount = true;
    }

    const afterCatRow = await tx.getFirst<CountRow>('SELECT COUNT(*) AS count FROM categories');
    const afterCategoryCount = afterCatRow?.count ?? existingCategoryCount;

    if (options?.mergeInto) {
      options.mergeInto('恢复默认分类与账户', { seedAction, insertedPresetCount, seededDefaultAccount });
    } else if (seedAction === 'skipped') {
      logInfo('db', 'seed_categories_skipped', '分类已初始化，启动跳过预设分类灌入', {
        existingCategoryCount,
        previousSeededVersion: seededVersion,
        seededDefaultAccount,
      });
    } else {
      logInfo('db', `seed_categories_${seedAction}`, '执行预设分类初始化', {
        existingCategoryCount,
        insertedPresetCount,
        afterCategoryCount,
        seededDefaultAccount,
      });
    }
  });
}

/**
 * 清空账本：删除全部明细与快捷模板，账户重置为唯一的「钱包（¥0.00）」，分类恢复为系统预设分类；
 * 同时清除引用账户 / 分类 / 明细的预算、周期与报销配置，避免指向已删除的数据。
 * 全程单事务，失败整体回滚。
 */
export async function resetDatabase(db: SqlExecutor): Promise<void> {
  let before: DatabaseStats | null = null;
  let after: DatabaseStats | null = null;
  await traceWriteOperation({
    module: 'db',
    event: 'database_reset',
    message: '清空账本并重置默认数据',
    level: 'warn',
    context: () => ({ before, after }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        await saveLedgerRollbackSnapshot(tx, new Date(), { allowSkipOversize: true });
        before = await getDatabaseStats(tx);
        await tx.run('DELETE FROM transactions');
        await tx.run('DELETE FROM quick_templates');
        await tx.run('DELETE FROM accounts');
        await tx.run('DELETE FROM categories');
        step('清空账本数据');
        for (const key of [CATEGORIES_SEEDED_SETTING_KEY, ...LEDGER_REFERENCING_SETTING_KEYS]) {
          await tx.run('DELETE FROM app_settings WHERE key = ?', [key]);
        }
        step('清除引用账本的配置', { keys: LEDGER_REFERENCING_SETTING_KEYS });
        await seedDefaultData(tx, { forcePresetCategories: true, mergeInto: step });
        after = await getDatabaseStats(tx);
      }),
  });
}

/**
 * 读取本地账本数据统计（用于清空账本安全核对与概览）
 */
export async function getDatabaseStats(db: SqlExecutor): Promise<DatabaseStats> {
  const [txRow, activeAccRow, archivedAccRow, activeCatRow] = await Promise.all([
    db.getFirst<CountRow>('SELECT COUNT(*) AS count FROM transactions'),
    db.getFirst<CountRow>('SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 0'),
    db.getFirst<CountRow>('SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 1'),
    db.getFirst<CountRow>('SELECT COUNT(*) AS count FROM categories WHERE is_archived = 0'),
  ]);

  return {
    transactionCount: txRow?.count ?? 0,
    activeAccountCount: activeAccRow?.count ?? 0,
    archivedAccountCount: archivedAccRow?.count ?? 0,
    activeCategoryCount: activeCatRow?.count ?? 0,
  };
}
