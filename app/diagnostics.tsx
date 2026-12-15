/**
 * 约束简报（Workflow B / C）：
 * - 隐藏式问题复现与诊断日志中心（连点关于页或侧栏底部版本号 5 次解锁，默认零打扰普通用户）
 * - 隐私安全底线：日志仅存本机，自动脱敏密码/PIN/凭据/完整卡号；包含操作前后状态、金额变化与单条聚合的过程步骤链
 */
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { CURRENT_SCHEMA_VERSION } from '../src/db/schema';
import {
  CATEGORIES_SEEDED_SETTING_KEY,
  getDatabaseStats,
  type DatabaseStats,
} from '../src/db/seed';
import { listCategories } from '../src/features/categories/service';
import {
  saveExportArtifactToDirectory,
  shareExportArtifact,
} from '../src/features/export/native-io';
import {
  DEFAULT_DIAGNOSTIC_CONFIG,
  getAppSetting,
  getDiagnosticConfig,
  setDiagnosticConfig,
} from '../src/features/settings';
import { copyTextToClipboard } from '../src/shared/clipboard/clipboard';
import {
  DiagnosticLogTimelineSection,
  DiagnosticStatsCard,
  formatDiagnosticBytes,
  type DiagnosticFilterLevel,
} from '../src/shared/diagnostics/DiagnosticLogTimeline';
import {
  filterDiagnosticEntries,
  listPresentDiagnosticModules,
} from '../src/shared/diagnostics/filter-rules';
import {
  buildDiagnosticsExportArtifact,
  clearDiagnosticLogs,
  formatDiagnosticsPlainText,
  getDiagnosticEntries,
  getDiagnosticStats,
  setDiagnosticRuntimeOptions,
  subscribeDiagnosticLogs,
} from '../src/shared/diagnostics/logger';
import {
  DIAGNOSTIC_MAX_BYTES_OPTIONS,
  DIAGNOSTIC_MAX_ENTRIES_OPTIONS,
  DIAGNOSTIC_RETENTION_DAYS_OPTIONS,
  type DiagnosticConfig,
  type DiagnosticEntry,
  type DiagnosticExportSnapshot,
} from '../src/shared/diagnostics/types';
import {
  hapticLight,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { ActionSheet } from '../src/shared/ui/ActionSheet';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { InlineNotice } from '../src/shared/ui/InlineNotice';
import { OptionChip } from '../src/shared/ui/OptionChip';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SettingLinkRow, SettingSwitchRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { getAppVersion } from '../src/shared/version/app-version';
import { useTheme } from '../src/theme/theme-context';

const MAX_PREVIEW_ENTRIES = 120;

export default function DiagnosticsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();
  const appVersion = getAppVersion();

  const [config, setConfig] = useState<DiagnosticConfig>(DEFAULT_DIAGNOSTIC_CONFIG);
  const [entries, setEntries] = useState<readonly DiagnosticEntry[]>(() => getDiagnosticEntries());
  const [filterLevel, setFilterLevel] = useState<DiagnosticFilterLevel>('all');
  const [filterModule, setFilterModule] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [dbStats, setDbStats] = useState<DatabaseStats | undefined>(undefined);
  const [categorySummary, setCategorySummary] = useState<
    DiagnosticExportSnapshot['categorySummary']
  >(undefined);

  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState(false);
  const [noticeDialog, setNoticeDialog] = useState<{
    title: string;
    message: string;
    tone: 'primary' | 'destructive';
    icon: string;
  } | null>(null);

  useEffect(() => {
    return subscribeDiagnosticLogs(() => {
      setEntries(getDiagnosticEntries());
    });
  }, []);

  const loadSnapshotData = useCallback(async () => {
    const [cfg, dbStatsRes, allCats, seededVer] = await Promise.all([
      getDiagnosticConfig(db),
      getDatabaseStats(db),
      listCategories(db, { includeArchived: true }),
      getAppSetting(db, CATEGORIES_SEEDED_SETTING_KEY),
    ]);
    return {
      cfg,
      dbStatsRes,
      catSummary: {
        totalCount: allCats.length,
        rootCount: allCats.filter((c) => c.parentId === null).length,
        childCount: allCats.filter((c) => c.parentId !== null).length,
        archivedCount: allCats.filter((c) => c.isArchived).length,
        seededVersion: seededVer,
      },
    };
  }, [db]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await loadSnapshotData();
      if (active) {
        setConfig(res.cfg);
        setDbStats(res.dbStatsRes);
        setCategorySummary(res.catSummary);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadSnapshotData, revision]);

  const updateConfig = async (patch: Partial<DiagnosticConfig>) => {
    const next: DiagnosticConfig = { ...config, ...patch };
    setConfig(next);
    setDiagnosticRuntimeOptions(next);
    await setDiagnosticConfig(db, next);
    notifyChange();
  };

  const buildSnapshot = useCallback((): DiagnosticExportSnapshot => {
    return {
      appVersion,
      platform: Platform.OS,
      osVersion: Platform.Version,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      config,
      dbStats,
      categorySummary,
    };
  }, [appVersion, categorySummary, config, dbStats]);

  const handleExportLogs = async (target: 'save' | 'share') => {
    try {
      const fresh = await loadSnapshotData();
      setConfig(fresh.cfg);
      setDbStats(fresh.dbStatsRes);
      setCategorySummary(fresh.catSummary);
      const artifact = buildDiagnosticsExportArtifact({
        appVersion,
        platform: Platform.OS,
        osVersion: Platform.Version,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        config: fresh.cfg,
        dbStats: fresh.dbStatsRes,
        categorySummary: fresh.catSummary,
      });
      if (target === 'save') {
        const res = await saveExportArtifactToDirectory(artifact);
        if (res.saved) {
          hapticSuccess();
          setNoticeDialog({
            title: '诊断日志已导出',
            message: `${artifact.filename}（共 ${artifact.entryCount} 条记录，已自动脱敏，可直接发送用于问题排查）`,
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
        message: err instanceof Error ? err.message : '无法导出诊断日志文件',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    }
  };

  useEffect(() => {
    if (!copiedBanner) {
      return;
    }
    const timer = setTimeout(() => setCopiedBanner(false), 2400);
    return () => clearTimeout(timer);
  }, [copiedBanner]);

  const handleCopyPlainText = () => {
    hapticLight();
    const text = formatDiagnosticsPlainText(buildSnapshot());
    copyTextToClipboard(text);
    setCopiedBanner(true);
  };

  const handleConfirmClear = async () => {
    setClearConfirmOpen(false);
    await clearDiagnosticLogs();
    hapticSuccess();
  };

  const stats = useMemo(() => {
    void entries;
    return getDiagnosticStats();
  }, [entries]);

  const moduleOptions = useMemo(() => listPresentDiagnosticModules(entries), [entries]);

  const { filteredEntries, totalMatchedCount } = useMemo(() => {
    const list = filterDiagnosticEntries(entries, filterLevel, filterModule);
    return {
      totalMatchedCount: list.length,
      filteredEntries: [...list].reverse().slice(0, MAX_PREVIEW_ENTRIES),
    };
  }, [entries, filterLevel, filterModule]);

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '诊断日志' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 28,
          gap: 16,
        }}
      >
        <InlineNotice
          tone="info"
          text="此页面为隐藏诊断工具（连点版本号 5 次可随时唤出）。日志仅存本机，自动脱敏密码/凭据/卡号；包含操作前后状态、金额与备注。"
        />

        {copiedBanner ? (
          <InlineNotice tone="success" text="已复制最近诊断日志摘要到剪贴板" />
        ) : null}

        <DiagnosticStatsCard
          stats={stats}
          categorySummary={categorySummary}
          appVersion={appVersion}
          schemaVersion={CURRENT_SCHEMA_VERSION}
          transactionCount={dbStats?.transactionCount}
        />

        <View>
          <SectionHeader title="采集与自动清理" />
          <SurfaceCard>
            <SettingSwitchRow
              title="记录诊断日志"
              subtitle="默认记录全部关键生命周期与操作事件（含前后状态与过程步骤），本地存储、自动脱敏"
              value={config.enabled}
              onValueChange={(next) => void updateConfig({ enabled: next })}
              showDivider
            />
            <SettingSwitchRow
              title="在高级设置显示入口"
              subtitle="默认关闭；关闭后仍可在「关于」页或设置侧栏底部连点版本号 5 次重新打开"
              value={config.unlocked}
              onValueChange={(next) => void updateConfig({ unlocked: next })}
              showDivider
            />
            <View style={styles.policyBlock}>
              <Text style={[styles.policyLabel, { color: theme.colors.textMuted }]}>
                最多保留条目
              </Text>
              <View style={styles.chipRow}>
                {DIAGNOSTIC_MAX_ENTRIES_OPTIONS.map((value) => (
                  <OptionChip
                    key={value}
                    label={value === 0 ? '不限' : String(value)}
                    selected={config.maxEntries === value}
                    onPress={() => {
                      hapticSelection();
                      void updateConfig({ maxEntries: value });
                    }}
                  />
                ))}
              </View>

              <Text style={[styles.policyLabel, { color: theme.colors.textMuted }]}>保留天数</Text>
              <View style={styles.chipRow}>
                {DIAGNOSTIC_RETENTION_DAYS_OPTIONS.map((value) => (
                  <OptionChip
                    key={value}
                    label={value === 0 ? '不限' : `${value} 天`}
                    selected={config.retentionDays === value}
                    onPress={() => {
                      hapticSelection();
                      void updateConfig({ retentionDays: value });
                    }}
                  />
                ))}
              </View>

              <Text style={[styles.policyLabel, { color: theme.colors.textMuted }]}>
                日志文件容量
              </Text>
              <View style={styles.chipRow}>
                {DIAGNOSTIC_MAX_BYTES_OPTIONS.map((value) => (
                  <OptionChip
                    key={value}
                    label={value === 0 ? '不限' : formatDiagnosticBytes(value)}
                    selected={config.maxBytes === value}
                    onPress={() => {
                      hapticSelection();
                      void updateConfig({ maxBytes: value });
                    }}
                  />
                ))}
              </View>
              <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
                超出任一上限时自动丢弃最旧记录，绝不阻塞记账
              </Text>
            </View>
          </SurfaceCard>
        </View>

        <View>
          <SectionHeader title="导出与清理" />
          <SurfaceCard>
            <SettingLinkRow
              title="导出诊断日志包（JSON）"
              subtitle="含环境快照与完整结构化日志，可保存或直接分享发送排查"
              icon="download-outline"
              iconTone="action"
              onPress={() => {
                hapticLight();
                setExportSheetOpen(true);
              }}
              showDivider
            />
            <SettingLinkRow
              title="复制纯文本日志摘要"
              subtitle="快速复制最近 120 条时间线到剪贴板"
              icon="copy-outline"
              iconTone="transfer"
              onPress={handleCopyPlainText}
              showDivider
            />
            <SettingLinkRow
              title="清空本地日志"
              subtitle="清除当前环形缓冲区与本地日志文件"
              icon="trash-outline"
              iconTone="expense"
              destructive
              onPress={() => {
                hapticLight();
                setClearConfirmOpen(true);
              }}
            />
          </SurfaceCard>
        </View>

        <DiagnosticLogTimelineSection
          totalMatchedCount={totalMatchedCount}
          filteredEntries={filteredEntries}
          filterLevel={filterLevel}
          filterModule={filterModule}
          moduleOptions={moduleOptions}
          expandedIds={expandedIds}
          onChangeFilterLevel={setFilterLevel}
          onChangeFilterModule={setFilterModule}
          onToggleExpand={(id) => setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))}
        />
      </ScrollView>

      <ActionSheet
        visible={exportSheetOpen}
        title="导出诊断日志包"
        subtitle="日志仅存本机，自动脱敏密码/凭据/卡号；包含操作前后状态、金额与备注"
        onClose={() => setExportSheetOpen(false)}
        options={[
          {
            key: 'save',
            label: '保存到本地文件夹',
            icon: 'folder-open-outline',
            onPress: () => void handleExportLogs('save'),
          },
          {
            key: 'share',
            label: '通过系统分享发送',
            icon: 'share-social-outline',
            onPress: () => void handleExportLogs('share'),
          },
        ]}
      />

      <ConfirmDialog
        visible={clearConfirmOpen}
        title="清空本地诊断日志？"
        message="清空后仅移除诊断事件记录，不影响任何账本、账户与分类数据。"
        icon="trash-outline"
        tone="destructive"
        confirmLabel="确认清空"
        onCancel={() => setClearConfirmOpen(false)}
        onConfirm={() => void handleConfirmClear()}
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
  flex: { flex: 1 },
  policyBlock: { gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  policyLabel: { fontSize: 12, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
