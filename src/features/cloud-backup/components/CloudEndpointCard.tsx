import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { formatCloudTimestamp } from '../rules';
import type { CloudBackupEndpoint, CloudBackupEndpointOverview } from '../types';

function summarizeHost(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.host || url;
  } catch {
    return url;
  }
}

function StatusPill({
  configured,
  enabled,
  status,
}: {
  configured: boolean;
  enabled: boolean;
  status: 'idle' | 'success' | 'error';
}): React.JSX.Element {
  const { theme } = useTheme();

  let label = '缺凭据';
  let bg = theme.colors.warningSubtle;
  let fg = theme.colors.warningTextOnSubtle;

  if (configured) {
    if (!enabled) {
      label = '已暂停';
      bg = theme.colors.surfaceSunken;
      fg = theme.colors.textMuted;
    } else if (status === 'error') {
      label = '异常';
      bg = theme.colors.expenseSubtle;
      fg = theme.colors.expenseTextOnSubtle;
    } else {
      label = '已连接';
      bg = theme.colors.incomeSubtle;
      fg = theme.colors.incomeTextOnSubtle;
    }
  }

  return (
    <View style={[styles.pill, { backgroundColor: bg, borderRadius: theme.radius.full }]}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: theme.fontWeight.semibold }}>
        {label}
      </Text>
    </View>
  );
}

export function CloudEndpointCard({
  item,
  backingUpTarget,
  downloading,
  onToggleEnabled,
  onOpenConfig,
  onBackupSingle,
  onOpenSnapshots,
}: {
  item: CloudBackupEndpointOverview;
  backingUpTarget: 'all' | string | null;
  downloading: boolean;
  onToggleEnabled: (endpointId: string, enabled: boolean) => void;
  onOpenConfig: (endpoint: CloudBackupEndpoint) => void;
  onBackupSingle: (endpoint: CloudBackupEndpoint) => void;
  onOpenSnapshots: (endpoint: CloudBackupEndpoint) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const { endpoint, isConfigured } = item;
  const isWebDav = endpoint.provider === 'webdav';
  const subtitle = isWebDav
    ? `${summarizeHost(endpoint.serverUrl)} · ${endpoint.remoteDirectory}`
    : `${endpoint.accountEmail ?? '已授权账号'} · ${endpoint.folderName}/`;
  const metaLine = isWebDav
    ? `${endpoint.username} · 最近 ${formatCloudTimestamp(endpoint.lastBackupAt)}`
    : `最近 ${formatCloudTimestamp(endpoint.lastBackupAt)}`;

  return (
    <View
      style={[
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.md,
          gap: theme.spacing.sm + 2,
        },
      ]}
    >
      <View style={styles.providerHeader}>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: isWebDav ? theme.colors.transferSubtle : theme.colors.actionSubtle,
              borderRadius: theme.radius.full,
            },
          ]}
        >
          <AppIcon
            name={isWebDav ? 'server-outline' : 'logo-google'}
            size={isWebDav ? 19 : 18}
            color={
              isWebDav ? theme.colors.transferTextOnSubtle : theme.colors.actionTextOnSubtle
            }
          />
        </View>

        <View style={styles.flexBody}>
          <View style={styles.titleBadgeRow}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: theme.colors.text,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {endpoint.name}
            </Text>
            <StatusPill
              configured={isConfigured}
              enabled={endpoint.enabled}
              status={endpoint.lastStatus}
            />
          </View>
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs, marginTop: 2 }}
          >
            {subtitle}
          </Text>
        </View>

        {isConfigured ? (
          <Switch
            value={endpoint.enabled}
            onValueChange={(val) => onToggleEnabled(endpoint.id, val)}
            trackColor={{
              false: theme.colors.borderStrong,
              true: theme.colors.action,
            }}
            thumbColor={theme.colors.surfaceRaised}
          />
        ) : null}
      </View>

      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>{metaLine}</Text>

      {endpoint.lastStatus === 'error' && endpoint.lastError ? (
        <View
          style={[
            styles.errorStrip,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              borderRadius: theme.radius.sm,
            },
          ]}
        >
          <Text style={{ color: theme.colors.expenseTextOnSubtle, fontSize: theme.fontSize.xs }}>
            {endpoint.lastError}
          </Text>
        </View>
      ) : null}

      <View style={styles.actionBar}>
        <Button
          label="配置"
          variant="secondary"
          size="sm"
          onPress={() => {
            hapticLight();
            onOpenConfig(endpoint);
          }}
          style={styles.actionBtn}
        />
        {isConfigured ? (
          <>
            <Button
              label="备份"
              variant="secondary"
              size="sm"
              loading={backingUpTarget === endpoint.id}
              disabled={backingUpTarget !== null || downloading}
              onPress={() => onBackupSingle(endpoint)}
              style={styles.actionBtn}
            />
            <Button
              label="快照"
              variant="secondary"
              size="sm"
              disabled={backingUpTarget !== null || downloading}
              onPress={() => onOpenSnapshots(endpoint)}
              style={styles.actionBtn}
            />
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  providerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  flexBody: { flex: 1, minWidth: 0 },
  titleBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { paddingHorizontal: 8, paddingVertical: 2 },
  errorStrip: { borderLeftWidth: 3, paddingHorizontal: 10, paddingVertical: 6 },
  actionBar: { flexDirection: 'row', gap: 8 },
  actionBtn: { flex: 1 },
});
