/**
 * 诊断时间线纯过滤规则：级别 × 模块组合过滤与「实际出现过的模块」选项派生（零 UI 依赖）。
 * 模块选项按 DIAGNOSTIC_MODULES 枚举顺序排列，只展示缓冲区中实际出现过的模块。
 */
import { DIAGNOSTIC_MODULES } from './types';
import type { DiagnosticEntry, DiagnosticLevel } from './types';

export type DiagnosticLevelFilter = 'all' | DiagnosticLevel;

/** 级别 × 模块组合过滤（'all' 表示该维度不过滤），保持条目原始时间顺序 */
export function filterDiagnosticEntries(
  entries: readonly DiagnosticEntry[],
  level: DiagnosticLevelFilter,
  module: string
): DiagnosticEntry[] {
  return entries.filter(
    (item) =>
      (level === 'all' || item.level === level) && (module === 'all' || item.module === module)
  );
}

/** 缓冲区中实际出现过的模块列表，按统一枚举顺序去重返回，供模块筛选胶囊渲染 */
export function listPresentDiagnosticModules(entries: readonly DiagnosticEntry[]): string[] {
  const present = new Set(entries.map((item) => item.module));
  const ordered: string[] = DIAGNOSTIC_MODULES.filter((mod) => present.has(mod));
  // 兼容历史日志中可能残留的枚举外模块名，仍可选择过滤
  for (const mod of present) {
    if (!ordered.includes(mod)) {
      ordered.push(mod);
    }
  }
  return ordered;
}
