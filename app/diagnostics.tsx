/**
 * 约束简报（Workflow B / C）：
 * - 隐藏式问题复现与诊断日志中心（连点关于页或侧栏底部版本号 5 次解锁，默认零打扰普通用户）
 * - 视觉语言严格对齐 v2.0.0 设置页：surfaceGrouped 画布 + SurfaceCard 无描边圆角卡片 + SectionHeader + SettingSwitchRow / SettingLinkRow + OptionChip
 * - 隐私安全底线：日志仅存本机，自动脱敏密码/PIN/凭据/完整卡号；包含操作前后状态、金额变化与单条聚合的过程步骤链
 */
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clipboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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
} from '../src/features/settings/repository';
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
  type DiagnosticLevel,
} from '../src/shared/diagnostics/types';
import {
  filterDiagnosticEntries,
  listPresentDiagnosticModules,
} from '../src/shared/diagnostics/filter-rules';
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
import { useTheme } from '../src/theme/theme-context';

type FilterLevel = 'all' | DiagnosticLevel;

const MODULE_LABELS: Readonly<Record<string, string>> = {
  accounts: '账户',
  transactions: '账目',
  'quick-record': '快捷记账',
  categories: '分类',
  budgets: '预算',
  recurring: '周期账单',
  reimbursement: '报销',
  reminders: '提醒',
  security: '安全',
  'cloud-backup': '云备份',
  export: '导出导入',
  settings: '设置',
  diagnostics: '诊断',
  db: '数据库',
  app: '应用',
};

const FILTER_OPTIONS: readonly { value: FilterLevel; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'error', label: '错误' },
  { value: 'warn', label: '警告' },
  { value: 'info', label: '信息' },
  { value: 'debug', label: '调试' },
];

const MAX_PREVIEW_ENTRIES = 120;

