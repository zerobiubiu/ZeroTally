/**
 * 诊断日志类型定义（零业务依赖，仅存于本地环形缓冲区，不上传网络）
 */

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * 统一模块分类枚举（logDiagnostic 的 module 参数按约定只能取这些值，供 UI 过滤与测试断言）。
 * 顺序即诊断页模块筛选胶囊的展示顺序。
 */
export const DIAGNOSTIC_MODULES = [
  'accounts',
  'transactions',
  'quick-record',
  'categories',
  'budgets',
  'recurring',
  'reimbursement',
  'reminders',
  'security',
  'cloud-backup',
  'export',
  'settings',
  'diagnostics',
  'db',
  'app',
] as const;

export type DiagnosticModule = (typeof DIAGNOSTIC_MODULES)[number];

export interface DiagnosticEntry {
  id: string;
  /** ISO-8601 UTC 时间戳 */
  ts: string;
  level: DiagnosticLevel;
  /** 产生日志的功能模块标识，约定取 DIAGNOSTIC_MODULES 枚举值 */
  module: string;
  /** 简短事件代码，如 seed_skipped / category_delete / dialog_keyboard */
  event: string;
  /** 可读中文说明 */
  message: string;
  /** 脱敏后的结构化附加上下文 */
  data?: Record<string, unknown>;
}

/** 自动清理策略：三项上限同时生效，0 表示该维度不限制 */
export interface DiagnosticCleanupPolicy {
  /** 最多保留条目数 */
  maxEntries: number;
  /** 最多保留天数（按条目时间戳） */
  retentionDays: number;
  /** 本地日志文件最大字节容量 */
  maxBytes: number;
}

export interface DiagnosticConfig extends DiagnosticCleanupPolicy {
  /** 是否已在高级设置中显式展示隐藏的诊断日志入口（连点版本号 5 次解锁） */
  unlocked: boolean;
  /** 是否启用本地诊断日志记录（默认全量记录；自动脱敏凭据与卡号，含操作前后状态与金额变化） */
  enabled: boolean;
}

export const DEFAULT_DIAGNOSTIC_CLEANUP_POLICY: DiagnosticCleanupPolicy = {
  maxEntries: 800,
  retentionDays: 30,
  maxBytes: 5 * 1024 * 1024,
};

/** 清理策略可选项（0 = 不限制），供设置页渲染分段/胶囊选择 */
export const DIAGNOSTIC_MAX_ENTRIES_OPTIONS: readonly number[] = [200, 500, 800, 2000, 0];
export const DIAGNOSTIC_RETENTION_DAYS_OPTIONS: readonly number[] = [7, 14, 30, 90, 0];
export const DIAGNOSTIC_MAX_BYTES_OPTIONS: readonly number[] = [
  512 * 1024,
  1024 * 1024,
  2 * 1024 * 1024,
  5 * 1024 * 1024,
  0,
];

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  if (rounded < min) {
    return min;
  }
  return rounded > max ? max : rounded;
}

/**
 * 规范化诊断配置：兼容旧版（无清理策略字段）配置，并夹紧越界数值。
 */
export function normalizeDiagnosticConfig(raw: Partial<DiagnosticConfig> | null): DiagnosticConfig {
  const base = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY;
  return {
    unlocked: raw?.unlocked === true,
    enabled: raw?.enabled !== false,
    maxEntries: clampInt(raw?.maxEntries, base.maxEntries, 0, 50000),
    retentionDays: clampInt(raw?.retentionDays, base.retentionDays, 0, 3650),
    maxBytes: clampInt(raw?.maxBytes, base.maxBytes, 0, 100 * 1024 * 1024),
  };
}

export interface DiagnosticExportSnapshot {
  appVersion: string;
  platform: string;
  osVersion?: string | number;
  schemaVersion: number;
  config: DiagnosticConfig;
  dbStats?: {
    transactionCount: number;
    activeAccountCount: number;
    archivedAccountCount: number;
    activeCategoryCount: number;
  };
  categorySummary?: {
    totalCount: number;
    rootCount: number;
    childCount: number;
    archivedCount: number;
    seededVersion: string | null;
  };
  extra?: Record<string, unknown>;
}