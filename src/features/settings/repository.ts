import type { SqlExecutor } from '../../db/types';
import { isCurrencyCode } from '../../shared/currency/currency';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import {
  BASE_CURRENCY_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
  FX_RATES_SETTING_KEY,
} from '../currency/rules';
import {
  DEFAULT_DIAGNOSTIC_CLEANUP_POLICY,
  normalizeDiagnosticConfig,
  type DiagnosticConfig,
  type DiagnosticModule,
} from '../../shared/diagnostics/types';
import { computeJsonChecksum } from '../../shared/integrity/checksum';
import type { ThemePreference } from '../../theme/theme-context';

const THEME_PREFERENCE_KEY = 'theme_preference';
export const DIAGNOSTICS_CONFIG_KEY = 'diagnostics_config';
const CLOUD_BACKUP_CONFIG_KEY = 'cloud_backup_config';
export const SETTLE_CATEGORY_MEMORY_KEY = 'settle_category_memory_v1';
export const REFUND_ACCOUNTING_MODE_KEY = 'refund_accounting_mode';
export const LEDGER_ROW_NOTE_SETTING_KEY = 'ledger_row_note_enabled';
export const HAPTICS_SETTING_KEY = 'haptics_enabled';
export const CONTEXTUAL_TIPS_SETTING_KEY = 'contextual_tips_seen_v1';

export type RefundAccountingMode = 'income' | 'offset';

function isRefundAccountingMode(value: string | null): value is RefundAccountingMode {
  return value === 'income' || value === 'offset';
}

/**
 * 允许随全量备份导出/恢复的非敏感账本与偏好配置键白名单：
 * - 不包含 PIN 哈希与云盘密码/Token（仅存 SecureStore）；
 * - 不包含本机设备专属安全与云连接配置（cloud_backup_config、privacy_security_config_v1），
 *   避免导入旧备份或外部备份静默关闭本机应用锁、清空或劫持本机云备份点。
 */
export const EXPORTABLE_SETTING_KEYS: readonly string[] = [
  THEME_PREFERENCE_KEY,
  DIAGNOSTICS_CONFIG_KEY,
  'budget_config_v1',
  'recurring_plans_v1',
  'reimbursement_config_v1',
  'reimbursement_records_v1',
  'daily_reminder_config_v1',
  'onboarding_tips_seen_v1',
  'categories_seeded_version',
  SETTLE_CATEGORY_MEMORY_KEY,
  'category_recent_icons_v1',
  'statement_batches_v1',
  'reconciliation_history_v1',
  REFUND_ACCOUNTING_MODE_KEY,
  LEDGER_ROW_NOTE_SETTING_KEY,
  HAPTICS_SETTING_KEY,
  CONTEXTUAL_TIPS_SETTING_KEY,
  BASE_CURRENCY_SETTING_KEY,
  FX_RATES_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
];

const EXPORTABLE_SETTING_KEY_SET = new Set(EXPORTABLE_SETTING_KEYS);

/** 必须为合法 JSON 对象或数组的可备份配置键 */
const JSON_OBJECT_OR_ARRAY_SETTING_KEYS = new Set<string>([
  DIAGNOSTICS_CONFIG_KEY,
  'budget_config_v1',
  'recurring_plans_v1',
  'reimbursement_config_v1',
  'reimbursement_records_v1',
  'daily_reminder_config_v1',
  'onboarding_tips_seen_v1',
  SETTLE_CATEGORY_MEMORY_KEY,
  'category_recent_icons_v1',
  'statement_batches_v1',
  'reconciliation_history_v1',
  CONTEXTUAL_TIPS_SETTING_KEY,
  FX_RATES_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
]);

/** 单条可导入配置值长度硬上限（8 MiB），兼顾长周期大量报销/周期配置完整往返并阻断畸形超大文本 */
const MAX_IMPORTABLE_SETTING_VALUE_LENGTH = 8 * 1024 * 1024;

/**
 * 引用账本实体 ID 的配置键：全量导入替换账户/分类/明细前必须清空，
 * 避免旧配置指向已不存在的账户、分类或交易。
 */
export const LEDGER_REFERENCING_SETTING_KEYS: readonly string[] = [
  'budget_config_v1',
  'recurring_plans_v1',
  'reimbursement_config_v1',
  'reimbursement_records_v1',
  SETTLE_CATEGORY_MEMORY_KEY,
  'statement_batches_v1',
  'reconciliation_history_v1',
];

/**
 * 从任意输入中提取合法可备份配置项：
 * 仅保留白名单键、字符串值、长度上限内且 JSON 配置键可合法解析的条目。
 */