function formatShortTime(iso: string): string {
  const idx = iso.indexOf('T');
  if (idx === -1) {
    return iso;
  }
  return iso.slice(idx + 1, idx + 13);
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

export default function DiagnosticsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();
  const appVersion = Constants.expoConfig?.version ?? '2.3.1';

  const [config, setConfig] = useState<DiagnosticConfig>(DEFAULT_DIAGNOSTIC_CONFIG);
  const [entries, setEntries] = useState<readonly DiagnosticEntry[]>(() => getDiagnosticEntries());
  const [filterLevel, setFilterLevel] = useState<FilterLevel>('all');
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

  // 订阅实时日志缓冲变化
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

  const handleCopyPlainText = () => {
    hapticLight();
    const text = formatDiagnosticsPlainText(buildSnapshot());
    Clipboard.setString(text);
    setCopiedBanner(true);
    setTimeout(() => setCopiedBanner(false), 2400);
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

  const getLevelPalette = (level: DiagnosticLevel) => {
    switch (level) {
      case 'error':
        return { bg: theme.colors.expenseSubtle, fg: theme.colors.expenseTextOnSubtle, label: 'ERR' };
      case 'warn':
        return { bg: theme.colors.warningSubtle, fg: theme.colors.warningTextOnSubtle, label: 'WARN' };
      case 'info':
        return { bg: theme.colors.actionSurface, fg: theme.colors.actionTextOnSubtle, label: 'INFO' };
      default:
        return { bg: theme.colors.chipInactive, fg: theme.colors.textMuted, label: 'DBG' };
    }
  };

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

        {/* 当前运行状态快照 */}
        <SurfaceCard padding="md">
          <View style={styles.statsGrid}>
            <View style={styles.statCell}>
              <Text style={[styles.statValue, { color: theme.colors.text }]}>{stats.total}</Text>
              <Text style={[styles.statLabel, { color: theme.colors.textMuted }]}>日志总数</Text>
            </View>
            <View style={styles.statCell}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.statValue, { color: theme.colors.text }]}
              >
                {formatBytes(stats.bytes)}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textMuted }]}>占用容量</Text>
            </View>
            <View style={styles.statCell}>
              <Text
                style={[
                  styles.statValue,
                  { color: stats.errorCount > 0 ? theme.colors.expense : theme.colors.text },
                ]}
              >
                {stats.errorCount}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textMuted }]}>错误</Text>
            </View>
            <View style={styles.statCell}>
              <Text
                style={[
                  styles.statValue,
                  { color: stats.warnCount > 0 ? theme.colors.warning : theme.colors.text },
                ]}
              >
                {stats.warnCount}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textMuted }]}>警告</Text>
            </View>
          </View>

          {categorySummary ? (
            <View
              style={[
                styles.snapshotBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.sm,
                  marginTop: 12,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                },
              ]}
            >
              <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
                分类快照：共 {categorySummary.totalCount} 项（一级 {categorySummary.rootCount} /
                二级 {categorySummary.childCount} / 停用 {categorySummary.archivedCount}）· 种子标记{' '}
                {categorySummary.seededVersion ?? '未写入'}
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
                v{appVersion} · {Platform.OS} {String(Platform.Version)} · Schema v
                {CURRENT_SCHEMA_VERSION}
                {dbStats ? ` · 账目 ${dbStats.transactionCount} 笔` : ''}
              </Text>
            </View>
          ) : null}
        </SurfaceCard>

        {/* 记录选项 */}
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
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
              </ScrollView>

              <Text style={[styles.policyLabel, { color: theme.colors.textMuted }]}>
                保留天数
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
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
              </ScrollView>

              <Text style={[styles.policyLabel, { color: theme.colors.textMuted }]}>
                日志文件容量
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.chipRow}>
                  {DIAGNOSTIC_MAX_BYTES_OPTIONS.map((value) => (
                    <OptionChip
                      key={value}
                      label={value === 0 ? '不限' : formatBytes(value)}
                      selected={config.maxBytes === value}
                      onPress={() => {
                        hapticSelection();
                        void updateConfig({ maxBytes: value });
                      }}
                    />
                  ))}
                </View>
              </ScrollView>
              <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
                超出任一上限时自动丢弃最旧记录，绝不阻塞记账
              </Text>
            </View>
          </SurfaceCard>
        </View>

        {/* 导出与维护 */}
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

        {/* 日志时间线预览 */}
        <View>
          <SectionHeader
            title={
              totalMatchedCount > filteredEntries.length
                ? `最近日志（共 ${totalMatchedCount} 条，展示最新 ${filteredEntries.length} 条）`
                : `最近日志（共 ${totalMatchedCount} 条）`
            }
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
          >
            {FILTER_OPTIONS.map((opt) => (
              <OptionChip
                key={opt.value}
                label={opt.label}
                selected={filterLevel === opt.value}
                onPress={() => {
                  hapticSelection();
                  setFilterLevel(opt.value);
                }}
              />
            ))}
          </ScrollView>

          {moduleOptions.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
            >
              <OptionChip
                label="全部模块"
                selected={filterModule === 'all'}
                onPress={() => {
                  hapticSelection();
                  setFilterModule('all');
                }}
              />
              {moduleOptions.map((mod) => (
                <OptionChip
                  key={mod}
                  label={MODULE_LABELS[mod] ?? mod}
                  selected={filterModule === mod}
                  onPress={() => {
                    hapticSelection();
                    setFilterModule(mod);
                  }}
                />
              ))}
            </ScrollView>
          ) : null}

          <SurfaceCard>
            {filteredEntries.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
                  暂无匹配级别与模块的诊断记录
                </Text>
              </View>
            ) : (
              filteredEntries.map((item, idx) => {
                const palette = getLevelPalette(item.level);
                const isExpanded = Boolean(expandedIds[item.id]);
                const hasData = Boolean(item.data && Object.keys(item.data).length > 0);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      if (!hasData) {
                        return;
                      }
                      hapticSelection();
                      setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                    }}
                    style={[
                      styles.logRow,
                      {
                        borderBottomColor: theme.colors.divider,
                        borderBottomWidth: idx < filteredEntries.length - 1 ? 1 : 0,
                      },
                    ]}
                  >
                    <View style={styles.logHeader}>
                      <View
                        style={[
                          styles.levelBadge,
                          { backgroundColor: palette.bg, borderRadius: 6 },
                        ]}
                      >
                        <Text style={{ color: palette.fg, fontSize: 10, fontWeight: '600' }}>
                          {palette.label}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          color: theme.colors.textSecondary,
                          fontSize: 11,
                          fontWeight: '600',
                        }}
                      >
                        {item.module}:{item.event}
                      </Text>
                      <Text
                        style={[
                          styles.tabular,
                          { color: theme.colors.textMuted, fontSize: 11 },
                        ]}
                      >
                        {formatShortTime(item.ts)}
                      </Text>
                    </View>

                    <Text
                      style={{
                        color: theme.colors.text,
                        fontSize: 13,
                        marginTop: 4,
                        lineHeight: 18,
                      }}
                    >
                      {item.message}
                    </Text>

                    {hasData ? (
                      isExpanded ? (
                        <View
                          style={[
                            styles.dataBox,
                            {
                              backgroundColor: theme.colors.surface,
                              borderRadius: 8,
                              marginTop: 6,
                              padding: 8,
                            },
                          ]}
                        >
                          <Text
                            selectable
                            style={{
                              color: theme.colors.textSecondary,
                              fontSize: 11,
                              lineHeight: 16,
                            }}
                          >
                            {JSON.stringify(item.data, null, 2)}
                          </Text>
                        </View>
                      ) : (
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.textMuted,
                            fontSize: 11,
                            marginTop: 3,
                          }}
                        >
                          {JSON.stringify(item.data)}
                        </Text>
                      )
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </SurfaceCard>
        </View>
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
  flex: {
    flex: 1,
  },
  statsGrid: {
    flexDirection: 'row',
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  snapshotBox: {},
  emptyBox: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  logRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  logHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  levelBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  dataBox: {},
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  policyBlock: {
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
  },
  policyLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingRight: 8,
  },
});
