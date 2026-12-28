/**
 * 应用内升级业务编排层：
 * - 所有检查、sidecar .sha256 拉取与 APK 下载均走原生严格 HTTPS + 官方白名单校验通道；
 * - 未取得有效 SHA-256 时拒绝自动安装，引导用户改走浏览器查看官方 Release。
 */
import { Platform } from 'react-native';
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications';
import type { SqlExecutor } from '../../db/types';
import { logInfo, logWarn } from '../../shared/diagnostics/logger';
import { getAppVersion } from '../../shared/version/app-version';
import {
  canPostUpdateNotifications,
  canRequestPackageInstalls,
  cleanupUpdateCache,
  consumeLastInstallError,
  consumePostUpgradeState,
  downloadAndVerifyApk,
  fetchStrictHttpsText,
  getInstalledAppInfo,
  installVerifiedApk,
  isNativeUpdaterAvailable,
  openInstallPermissionSettings,
  refreshHomeWidgets,
} from './native-updater';
import { getAppUpdateSettings, saveAppUpdateSettings } from './repository';
import {
  assertStrictHttpsUpdateUrl,
  isVersionIgnored,
  LATEST_RELEASE_API_URL,
  parseLatestReleaseResponse,
  parseSha256Text,
  shouldAutoCheckForUpdates,
} from './rules';
import type {
  AppUpdateCheckResult,
  AppUpdateReleaseInfo,
  PostUpgradeSummary,
  VerifiedApkResult,
} from './types';

const MAX_RELEASE_JSON_BYTES = 1024 * 1024;
const MAX_SHA256_FILE_BYTES = 4096;

export async function checkForAppUpdate(): Promise<AppUpdateCheckResult> {
  if (Platform.OS !== 'android' || !isNativeUpdaterAvailable()) {
    return {
      status: 'unsupported',
      message: '当前构建未包含 Android 原生更新模块，请前往 GitHub Release 下载最新安装包',
    };
  }

  try {
    const installed = await getInstalledAppInfo();
    const currentVersion = installed?.versionName || getAppVersion();
    const apiUrl = assertStrictHttpsUpdateUrl(LATEST_RELEASE_API_URL);

    const res = await fetchStrictHttpsText(
      apiUrl,
      'application/vnd.github+json',
      MAX_RELEASE_JSON_BYTES
    );

    if (res.status === 403) {
      return { status: 'error', message: 'GitHub 接口请求过于频繁（限流），请稍后再试或前往浏览器查看' };
    }
    if (res.status < 200 || res.status >= 300) {
      return { status: 'error', message: `检查更新失败（HTTP ${res.status}）` };
    }

    const parsed = parseLatestReleaseResponse(
      res.body,
      currentVersion,
      installed?.supportedAbis ?? []
    );

    if (parsed.kind === 'error') {
      return { status: 'error', message: parsed.message };
    }
    if (parsed.kind === 'up_to_date') {
      return {
        status: 'up_to_date',
        currentVersion,
        latestVersion: parsed.latestVersion,
      };
    }

    let release = parsed.release;
    // 若 Release API 未返回 asset.digest，回退读取官方同 release 的 .sha256 文件
    if (!release.sha256 && release.sha256AssetUrl) {
      try {
        const shaRes = await fetchStrictHttpsText(
          assertStrictHttpsUpdateUrl(release.sha256AssetUrl),
          'text/plain, application/octet-stream',
          MAX_SHA256_FILE_BYTES
        );
        if (shaRes.status >= 200 && shaRes.status < 300) {
          const parsedSha = parseSha256Text(shaRes.body, release.apkName);
          if (parsedSha) {
            release = { ...release, sha256: parsedSha };
          }
        }
      } catch (err) {
        logWarn('app', 'app_update_sha_fetch_failed', '拉取 .sha256 校验文件失败', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    logInfo('app', 'app_update_available', '检测到新版本', {
      currentVersion,
      latestVersion: release.version,
      hasSha256: Boolean(release.sha256),
    });

    return {
      status: 'update_available',
      currentVersion,
      release,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '检查更新失败，请检查网络连接';
    logWarn('app', 'app_update_check_failed', '检查更新异常', { error: message });
    return { status: 'error', message };
  }
}

export async function runAutoUpdateCheckOnLaunch(
  db: SqlExecutor
): Promise<AppUpdateReleaseInfo | null> {
  if (Platform.OS !== 'android' || !isNativeUpdaterAvailable()) {
    return null;
  }
  const settings = await getAppUpdateSettings(db);
  const nowMs = Date.now();
  if (!shouldAutoCheckForUpdates(settings, nowMs)) {
    return null;
  }
  await saveAppUpdateSettings(db, { lastCheckedAtMs: nowMs });
  const result = await checkForAppUpdate();
  if (result.status !== 'update_available') {
    return null;
  }
  if (isVersionIgnored(settings, result.release.version)) {
    return null;
  }
  return result.release;
}

export async function downloadReleaseApk(release: AppUpdateReleaseInfo): Promise<VerifiedApkResult> {
  if (!release.sha256) {
    throw new Error('该版本缺少官方 SHA-256 校验值，出于安全考虑已禁止自动安装，请改用浏览器下载');
  }
  const safeUrl = assertStrictHttpsUpdateUrl(release.apkUrl);
  const safeDestName = `ZeroTally-${release.version.replace(/[^0-9A-Za-z._-]/g, '_')}.apk`;
  return downloadAndVerifyApk(safeUrl, release.sha256, safeDestName);
}

export async function commitVerifiedApkInstall(
  apkPath: string,
  release: AppUpdateReleaseInfo
): Promise<'needs_permission' | 'submitted'> {
  const res = await installVerifiedApk(apkPath, release.version, release.notes);
  return res.status;
}

export async function checkNotificationPermissionForUpgrade(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const nativeOk = await canPostUpdateNotifications();
  if (nativeOk) return true;
  const expoPerm = await getPermissionsAsync().catch(() => null);
  return expoPerm?.granted === true;
}

export async function requestUpdateCompleteNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const requested = await requestPermissionsAsync();
    if (!requested.granted) return false;
    return await canPostUpdateNotifications();
  } catch {
    return false;
  }
}

export async function handlePostUpgradeOnLaunch(): Promise<PostUpgradeSummary | null> {
  if (Platform.OS !== 'android' || !isNativeUpdaterAvailable()) {
    return null;
  }
  try {
    const summary = await consumePostUpgradeState();
    if (summary) {
      logInfo('app', 'app_update_completed', '检测到应用升级完成', {
        from: summary.previousVersionName,
        to: summary.currentVersionName,
        inAppInitiated: summary.inAppInitiated,
      });
      await refreshHomeWidgets();
    }
    return summary;
  } catch (err) {
    logWarn('app', 'app_update_post_upgrade_error', '读取升级后状态失败', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export {
  canRequestPackageInstalls,
  cleanupUpdateCache,
  consumeLastInstallError,
  openInstallPermissionSettings,
};
