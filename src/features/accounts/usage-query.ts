/**
 * 记账账户条常用度只读聚合：直接参数化查询 transactions 表（近 N 天按账户参与次数计数）。
 * 架构边界说明：accounts 模块不 import transactions 模块；本文件与 quick-record/repository
 * 的推荐聚合同形态，以只读 SQL 直查共享表，避免模块反向依赖。
 * 计入口径：expense / income / refund 记 account_id；transfer / repayment 两端（account_id 与 to_account_id）均计；
 * 排除 adjustment（建户期初 / 平账 / 利息入账不代表主动记账常用度）。
 */
import type { SqlExecutor } from '../../db/types';
import { getTodayIsoDate } from '../../shared/date/date';

interface UsageRow {
  account_id: string;
  usage_count: number;
}

/** 统计 [sinceIsoDate, untilIsoDate] 区间内各账户的记账参与次数（默认截止今天，排除未来日期流水与调账） */
export async function countAccountUsage(
  db: SqlExecutor,
  sinceIsoDate: string,
  untilIsoDate: string = getTodayIsoDate()
): Promise<Record<string, number>> {
  const rows = await db.getAll<UsageRow>(
    `SELECT account_id, SUM(usage_count) AS usage_count
     FROM (
       SELECT account_id, COUNT(*) AS usage_count
       FROM transactions
       WHERE occurred_on >= ? AND occurred_on <= ? AND type != 'adjustment'
       GROUP BY account_id
       UNION ALL
       SELECT to_account_id AS account_id, COUNT(*) AS usage_count
       FROM transactions
       WHERE occurred_on >= ? AND occurred_on <= ? AND type != 'adjustment' AND to_account_id IS NOT NULL
       GROUP BY to_account_id
     )
     GROUP BY account_id`,
    [sinceIsoDate, untilIsoDate, sinceIsoDate, untilIsoDate]
  );

  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.account_id] = row.usage_count;
  }
  return counts;
}