/**
 * 根布局无界面升级宿主：
 * - 启动且解锁后执行一次升级完成收尾（清除完成通知、清理安装包缓存、刷新桌面小组件并展示更新摘要）；
 * - 仅当用户在高级设置主动开启「启动时自动检查更新」时，每日最多一次静默检查并提醒（默认关闭）。
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useDatabaseContext } from '../../../db/database-context';
import { useSecurity } from '../../security/security-context';
import { handlePostUpgradeOnLaunch, runAutoUpdateCheckOnLaunch } from '../service';
import type { PostUpgradeSummary } from '../types';
import { AppUpdateDialog } from './AppUpdateDialog';
import { PostUpgradeDialog } from './PostUpgradeDialog';
import { useAppUpdateFlow } from './useAppUpdateFlow';

export interface AppUpdateContextValue {
  checking: boolean;
  checkNow: () => Promise<void>;
}

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

export function useAppUpdate(): AppUpdateContextValue {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error('useAppUpdate 必须在 AppUpdateProvider 内调用');
  }
  return ctx;
}

export function AppUpdateProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { db, isReady } = useDatabaseContext();
  const { isLocked, ready: securityReady } = useSecurity();
  const flow = useAppUpdateFlow();
  const { checking, checkNow, presentRelease } = flow;
  const [postUpgrade, setPostUpgrade] = useState<PostUpgradeSummary | null>(null);
  const [postUpgradeSettled, setPostUpgradeSettled] = useState(false);
  const postUpgradeCheckedRef = useRef(false);
  const autoCheckDoneRef = useRef(false);

  // 升级完成收尾与弹窗展示需等应用锁解锁后再呈现，避免遮挡锁屏或泄漏更新内容
  useEffect(() => {
    if (!isReady || !securityReady || isLocked || postUpgradeCheckedRef.current) {
      return;
    }
    postUpgradeCheckedRef.current = true;
    void handlePostUpgradeOnLaunch()
      .then((summary) => {
        if (summary) {
          setPostUpgrade(summary);
        }
      })
      .finally(() => {
        setPostUpgradeSettled(true);
      });
  }, [isLocked, isReady, securityReady]);

  // 必须等待升级完成摘要检查落定且为空后，才允许执行可选的启动自动检查，防止双弹窗叠加
  useEffect(() => {
    if (
      !isReady ||
      !db ||
      !securityReady ||
      isLocked ||
      !postUpgradeSettled ||
      postUpgrade !== null ||
      autoCheckDoneRef.current
    ) {
      return;
    }
    autoCheckDoneRef.current = true;
    void runAutoUpdateCheckOnLaunch(db)
      .then((release) => {
        if (release) {
          presentRelease(release);
        }
      })
      .catch(() => {});
  }, [db, isLocked, isReady, postUpgrade, postUpgradeSettled, presentRelease, securityReady]);

  const value = useMemo<AppUpdateContextValue>(
    () => ({ checking, checkNow }),
    [checking, checkNow]
  );

  return (
    <AppUpdateContext.Provider value={value}>
      {children}
      <PostUpgradeDialog summary={postUpgrade} onDismiss={() => setPostUpgrade(null)} />
      <AppUpdateDialog
        visible={flow.dialogVisible}
        phase={flow.phase}
        release={flow.release}
        progress={flow.progress}
        errorMessage={flow.errorMessage}
        notificationAllowed={flow.notificationAllowed}
        onStartUpgrade={() => void flow.startUpgrade()}
        onCancelDownload={flow.cancelActiveDownload}
        onOpenPermissionSettings={() => void flow.openPermissionSettings()}
        onRetryInstall={() => void flow.retryInstallAfterPermission()}
        onRequestNotificationPermission={() => void flow.requestNotificationPermission()}
        onIgnoreVersion={() => void flow.ignoreCurrentRelease()}
        onOpenInBrowser={flow.openReleaseInBrowser}
        onClose={flow.closeDialog}
      />
    </AppUpdateContext.Provider>
  );
}
