/**
 * 约束简报（Workflow B / C）：
 * - 职责边界：退款处理、交互偏好、完整 JSON 备份与恢复、清空账本和诊断入口
 * - 安全与一致化：所有确认与结果反馈统一走 ActionSheet / ConfirmDialog / ClearLedgerDialog，零原生 Alert.alert
 */
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { getDatabaseStats, resetDatabase, type DatabaseStats } from '../src/db/seed';
import { syncDailyReminderSchedule } from '../src/features/reminders/native-reminder';
import { getDailyReminderConfig } from '../src/features/reminders';
import { clearAutoBackupPending, suppressAutoCloudBackup } from '../src/features/cloud-backup/service';
import { BackupPasswordDialog } from '../src/features/export/components/BackupPasswordDialog';
import {
  BackupPasswordRequiredError,
  EXPORT_SCHEMA_VERSION,
  generateLedgerExport,
  getLedgerRollbackInfo,
  importFullLedgerBackup,
  pickJsonFileText,
  readLedgerBackup,
  restoreLedgerRollback,
  saveExportArtifactToDirectory,
  shareExportArtifact,
  type LedgerRollbackInfo,
  type ValidatedLedgerImport,
} from '../src/features/export';
import { AdvancedBackupActionSheets } from '../src/features/settings/components/AdvancedBackupActionSheets';
import { AdvancedBackupSection } from '../src/features/settings/components/AdvancedBackupSection';
import { ClearLedgerDialog } from '../src/features/settings/components/ClearLedgerDialog';
import { AppUpdateSettingsSection } from '../src/features/app-update';
import { InteractivePreferencesSection } from '../src/features/settings/components/InteractivePreferencesSection';
import { RefundAccountingSection } from '../src/features/settings/components/RefundAccountingSection';
import { getDiagnosticConfig } from '../src/features/settings';
import { logWarn } from '../src/shared/diagnostics/logger';
import {
  hapticLight,
  hapticMedium,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SettingLinkRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

export default function AdvancedSettingsScreen(): React.JSX.Element {
  const { theme, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const [diagnosticsUnlocked, setDiagnosticsUnlocked] = useState(false);

  const [stats, setStats] = useState<DatabaseStats>({
    transactionCount: 0,
    activeAccountCount: 0,
    archivedAccountCount: 0,
    activeCategoryCount: 0,
  });

  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [pendingImport, setPendingImport] = useState<{
    filename: string;
    validated: ValidatedLedgerImport;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearConfirmSheetOpen, setClearConfirmSheetOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const [rollbackInfo, setRollbackInfo] = useState<LedgerRollbackInfo | null>(null);
  const [restoreRollbackConfirmOpen, setRestoreRollbackConfirmOpen] = useState(false);
  const [restoringRollback, setRestoringRollback] = useState(false);
  const [rollbackError, setRollbackError] = useState<string | null>(null);

  const [passwordRequest, setPasswordRequest] = useState<{
    filename: string;
    content: string;
  } | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [noticeDialog, setNoticeDialog] = useState<{
    title: string;
    message: string;
    tone: 'primary' | 'destructive';
    icon: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [data, diagCfg, rollback] = await Promise.all([
        getDatabaseStats(db),
        getDiagnosticConfig(db),
        getLedgerRollbackInfo(db).catch(() => null),
      ]);
      if (active) {
        setStats(data);
        setDiagnosticsUnlocked(diagCfg.unlocked);
        setRollbackInfo(rollback);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  const handleExportJson = async (target: 'save' | 'share') => {
    setExporting(true);
    try {
      const artifact = await generateLedgerExport(db);
      if (target === 'save') {
        const res = await saveExportArtifactToDirectory(artifact);
        if (res.saved) {
          hapticSuccess();
          setNoticeDialog({
            title: '导出成功',
            message: `${artifact.filename}（含 ${artifact.transactionCount} 笔账目、${artifact.accountCount} 个账户、${artifact.categoryCount} 个分类及全部应用设置，v${EXPORT_SCHEMA_VERSION} 格式并附完整性校验，${artifact.encrypted ? '已使用备份密码加密' : '当前为明文 JSON'}）。`,
            tone: 'primary',
            icon: 'checkmark-circle-outline',
          });
        }
      } else {
        await shareExportArtifact(artifact);
      }
    } catch (err) {
      hapticWarning();
      setNoticeDialog({
        title: '导出失败',
        message: err instanceof Error ? err.message : '无法写入或分享 JSON 文件',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    } finally {
      setExporting(false);
    }
  };

  const handlePickImportFile = async () => {
    hapticLight();
    let res: Awaited<ReturnType<typeof pickJsonFileText>>;
    try {
      res = await pickJsonFileText();
    } catch (err) {
      hapticWarning();
      const message = err instanceof Error ? err.message : '无法读取所选文件';
      logWarn('export', 'ledger_import_read_failed', '本地 JSON 备份文件读取失败', {
        error: message,
      });
      setNoticeDialog({
        title: '读取文件失败',
        message,
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
      return;
    }

    if (res.cancelled || res.content === undefined) {
      return;
    }

    try {
      const validated = await readLedgerBackup(db, res.content);
      setImportError(null);
      setPendingImport({
        filename: res.filename ?? 'backup.json',
        validated,
      });
    } catch (err) {
      if (err instanceof BackupPasswordRequiredError) {
        setPasswordError(null);
        setPasswordRequest({
          filename: res.filename ?? 'backup.json',
          content: res.content,
        });
        return;
      }
      hapticWarning();
      const message = err instanceof Error ? err.message : '无法解析所选文件';
      logWarn('export', 'ledger_import_validate_failed', '本地 JSON 备份校验失败', {
        error: message,
      });
      setNoticeDialog({
        title: 'JSON 校验未通过',
        message,
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    }
  };

  const handleImportPasswordSubmit = async (password: string) => {
    if (!passwordRequest || passwordBusy) return;
    setPasswordBusy(true);
    setPasswordError(null);
    try {
      const validated = await readLedgerBackup(db, passwordRequest.content, password);
      setImportError(null);
      setPendingImport({ filename: passwordRequest.filename, validated });
      setPasswordRequest(null);
    } catch (err) {
      if (err instanceof BackupPasswordRequiredError) {
        setPasswordError(err.message);
      } else {
        hapticWarning();
        setPasswordRequest(null);
        setNoticeDialog({
          title: 'JSON 校验未通过',
          message: err instanceof Error ? err.message : '无法解析所选文件',
          tone: 'destructive',
          icon: 'alert-circle-outline',
        });
      }
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || importing) {
      return;
    }
    setImporting(true);
    setImportError(null);
    suppressAutoCloudBackup();
    try {
      const summary = await importFullLedgerBackup(db, pendingImport.validated.payload, {
        source: { channel: 'local', filename: pendingImport.filename },
      });
      await clearAutoBackupPending(db);
      suppressAutoCloudBackup();
      setPreference(summary.themePreference);
      await syncDailyReminderSchedule(await getDailyReminderConfig(db)).catch(() => undefined);
      setPendingImport(null);
      notifyChange({ skipAutoBackup: true });
      hapticSuccess();
      setNoticeDialog({
        title: '导入恢复成功',
        message: `已恢复 ${summary.transactionCount} 笔账目、${summary.accountCount} 个账户、${summary.categoryCount} 个分类与全部应用设置；覆盖前的账本已保存在本机回滚点。`,
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setImportError(err instanceof Error ? err.message : '导入恢复失败，原数据未受影响');
    } finally {
      setImporting(false);
    }
  };

  const handlePassVerificationCode = () => {
    hapticMedium();
    setClearDialogOpen(false);
    setClearError(null);
    setClearConfirmSheetOpen(true);
  };

  const handleConfirmClear = async () => {
    if (clearing) {
      return;
    }
    setClearing(true);
    setClearError(null);
    suppressAutoCloudBackup();
    try {
      await resetDatabase(db);
      await clearAutoBackupPending(db);
      suppressAutoCloudBackup();
      setClearConfirmSheetOpen(false);
      notifyChange({ skipAutoBackup: true });
      hapticSuccess();
      setNoticeDialog({
        title: '账本已清空',
        message:
          '已删除全部明细与快捷模板，账户已重置为「钱包（¥0.00）」，分类已恢复默认设置；清空前账本已保存在本机回滚点。',
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setNoticeDialog({
        title: '清空失败',
        message: err instanceof Error ? err.message : '无法完成清空操作',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    } finally {
      setClearing(false);
    }
  };

  const handleConfirmRestoreRollback = async () => {
    if (restoringRollback) return;
    setRestoringRollback(true);
    setRollbackError(null);
    suppressAutoCloudBackup();
    try {
      const summary = await restoreLedgerRollback(db);
      await clearAutoBackupPending(db);
      suppressAutoCloudBackup();
      setPreference(summary.themePreference);
      await syncDailyReminderSchedule(await getDailyReminderConfig(db)).catch(() => undefined);
      setRestoreRollbackConfirmOpen(false);
      notifyChange({ skipAutoBackup: true });
      hapticSuccess();
      setNoticeDialog({
        title: '已恢复覆盖前账本',
        message: `已恢复 ${summary.transactionCount} 笔账目、${summary.accountCount} 个账户、${summary.categoryCount} 个分类与对应应用设置；恢复前的账本也已保存为新的回滚点。`,
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setRollbackError(err instanceof Error ? err.message : '恢复覆盖前账本失败');
    } finally {
      setRestoringRollback(false);
    }
  };

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '高级设置' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
            gap: 16,
          },
        ]}
      >
        <RefundAccountingSection />

        <InteractivePreferencesSection />

        <AppUpdateSettingsSection />

        <View>
          <SectionHeader title="本地备份与恢复" />
          <AdvancedBackupSection
            exporting={exporting}
            importing={importing}
            rollbackInfo={rollbackInfo}
            onOpenExport={() => {
              hapticLight();
              setExportSheetOpen(true);
            }}
            onImport={() => void handlePickImportFile()}
            onOpenProtection={() => {
              hapticLight();
              router.push('/backup-protection');
            }}
            onRestoreRollback={() => {
              hapticLight();
              setRollbackError(null);
              setRestoreRollbackConfirmOpen(true);
            }}
          />
        </View>

        <View>
          <SectionHeader title="重置数据" />
          <SurfaceCard>
            <SettingLinkRow
              title="清空账本"
              subtitle="删除全部明细并仅保留「钱包（¥0.00）」，需输入 4 位验证码确认"
              icon="trash-outline"
              iconTone="expense"
              destructive
              accessibilityLabel="清空账本"
              onPress={() => {
                hapticMedium();
                setClearError(null);
                setClearDialogOpen(true);
              }}
            />
          </SurfaceCard>
        </View>

        {diagnosticsUnlocked ? (
          <View>
            <SectionHeader title="开发与诊断" />
            <SurfaceCard>
              <SettingLinkRow
                title="诊断日志"
                subtitle="查看运行轨迹并导出排查报告"
                icon="bug-outline"
                iconTone="transfer"
                accessibilityLabel="打开诊断日志"
                onPress={() => {
                  hapticLight();
                  router.push('/diagnostics');
                }}
              />
            </SurfaceCard>
          </View>
        ) : null}
      </ScrollView>

      <AdvancedBackupActionSheets
        exportSheetOpen={exportSheetOpen}
        onCloseExport={() => setExportSheetOpen(false)}
        onExportSave={() => void handleExportJson('save')}
        onExportShare={() => void handleExportJson('share')}
        clearConfirmSheetOpen={clearConfirmSheetOpen}
        clearing={clearing}
        transactionCount={stats.transactionCount}
        onCloseClearConfirm={() => setClearConfirmSheetOpen(false)}
        onExportFirst={() => {
          setClearConfirmSheetOpen(false);
          setExportSheetOpen(true);
        }}
        onConfirmClear={() => void handleConfirmClear()}
      />

      <ConfirmDialog
        visible={pendingImport !== null}
        title="确认覆盖导入恢复？"
        message={
          pendingImport
            ? `文件「${pendingImport.filename}」已通过结构与外键校验，确认后将完整替换当前账本数据与配置。`
            : ''
        }
        icon="push-outline"
        tone="primary"
        confirmLabel="覆盖并恢复账本"
        loading={importing}
        error={importError}
        onCancel={() => {
          if (!importing) {
            setPendingImport(null);
            setImportError(null);
          }
        }}
        onConfirm={() => void handleConfirmImport()}
      >
        {pendingImport ? (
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
              <Text style={{ color: theme.colors.text, fontSize: theme.fontSize.sm, fontWeight: theme.fontWeight.semibold }}>
                账目 {pendingImport.validated.payload.summary.transactionCount} 笔 · 账户{' '}
                {pendingImport.validated.payload.summary.accountCount} 个 · 分类{' '}
                {pendingImport.validated.payload.summary.categoryCount} 个
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                快捷模板 {pendingImport.validated.payload.summary.quickTemplateCount} 项 · 校验指纹
                {pendingImport.validated.checksumMatched ? '完整匹配' : '已变更（已通过结构校验）'}
              </Text>
            </View>

            {pendingImport.validated.warnings.length > 0 ? (
              <View
                style={[
                  styles.warningStrip,
                  {
                    backgroundColor: theme.colors.warningSubtle,
                    borderLeftColor: theme.colors.warning,
                    borderRadius: theme.radius.sm,
                    paddingHorizontal: theme.spacing.sm,
                    paddingVertical: theme.spacing.xs,
                  },
                ]}
              >
                <Text style={{ color: theme.colors.warningTextOnSubtle, fontSize: theme.fontSize.xs }}>
                  {pendingImport.validated.warnings[0]}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </ConfirmDialog>

      <ClearLedgerDialog
        visible={clearDialogOpen}
        stats={stats}
        loading={clearing}
        error={clearError}
        onPressExportBackup={() => {
          setClearDialogOpen(false);
          setClearError(null);
          setExportSheetOpen(true);
        }}
        onCancel={() => {
          if (!clearing) {
            setClearDialogOpen(false);
            setClearError(null);
          }
        }}
        onConfirm={handlePassVerificationCode}
      />

      <ConfirmDialog
        visible={restoreRollbackConfirmOpen}
        title="恢复覆盖前的本机账本？"
        message={
          rollbackInfo
            ? `将用 ${rollbackInfo.exportedAt.slice(0, 16).replace('T', ' ')} 保留的本机快照替换当前账本与全部应用设置；当前账本会同时保存为新的回滚点，可再次恢复。`
            : ''
        }
        icon="refresh-outline"
        tone="warning"
        confirmLabel="恢复这份回滚点"
        loading={restoringRollback}
        error={rollbackError}
        onCancel={() => {
          if (!restoringRollback) {
            setRestoreRollbackConfirmOpen(false);
            setRollbackError(null);
          }
        }}
        onConfirm={() => void handleConfirmRestoreRollback()}
      />

      {passwordRequest ? (
        <BackupPasswordDialog
          visible
          title="此备份已加密"
          message={`文件「${passwordRequest.filename}」使用独立备份密码加密，当前设备没有可用密钥或密钥不匹配。请输入生成该备份时的备份密码；忘记密码将无法恢复。`}
          loading={passwordBusy}
          error={passwordError}
          onCancel={() => {
            if (!passwordBusy) {
              setPasswordRequest(null);
              setPasswordError(null);
            }
          }}
          onSubmit={(password) => void handleImportPasswordSubmit(password)}
        />
      ) : null}

      <ConfirmDialog
        visible={noticeDialog !== null}
        title={noticeDialog?.title ?? ''}
        message={noticeDialog?.message ?? ''}
        icon={noticeDialog?.icon ?? 'checkmark-circle-outline'}
        tone={noticeDialog?.tone ?? 'primary'}
        confirmLabel="知道了"
        hideCancel
        onCancel={() => setNoticeDialog(null)}
        onConfirm={() => setNoticeDialog(null)}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  previewBox: {},
  warningStrip: {
    borderLeftWidth: 3,
  },
});
