/**
 * 升级完成后的首次启动摘要弹窗（展示更新版本、清理缓存/刷新小组件反馈与精简更新说明）。
 */
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useTheme } from '../../../theme/theme-context';
import type { PostUpgradeSummary } from '../types';

export interface PostUpgradeDialogProps {
  summary: PostUpgradeSummary | null;
  onDismiss: () => void;
}

export function PostUpgradeDialog({
  summary,
  onDismiss,
}: PostUpgradeDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  if (!summary) {
    return null;
  }

  const versionRange = summary.previousVersionName
    ? `v${summary.previousVersionName} → v${summary.currentVersionName}`
    : `v${summary.currentVersionName}`;

  return (
    <ConfirmDialog
      visible
      title={`已更新至 v${summary.currentVersionName}`}
      message={`${versionRange} · 已自动完成数据结构检查、清理安装包缓存并刷新桌面小组件。`}
      icon="checkmark-circle-outline"
      tone="primary"
      confirmLabel="开始使用"
      hideCancel
      onCancel={onDismiss}
      onConfirm={onDismiss}
    >
      {summary.releaseNotes ? (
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
              {summary.releaseNotes}
            </Text>
          </ScrollView>
        </View>
      ) : null}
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
});
