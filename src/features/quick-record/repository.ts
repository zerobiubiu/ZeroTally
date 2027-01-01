import type { SqlExecutor } from '../../db/types';
import { normalizeCurrencyCode } from '../../shared/currency/currency';
import type { RecommendationWindow, StarterQuickTemplateContext } from './recommendation-rules';
import type {
  QuickRecommendationCandidate,
  QuickRecordButtonItem,
  QuickRecordType,
  QuickTemplate,
} from './types';

interface QuickTemplateRow {
  id: string;
  name: string;
  type: QuickRecordType;
  amount_cents: number;
  category_id: string;
  account_id: string;
  note: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface QuickTemplateJoinRow extends QuickTemplateRow {
  category_name: string;
  category_icon: string;
  category_color: string;
  account_name: string;
  account_currency: string;
}

interface RecommendedQuickRow {
  type: QuickRecordType;
  amount_cents: number;
  category_id: string;
  category_name: string;
  category_icon: string;
  category_color: string;
  account_id: string;
  account_name: string;
  account_currency: string;
  usage_count: number;
  recent_count: number;
  mid_count: number;
  last_occurred_on: string;
}

interface StarterCategoryRow {
  id: string;
  name: string;
  icon: string;
  color: string;
}

interface StarterAccountRow {
  id: string;
  name: string;
  currency: string;
}

interface MaxSortRow {
  max_order: number | null;
}

function mapTemplateRow(row: QuickTemplateRow): QuickTemplate {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    accountId: row.account_id,
    note: row.note,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function findAllQuickTemplates(db: SqlExecutor): Promise<QuickTemplate[]> {
  const rows = await db.getAll<QuickTemplateRow>(
    'SELECT * FROM quick_templates ORDER BY sort_order ASC, created_at ASC, id ASC'
  );
  return rows.map(mapTemplateRow);
}

export async function findQuickTemplateById(
  db: SqlExecutor,
  id: string
): Promise<QuickTemplate | null> {
  const row = await db.getFirst<QuickTemplateRow>('SELECT * FROM quick_templates WHERE id = ?', [
    id,
  ]);
  return row ? mapTemplateRow(row) : null;
}

// 展示与排序共用同一可用性条件。排序时还需保留暂不可见模板所在的位置。
const TEMPLATE_SOURCE = `FROM quick_templates q
  INNER JOIN categories c ON c.id = q.category_id
  INNER JOIN accounts a ON a.id = q.account_id`;
const TEMPLATE_ACTIVE = `c.is_archived = 0 AND a.is_archived = 0 AND a.is_selectable = 1
  AND a.template_type NOT IN ('debt', 'lent')
  AND (q.type = 'income' OR a.template_type != 'investment')`;
const TEMPLATE_ORDER = 'ORDER BY q.sort_order ASC, q.created_at ASC, q.id ASC';

export function findQuickTemplateOrder(db: SqlExecutor) {
  return db.getAll<{ id: string; sortOrder: number; active: number }>(
    `SELECT q.id, q.sort_order AS sortOrder, (${TEMPLATE_ACTIVE}) AS active
     ${TEMPLATE_SOURCE} ${TEMPLATE_ORDER}`
  );
}

/** 查询当前所有可用（对应分类未停用，账户未归档且可选）的自定义快捷模板展示列表 */
export async function findActiveQuickTemplateButtons(
  db: SqlExecutor
): Promise<QuickRecordButtonItem[]> {
  const rows = await db.getAll<QuickTemplateJoinRow>(
    `SELECT
       q.*,
       c.name AS category_name,
       c.icon AS category_icon,
       c.color AS category_color,
       a.name AS account_name,
       a.currency AS account_currency
     ${TEMPLATE_SOURCE}
     WHERE ${TEMPLATE_ACTIVE}
     ${TEMPLATE_ORDER}`
  );
  return rows.map((row) => ({
    id: row.id,
    source: 'template',
    name: row.name,
    type: row.type,
    amountCents: row.amount_cents,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryIcon: row.category_icon,
    categoryColor: row.category_color,
    accountId: row.account_id,
    accountName: row.account_name,
    currency: normalizeCurrencyCode(row.account_currency),
    note: row.note,
  }));
}

/**
 * 聚合推荐窗口内活跃收支流水，按「类型 + 分类 + 金额 + 账户」四元组输出频次与分档次数（只读 transactions 表）。
 * - 窗口起止均含边界，截止今天，排除未来日期流水、手续费与平账记录；
 * - recent_count 统计近 7 天（含今天），mid_count 统计 8–14 天前，其余为窗口早期；
 * - 是否常用、加权排名、模板覆盖剔除与去重均由 recommendation-rules 纯规则统一判定。
 */
export async function findRecommendedQuickCandidates(
  db: SqlExecutor,
  window: RecommendationWindow
): Promise<QuickRecommendationCandidate[]> {
  const rows = await db.getAll<RecommendedQuickRow>(
    `SELECT
       t.type,
       t.amount_cents,
       t.category_id,
       c.name AS category_name,
       c.icon AS category_icon,
       c.color AS category_color,
       t.account_id,
       a.name AS account_name,
       a.currency AS account_currency,
       COUNT(*) AS usage_count,
       SUM(CASE WHEN t.occurred_on >= ? THEN 1 ELSE 0 END) AS recent_count,
       SUM(CASE WHEN t.occurred_on >= ? AND t.occurred_on < ? THEN 1 ELSE 0 END) AS mid_count,
       MAX(t.occurred_on) AS last_occurred_on
     FROM transactions t
     INNER JOIN categories c ON c.id = t.category_id AND c.is_archived = 0
     INNER JOIN accounts a ON a.id = t.account_id AND a.is_archived = 0 AND a.is_selectable = 1
     WHERE t.type IN ('expense', 'income')
       AND t.occurred_on >= ?
       AND t.occurred_on <= ?
       AND t.fee_of_id IS NULL
       AND t.note NOT LIKE '平账(%'
       AND a.template_type NOT IN ('debt', 'lent')
       AND (t.type = 'income' OR a.template_type != 'investment')
     GROUP BY t.type, t.category_id, t.amount_cents, t.account_id`,
    [
      window.recentStartIso,
      window.midStartIso,
      window.recentStartIso,
      window.sinceIso,
      window.untilIso,
    ]
  );

  return rows.map((row) => ({
    item: {
      id: `rec_${row.type}_${row.category_id}_${row.amount_cents}_${row.account_id}`,
      source: 'recommended',
      name: row.category_name,
      type: row.type,
      amountCents: row.amount_cents,
      categoryId: row.category_id,
      categoryName: row.category_name,
      categoryIcon: row.category_icon,
      categoryColor: row.category_color,
      accountId: row.account_id,
      accountName: row.account_name,
      currency: normalizeCurrencyCode(row.account_currency),
      note: '',
    },
    usageCount: row.usage_count,
    recentCount: row.recent_count,
    midCount: row.mid_count,
    lastOccurredOn: row.last_occurred_on,
  }));
}

/**
 * 读取冷启动推荐模板所需的可用支出分类与首个可选支出账户：
 * - 分类限定未停用的支出预设分类；
 * - 账户按手动排序取首个可选非归档账户，排除欠款/借出与投资理财（与支出推荐限制一致）。
 */
export async function findStarterQuickTemplateContext(
  db: SqlExecutor,
  categoryIds: readonly string[]
): Promise<StarterQuickTemplateContext> {
  const categoriesQuery =
    categoryIds.length === 0
      ? Promise.resolve<StarterCategoryRow[]>([])
      : db.getAll<StarterCategoryRow>(
          `SELECT id, name, icon, color
           FROM categories
           WHERE is_archived = 0
             AND type = 'expense'
             AND id IN (${categoryIds.map(() => '?').join(', ')})`,
          [...categoryIds]
        );
  const [categories, expenseAccount] = await Promise.all([
    categoriesQuery,
    db.getFirst<StarterAccountRow>(
      `SELECT id, name, currency
       FROM accounts
       WHERE is_archived = 0
         AND is_selectable = 1
         AND template_type NOT IN ('debt', 'lent', 'investment')
       ORDER BY sort_order ASC, created_at ASC, id ASC
       LIMIT 1`
    ),
  ]);
  return {
    categories,
    expenseAccount: expenseAccount
      ? {
          id: expenseAccount.id,
          name: expenseAccount.name,
          currency: normalizeCurrencyCode(expenseAccount.currency),
        }
      : null,
  };
}

export async function getNextQuickTemplateSortOrder(db: SqlExecutor): Promise<number> {
  const row = await db.getFirst<MaxSortRow>(
    'SELECT MAX(sort_order) AS max_order FROM quick_templates'
  );
  return (row?.max_order ?? 0) + 10;
}

export async function insertQuickTemplateRow(
  db: SqlExecutor,
  record: QuickTemplate
): Promise<void> {
  await db.run(
    `INSERT INTO quick_templates (
       id, name, type, amount_cents, category_id, account_id, note, sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.name,
      record.type,
      record.amountCents,
      record.categoryId,
      record.accountId,
      record.note,
      record.sortOrder,
      record.createdAt,
      record.updatedAt,
    ]
  );
}

export async function updateQuickTemplateRow(
  db: SqlExecutor,
  record: QuickTemplate
): Promise<number> {
  const res = await db.run(
    `UPDATE quick_templates
     SET name = ?, type = ?, amount_cents = ?, category_id = ?, account_id = ?, note = ?, updated_at = ?
     WHERE id = ?`,
    [
      record.name,
      record.type,
      record.amountCents,
      record.categoryId,
      record.accountId,
      record.note,
      record.updatedAt,
      record.id,
    ]
  );
  return res.changes;
}

export async function updateQuickTemplateSortOrder(
  db: SqlExecutor,
  id: string,
  sortOrder: number,
  updatedAt: string
): Promise<void> {
  await db.run('UPDATE quick_templates SET sort_order = ?, updated_at = ? WHERE id = ?', [
    sortOrder,
    updatedAt,
    id,
  ]);
}

export async function deleteQuickTemplateRow(db: SqlExecutor, id: string): Promise<number> {
  const res = await db.run('DELETE FROM quick_templates WHERE id = ?', [id]);
  return res.changes;
}
