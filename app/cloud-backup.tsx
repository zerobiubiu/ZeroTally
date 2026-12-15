/**
 * 约束简报（Workflow B / C）：
 * - 职责边界：编排多备份点云备份（不限数量 WebDAV / Google Drive）、一键同步全部备份点、单点备份、快照恢复与手动删除
 */
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  CloudBackupModals,
  type ActiveCloudModal,
} from '../src/features/cloud-backup/components/CloudBackupModals';
import { CloudEndpointCard } from '../src/features/cloud-backup/components/CloudEndpointCard';
import { formatCloudTimestamp } from '../src/features/cloud-backup/rules';
import {
  backupToAllEnabledEndpoints,
  backupToCloudEndpoint,
  connectGoogleDriveEndpoint,
  deleteCloudSnapshot,
  downloadAndValidateCloudSnapshot,
  getCloudBackupOverview,
  listCloudSnapshots,
  removeCloudEndpoint,
  restoreCloudSnapshot,
  saveWebDavEndpoint,
  setCloudEndpointEnabled,
} from '../src/features/cloud-backup/service';
import type {
  CloudBackupEndpoint,
  CloudBackupOverview,
  CloudSnapshotItem,
  ConnectGoogleDriveEndpointInput,
  SaveWebDavEndpointInput,
} from '../src/features/cloud-backup/types';
import { getDailyReminderConfig } from '../src/features/reminders';
import { syncDailyReminderSchedule } from '../src/features/reminders/native-reminder';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { useTheme } from '../src/theme/theme-context';

