import type { SqlExecutor } from '../../../db/types';
import { getAppSetting, setAppSetting } from '../../settings/repository';
import { assertBackupSize, MAX_BACKUP_BYTES } from '../limits';
import {
  BACKUP_PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  createRandomSalt,
  decryptBackupEnvelope,
  deriveBackupKeyBytes,
  encryptBackupEnvelope,
  encryptKeyCheck,
  parseEncryptedBackupEnvelope,
  verifyKeyCheck,
  type AesGcmBackend,
  type SealedParts,
} from './envelope';
import { getDefaultBackupProtectionRuntime, type BackupProtectionRuntime } from './runtime';

export const BACKUP_PROTECTION_SETTING_KEY = 'backup_protection_config_v1';
const DEVICE_KEY_STORE_KEY = 'zerotally-backup-protection-key-v1';
const MIN_BACKUP_PASSWORD_LENGTH = 8;
const MAX_BACKUP_PASSWORD_LENGTH = 128;

export class BackupPasswordRequiredError extends Error {
  constructor(message = '此备份已加密，请输入备份密码') {
    super(message);
    this.name = 'BackupPasswordRequiredError';
  }
}

export class BackupKeyUnavailableError extends Error {
  constructor(message = '加密备份的设备密钥不可用，请在本机重新设置备份保护') {
    super(message);
    this.name = 'BackupKeyUnavailableError';
  }
}

interface StoredProtectionConfig {
  enabled: boolean;
  saltBase64: string;
  iterations: number;
  check: SealedParts;
}

export interface BackupProtectionStatus {
  enabled: boolean;
  hasDeviceKey: boolean;
}

function isSealedParts(raw: unknown): raw is SealedParts {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.iv === 'string' &&
    typeof obj.ciphertext === 'string' &&
    typeof obj.tag === 'string'
  );
}

function parseStoredConfig(raw: string | null): StoredProtectionConfig | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('备份保护配置损坏，请前往备份保护页面重新设置');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份保护配置损坏，请前往备份保护页面重新设置');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.enabled === false) return null;
  if (
    obj.enabled !== true ||
    typeof obj.saltBase64 !== 'string' ||
    obj.saltBase64.length === 0 ||
    obj.iterations !== BACKUP_PBKDF2_ITERATIONS ||
    !isSealedParts(obj.check)
  ) {
    throw new Error('备份保护配置损坏，请前往备份保护页面重新设置');
  }
  return {
    enabled: true,
    saltBase64: obj.saltBase64,
    iterations: obj.iterations,
    check: obj.check,
  };
}

function resolveRuntime(runtime?: BackupProtectionRuntime): BackupProtectionRuntime {
  return runtime ?? getDefaultBackupProtectionRuntime();
}

function validateNewPassword(password: string): void {
  if (password.length < MIN_BACKUP_PASSWORD_LENGTH) {
    throw new Error(`备份密码至少需要 ${MIN_BACKUP_PASSWORD_LENGTH} 个字符`);
  }
  if (password.length > MAX_BACKUP_PASSWORD_LENGTH) {
    throw new Error(`备份密码不能超过 ${MAX_BACKUP_PASSWORD_LENGTH} 个字符`);
  }
  if (!password.trim()) {
    throw new Error('备份密码不能全为空格');
  }
}

async function persistEnabledConfig(
  db: SqlExecutor,
  key: Uint8Array,
  saltBase64: string,
  runtime: BackupProtectionRuntime
): Promise<void> {
  const check = await encryptKeyCheck(key, runtime.backend);
  const previousKey = await runtime.keyStore.get(DEVICE_KEY_STORE_KEY);
  await runtime.keyStore.set(DEVICE_KEY_STORE_KEY, bytesToBase64(key));
  try {
    const config: StoredProtectionConfig = {
      enabled: true,
      saltBase64,
      iterations: BACKUP_PBKDF2_ITERATIONS,
      check,
    };
    await setAppSetting(
      db,
      BACKUP_PROTECTION_SETTING_KEY,
      JSON.stringify(config),
      undefined,
      { silent: true }
    );
  } catch (err) {
    if (previousKey === null) {
      await runtime.keyStore.remove(DEVICE_KEY_STORE_KEY).catch(() => undefined);
    } else {
      await runtime.keyStore.set(DEVICE_KEY_STORE_KEY, previousKey).catch(() => undefined);
    }
    throw err;
  }
}

async function requireVerifiedCurrentKey(
  db: SqlExecutor,
  currentPassword: string,
  runtime: BackupProtectionRuntime
): Promise<StoredProtectionConfig> {
  const config = parseStoredConfig(await getAppSetting(db, BACKUP_PROTECTION_SETTING_KEY));
  if (!config) throw new Error('尚未启用备份加密');
  const key = deriveBackupKeyBytes(currentPassword, config.saltBase64, config.iterations);
  const valid = await verifyKeyCheck(key, config.check, runtime.backend);
  if (!valid) throw new Error('当前备份密码不正确');
  return config;
}

export async function getBackupProtectionStatus(
  db: SqlExecutor,
  runtime?: BackupProtectionRuntime
): Promise<BackupProtectionStatus> {
  const resolved = resolveRuntime(runtime);
  const raw = await getAppSetting(db, BACKUP_PROTECTION_SETTING_KEY);
  const config = parseStoredConfig(raw);
  if (!config) return { enabled: false, hasDeviceKey: false };
  let hasDeviceKey = false;
  try {
    hasDeviceKey = (await resolved.keyStore.get(DEVICE_KEY_STORE_KEY)) !== null;
  } catch {
    hasDeviceKey = false;
  }
  return { enabled: true, hasDeviceKey };
}

