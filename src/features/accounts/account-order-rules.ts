/**
 * 记账账户条排序纯规则：
 * - 近 90 天有使用记录的常用账户优先于未使用账户；
 * - 同档内严格按资产页手动 sortOrder 升序排列（让资产拖拽排序立即可见），再按名称稳定兜底。
 * 只影响记账选择条的呈现顺序，不改任何 selectedAccountId 推导（分类记忆 / 编辑回填 / 转账槽位不动）。
 * 资产页展示顺序仍按手动 sortOrder，两套口径互不影响。
 */

/** 常用度统计窗口（天）：与快捷推荐的 30 天口径不同，账户条取更长窗口降低偶发单笔扰动 */
export const ACCOUNT_USAGE_WINDOW_DAYS = 90;

export interface RecordingOrderableAccount {
  id: string;
  name: string;
  sortOrder: number;
}

/**
 * 按「近 90 天有使用优先 → 资产手动 sortOrder 升序 → 名称字典序」稳定排序（不修改入参数组）。
 * usageCounts 缺失的账户按 0 次处理。
 */
export function orderAccountsForRecording<T extends RecordingOrderableAccount>(
  accounts: readonly T[],
  usageCounts: Readonly<Record<string, number>>
): T[] {
  return [...accounts].sort((a, b) => {
    const usedA = (usageCounts[a.id] ?? 0) > 0 ? 1 : 0;
    const usedB = (usageCounts[b.id] ?? 0) > 0 ? 1 : 0;
    if (usedA !== usedB) {
      return usedB - usedA;
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
}