export default function CloudBackupScreen(): React.JSX.Element {
  const { theme, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();

  const [overview, setOverview] = useState<CloudBackupOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [backingUpTarget, setBackingUpTarget] = useState<'all' | string | null>(null);
  const [downloadingText, setDownloadingText] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<ActiveCloudModal>({ kind: 'none' });
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [snapshots, setSnapshots] = useState<CloudSnapshotItem[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [snapshotsError, setSnapshotsError] = useState<string | null>(null);

  const reloadOverview = useCallback(async () => {
    try {
      const next = await getCloudBackupOverview(db);
      setOverview(next);
    } finally {
      setLoadingOverview(false);
    }
  }, [db]);

  useEffect(() => {
    void reloadOverview();
  }, [reloadOverview]);

  const latestSyncAt = useMemo(() => {
    if (!overview) return null;
    const times = overview.endpoints
      .map((item) => item.endpoint.lastBackupAt)
      .filter((item): item is string => Boolean(item));
    if (times.length === 0) return null;
    times.sort((a, b) => Date.parse(b) - Date.parse(a));
    return times[0] ?? null;
  }, [overview]);

  const loadSnapshotsForEndpoint = useCallback(
    async (endpointId: string) => {
      setSnapshotsLoading(true);
      setSnapshotsError(null);
      try {
        const list = await listCloudSnapshots(db, endpointId);
        setSnapshots(list);
      } catch (err) {
        setSnapshots([]);
        setSnapshotsError(err instanceof Error ? err.message : '无法读取云端快照');
      } finally {
        setSnapshotsLoading(false);
      }
    },
    [db],
  );

  const handleOpenSnapshots = (endpoint: CloudBackupEndpoint) => {
    hapticLight();
    setSnapshots([]);
    setSnapshotsError(null);
    setActiveModal({ kind: 'snapshots', endpoint });
    void loadSnapshotsForEndpoint(endpoint.id);
  };

  const handleBackupAll = async () => {
    if (backingUpTarget !== null) return;
    hapticLight();
    setBackingUpTarget('all');
    try {
      const results = await backupToAllEnabledEndpoints(db);
      await reloadOverview();
      const succeeded = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);

      if (failed.length === 0) {
        hapticSuccess();
        setActiveModal({
          kind: 'notice',
          title: '同步备份完成',
          message: succeeded
            .map((r) => `${r.endpointName}（${r.transactionCount ?? 0} 笔账目）`)
            .join('\n'),
          tone: 'primary',
          icon: 'checkmark-circle-outline',
        });
      } else {
        hapticWarning();
        setActiveModal({
          kind: 'notice',
          title: succeeded.length > 0 ? '部分备份点同步失败' : '云备份失败',
          message: results
            .map((r) =>
              r.ok
                ? `${r.endpointName}：已上传 ${r.filename ?? ''}`
                : `${r.endpointName}：${r.error ?? '失败'}`,
            )
            .join('\n'),
          tone: 'destructive',
          icon: 'alert-circle-outline',
        });
      }
    } catch (err) {
      hapticWarning();
      setActiveModal({
        kind: 'notice',
        title: '无法执行云备份',
        message: err instanceof Error ? err.message : '请先添加并启用至少一个云备份点',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    } finally {
      setBackingUpTarget(null);
    }
  };

  const handleBackupSingle = async (endpoint: CloudBackupEndpoint) => {
    if (backingUpTarget !== null) return;
    hapticLight();
    setBackingUpTarget(endpoint.id);
    try {
      const result = await backupToCloudEndpoint(db, endpoint.id);
      await reloadOverview();
      if (result.ok) {
        hapticSuccess();
        setActiveModal({
          kind: 'notice',
          title: `${endpoint.name} 备份成功`,
          message: `已上传 ${result.filename ?? ''}（共 ${result.transactionCount ?? 0} 笔账目）。`,
          tone: 'primary',
          icon: 'checkmark-circle-outline',
        });
      } else {
        hapticWarning();
        setActiveModal({
          kind: 'notice',
          title: `${endpoint.name} 备份失败`,
          message: result.error ?? '上传备份失败',
          tone: 'destructive',
          icon: 'alert-circle-outline',
        });
      }
    } finally {
      setBackingUpTarget(null);
    }
  };

  const handleRequestRestoreSnapshot = async (
    endpoint: CloudBackupEndpoint,
    snapshot: CloudSnapshotItem,
  ) => {
    setActiveModal({ kind: 'none' });
    setDownloadingText(`正在从 ${endpoint.name} 下载并校验快照…`);
    try {
      const validated = await downloadAndValidateCloudSnapshot(db, endpoint.id, snapshot);
      setModalError(null);
      setActiveModal({ kind: 'confirm-restore', endpoint, snapshot, validated });
    } catch (err) {
      hapticWarning();
      setActiveModal({
        kind: 'notice',
        title: '快照下载或校验失败',
        message: err instanceof Error ? err.message : '无法下载或解析所选云端快照',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    } finally {
      setDownloadingText(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (activeModal.kind !== 'confirm-restore' || modalBusy) return;
    setModalBusy(true);
    setModalError(null);
    try {
      const summary = await restoreCloudSnapshot(db, activeModal.validated, {
        provider: activeModal.endpoint.provider,
        filename: activeModal.snapshot.filename,
      });
      setPreference(summary.themePreference);
      await syncDailyReminderSchedule(await getDailyReminderConfig(db)).catch(() => undefined);
      notifyChange({ skipAutoBackup: true });
      await reloadOverview();
      hapticSuccess();
      setActiveModal({
        kind: 'notice',
        title: '云端快照已恢复',
        message: `已恢复 ${summary.transactionCount} 笔账目、${summary.accountCount} 个账户、${summary.categoryCount} 个分类与全部应用设置。`,
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setModalError(err instanceof Error ? err.message : '覆盖恢复失败，原账本未受影响');
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmDeleteSnapshot = async () => {
    if (activeModal.kind !== 'confirm-delete-snapshot' || modalBusy) return;
    const { endpoint, snapshot } = activeModal;
    setModalBusy(true);
    setModalError(null);
    try {
      await deleteCloudSnapshot(db, endpoint.id, snapshot);
      hapticSuccess();
      setActiveModal({
        kind: 'notice',
        title: '快照已删除',
        message: `已从 ${endpoint.name} 删除「${snapshot.filename}」。`,
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setModalError(err instanceof Error ? err.message : '删除云端快照失败');
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (activeModal.kind !== 'confirm-remove' || modalBusy) return;
    const { endpoint } = activeModal;
    setModalBusy(true);
    setModalError(null);
    try {
      await removeCloudEndpoint(db, endpoint.id);
      notifyChange();
      await reloadOverview();
      hapticSuccess();
      setActiveModal({ kind: 'none' });
    } catch (err) {
      hapticWarning();
      setModalError(err instanceof Error ? err.message : '删除备份点失败');
    } finally {
      setModalBusy(false);
    }
  };

  const handleSaveWebDav = async (input: SaveWebDavEndpointInput) => {
    await saveWebDavEndpoint(db, input);
    notifyChange();
    await reloadOverview();
  };

  const handleAuthorizeGoogle = async (input: ConnectGoogleDriveEndpointInput) => {
    await connectGoogleDriveEndpoint(db, input);
    notifyChange();
    await reloadOverview();
  };

  const handleToggleEndpoint = async (endpointId: string, enabled: boolean) => {
    hapticLight();
    await setCloudEndpointEnabled(db, endpointId, enabled);
    notifyChange();
    await reloadOverview();
  };

  const readyCount = overview?.readyEndpoints.length ?? 0;
  const endpointItems = overview?.endpoints ?? [];

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '云备份' }} />

      {loadingOverview || !overview ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{
            padding: theme.spacing.lg,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
            gap: theme.spacing.md,
          }}
        >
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
                  color={
                    readyCount > 0 ? theme.colors.actionTextOnSubtle : theme.colors.textMuted
                  }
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
              onPress={() => void handleBackupAll()}
            />
          </View>

          <View style={{ gap: theme.spacing.sm }}>
            <SectionHeader
              title={`备份点${endpointItems.length > 0 ? ` (${endpointItems.length})` : ''}`}
              right={
                <View style={styles.addRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="添加 WebDAV 备份点"
                    onPress={() => {
                      hapticLight();
                      setActiveModal({ kind: 'webdav-config', endpointId: null });
                    }}
                    style={({ pressed }) => [
                      styles.addPill,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.full,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="add" size={14} color={theme.colors.action} />
                    <Text
                      style={{
                        color: theme.colors.action,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      WebDAV
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="添加 Google Drive 备份点"
                    onPress={() => {
                      hapticLight();
                      setActiveModal({ kind: 'google-config', endpointId: null });
                    }}
                    style={({ pressed }) => [
                      styles.addPill,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.full,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="add" size={14} color={theme.colors.action} />
                    <Text
                      style={{
                        color: theme.colors.action,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      Google Drive
                    </Text>
                  </Pressable>
                </View>
              }
            />

            {endpointItems.length === 0 ? (
              <View
                style={[
                  theme.elevation.card,
                  {
                    backgroundColor: theme.colors.surfaceRaised,
                    borderRadius: theme.radius.lg,
                    padding: theme.spacing.lg,
                  },
                ]}
              >
                <EmptyState
                  icon="cloud-outline"
                  title="尚未添加备份点"
                  description="可同时添加多个 WebDAV 或 Google Drive，备份时自动同步至全部已启用备份点"
                />
              </View>
            ) : (
              endpointItems.map((item) => (
                <CloudEndpointCard
                  key={item.endpoint.id}
                  item={item}
                  backingUpTarget={backingUpTarget}
                  downloading={downloadingText !== null}
                  onToggleEnabled={(id, enabled) => void handleToggleEndpoint(id, enabled)}
                  onOpenConfig={(endpoint) =>
                    setActiveModal({
                      kind: endpoint.provider === 'webdav' ? 'webdav-config' : 'google-config',
                      endpointId: endpoint.id,
                    })
                  }
                  onBackupSingle={(endpoint) => void handleBackupSingle(endpoint)}
                  onOpenSnapshots={handleOpenSnapshots}
                />
              ))
            )}
          </View>
        </ScrollView>
      )}

      <CloudBackupModals
        db={db}
        overview={overview}
        activeModal={activeModal}
        modalBusy={modalBusy}
        modalError={modalError}
        snapshots={snapshots}
        snapshotsLoading={snapshotsLoading}
        snapshotsError={snapshotsError}
        onSetModal={setActiveModal}
        onClearError={() => setModalError(null)}
        onSaveWebDav={handleSaveWebDav}
        onAuthorizeGoogle={handleAuthorizeGoogle}
        onRefreshSnapshots={(id) => void loadSnapshotsForEndpoint(id)}
        onRequestRestoreSnapshot={(endpoint, snapshot) =>
          void handleRequestRestoreSnapshot(endpoint, snapshot)
        }
        onConfirmRestore={() => void handleConfirmRestore()}
        onConfirmDeleteSnapshot={() => void handleConfirmDeleteSnapshot()}
        onConfirmRemove={() => void handleConfirmRemove()}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  overviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIconWrap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  downloadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  flexBody: { flex: 1, minWidth: 0 },
});