export async function isBackupEncryptionEnabled(
  db: SqlExecutor
): Promise<boolean> {
  const raw = await getAppSetting(db, BACKUP_PROTECTION_SETTING_KEY);
  return parseStoredConfig(raw) !== null;
}

/** 使用独立备份密码创建设备密钥并开启后续本地导出与云端备份加密。 */
export async function enableBackupProtection(
  db: SqlExecutor,
  password: string,
  runtime?: BackupProtectionRuntime
): Promise<void> {
  validateNewPassword(password);
  const resolved = resolveRuntime(runtime);
  const existing = parseStoredConfig(await getAppSetting(db, BACKUP_PROTECTION_SETTING_KEY));
  if (existing) throw new Error('备份加密已开启，请使用“修改密码”');
  const saltBase64 = await createRandomSalt(resolved.backend);
  const key = deriveBackupKeyBytes(password, saltBase64, BACKUP_PBKDF2_ITERATIONS);
  await persistEnabledConfig(db, key, saltBase64, resolved);
}

/** 修改备份密码：新导出的备份使用新密码，历史加密备份仍可由旧密码解密。 */
export async function changeBackupProtectionPassword(
  db: SqlExecutor,
  currentPassword: string,
  newPassword: string,
  runtime?: BackupProtectionRuntime
): Promise<void> {
  validateNewPassword(newPassword);
  if (newPassword === currentPassword) throw new Error('新密码不能与当前备份密码相同');
  const resolved = resolveRuntime(runtime);
  await requireVerifiedCurrentKey(db, currentPassword, resolved);
  const saltBase64 = await createRandomSalt(resolved.backend);
  const key = deriveBackupKeyBytes(newPassword, saltBase64, BACKUP_PBKDF2_ITERATIONS);
  await persistEnabledConfig(db, key, saltBase64, resolved);
}

/** 校验当前备份密码后停止加密后续导出；已有的加密历史文件不受影响。 */
export async function disableBackupProtection(
  db: SqlExecutor,
  currentPassword: string,
  runtime?: BackupProtectionRuntime
): Promise<void> {
  const resolved = resolveRuntime(runtime);
  await requireVerifiedCurrentKey(db, currentPassword, resolved);
  await resolved.keyStore.remove(DEVICE_KEY_STORE_KEY).catch(() => undefined);
  await setAppSetting(
    db,
    BACKUP_PROTECTION_SETTING_KEY,
    JSON.stringify({ enabled: false }),
    undefined,
    { silent: true }
  );
}

/**
 * 按当前设备开关加密备份内容；开启时若设备密钥丢失则失败关闭，绝不静默回退为明文。
 */
export async function protectBackup(
  db: SqlExecutor,
  plainJson: string,
  runtime?: BackupProtectionRuntime
): Promise<string> {
  const raw = await getAppSetting(db, BACKUP_PROTECTION_SETTING_KEY);
  const config = parseStoredConfig(raw);
  if (!config) {
    assertBackupSize(plainJson, '备份文件', MAX_BACKUP_BYTES);
    return plainJson;
  }
  const resolved = resolveRuntime(runtime);
  const keyBase64 = await resolved.keyStore.get(DEVICE_KEY_STORE_KEY);
  if (!keyBase64) throw new BackupKeyUnavailableError();
  const key = base64ToBytes(keyBase64);
  const envelope = await encryptBackupEnvelope(plainJson, key, config.saltBase64, resolved.backend);
  assertBackupSize(envelope, '加密后的备份文件', MAX_BACKUP_BYTES);
  return envelope;
}

/**
 * 打开备份文本：旧版明文原样返回；加密信封支持显式密码或本机设备密钥。
 * 设备密钥缺失、密码错误或文件被篡改统一抛出可被界面识别的密码提示错误。
 */
export async function openBackup(
  db: SqlExecutor,
  content: string,
  password?: string,
  runtime?: BackupProtectionRuntime
): Promise<string> {
  assertBackupSize(content, '备份文件', MAX_BACKUP_BYTES);
  const envelope = parseEncryptedBackupEnvelope(content);
  if (!envelope) return content;
  const resolved = resolveRuntime(runtime);
  const backend: AesGcmBackend = resolved.backend;
  let plain: string;
  if (password && password.length > 0) {
    const key = deriveBackupKeyBytes(password, envelope.kdf.salt, envelope.kdf.iterations);
    try {
      plain = await decryptBackupEnvelope(envelope, key, backend);
    } catch {
      throw new BackupPasswordRequiredError('备份密码不正确，或文件已损坏');
    }
  } else {
    const keyBase64 = await resolved.keyStore.get(DEVICE_KEY_STORE_KEY).catch(() => null);
    if (!keyBase64) {
      throw new BackupPasswordRequiredError('此备份已加密，请输入备份密码');
    }
    try {
      plain = await decryptBackupEnvelope(envelope, base64ToBytes(keyBase64), backend);
    } catch {
      throw new BackupPasswordRequiredError('请输入此备份的备份密码（设备密钥不匹配或文件已损坏）');
    }
  }
  assertBackupSize(plain, '解密后的备份文件', MAX_BACKUP_BYTES);
  return plain;
}

export { isEncryptedBackupText } from './envelope';
