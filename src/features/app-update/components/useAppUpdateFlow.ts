/**
 * 应用内升级状态机 Hook（供「关于」页、「高级设置」与启动自动检查宿主复用）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { useToast } from '../../../shared/ui/ToastProvider';
import {
  cancelApkDownload,
  cleanupUpdateCache,
  consumeLastInstallError,
  subscribeDownloadProgress,
  subscribeInstallStatus,
} from '../native-updater';
import { saveAppUpdateSettings } from '../repository';
import { assertStrictHttpsUpdateUrl, RELEASES_PAGE_URL } from '../rules';
import {
  canRequestPackageInstalls,
  checkForAppUpdate,
  checkNotificationPermissionForUpgrade,
  commitVerifiedApkInstall,
  downloadReleaseApk,
  openInstallPermissionSettings,
  requestUpdateCompleteNotificationPermission,
} from '../service';
import type { AppUpdateDownloadProgress, AppUpdateReleaseInfo } from '../types';
import type { AppUpdateDialogPhase } from './AppUpdateDialog';

export interface UseAppUpdateFlowReturn {
  checking: boolean;
  dialogVisible: boolean;
  phase: AppUpdateDialogPhase;
  release: AppUpdateReleaseInfo | null;
  progress: AppUpdateDownloadProgress | null;
  errorMessage: string | null;
  notificationAllowed: boolean;
  checkNow: () => Promise<void>;
  presentRelease: (info: AppUpdateReleaseInfo) => void;
  startUpgrade: () => Promise<void>;
  retryInstallAfterPermission: () => Promise<void>;
  openPermissionSettings: () => Promise<void>;
  requestNotificationPermission: () => Promise<void>;
  cancelActiveDownload: () => void;
  ignoreCurrentRelease: () => Promise<void>;
  openReleaseInBrowser: () => void;
  closeDialog: () => void;
}

export function useAppUpdateFlow(): UseAppUpdateFlowReturn {
  const { db } = useDatabase();
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);
  const [dialogVisible, setDialogVisible] = useState(false);
  const [phase, setPhase] = useState<AppUpdateDialogPhase>('available');
  const [release, setRelease] = useState<AppUpdateReleaseInfo | null>(null);
  const [progress, setProgress] = useState<AppUpdateDownloadProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notificationAllowed, setNotificationAllowed] = useState(true);

  const verifiedApkPathRef = useRef<string | null>(null);
  const waitingPermissionRef = useRef(false);
  const releaseRef = useRef<AppUpdateReleaseInfo | null>(null);
  useEffect(() => {
    releaseRef.current = release;
  }, [release]);

  const refreshNotificationStatus = useCallback(async () => {
    const allowed = await checkNotificationPermissionForUpgrade();
    setNotificationAllowed(allowed);
  }, []);

  const presentRelease = useCallback(
    (info: AppUpdateReleaseInfo) => {
      verifiedApkPathRef.current = null;
      waitingPermissionRef.current = false;
      releaseRef.current = info;
      setRelease(info);
      setProgress(null);
      setErrorMessage(null);
      setPhase('available');
      setDialogVisible(true);
      void refreshNotificationStatus();
    },
    [refreshNotificationStatus]
  );

  // 监听原生下载进度与 PackageInstaller 会话状态
  useEffect(() => {
    const unsubProgress = subscribeDownloadProgress((evt) => {
      setProgress(evt);
      setPhase(evt.phase);
    });
    const unsubStatus = subscribeInstallStatus((evt) => {
      if (evt.status === 'pending_user_action') {
        setPhase('pending_user_action');
        setErrorMessage(null);
      } else if (evt.status === 'success') {
        setPhase('installed_waiting');
        setErrorMessage(null);
      } else {
        setPhase('error');
        setErrorMessage(evt.message);
        hapticWarning();
      }
    });
    return () => {
      unsubProgress();
      unsubStatus();
    };
  }, []);

  // 从系统「安装未知应用」授权页返回时自动刷新权限态与消费后台安装失败信息
  useEffect(() => {
    if (!dialogVisible) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void refreshNotificationStatus();
      void consumeLastInstallError().then((msg) => {
        if (msg) {
          setPhase('error');
          setErrorMessage(msg);
        }
      });
      if (waitingPermissionRef.current && verifiedApkPathRef.current && releaseRef.current) {
        void canRequestPackageInstalls().then((allowed) => {
          if (allowed) {
            waitingPermissionRef.current = false;
            const apkPath = verifiedApkPathRef.current;
            const currentRelease = releaseRef.current;
            if (!apkPath || !currentRelease) return;
            setPhase('submitting');
            void commitVerifiedApkInstall(apkPath, currentRelease)
              .then((status) => {
                setPhase((prev) =>
                  status === 'needs_permission'
                    ? 'needs_permission'
                    : prev === 'submitting'
                      ? 'pending_user_action'
                      : prev
                );
              })
              .catch((err) => {
                setPhase('error');
                setErrorMessage(err instanceof Error ? err.message : '提交安装失败');
              });
          }
        });
      }
    });
    return () => sub.remove();
  }, [dialogVisible, refreshNotificationStatus]);

  const checkNow = useCallback(async () => {
    if (checking) return;
    hapticLight();
    setChecking(true);
    try {
      const result = await checkForAppUpdate();
      if (result.status === 'update_available') {
        hapticSuccess();
        presentRelease(result.release);
      } else if (result.status === 'up_to_date') {
        showToast({ message: `已是最新版本（v${result.currentVersion}）`, tone: 'success' });
      } else {
        showToast({ message: result.message, tone: 'warning' });
      }
    } finally {
      setChecking(false);
    }
  }, [checking, presentRelease, showToast]);

  const startUpgrade = useCallback(async () => {
    const target = releaseRef.current;
    if (!target) return;
    hapticLight();
    setErrorMessage(null);
    await refreshNotificationStatus();

    if (!target.sha256) {
      setPhase('error');
      setErrorMessage('该版本缺少官方 SHA-256 校验值，已禁止应用内安装，请改用浏览器下载。');
      return;
    }

    setProgress({ phase: 'downloading', receivedBytes: 0, totalBytes: target.apkSizeBytes });
    setPhase('downloading');

    try {
      const verified = await downloadReleaseApk(target);
      verifiedApkPathRef.current = verified.filePath;
      setPhase('submitting');
      const status = await commitVerifiedApkInstall(verified.filePath, target);
      if (status === 'needs_permission') {
        waitingPermissionRef.current = true;
        setPhase('needs_permission');
      } else {
        setPhase((prev) => (prev === 'submitting' ? 'pending_user_action' : prev));
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
          ? err.code
          : '';
      const msg = err instanceof Error ? err.message : '下载或校验失败';
      if (code === 'E_UPDATER_CANCELLED' || msg.includes('取消下载')) {
        setPhase('available');
        setProgress(null);
        return;
      }
      setPhase('error');
      setErrorMessage(msg);
      hapticWarning();
    }
  }, [refreshNotificationStatus]);

  const retryInstallAfterPermission = useCallback(async () => {
    const apkPath = verifiedApkPathRef.current;
    const target = releaseRef.current;
    if (!apkPath || !target) {
      await startUpgrade();
      return;
    }
    hapticLight();
    setErrorMessage(null);
    setPhase('submitting');
    try {
      const status = await commitVerifiedApkInstall(apkPath, target);
      if (status === 'needs_permission') {
        waitingPermissionRef.current = true;
        setPhase('needs_permission');
      } else {
        waitingPermissionRef.current = false;
        setPhase((prev) => (prev === 'submitting' ? 'pending_user_action' : prev));
      }
    } catch (err) {
      setPhase('error');
      setErrorMessage(err instanceof Error ? err.message : '提交安装失败');
      hapticWarning();
    }
  }, [startUpgrade]);

  const openPermissionSettings = useCallback(async () => {
    waitingPermissionRef.current = true;
    hapticLight();
    try {
      await openInstallPermissionSettings();
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : '无法打开系统授权页',
        tone: 'warning',
      });
    }
  }, [showToast]);

  const requestNotificationPermission = useCallback(async () => {
    hapticLight();
    const granted = await requestUpdateCompleteNotificationPermission();
    setNotificationAllowed(granted);
    showToast({
      message: granted ? '已开启更新完成通知提醒' : '未获得通知权限，装完后可手动从桌面打开',
      tone: granted ? 'success' : 'info',
    });
  }, [showToast]);

  const cancelActiveDownload = useCallback(() => {
    cancelApkDownload();
    setProgress(null);
    setPhase('available');
    setErrorMessage(null);
  }, []);

  const ignoreCurrentRelease = useCallback(async () => {
    const target = releaseRef.current;
    if (target) {
      await saveAppUpdateSettings(db, { ignoredVersion: target.version }).catch(() => {});
      showToast({ message: `已忽略 v${target.version} 自动提醒`, tone: 'info' });
    }
    setDialogVisible(false);
    void cleanupUpdateCache().catch(() => {});
  }, [db, showToast]);

  const openReleaseInBrowser = useCallback(() => {
    const raw = releaseRef.current?.htmlUrl ?? RELEASES_PAGE_URL;
    let safeUrl = RELEASES_PAGE_URL;
    try {
      safeUrl = assertStrictHttpsUpdateUrl(raw);
    } catch {
      safeUrl = RELEASES_PAGE_URL;
    }
    void Linking.openURL(safeUrl).catch(() => {});
  }, []);

  const closeDialog = useCallback(() => {
    if (phase === 'downloading' || phase === 'verifying') {
      cancelApkDownload();
    }
    waitingPermissionRef.current = false;
    setDialogVisible(false);
  }, [phase]);

  return {
    checking,
    dialogVisible,
    phase,
    release,
    progress,
    errorMessage,
    notificationAllowed,
    checkNow,
    presentRelease,
    startUpgrade,
    retryInstallAfterPermission,
    openPermissionSettings,
    requestNotificationPermission,
    cancelActiveDownload,
    ignoreCurrentRelease,
    openReleaseInBrowser,
    closeDialog,
  };
}
