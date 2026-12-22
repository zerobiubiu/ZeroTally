import { useEffect, useState } from 'react';
import type { SqlExecutor } from '../../../db/types';
import { getTodayIsoDate } from '../../../shared/date/date';
import { getReconciliationStatusSummary } from '../../accounts/reconciliation';
import { getBudgetConfig } from '../../budgets';
import { getCloudBackupStatusSummary, type CloudBackupStatusSummary } from '../../cloud-backup';
import { getBaseCurrency } from '../../currency';
import { isBackupEncryptionEnabled } from '../../export';
import { getPendingRecurringCount } from '../../recurring';
import { getReimbursementStatusSummary } from '../../reimbursement';
import { getDailyReminderConfig } from '../../reminders';
import { getLatestStatementBatch } from '../../statement-import';

export interface SettingsStatusSummaries {
  statementImport?: string;
  reconciliation?: string;
  currency?: string;
  budgets?: string;
  recurring?: string;
  reimbursement?: string;
  cloudBackup?: string;
  backupProtection?: string;
  reminders?: string;
}

function relativeTime(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60_000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  return `${Math.floor(diffHour / 24)} 天前`;
}

export function formatCloudBackupStatus(
  summary: CloudBackupStatusSummary,
  nowMs: number = Date.now()
): string {
  if (!summary.configured) return '未配置';
  if (summary.pending) return '待同步';
  if (summary.lastStatus === 'error') return '同步失败';
  if (summary.lastBackupAt) {
    const rel = relativeTime(summary.lastBackupAt, nowMs);
    return rel ? `已同步 · ${rel}` : '已同步';
  }
  return '待同步';
}

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}

/** 聚合各 feature 只读公开门面，为设置抽屉提供轻量状态摘要 */
export function useSettingsStatusSummaries(
  db: SqlExecutor,
  revision: number
): SettingsStatusSummaries {
  const [summaries, setSummaries] = useState<SettingsStatusSummaries>({});

  useEffect(() => {
    let active = true;
    const todayIso = getTodayIsoDate();
    void Promise.all([
      safe(getLatestStatementBatch(db), null),
      safe(getReconciliationStatusSummary(db), { latestCheckedAt: null, daysSince: null }),
      safe(getBudgetConfig(db), null),
      safe(getPendingRecurringCount(db, todayIso), 0),
      safe(getReimbursementStatusSummary(db), { enabled: false, pendingCount: 0 }),
      safe(getCloudBackupStatusSummary(db), null),
      safe(isBackupEncryptionEnabled(db), false),
      safe(getDailyReminderConfig(db), null),
      safe(getBaseCurrency(db), null),
    ]).then(([batch, recon, budget, recurringCount, reimbursement, cloud, encrypted, reminder, baseCurrency]) => {
      if (!active) return;
      setSummaries({
        statementImport: batch
          ? `最近 ${batch.importedAt.slice(5, 10).replace('-', '/')}`
          : '暂无记录',
        reconciliation:
          recon.daysSince === null
            ? '尚未对账'
            : recon.daysSince === 0
              ? '今日已对账'
              : `${recon.daysSince} 天前对账`,
        currency: baseCurrency ? `基准 ${baseCurrency}` : undefined,
        budgets: budget ? (budget.enabled ? '已开启' : '未开启') : undefined,
        recurring: recurringCount > 0 ? `${recurringCount} 笔待入账` : '无待入账',
        reimbursement: reimbursement.enabled
          ? reimbursement.pendingCount > 0
            ? `${reimbursement.pendingCount} 笔待报`
            : '无待报'
          : '未开启',
        cloudBackup: cloud ? formatCloudBackupStatus(cloud) : undefined,
        backupProtection: encrypted ? '已加密' : '明文',
        reminders: reminder
          ? reminder.enabled
            ? `每日 ${String(reminder.hour).padStart(2, '0')}:${String(reminder.minute).padStart(2, '0')}`
            : '关'
          : undefined,
      });
    });
    return () => {
      active = false;
    };
  }, [db, revision]);

  return summaries;
}
