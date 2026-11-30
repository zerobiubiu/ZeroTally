import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import {
  DEFAULT_DIAGNOSTIC_CLEANUP_POLICY,
  normalizeDiagnosticConfig,
  type DiagnosticConfig,
} from '../../shared/diagnostics/types';
import type { ThemePreference } from '../../theme/theme-context';

const THEME_PREFERENCE_KEY = 'theme_preference';
export const DIAGNOSTICS_CONFIG_KEY = 'diagnostics_config';

/**
 * 允许随全量备份导出/恢复的非敏感配置键白名单：
 * 不包含 PIN 哈希（仅存 SecureStore）与任何云盘密码/Token（存 SecureStore）。
 */
export const EXPORTABLE_SETTING_KEYS: readonly string[] = [
  THEME_PREFERENCE_KEY,
  DIAGNOSTICS_CONFIG_KEY,
  'cloud_backup_config',
  'budget_config_v1',
  'recurring_plans_v1',
  'reimbursement_config_v1',
  'reimbursement_records_v1',
  'daily_reminder_config_v1',
  'privacy_security_config_v1',
  'onboarding_tips_seen_v1',
  'categories_seeded_version',
];

const EXPORTABLE_SETTING_KEY_SET = new Set(EXPORTABLE_SETTING_KEYS);
const MAX_SETTING_VALUE_CHARS = 400_000;

/**
 * 引用账本实体 ID 的配置键：全量导入替换账户/分类/明细前必须清空，
 * 避免旧配置指向已不存在的账户、分类或交易。
 */
export const LEDGER_REFERENCING_SETTING_KEYS: readonly string[] = [
  'budget_config_v1',
  'recurring_plans_v1',
  'reimbursement_config_v1',
  'reimbursement_records_v1',
];

/**
 * 从任意输入中提取合法可备份配置项：仅保留白名单键与字符串值，超长值直接丢弃。
 */
export function filterExportableAppSettings(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (EXPORTABLE_SETTING_KEY_SET.has(key) && typeof value === 'string' && value.length <= MAX_SETTING_VALUE_CHARS) {
      out[key] = value;
    }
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
 * 配置写入诊断摘要：已知配置键提取关键字段（金额/开关/时间可记），
 * 未知键只记长度；云备份配置绝不携带服务器地址、用户名等连接信息，凭据本就仅存 SecureStore。
 */
function summarizeSettingValue(key: string, value: string | null): Record<string, unknown> {
  if (value === null) {
    return { present: false };
  }
  const base = { present: true, valueLength: value.length };
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { ...base, value };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ...base, value };
  }
  const obj = parsed as Record<string, unknown>;
  switch (key) {
    case DIAGNOSTICS_CONFIG_KEY:
      return {
        ...base,
        enabled: obj.enabled,
        unlocked: obj.unlocked,
        maxEntries: obj.maxEntries,
        retentionDays: obj.retentionDays,
        maxBytes: obj.maxBytes,
      };
    case 'cloud_backup_config': {
      const channel = (raw: unknown): Record<string, unknown> => {
        const c = (raw ?? {}) as Record<string, unknown>;
        return {
          enabled: c.enabled,
          lastBackupAt: c.lastBackupAt ?? null,
          lastStatus: c.lastStatus ?? null,
        };
      };
      return {
        ...base,
        autoBackupEnabled: obj.autoBackupEnabled,
        maxSnapshots: obj.maxSnapshots,
        webdav: channel(obj.webdav),
        googleDrive: channel(obj.googleDrive),
      };
    }
    case 'budget_config_v1':
      return {
        ...base,
        enabled: obj.enabled,
        monthlyTotalCents: obj.monthlyTotalCents,
        warningPercent: obj.warningPercent,
        categoryBudgetCount: Object.keys((obj.categoryBudgetsCents ?? {}) as object).length,
      };
    case 'recurring_plans_v1':
      return {
        ...base,
        planCount: Array.isArray(parsed) ? parsed.length : 0,
        plans: Array.isArray(parsed)
          ? parsed.map((p) => {
              const plan = p as Record<string, unknown>;
              return {
                id: plan.id,
                kind: plan.kind,
                amountCents: plan.amountCents,
                enabled: plan.enabled,
                autoPost: plan.autoPost,
              };
            })
          : [],
      };
    case 'reimbursement_config_v1':
      return { ...base, enabled: obj.enabled, defaultSettlementMode: obj.defaultSettlementMode };
    case 'reimbursement_records_v1':
      return {
        ...base,
        recordCount: Array.isArray(parsed) ? parsed.length : 0,
        records: Array.isArray(parsed)
          ? parsed.map((r) => {
              const rec = r as Record<string, unknown>;
              return {
                transactionId: rec.transactionId,
                status: rec.status,
                expectedCents: rec.expectedCents,
                settledCents: rec.settledCents,
              };
            })
          : [],
      };
    case 'daily_reminder_config_v1':
      return { ...base, enabled: obj.enabled, hour: obj.hour, minute: obj.minute };
    case 'privacy_security_config_v1':
      return {
        ...base,
        appLockEnabled: obj.appLockEnabled,
        biometricEnabled: obj.biometricEnabled,
        relockTimeoutSeconds: obj.relockTimeoutSeconds,
        preventScreenCapture: obj.preventScreenCapture,
        hideAmountsByDefault: obj.hideAmountsByDefault,
        showAmountPrivacyToggle: obj.showAmountPrivacyToggle,
        hasPin: obj.hasPin,
      };
    case 'onboarding_tips_seen_v1':
      return { ...base, seenCount: Array.isArray(parsed) ? parsed.length : 0 };
    default:
      return { ...base, value };
  }
}

export interface SetAppSettingOptions {
  /** 诊断归属模块（缺省 settings）：各业务配置写入记入自己的模块枚举 */
  module?: string;
  /** 诊断事件名（缺省 app_setting_written） */
  event?: string;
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
    context: () => ({
      key,
      before: summarizeSettingValue(key, beforeValue),
      after: summarizeSettingValue(key, value),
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
