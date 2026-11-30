/**
 * 记账账户条排序纯规则：近 90 天常用度优先，次数相同按手动 sortOrder 升序，再按名称稳定兜底。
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
 * 按「常用度降序 → sortOrder 升序 → 名称字典序」稳定排序（不修改入参数组）。
 * usageCounts 缺失的账户按 0 次处理。
 */
export function orderAccountsForRecording<T extends RecordingOrderableAccount>(
  accounts: readonly T[],
  usageCounts: Readonly<Record<string, number>>
): T[] {
  return [...accounts].sort((a, b) => {
    const usageA = usageCounts[a.id] ?? 0;
    const usageB = usageCounts[b.id] ?? 0;
    if (usageA !== usageB) {
      return usageB - usageA;
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
}