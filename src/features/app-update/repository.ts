/**
 * 本机专属的应用更新偏好存储（故意不加入 EXPORTABLE_SETTING_KEYS，避免跨设备备份覆盖本机更新设置）。
 */
import type { SqlExecutor } from '../../db/types';
import { getAppSetting, setAppSetting } from '../settings/repository';
import type { AppUpdateSettings } from './types';

export const APP_UPDATE_CONFIG_KEY = 'app_update_config_v1';

export const DEFAULT_APP_UPDATE_SETTINGS: AppUpdateSettings = {
  autoCheckOnLaunch: false,
  ignoredVersion: null,
  lastCheckedAtMs: null,
};

export function parseAppUpdateSettings(raw: string | null): AppUpdateSettings {
  if (!raw) {
    return { ...DEFAULT_APP_UPDATE_SETTINGS };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AppUpdateSettings>;
    return {
      autoCheckOnLaunch: parsed.autoCheckOnLaunch === true,
      ignoredVersion:
        typeof parsed.ignoredVersion === 'string' && parsed.ignoredVersion.trim()
          ? parsed.ignoredVersion.trim()
          : null,
      lastCheckedAtMs:
        typeof parsed.lastCheckedAtMs === 'number' && Number.isFinite(parsed.lastCheckedAtMs)
          ? parsed.lastCheckedAtMs
          : null,
    };
  } catch {
    return { ...DEFAULT_APP_UPDATE_SETTINGS };
  }
}

export async function getAppUpdateSettings(db: SqlExecutor): Promise<AppUpdateSettings> {
  return parseAppUpdateSettings(await getAppSetting(db, APP_UPDATE_CONFIG_KEY));
}

export async function saveAppUpdateSettings(
  db: SqlExecutor,
  patch: Partial<AppUpdateSettings>
): Promise<AppUpdateSettings> {
  const current = await getAppUpdateSettings(db);
  const next: AppUpdateSettings = {
    autoCheckOnLaunch: patch.autoCheckOnLaunch ?? current.autoCheckOnLaunch,
    ignoredVersion: patch.ignoredVersion !== undefined ? patch.ignoredVersion : current.ignoredVersion,
    lastCheckedAtMs: patch.lastCheckedAtMs !== undefined ? patch.lastCheckedAtMs : current.lastCheckedAtMs,
  };
  await setAppSetting(db, APP_UPDATE_CONFIG_KEY, JSON.stringify(next));
  return next;
}
