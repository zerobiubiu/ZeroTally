import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { formatCloudTimestamp } from '../rules';

export interface CloudBackupOverviewCardProps {
  readyCount: number;
  latestSyncAt: string | null;
  downloadingText: string | null;
  backingUpTarget: 'all' | string | null;
  onBackupAll: () => void;
}

/** 云备份总览卡：启用备份点数、最近同步时间与一键备份按钮。 */
export function CloudBackupOverviewCard({
  readyCount,
  latestSyncAt,
  downloadingText,
  backingUpTarget,
  onBackupAll,
}: CloudBackupOverviewCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      style={[
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
      ]}
    >
      <View style={styles.overviewHeader}>
        <View
          style={[
            styles.heroIconWrap,
            {
              backgroundColor:
                readyCount > 0 ? theme.colors.actionSubtle : theme.colors.surfaceSunken,
              borderRadius: theme.radius.full,
            },
          ]}
        >
          <AppIcon
            name={readyCount > 0 ? 'cloud-done-outline' : 'cloud-upload-outline'}
            size={22}
            color={readyCount > 0 ? theme.colors.actionTextOnSubtle : theme.colors.textMuted}
          />
        </View>
        <View style={styles.flexBody}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {readyCount > 0 ? `已启用 ${readyCount} 个备份点` : '添加云备份点'}
          </Text>
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 2,
            }}
          >
            {latestSyncAt
              ? `最近同步：${formatCloudTimestamp(latestSyncAt)} · 自动滚动单文件`
              : '账本变动默认自动滚动同步，手动备份创建独立快照'}
          </Text>
        </View>
      </View>

      {downloadingText ? (
        <View
          style={[
            styles.downloadingRow,
            {
              backgroundColor: theme.colors.actionSubtle,
              borderRadius: theme.radius.md,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.sm,
            },
          ]}
        >
          <ActivityIndicator size="small" color={theme.colors.actionTextOnSubtle} />
          <Text
            style={{
              color: theme.colors.actionTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {downloadingText}
          </Text>
        </View>
      ) : null}

      <Button
        label={readyCount > 1 ? `立即同步全部 ${readyCount} 个备份点` : '立即备份'}
        variant="primary"
        disabled={readyCount === 0 || backingUpTarget !== null || downloadingText !== null}
        loading={backingUpTarget === 'all'}
        onPress={onBackupAll}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIconWrap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  downloadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flexBody: { flex: 1, minWidth: 0 },
});
