/**
 * 应用内升级对话框：
 * - 统一复用 ConfirmDialog 与主题令牌（零原生 Alert.alert）；
 * - 完整覆盖新版本预览、下载进度、校验中、安装权限引导、通知权限退化提示与失败兜底。
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { getAppVersion } from '../../../shared/version/app-version';
import { useTheme } from '../../../theme/theme-context';
import { formatBytes } from '../rules';
import type { AppUpdateDownloadProgress, AppUpdateReleaseInfo } from '../types';

export type AppUpdateDialogPhase =
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'submitting'
  | 'needs_permission'
  | 'pending_user_action'
  | 'installed_waiting'
  | 'error';

export interface AppUpdateDialogProps {
  visible: boolean;
  phase: AppUpdateDialogPhase;
  release: AppUpdateReleaseInfo | null;
  progress: AppUpdateDownloadProgress | null;
  errorMessage: string | null;
  notificationAllowed: boolean;
  onStartUpgrade: () => void;
  onCancelDownload: () => void;
  onOpenPermissionSettings: () => void;
  onRetryInstall: () => void;
  onRequestNotificationPermission: () => void;
  onIgnoreVersion: () => void;
  onOpenInBrowser: () => void;
  onClose: () => void;
}

export function AppUpdateDialog({
  visible,
  phase,
  release,
  progress,
  errorMessage,
  notificationAllowed,
  onStartUpgrade,
  onCancelDownload,
  onOpenPermissionSettings,
  onRetryInstall,
  onRequestNotificationPermission,
  onIgnoreVersion,
  onOpenInBrowser,
  onClose,
}: AppUpdateDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  if (!visible || !release) {
    return null;
  }

  const currentVersion = getAppVersion();
  const totalBytes = progress?.totalBytes && progress.totalBytes > 0 ? progress.totalBytes : release.apkSizeBytes;
  const receivedBytes = progress?.receivedBytes ?? 0;
  const ratio = totalBytes > 0 ? Math.min(1, Math.max(0, receivedBytes / totalBytes)) : 0;
  const percentText = totalBytes > 0 ? `${Math.round(ratio * 100)}%` : '';

  const title = (() => {
    switch (phase) {
      case 'downloading':
        return `正在下载 v${release.version}`;
      case 'verifying':
        return '正在校验安装包…';
      case 'submitting':
        return '正在提交系统安装…';
      case 'needs_permission':
        return '需要授权「安装未知应用」';
      case 'pending_user_action':
        return '等待系统安装确认';
      case 'installed_waiting':
        return '正在完成更新';
      case 'error':
        return '应用内升级未完成';
      default:
        return `发现新版本 v${release.version}`;
    }
  })();

  const confirmLabel = (() => {
    switch (phase) {
      case 'downloading':
        return '取消下载';
      case 'verifying':
      case 'submitting':
        return '处理中…';
      case 'needs_permission':
        return '前往授权';
      case 'pending_user_action':
      case 'installed_waiting':
        return '知道了';
      case 'error':
        return '重试升级';
      default:
        return '立即升级';
    }
  })();

  const cancelLabel = (() => {
    switch (phase) {
      case 'needs_permission':
        return '我已授权，继续安装';
      case 'error':
        return '关闭';
      default:
        return '稍后';
    }
  })();

  const hideCancel =
    phase === 'downloading' ||
    phase === 'verifying' ||
    phase === 'submitting' ||
    phase === 'pending_user_action' ||
    phase === 'installed_waiting';

  const handleConfirm = () => {
    switch (phase) {
      case 'downloading':
        onCancelDownload();
        break;
      case 'needs_permission':
        onOpenPermissionSettings();
        break;
      case 'pending_user_action':
      case 'installed_waiting':
        onClose();
        break;
      case 'error':
        onRetryInstall();
        break;
      case 'available':
        onStartUpgrade();
        break;
      default:
        break;
    }
  };

  const handleCancel = () => {
    if (phase === 'needs_permission') {
      onRetryInstall();
      return;
    }
    onClose();
  };

  const icon = phase === 'error' ? 'warning-outline' : 'cloud-download-outline';
  const tone = phase === 'error' ? 'warning' : 'primary';

  return (
    <ConfirmDialog
      visible={visible}
      title={title}
      message={
        phase === 'available'
          ? `当前 v${currentVersion} → 最新 v${release.version} · ${formatBytes(release.apkSizeBytes)}`
          : phase === 'needs_permission'
            ? '安装包已通过 SHA-256 与签名一致性校验。首次应用内升级需在系统设置中允许 ZeroTally「安装未知应用」，返回后会自动继续安装。'
            : phase === 'pending_user_action'
              ? '系统已接收安装包。如弹出确认窗口请点「更新」；装完后将尝试自动重新打开并刷新小组件。'
              : phase === 'installed_waiting'
                ? '覆盖安装已完成，正在准备打开新版本…'
                : phase === 'verifying'
                  ? '正在核对官方 SHA-256、包名、防降级版本号与签名证书…'
                  : phase === 'submitting'
                    ? '正在将已校验安装包写入系统 PackageInstaller 会话…'
                    : undefined
      }
      icon={icon}
      tone={tone}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      hideCancel={hideCancel}
      loading={phase === 'verifying' || phase === 'submitting'}
      error={phase === 'error' ? errorMessage : null}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
      footer={
        phase === 'available' || phase === 'error' ? (
          <View style={styles.footerLinks}>
            {phase === 'available' ? (
              <Pressable onPress={onIgnoreVersion} hitSlop={8}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  忽略此版本提醒
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={onOpenInBrowser} hitSlop={8}>
              <Text style={{ color: theme.colors.action, fontSize: theme.fontSize.xs }}>
                浏览器打开 Release
              </Text>
            </Pressable>
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: theme.spacing.sm }}>
        {phase === 'available' ? (
          <View
            style={[
              styles.notesBox,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
                padding: theme.spacing.md,
              },
            ]}
          >
            <ScrollView style={styles.notesScroll} nestedScrollEnabled>
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  lineHeight: 19,
                }}
              >
                {release.notes}
              </Text>
            </ScrollView>
          </View>
        ) : null}

        {phase === 'downloading' || phase === 'verifying' ? (
          <View style={{ gap: 6 }}>
            <View
              style={[
                styles.track,
                { backgroundColor: theme.colors.chipInactive, borderRadius: 999 },
              ]}
            >
              <View
                style={[
                  styles.bar,
                  {
                    backgroundColor: theme.colors.action,
                    borderRadius: 999,
                    width: `${Math.round(ratio * 100)}%`,
                  },
                ]}
              />
            </View>
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs, textAlign: 'center' }}>
              {formatBytes(receivedBytes)} / {formatBytes(totalBytes)} {percentText ? `· ${percentText}` : ''}
            </Text>
          </View>
        ) : null}

        {!notificationAllowed &&
        (phase === 'available' || phase === 'needs_permission' || phase === 'pending_user_action') ? (
          <View
            style={[
              styles.noticeStrip,
              {
                backgroundColor: theme.colors.warningSubtle,
                borderLeftColor: theme.colors.warning,
                borderRadius: theme.radius.sm,
                paddingHorizontal: theme.spacing.sm,
                paddingVertical: theme.spacing.xs,
                gap: 4,
              },
            ]}
          >
            <Text style={{ color: theme.colors.warningTextOnSubtle, fontSize: theme.fontSize.xs, lineHeight: 17 }}>
              当前未开启通知权限：若系统限制阻止装完后自动打开，将不会弹出通知提醒，需从桌面图标手动启动。
            </Text>
            <Pressable onPress={onRequestNotificationPermission} hitSlop={6}>
              <Text
                style={{
                  color: theme.colors.action,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                开启更新完成通知（可选）
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  notesBox: {
    maxHeight: 168,
  },
  notesScroll: {
    maxHeight: 144,
  },
  track: {
    height: 8,
    overflow: 'hidden',
  },
  bar: {
    height: '100%',
  },
  noticeStrip: {
    borderLeftWidth: 3,
  },
  footerLinks: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 18,
    marginTop: 8,
  },
});
