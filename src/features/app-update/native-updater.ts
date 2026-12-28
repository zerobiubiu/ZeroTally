/**
 * ZeroTallyAppUpdater 原生模块类型化封装（仅 Android 可用，其余平台安全降级）。
 */
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type {
  AppUpdateDownloadProgress,
  InstalledAppInfo,
  InstallStatusEvent,
  PostUpgradeSummary,
  VerifiedApkResult,
} from './types';

interface NativeUpdaterSpec {
  getInstalledInfo(): Promise<InstalledAppInfo>;
  canRequestPackageInstalls(): Promise<boolean>;
  canPostNotifications(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  fetchHttpsText(
    rawUrl: string,
    acceptHeader: string,
    maxBytes: number
  ): Promise<{ status: number; body: string; contentType: string }>;
  cancelDownload(): void;
  downloadAndVerifyApk(
    rawUrl: string,
    expectedSha256: string,
    destName: string
  ): Promise<VerifiedApkResult>;
  installApk(
    apkPath: string,
    targetVersionName: string,
    releaseNotes: string
  ): Promise<{ status: 'needs_permission' | 'submitted' }>;
  cleanupUpdateCache(): Promise<number>;
  consumeLastInstallError(): Promise<string | null>;
  consumePostUpgradeState(): Promise<PostUpgradeSummary | null>;
  refreshHomeWidgets(): Promise<boolean>;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

const nativeModule: NativeUpdaterSpec | null =
  Platform.OS === 'android'
    ? ((NativeModules.ZeroTallyAppUpdater as NativeUpdaterSpec | undefined) ?? null)
    : null;

const emitter = nativeModule ? new NativeEventEmitter(nativeModule) : null;

export function isNativeUpdaterAvailable(): boolean {
  return nativeModule !== null;
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo | null> {
  if (!nativeModule) return null;
  return nativeModule.getInstalledInfo();
}

export async function canRequestPackageInstalls(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.canRequestPackageInstalls();
}

export async function canPostUpdateNotifications(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.canPostNotifications();
}

export async function openInstallPermissionSettings(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.openInstallPermissionSettings();
}

export async function fetchStrictHttpsText(
  url: string,
  acceptHeader: string,
  maxBytes: number
): Promise<{ status: number; body: string; contentType: string }> {
  if (!nativeModule) {
    throw new Error('当前环境不支持应用内更新');
  }
  return nativeModule.fetchHttpsText(url, acceptHeader, maxBytes);
}

export function cancelApkDownload(): void {
  nativeModule?.cancelDownload();
}

export async function downloadAndVerifyApk(
  url: string,
  expectedSha256: string,
  destName: string
): Promise<VerifiedApkResult> {
  if (!nativeModule) {
    throw new Error('当前环境不支持应用内更新');
  }
  return nativeModule.downloadAndVerifyApk(url, expectedSha256, destName);
}

export async function installVerifiedApk(
  apkPath: string,
  targetVersionName: string,
  releaseNotes: string
): Promise<{ status: 'needs_permission' | 'submitted' }> {
  if (!nativeModule) {
    throw new Error('当前环境不支持应用内更新');
  }
  return nativeModule.installApk(apkPath, targetVersionName, releaseNotes);
}

export async function cleanupUpdateCache(): Promise<number> {
  if (!nativeModule) return 0;
  return nativeModule.cleanupUpdateCache();
}

export async function consumeLastInstallError(): Promise<string | null> {
  if (!nativeModule) return null;
  return nativeModule.consumeLastInstallError();
}

export async function consumePostUpgradeState(): Promise<PostUpgradeSummary | null> {
  if (!nativeModule) return null;
  return nativeModule.consumePostUpgradeState();
}

export async function refreshHomeWidgets(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.refreshHomeWidgets();
}

export function subscribeDownloadProgress(
  listener: (event: AppUpdateDownloadProgress) => void
): () => void {
  if (!emitter) return () => {};
  const sub = emitter.addListener('ZeroTallyAppUpdaterProgress', (event) => {
    listener(event as AppUpdateDownloadProgress);
  });
  return () => sub.remove();
}

export function subscribeInstallStatus(
  listener: (event: InstallStatusEvent) => void
): () => void {
  if (!emitter) return () => {};
  const sub = emitter.addListener('ZeroTallyAppUpdaterInstallStatus', (event) => {
    listener(event as InstallStatusEvent);
  });
  return () => sub.remove();
}
