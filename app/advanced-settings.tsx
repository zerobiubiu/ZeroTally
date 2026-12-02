/**
 * 约束简报（Workflow B / C）：
 * - 职责边界：收口「完整配置与数据 JSON 导出」「JSON 校验与原子导入恢复」「4 位随机验证码清空账本」三大高阶数据管理能力
 * - 安全与一致化：所有确认与结果反馈统一走 ActionSheet / ConfirmDialog / ClearLedgerDialog，零原生 Alert.alert
 */
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { getDatabaseStats, resetDatabase, type DatabaseStats } from '../src/db/seed';
import { syncDailyReminderSchedule } from '../src/features/reminders/native-reminder';
import { getDailyReminderConfig } from '../src/features/reminders/repository';
import { clearAutoBackupPending } from '../src/features/cloud-backup/service';
import { EXPORT_SCHEMA_VERSION } from '../src/features/export/formatter';
import {
  pickJsonFileText,
  saveExportArtifactToDirectory,
  shareExportArtifact,
} from '../src/features/export/native-io';
import {
  generateLedgerExport,
  importFullLedgerBackup,
  parseAndValidateFullBackup,
} from '../src/features/export/service';
import type { ValidatedLedgerImport } from '../src/features/export/types';
import { ClearLedgerDialog } from '../src/features/settings/components/ClearLedgerDialog';
import { getDiagnosticConfig } from '../src/features/settings/repository';
import { logWarn } from '../src/shared/diagnostics/logger';
import {
  hapticLight,
  hapticMedium,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { ActionSheet } from '../src/shared/ui/ActionSheet';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SettingLinkRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

export default function AdvancedSettingsScreen(): React.JSX.Element {
  const { theme, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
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

  const [noticeDialog, setNoticeDialog] = useState<{
    title: string;
    message: string;
    tone: 'primary' | 'destructive';
    icon: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [data, diagCfg] = await Promise.all([
        getDatabaseStats(db),
        getDiagnosticConfig(db),
      ]);
      if (active) {
        setStats(data);
        setDiagnosticsUnlocked(diagCfg.unlocked);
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
            message: `${artifact.filename}（含 ${artifact.transactionCount} 笔账目、${artifact.accountCount} 个账户、${artifact.categoryCount} 个分类及全部应用设置，v${EXPORT_SCHEMA_VERSION} 格式并附完整性校验）。`,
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
      const validated = parseAndValidateFullBackup(res.content);
      setImportError(null);
      setPendingImport({
        filename: res.filename ?? 'backup.json',
        validated,
      });
    } catch (err) {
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

  const handleConfirmImport = async () => {
    if (!pendingImport || importing) {
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const summary = await importFullLedgerBackup(db, pendingImport.validated.payload, {
        source: { channel: 'local', filename: pendingImport.filename },
      });
      await clearAutoBackupPending(db);
      setPreference(summary.themePreference);
      await syncDailyReminderSchedule(await getDailyReminderConfig(db)).catch(() => undefined);
      setPendingImport(null);
      notifyChange({ skipAutoBackup: true });
      hapticSuccess();
      setNoticeDialog({
        title: '导入恢复成功',
        message: `已恢复 ${summary.transactionCount} 笔账目、${summary.accountCount} 个账户、${summary.categoryCount} 个分类与全部应用设置。`,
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
    try {
      await resetDatabase(db);
      await clearAutoBackupPending(db);
      setClearConfirmSheetOpen(false);
      notifyChange({ skipAutoBackup: true });
      hapticSuccess();
      setNoticeDialog({
        title: '账本已清空',
        message: '已删除全部明细与快捷模板，账户已重置为「钱包（¥0.00）」，分类已恢复默认设置。',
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

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '高级设置' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 16,
        }}
      >
        <View>
          <SectionHeader title="本地备份与恢复" />
          <SurfaceCard>
            <SettingLinkRow
              title="导出数据与配置（JSON）"
              subtitle="完整导出账目、账户、分类、快捷模板与全部应用设置（含预算 / 周期 / 报销 / 提醒 / 安全），附校验指纹"
              icon="download-outline"
              iconTone="action"
              accessibilityLabel="导出完整备份 JSON"
              disabled={exporting}
              onPress={() => {
                hapticLight();
                setExportSheetOpen(true);
              }}
              rightAccessory={
                exporting ? (
                  <ActivityIndicator size="small" color={theme.colors.action} />
                ) : undefined
              }
              showDivider
            />

            <SettingLinkRow
              title="导入并恢复（JSON）"
              subtitle="校验完整性与外键后完整覆盖恢复账本与配置"
              icon="push-outline"
              iconTone="transfer"
              accessibilityLabel="导入恢复备份 JSON"
              disabled={importing}
              onPress={() => void handlePickImportFile()}
            />
          </SurfaceCard>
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

      <ActionSheet
        visible={exportSheetOpen}
        title="导出完整 JSON 备份"
        subtitle="包含账目、账户、分类、快捷模板与全部应用设置"
        onClose={() => setExportSheetOpen(false)}
        options={[
          {
            key: 'save',
            label: '保存到本地文件夹',
            subtitle: '写入设备目录，方便长期离线留存或迁移',
            icon: 'folder-open-outline',
            onPress: () => void handleExportJson('save'),
          },
          {
            key: 'share',
            label: '通过系统分享',
            subtitle: '发送到其他应用或跨设备传输',
            icon: 'share-social-outline',
            onPress: () => void handleExportJson('share'),
          },
        ]}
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
        confirmLabel="确认恢复"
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

      {/* 验证码通过后的最终二次确认菜单，杜绝误清空 */}
      <ActionSheet
        visible={clearConfirmSheetOpen}
        title="确认立即清空账本？"
        subtitle={`将永久删除全部 ${stats.transactionCount} 笔明细与快捷模板，账户重置为「钱包（¥0.00）」且不可恢复`}
        onClose={() => {
          if (!clearing) {
            setClearConfirmSheetOpen(false);
          }
        }}
        options={[
          {
            key: 'export-first',
            label: '先去导出 JSON 备份',
            subtitle: '暂不清空，先保存当前账本与配置副本',
            icon: 'download-outline',
            onPress: () => {
              setClearConfirmSheetOpen(false);
              setExportSheetOpen(true);
            },
          },
          {
            key: 'confirm-clear',
            label: '确认永久清空账本',
            subtitle: '我已确认备份无误，立即清空并重置',
            icon: 'trash-outline',
            tone: 'destructive',
            onPress: () => void handleConfirmClear(),
          },
        ]}
      />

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
