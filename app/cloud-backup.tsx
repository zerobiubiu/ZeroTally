/**
 * 约束简报（Workflow B / C）：
 * - 职责边界：编排多备份点云备份（不限数量 WebDAV / Google Drive）、一键同步全部备份点、单点备份、快照恢复与手动删除
 * - 默认行为：账本变动自动单文件滚动同步至全部已启用备份点（无开关配置）；手动备份创建独立时间戳快照（无保留上限裁剪，由用户自主管理）
 * - 视觉与交互：遵循 useTheme() 语义令牌与两档字重，单一主 CTA 置顶；全部弹窗由严格互斥状态机驱动，杜绝 Android 双层 Modal 叠加且零原生 Alert.alert
 */
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { CloudSnapshotsSheet } from '../src/features/cloud-backup/components/CloudSnapshotsSheet';
import { GoogleDriveConfigSheet } from '../src/features/cloud-backup/components/GoogleDriveConfigSheet';
import { WebDavConfigSheet } from '../src/features/cloud-backup/components/WebDavConfigSheet';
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
  testWebDavEndpoint,
} from '../src/features/cloud-backup/service';
import type {
  CloudBackupEndpoint,
  CloudBackupEndpointOverview,
  CloudBackupOverview,
  CloudSnapshotItem,
  ConnectGoogleDriveEndpointInput,
  GoogleDriveEndpoint,
  SaveWebDavEndpointInput,
  WebDavEndpoint,
} from '../src/features/cloud-backup/types';
import type { ValidatedLedgerImport } from '../src/features/export/types';
import { syncDailyReminderSchedule } from '../src/features/reminders/native-reminder';
import { getDailyReminderConfig } from '../src/features/reminders/repository';
import {
  hapticLight,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { useTheme } from '../src/theme/theme-context';

type ActiveCloudModal =
  | { kind: 'none' }
  | { kind: 'webdav-config'; endpointId: string | null }
  | { kind: 'google-config'; endpointId: string | null }
  | { kind: 'snapshots'; endpoint: CloudBackupEndpoint }
  | {
      kind: 'confirm-restore';
      endpoint: CloudBackupEndpoint;
      snapshot: CloudSnapshotItem;
      validated: ValidatedLedgerImport;
    }
  | {
      kind: 'confirm-delete-snapshot';
      endpoint: CloudBackupEndpoint;
      snapshot: CloudSnapshotItem;
    }
  | { kind: 'confirm-remove'; endpoint: CloudBackupEndpoint }
  | {
      kind: 'notice';
      title: string;
      message: string;
      tone: 'primary' | 'destructive';
      icon: string;
    };

function summarizeHost(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.host || url;
  } catch {
    return url;
  }
}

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
    if (!overview) {
      return null;
    }
    const times = overview.endpoints
      .map((item) => item.endpoint.lastBackupAt)
      .filter((item): item is string => Boolean(item));
    if (times.length === 0) {
      return null;
    }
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
    [db]
  );

  const handleOpenSnapshots = (endpoint: CloudBackupEndpoint) => {
    hapticLight();
    setSnapshots([]);
    setSnapshotsError(null);
    setActiveModal({ kind: 'snapshots', endpoint });
    void loadSnapshotsForEndpoint(endpoint.id);
  };

  const handleBackupAll = async () => {
    if (backingUpTarget !== null) {
      return;
    }
    hapticLight();
    setBackingUpTarget('all');
    try {
      const results = await backupToAllEnabledEndpoints(db);
      await reloadOverview();
      const succeeded = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);

      if (failed.length === 0) {
        hapticSuccess();
        const details = succeeded
          .map((r) => `${r.endpointName}（${r.transactionCount ?? 0} 笔账目）`)
          .join('\n');
        setActiveModal({
          kind: 'notice',
          title: '同步备份完成',
          message: details,
          tone: 'primary',
          icon: 'checkmark-circle-outline',
        });
      } else {
        hapticWarning();
        const lines = results.map((r) =>
          r.ok
            ? `${r.endpointName}：已上传 ${r.filename ?? ''}`
            : `${r.endpointName}：${r.error ?? '失败'}`
        );
        setActiveModal({
          kind: 'notice',
          title: succeeded.length > 0 ? '部分备份点同步失败' : '云备份失败',
          message: lines.join('\n'),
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
    if (backingUpTarget !== null) {
      return;
    }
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
    snapshot: CloudSnapshotItem
  ) => {
    setActiveModal({ kind: 'none' });
    setDownloadingText(`正在从 ${endpoint.name} 下载并校验快照…`);
    try {
      const validated = await downloadAndValidateCloudSnapshot(db, endpoint.id, snapshot);
      setModalError(null);
      setActiveModal({
        kind: 'confirm-restore',
        endpoint,
        snapshot,
        validated,
      });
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
    if (activeModal.kind !== 'confirm-restore' || modalBusy) {
      return;
    }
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
    if (activeModal.kind !== 'confirm-delete-snapshot' || modalBusy) {
      return;
    }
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
    if (activeModal.kind !== 'confirm-remove' || modalBusy) {
      return;
    }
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

  const editingWebDavItem: CloudBackupEndpointOverview | null =
    activeModal.kind === 'webdav-config' && activeModal.endpointId
      ? (endpointItems.find(
          (item) => item.endpoint.id === activeModal.endpointId && item.endpoint.provider === 'webdav'
        ) ?? null)
      : null;

  const editingGoogleItem: CloudBackupEndpointOverview | null =
    activeModal.kind === 'google-config' && activeModal.endpointId
      ? (endpointItems.find(
          (item) =>
            item.endpoint.id === activeModal.endpointId && item.endpoint.provider === 'google-drive'
        ) ?? null)
      : null;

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
          {/* 顶部同步概览卡 + 单一主 CTA */}
          <View
            style={[
              styles.card,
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

          {/* 备份点列表 + 快速添加 */}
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
                  styles.card,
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
              endpointItems.map((item) => {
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
                    key={endpoint.id}
                    style={[
                      styles.card,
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
                            backgroundColor: isWebDav
                              ? theme.colors.transferSubtle
                              : theme.colors.actionSubtle,
                            borderRadius: theme.radius.full,
                          },
                        ]}
                      >
                        <AppIcon
                          name={isWebDav ? 'server-outline' : 'logo-google'}
                          size={isWebDav ? 19 : 18}
                          color={
                            isWebDav
                              ? theme.colors.transferTextOnSubtle
                              : theme.colors.actionTextOnSubtle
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
                          style={{
                            color: theme.colors.textMuted,
                            fontSize: theme.fontSize.xs,
                            marginTop: 2,
                          }}
                        >
                          {subtitle}
                        </Text>
                      </View>

                      {isConfigured ? (
                        <Switch
                          value={endpoint.enabled}
                          onValueChange={(val) => void handleToggleEndpoint(endpoint.id, val)}
                          trackColor={{
                            false: theme.colors.borderStrong,
                            true: theme.colors.action,
                          }}
                          thumbColor={theme.colors.surfaceRaised}
                        />
                      ) : null}
                    </View>

                    <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                      {metaLine}
                    </Text>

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
                        <Text
                          style={{
                            color: theme.colors.expenseTextOnSubtle,
                            fontSize: theme.fontSize.xs,
                          }}
                        >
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
                          setActiveModal({
                            kind: isWebDav ? 'webdav-config' : 'google-config',
                            endpointId: endpoint.id,
                          });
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
                            disabled={backingUpTarget !== null || downloadingText !== null}
                            onPress={() => void handleBackupSingle(endpoint)}
                            style={styles.actionBtn}
                          />
                          <Button
                            label="快照"
                            variant="secondary"
                            size="sm"
                            disabled={backingUpTarget !== null || downloadingText !== null}
                            onPress={() => handleOpenSnapshots(endpoint)}
                            style={styles.actionBtn}
                          />
                        </>
                      ) : null}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      )}

      {/* 1. WebDAV 备份点配置抽屉 */}
      {overview ? (
        <WebDavConfigSheet
          visible={activeModal.kind === 'webdav-config'}
          endpoint={(editingWebDavItem?.endpoint as WebDavEndpoint | undefined) ?? null}
          hasSavedPassword={editingWebDavItem?.hasCredentials ?? false}
          onClose={() => setActiveModal({ kind: 'none' })}
          onTest={(input) => testWebDavEndpoint(input)}
          onSave={handleSaveWebDav}
          onRequestRemove={
            editingWebDavItem
              ? () => {
                  setModalError(null);
                  setActiveModal({
                    kind: 'confirm-remove',
                    endpoint: editingWebDavItem.endpoint,
                  });
                }
              : undefined
          }
        />
      ) : null}

      {/* 2. Google Drive 备份点授权配置抽屉 */}
      {overview ? (
        <GoogleDriveConfigSheet
          visible={activeModal.kind === 'google-config'}
          endpoint={(editingGoogleItem?.endpoint as GoogleDriveEndpoint | undefined) ?? null}
          hasSavedTokens={editingGoogleItem?.hasCredentials ?? false}
          presetClientId={overview.presetGoogleClientId}
          onClose={() => setActiveModal({ kind: 'none' })}
          onAuthorize={handleAuthorizeGoogle}
          onRequestRemove={
            editingGoogleItem
              ? () => {
                  setModalError(null);
                  setActiveModal({
                    kind: 'confirm-remove',
                    endpoint: editingGoogleItem.endpoint,
                  });
                }
              : undefined
          }
        />
      ) : null}

      {/* 3. 快照列表抽屉 */}
      <CloudSnapshotsSheet
        visible={activeModal.kind === 'snapshots'}
        endpointName={activeModal.kind === 'snapshots' ? activeModal.endpoint.name : null}
        snapshots={snapshots}
        loading={snapshotsLoading}
        error={snapshotsError}
        onClose={() => setActiveModal({ kind: 'none' })}
        onRefresh={() => {
          if (activeModal.kind === 'snapshots') {
            void loadSnapshotsForEndpoint(activeModal.endpoint.id);
          }
        }}
        onRequestRestore={(snapshot) => {
          if (activeModal.kind === 'snapshots') {
            void handleRequestRestoreSnapshot(activeModal.endpoint, snapshot);
          }
        }}
        onRequestDelete={(snapshot) => {
          if (activeModal.kind === 'snapshots') {
            setModalError(null);
            setActiveModal({
              kind: 'confirm-delete-snapshot',
              endpoint: activeModal.endpoint,
              snapshot,
            });
          }
        }}
      />

      {/* 4. 校验通过后的覆盖恢复确认弹窗 */}
      <ConfirmDialog
        visible={activeModal.kind === 'confirm-restore'}
        title="确认用云端快照覆盖恢复？"
        message={
          activeModal.kind === 'confirm-restore'
            ? `已从「${activeModal.endpoint.name}」下载并校验「${activeModal.snapshot.filename}」，确认后将完整替换当前账本与全部应用设置。`
            : ''
        }
        icon="cloud-download-outline"
        tone="primary"
        confirmLabel="确认恢复"
        loading={modalBusy}
        error={modalError}
        onCancel={() => {
          if (!modalBusy) {
            setModalError(null);
            setActiveModal({ kind: 'none' });
          }
        }}
        onConfirm={() => void handleConfirmRestore()}
      >
        {activeModal.kind === 'confirm-restore' ? (
          <View style={{ gap: theme.spacing.sm }}>
            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                  gap: theme.spacing.xs,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                账目 {activeModal.validated.payload.summary.transactionCount} 笔 · 账户{' '}
                {activeModal.validated.payload.summary.accountCount} 个 · 分类{' '}
                {activeModal.validated.payload.summary.categoryCount} 个
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                快捷模板 {activeModal.validated.payload.summary.quickTemplateCount} 项 · 校验指纹
                {activeModal.validated.checksumMatched ? '完整匹配' : '已变更（已通过结构校验）'}
              </Text>
            </View>

            {activeModal.validated.warnings.length > 0 ? (
              <View
                style={[
                  styles.errorStrip,
                  {
                    backgroundColor: theme.colors.warningSubtle,
                    borderLeftColor: theme.colors.warning,
                    borderRadius: theme.radius.sm,
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.warningTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                  }}
                >
                  {activeModal.validated.warnings[0]}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </ConfirmDialog>

      {/* 5. 删除云端单份快照确认弹窗 */}
      <ConfirmDialog
        visible={activeModal.kind === 'confirm-delete-snapshot'}
        title="删除云端快照？"
        message={
          activeModal.kind === 'confirm-delete-snapshot'
            ? `将从「${activeModal.endpoint.name}」永久删除「${activeModal.snapshot.filename}」，不影响本地账本数据。`
            : ''
        }
        icon="trash-outline"
        tone="destructive"
        confirmLabel="确认删除"
        loading={modalBusy}
        error={modalError}
        onCancel={() => {
          if (!modalBusy) {
            setModalError(null);
            setActiveModal({ kind: 'none' });
          }
        }}
        onConfirm={() => void handleConfirmDeleteSnapshot()}
      />

      {/* 6. 删除备份点确认弹窗 */}
      <ConfirmDialog
        visible={activeModal.kind === 'confirm-remove'}
        title={
          activeModal.kind === 'confirm-remove'
            ? `删除备份点「${activeModal.endpoint.name}」？`
            : ''
        }
        message="将清除本机硬件安全存储中的凭据或授权令牌，已上传的云端备份文件会保留在你的网盘中。"
        icon="trash-outline"
        tone="destructive"
        confirmLabel="确认删除"
        loading={modalBusy}
        error={modalError}
        onCancel={() => {
          if (!modalBusy) {
            setModalError(null);
            setActiveModal({ kind: 'none' });
          }
        }}
        onConfirm={() => void handleConfirmRemove()}
      />

      {/* 7. 结果提示弹窗 */}
      <ConfirmDialog
        visible={activeModal.kind === 'notice'}
        title={activeModal.kind === 'notice' ? activeModal.title : ''}
        message={activeModal.kind === 'notice' ? activeModal.message : ''}
        icon={activeModal.kind === 'notice' ? activeModal.icon : 'checkmark-circle-outline'}
        tone={activeModal.kind === 'notice' ? activeModal.tone : 'primary'}
        confirmLabel="知道了"
        hideCancel
        onCancel={() => setActiveModal({ kind: 'none' })}
        onConfirm={() => setActiveModal({ kind: 'none' })}
      />
    </SafeScreen>
  );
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
    <View
      style={[
        styles.pill,
        {
          backgroundColor: bg,
          borderRadius: theme.radius.full,
        },
      ]}
    >
      <Text
        style={{
          color: fg,
          fontSize: 11,
          fontWeight: theme.fontWeight.semibold,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {},
  overviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIconWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  providerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flexBody: {
    flex: 1,
    minWidth: 0,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  errorStrip: {
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionBar: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
  },
  previewBox: {},
});
