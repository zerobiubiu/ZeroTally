import type { SqlExecutor } from '../../db/types';
import { getAppSetting, setAppSetting, type SetAppSettingOptions } from '../settings/repository';
import {
  GOOGLE_DRIVE_FOLDER_NAME,
  inferWebDavEndpointName,
  normalizeCloudEndpointName,
} from './rules';
import type {
  CloudBackupConfig,
  CloudBackupEndpoint,
  CloudSyncStatus,
  GoogleDriveEndpoint,
  WebDavEndpoint,
} from './types';

const CLOUD_BACKUP_CONFIG_KEY = 'cloud_backup_config';

/** 旧版单槽位配置自动迁移为多备份点列表时使用的稳定 ID（用于无缝承接旧 SecureStore 凭据） */
export const LEGACY_WEBDAV_ENDPOINT_ID = 'ep_legacy_webdav';
export const LEGACY_GOOGLE_DRIVE_ENDPOINT_ID = 'ep_legacy_gdrive';

export function createDefaultCloudBackupConfig(): CloudBackupConfig {
  return {
    endpoints: [],
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asSyncStatus(value: unknown): CloudSyncStatus {
  if (value === 'idle' || value === 'success' || value === 'error') {
    return value;
  }
  return 'idle';
}

function parseWebDavEndpoint(raw: Record<string, unknown>, fallbackId: string): WebDavEndpoint {
  const serverUrl = asString(raw.serverUrl, '');
  const id = asString(raw.id, fallbackId).trim() || fallbackId;
  return {
    id,
    provider: 'webdav',
    name: normalizeCloudEndpointName(
      typeof raw.name === 'string' ? raw.name : undefined,
      inferWebDavEndpointName(serverUrl)
    ),
    enabled: Boolean(raw.enabled),
    serverUrl,
    username: asString(raw.username, ''),
    remoteDirectory: asString(raw.remoteDirectory, '/ZeroTally') || '/ZeroTally',
    allowInsecureHttp: Boolean(raw.allowInsecureHttp),
    lastBackupAt: asNullableString(raw.lastBackupAt),
    lastStatus: asSyncStatus(raw.lastStatus),
    lastError: asNullableString(raw.lastError),
  };
}

function parseGoogleDriveEndpoint(
  raw: Record<string, unknown>,
  fallbackId: string
): GoogleDriveEndpoint {
  const id = asString(raw.id, fallbackId).trim() || fallbackId;
  const accountEmail = asNullableString(raw.accountEmail);
  const rawFolder = asString(raw.folderName, GOOGLE_DRIVE_FOLDER_NAME).trim();
  return {
    id,
    provider: 'google-drive',
    name: normalizeCloudEndpointName(
      typeof raw.name === 'string' ? raw.name : undefined,
      accountEmail ?? 'Google Drive'
    ),
    enabled: Boolean(raw.enabled),
    clientId: asString(raw.clientId, ''),
    accountEmail,
    accountName: asNullableString(raw.accountName),
    folderName: rawFolder || GOOGLE_DRIVE_FOLDER_NAME,
    folderId: asNullableString(raw.folderId),
    lastBackupAt: asNullableString(raw.lastBackupAt),
    lastStatus: asSyncStatus(raw.lastStatus),
    lastError: asNullableString(raw.lastError),
  };
}

/**
 * 读取非敏感云备份配置（多备份点数组）；自动将旧版单槽位 `{ webdav, googleDrive }` 无损迁移为多备份点列表，
 * 损坏或首次启动时安全回退空列表。
 */
export async function getCloudBackupConfig(db: SqlExecutor): Promise<CloudBackupConfig> {
  const raw = await getAppSetting(db, CLOUD_BACKUP_CONFIG_KEY);
  if (!raw) {
    return createDefaultCloudBackupConfig();
  }

  try {
    const parsed = asRecord(JSON.parse(raw));

    if (Array.isArray(parsed.endpoints)) {
      const endpoints: CloudBackupEndpoint[] = [];
      const seenIds = new Set<string>();
      for (let idx = 0; idx < parsed.endpoints.length; idx += 1) {
        const item = asRecord(parsed.endpoints[idx]);
        if (item.provider === 'webdav') {
          const ep = parseWebDavEndpoint(item, `ep_webdav_${idx + 1}`);
          if (!seenIds.has(ep.id)) {
            seenIds.add(ep.id);
            endpoints.push(ep);
          }
        } else if (item.provider === 'google-drive') {
          const ep = parseGoogleDriveEndpoint(item, `ep_gdrive_${idx + 1}`);
          if (!seenIds.has(ep.id)) {
            seenIds.add(ep.id);
            endpoints.push(ep);
          }
        }
      }
      return { endpoints };
    }

    // 兼容旧版单通道配置：仅把真正填写/连接过的旧通道迁移为备份点
    const migrated: CloudBackupEndpoint[] = [];
    const webdavRaw = asRecord(parsed.webdav);
    const hasLegacyWebDav =
      asString(webdavRaw.serverUrl, '').trim().length > 0 ||
      asString(webdavRaw.username, '').trim().length > 0 ||
      Boolean(webdavRaw.enabled);
    if (hasLegacyWebDav) {
      migrated.push(parseWebDavEndpoint(webdavRaw, LEGACY_WEBDAV_ENDPOINT_ID));
    }

    const gdriveRaw = asRecord(parsed.googleDrive);
    const hasLegacyGoogleDrive =
      asNullableString(gdriveRaw.accountEmail) !== null ||
      asString(gdriveRaw.clientId, '').trim().length > 0 ||
      Boolean(gdriveRaw.enabled);
    if (hasLegacyGoogleDrive) {
      migrated.push(parseGoogleDriveEndpoint(gdriveRaw, LEGACY_GOOGLE_DRIVE_ENDPOINT_ID));
    }

    return { endpoints: migrated };
  } catch {
    return createDefaultCloudBackupConfig();
  }
}

/**
 * 持久化非敏感云备份配置到 app_settings。
 */
export async function saveCloudBackupConfig(
  db: SqlExecutor,
  config: CloudBackupConfig,
  updatedAt?: string,
  options?: Pick<SetAppSettingOptions, 'silent' | 'mergeInto'>
): Promise<void> {
  await setAppSetting(db, CLOUD_BACKUP_CONFIG_KEY, JSON.stringify(config), updatedAt, {
    module: 'cloud-backup',
    event: 'cloud_backup_config_updated',
    ...options,
  });
}
