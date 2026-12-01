import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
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

/**
 * 允许随全量备份导出/恢复的非敏感配置键白名单：
 * 不包含 PIN 哈希（仅存 SecureStore）与任何云盘密码/Token（存 SecureStore）。
 */
export const EXPORTABLE_SETTING_KEYS: readonly string[] = [
  THEME_PREFERENCE_KEY,
  DIAGNOSTICS_CONFIG_KEY,
  CLOUD_BACKUP_CONFIG_KEY,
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
 * 从任意输入中提取合法可备份配置项：仅保留白名单键与字符串值（不限长度，备份必须完整）。
 */
export function filterExportableAppSettings(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (EXPORTABLE_SETTING_KEY_SET.has(key) && typeof value === 'string') {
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
    const channel = (raw: unknown): Record<string, unknown> => {
      const c = (raw ?? {}) as Record<string, unknown>;
      const identity = [c.serverUrl, c.username, c.clientId, c.accountEmail, c.folderId];
      return {
        enabled: c.enabled,
        configured: identity.some((item) => typeof item === 'string' && item.length > 0),
        connectionFingerprint: computeJsonChecksum(identity.map((item) => item ?? null)),
        remoteDirectory: c.remoteDirectory ?? null,
        allowInsecureHttp: c.allowInsecureHttp ?? null,
        lastBackupAt: c.lastBackupAt ?? null,
        lastStatus: c.lastStatus ?? null,
        lastError: c.lastError ?? null,
      };
    };
    return {
      present: true,
      autoBackupEnabled: obj.autoBackupEnabled,
      maxSnapshots: obj.maxSnapshots,
      webdav: channel(obj.webdav),
      googleDrive: channel(obj.googleDrive),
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
