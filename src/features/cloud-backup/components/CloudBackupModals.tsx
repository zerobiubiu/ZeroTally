import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SqlExecutor } from '../../../db/types';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useTheme } from '../../../theme/theme-context';
import type { ValidatedLedgerImport } from '../../export/types';
import { testWebDavEndpoint } from '../service';
import type {
  CloudBackupEndpoint,
  CloudBackupEndpointOverview,
  CloudBackupOverview,
  CloudSnapshotItem,
  ConnectGoogleDriveEndpointInput,
  GoogleDriveEndpoint,
  SaveWebDavEndpointInput,
  WebDavEndpoint,
} from '../types';
import { CloudSnapshotsSheet } from './CloudSnapshotsSheet';
import { GoogleDriveConfigSheet } from './GoogleDriveConfigSheet';
import { WebDavConfigSheet } from './WebDavConfigSheet';

export type ActiveCloudModal =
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

export function CloudBackupModals({
  db,
  overview,
  activeModal,
  modalBusy,
  modalError,
  snapshots,
  snapshotsLoading,
  snapshotsError,
  onSetModal,
  onClearError,
  onSaveWebDav,
  onAuthorizeGoogle,
  onRefreshSnapshots,
  onRequestRestoreSnapshot,
  onConfirmRestore,
  onConfirmDeleteSnapshot,
  onConfirmRemove,
}: {
  db: SqlExecutor;
  overview: CloudBackupOverview | null;
  activeModal: ActiveCloudModal;
  modalBusy: boolean;
  modalError: string | null;
  snapshots: readonly CloudSnapshotItem[];
  snapshotsLoading: boolean;
  snapshotsError: string | null;
  onSetModal: (modal: ActiveCloudModal) => void;
  onClearError: () => void;
  onSaveWebDav: (input: SaveWebDavEndpointInput) => Promise<void>;
  onAuthorizeGoogle: (input: ConnectGoogleDriveEndpointInput) => Promise<void>;
  onRefreshSnapshots: (endpointId: string) => void;
  onRequestRestoreSnapshot: (endpoint: CloudBackupEndpoint, snapshot: CloudSnapshotItem) => void;
  onConfirmRestore: () => void;
  onConfirmDeleteSnapshot: () => void;
  onConfirmRemove: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const endpointItems = overview?.endpoints ?? [];

  const editingWebDavItem: CloudBackupEndpointOverview | null =
    activeModal.kind === 'webdav-config' && activeModal.endpointId
      ? (endpointItems.find(
          (item) =>
            item.endpoint.id === activeModal.endpointId && item.endpoint.provider === 'webdav',
        ) ?? null)
      : null;

  const editingGoogleItem: CloudBackupEndpointOverview | null =
    activeModal.kind === 'google-config' && activeModal.endpointId
      ? (endpointItems.find(
          (item) =>
            item.endpoint.id === activeModal.endpointId &&
            item.endpoint.provider === 'google-drive',
        ) ?? null)
      : null;

  return (
    <>
      {overview ? (
        <WebDavConfigSheet
          visible={activeModal.kind === 'webdav-config'}
          endpoint={(editingWebDavItem?.endpoint as WebDavEndpoint | undefined) ?? null}
          hasSavedPassword={editingWebDavItem?.hasCredentials ?? false}
          onClose={() => onSetModal({ kind: 'none' })}
          onTest={(input) => testWebDavEndpoint(input, { db: db ?? undefined })}
          onSave={onSaveWebDav}
          onRequestRemove={
            editingWebDavItem
              ? () => {
                  onClearError();
                  onSetModal({ kind: 'confirm-remove', endpoint: editingWebDavItem.endpoint });
                }
              : undefined
          }
        />
      ) : null}

      {overview ? (
        <GoogleDriveConfigSheet
          visible={activeModal.kind === 'google-config'}
          endpoint={(editingGoogleItem?.endpoint as GoogleDriveEndpoint | undefined) ?? null}
          hasSavedTokens={editingGoogleItem?.hasCredentials ?? false}
          presetClientId={overview.presetGoogleClientId}
          onClose={() => onSetModal({ kind: 'none' })}
          onAuthorize={onAuthorizeGoogle}
          onRequestRemove={
            editingGoogleItem
              ? () => {
                  onClearError();
                  onSetModal({ kind: 'confirm-remove', endpoint: editingGoogleItem.endpoint });
                }
              : undefined
          }
        />
      ) : null}

      <CloudSnapshotsSheet
        visible={activeModal.kind === 'snapshots'}
        endpointName={activeModal.kind === 'snapshots' ? activeModal.endpoint.name : null}
        snapshots={snapshots}
        loading={snapshotsLoading}
        error={snapshotsError}
        onClose={() => onSetModal({ kind: 'none' })}
        onRefresh={() => {
          if (activeModal.kind === 'snapshots') {
            onRefreshSnapshots(activeModal.endpoint.id);
          }
        }}
        onRequestRestore={(snapshot) => {
          if (activeModal.kind === 'snapshots') {
            onRequestRestoreSnapshot(activeModal.endpoint, snapshot);
          }
        }}
        onRequestDelete={(snapshot) => {
          if (activeModal.kind === 'snapshots') {
            onClearError();
            onSetModal({
              kind: 'confirm-delete-snapshot',
              endpoint: activeModal.endpoint,
              snapshot,
            });
          }
        }}
      />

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
            onClearError();
            onSetModal({ kind: 'none' });
          }
        }}
        onConfirm={onConfirmRestore}
      >
        {activeModal.kind === 'confirm-restore' ? (
          <View style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
                padding: theme.spacing.md,
                gap: theme.spacing.xs,
              }}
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
                  style={{ color: theme.colors.warningTextOnSubtle, fontSize: theme.fontSize.xs }}
                >
                  {activeModal.validated.warnings[0]}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </ConfirmDialog>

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
            onClearError();
            onSetModal({ kind: 'none' });
          }
        }}
        onConfirm={onConfirmDeleteSnapshot}
      />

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
            onClearError();
            onSetModal({ kind: 'none' });
          }
        }}
        onConfirm={onConfirmRemove}
      />

      <ConfirmDialog
        visible={activeModal.kind === 'notice'}
        title={activeModal.kind === 'notice' ? activeModal.title : ''}
        message={activeModal.kind === 'notice' ? activeModal.message : ''}
        icon={activeModal.kind === 'notice' ? activeModal.icon : 'checkmark-circle-outline'}
        tone={activeModal.kind === 'notice' ? activeModal.tone : 'primary'}
        confirmLabel="知道了"
        hideCancel
        onCancel={() => onSetModal({ kind: 'none' })}
        onConfirm={() => onSetModal({ kind: 'none' })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  errorStrip: { borderLeftWidth: 3, paddingHorizontal: 10, paddingVertical: 6 },
});