export function filterExportableAppSettings(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      !EXPORTABLE_SETTING_KEY_SET.has(key) ||
      typeof value !== 'string' ||
      value.length > MAX_IMPORTABLE_SETTING_VALUE_LENGTH ||
      (key === REFUND_ACCOUNTING_MODE_KEY && !isRefundAccountingMode(value)) ||
      (key === BASE_CURRENCY_SETTING_KEY && !isCurrencyCode(value))
    ) {
      continue;
    }
    if (JSON_OBJECT_OR_ARRAY_SETTING_KEYS.has(key)) {
      try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object') {
          continue;
        }
      } catch {
        continue;
      }
    }
    out[key] = value;
  }
  return out;
}

/**
 * 读取全部可备份配置（用于全量导出与云备份产物）。
 */
export async function readExportableAppSettings(db: SqlExecutor): Promise<Record<string, string>> {
  const placeholders = EXPORTABLE_SETTING_KEYS.map(() => '?').join(', ');
  const rows = await db.getAll<{ key: string; value: string }>(
    `SELECT key, value FROM app_settings WHERE key IN (${placeholders})`,
    [...EXPORTABLE_SETTING_KEYS]
  );
  const out: Record<string, string> = {};
  for (const row of rows) {
    out[row.key] = row.value;
  }
  return out;
}

export const DEFAULT_DIAGNOSTIC_CONFIG: DiagnosticConfig = {
  unlocked: false,
  enabled: true,
  ...DEFAULT_DIAGNOSTIC_CLEANUP_POLICY,
};

interface SettingRow {
  value: string;
}

export async function getAppSetting(db: SqlExecutor, key: string): Promise<string | null> {
  const row = await db.getFirst<SettingRow>('SELECT value FROM app_settings WHERE key = ?', [key]);
  return row ? row.value : null;
}

/**
 * 配置写入诊断快照：完整记录配置值，保证前后状态可复现（敏感键由诊断引擎统一遮罩）；
 * 唯独云备份连接信息（服务器、账号、客户端 ID、邮箱）不落明文，只记是否填写与指纹，供识别「是否变更」。
 */
function snapshotSettingValue(key: string, value: string | null): Record<string, unknown> {
  if (value === null) {
    return { present: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { present: true, value };
  }
  if (Array.isArray(parsed)) {
    return { present: true, count: parsed.length, items: parsed };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { present: true, value };
  }
  const obj = parsed as Record<string, unknown>;
  if (key === CLOUD_BACKUP_CONFIG_KEY) {
    const summarizeEndpoint = (raw: unknown): Record<string, unknown> => {
      const c = (raw ?? {}) as Record<string, unknown>;
      const identity = [c.serverUrl, c.username, c.clientId, c.accountEmail, c.folderId];
      return {
        id: c.id ?? null,
        provider: c.provider ?? null,
        enabled: c.enabled,
        configured: identity.some((item) => typeof item === 'string' && item.length > 0),
        connectionFingerprint: computeJsonChecksum(identity.map((item) => item ?? null)),
        remoteDirectory: c.remoteDirectory ?? null,
        folderName: c.folderName ?? null,
        allowInsecureHttp: c.allowInsecureHttp ?? null,
        lastBackupAt: c.lastBackupAt ?? null,
        lastStatus: c.lastStatus ?? null,
        lastError: c.lastError ?? null,
      };
    };
    if (Array.isArray(obj.endpoints)) {
      return {
        present: true,
        endpointCount: obj.endpoints.length,
        endpoints: obj.endpoints.map(summarizeEndpoint),
      };
    }
    return {
      present: true,
      webdav: summarizeEndpoint(obj.webdav),
      googleDrive: summarizeEndpoint(obj.googleDrive),
    };
  }
  return { present: true, ...obj };
}

export interface SetAppSettingOptions {
  /** 诊断归属模块（缺省 settings）：各业务配置写入记入自己的模块枚举 */
  module?: DiagnosticModule;
  /** 诊断事件名（缺省 app_setting_written） */
  event?: string;
  /** 作为更大事件的一步写入，前后状态并入外层步骤链 */
  mergeInto?: TraceStep;
  /** 静默写入：批量导入等外层已聚合单事件时避免逐键重复发日志 */
  silent?: boolean;
}

export async function setAppSetting(
  db: SqlExecutor,
  key: string,
  value: string,
  updatedAt: string = new Date().toISOString(),
  options?: SetAppSettingOptions
): Promise<void> {
  if (options?.silent) {
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, value, updatedAt]
    );
    return;
  }

  let beforeValue: string | null = null;
  await traceWriteOperation({
    module: options?.module ?? 'settings',
    event: options?.event ?? 'app_setting_written',
    message: '写入应用配置',
    mergeInto: options?.mergeInto,
    context: () => ({
      key,
      before: snapshotSettingValue(key, beforeValue),
      after: snapshotSettingValue(key, value),
    }),
    run: async (step) => {
      beforeValue = await getAppSetting(db, key);
      step('读取旧配置', { key, existed: beforeValue !== null });
      await db.run(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, value, updatedAt]
      );
      step('写入配置行', { key, valueLength: value.length });
    },
  });
}

export async function getThemePreferenceSetting(db: SqlExecutor): Promise<ThemePreference> {
  const raw = await getAppSetting(db, THEME_PREFERENCE_KEY);
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

/** 仅改变收支统计，未设置或配置无效时按退款到账日计入收入。 */
export async function getRefundAccountingMode(db: SqlExecutor): Promise<RefundAccountingMode> {
  const raw = await getAppSetting(db, REFUND_ACCOUNTING_MODE_KEY);
  return isRefundAccountingMode(raw) ? raw : 'income';
}

export async function setRefundAccountingMode(
  db: SqlExecutor,
  mode: RefundAccountingMode,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<void> {
  await setAppSetting(db, REFUND_ACCOUNTING_MODE_KEY, mode, updatedAt, {
    event: 'refund_accounting_mode_updated',
    ...options,
  });
}

/** 明细行是否在左下槽展示备注摘要（默认开启，可关闭回到极简 2×2） */
export async function getLedgerRowNoteSetting(db: SqlExecutor): Promise<boolean> {
  return (await getAppSetting(db, LEDGER_ROW_NOTE_SETTING_KEY)) !== '0';
}

export async function setLedgerRowNoteSetting(
  db: SqlExecutor,
  enabled: boolean,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<void> {
  await setAppSetting(db, LEDGER_ROW_NOTE_SETTING_KEY, enabled ? '1' : '0', updatedAt, {
    event: 'ledger_row_note_updated',
    ...options,
  });
}

/** 全局触感反馈开关（默认开启） */
export async function getHapticsEnabledSetting(db: SqlExecutor): Promise<boolean> {
  return (await getAppSetting(db, HAPTICS_SETTING_KEY)) !== '0';
}

export async function setHapticsEnabledSetting(
  db: SqlExecutor,
  enabled: boolean,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<void> {
  await setAppSetting(db, HAPTICS_SETTING_KEY, enabled ? '1' : '0', updatedAt, {
    event: 'haptics_enabled_updated',
    ...options,
  });
}

export async function setThemePreferenceSetting(
  db: SqlExecutor,
  preference: ThemePreference,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<void> {
  await setAppSetting(db, THEME_PREFERENCE_KEY, preference, updatedAt, {
    event: 'theme_preference_updated',
    ...options,
  });
}

export async function getDiagnosticConfig(db: SqlExecutor): Promise<DiagnosticConfig> {
  const raw = await getAppSetting(db, DIAGNOSTICS_CONFIG_KEY);
  if (!raw) {
    return { ...DEFAULT_DIAGNOSTIC_CONFIG };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DiagnosticConfig>;
    return normalizeDiagnosticConfig(parsed);
  } catch {
    return { ...DEFAULT_DIAGNOSTIC_CONFIG };
  }
}

export async function setDiagnosticConfig(
  db: SqlExecutor,
  config: DiagnosticConfig,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<void> {
  await setAppSetting(db, DIAGNOSTICS_CONFIG_KEY, JSON.stringify(config), updatedAt, {
    module: 'diagnostics',
    event: 'config_updated',
    ...options,
  });
}

/** 平账生成记录时的最近所选分类记忆（收入 / 支出分别记忆） */
export interface SettleCategoryMemory {
  incomeCategoryId: string | null;
  expenseCategoryId: string | null;
}

export function parseSettleCategoryMemory(raw: string | null): SettleCategoryMemory {
  if (!raw) {
    return { incomeCategoryId: null, expenseCategoryId: null };
  }
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    return {
      incomeCategoryId:
        typeof obj.incomeCategoryId === 'string' && obj.incomeCategoryId.trim()
          ? obj.incomeCategoryId.trim()
          : null,
      expenseCategoryId:
        typeof obj.expenseCategoryId === 'string' && obj.expenseCategoryId.trim()
          ? obj.expenseCategoryId.trim()
          : null,
    };
  } catch {
    return { incomeCategoryId: null, expenseCategoryId: null };
  }
}

export async function getSettleCategoryMemory(db: SqlExecutor): Promise<SettleCategoryMemory> {
  return parseSettleCategoryMemory(await getAppSetting(db, SETTLE_CATEGORY_MEMORY_KEY));
}

export async function saveSettleCategoryMemory(
  db: SqlExecutor,
  patch: Partial<SettleCategoryMemory>,
  updatedAt?: string,
  options?: SetAppSettingOptions
): Promise<SettleCategoryMemory> {
  const current = await getSettleCategoryMemory(db);
  const next: SettleCategoryMemory = {
    incomeCategoryId:
      patch.incomeCategoryId !== undefined ? patch.incomeCategoryId : current.incomeCategoryId,
    expenseCategoryId:
      patch.expenseCategoryId !== undefined ? patch.expenseCategoryId : current.expenseCategoryId,
  };
  await setAppSetting(db, SETTLE_CATEGORY_MEMORY_KEY, JSON.stringify(next), updatedAt, {
    event: 'settle_category_memory_updated',
    ...options,
  });
  return next;
}
