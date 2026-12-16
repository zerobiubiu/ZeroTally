import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { hapticSelection } from '../haptics/haptics';
import { OptionChip } from '../ui/OptionChip';
import { SectionHeader } from '../ui/SectionHeader';
import { SurfaceCard } from '../ui/SurfaceCard';
import { useTheme } from '../../theme/theme-context';
import type { DiagnosticEntry, DiagnosticExportSnapshot, DiagnosticLevel } from './types';

export type DiagnosticFilterLevel = 'all' | DiagnosticLevel;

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

const FILTER_OPTIONS: readonly { value: DiagnosticFilterLevel; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'error', label: '错误' },
  { value: 'warn', label: '警告' },
  { value: 'info', label: '信息' },
  { value: 'debug', label: '调试' },
];

export function formatDiagnosticBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

function formatShortTime(iso: string): string {
  const idx = iso.indexOf('T');
  return idx === -1 ? iso : iso.slice(idx + 1, idx + 13);
}

export function DiagnosticStatsCard({
  stats,
  categorySummary,
  appVersion,
  schemaVersion,
  transactionCount,
}: {
  stats: { total: number; bytes: number; errorCount: number; warnCount: number };
  categorySummary: DiagnosticExportSnapshot['categorySummary'];
  appVersion: string;
  schemaVersion: number;
  transactionCount?: number;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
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
            {formatDiagnosticBytes(stats.bytes)}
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
          style={{
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.sm,
            marginTop: 12,
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
            分类快照：共 {categorySummary.totalCount} 项（一级 {categorySummary.rootCount} / 二级{' '}
            {categorySummary.childCount} / 停用 {categorySummary.archivedCount}）· 种子标记{' '}
            {categorySummary.seededVersion ?? '未写入'}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            v{appVersion} · {Platform.OS} {String(Platform.Version)} · Schema v{schemaVersion}
            {transactionCount !== undefined ? ` · 账目 ${transactionCount} 笔` : ''}
          </Text>
        </View>
      ) : null}
    </SurfaceCard>
  );
}

export function DiagnosticLogTimelineSection({
  totalMatchedCount,
  filteredEntries,
  filterLevel,
  filterModule,
  moduleOptions,
  expandedIds,
  onChangeFilterLevel,
  onChangeFilterModule,
  onToggleExpand,
}: {
  totalMatchedCount: number;
  filteredEntries: readonly DiagnosticEntry[];
  filterLevel: DiagnosticFilterLevel;
  filterModule: string;
  moduleOptions: readonly string[];
  expandedIds: Readonly<Record<string, boolean>>;
  onChangeFilterLevel: (level: DiagnosticFilterLevel) => void;
  onChangeFilterModule: (mod: string) => void;
  onToggleExpand: (id: string) => void;
}): React.JSX.Element {
  const { theme } = useTheme();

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
    <View>
      <SectionHeader
        title={
          totalMatchedCount > filteredEntries.length
            ? `最近日志（共 ${totalMatchedCount} 条，展示最新 ${filteredEntries.length} 条）`
            : `最近日志（共 ${totalMatchedCount} 条）`
        }
      />

      <View style={[styles.chipRow, { paddingBottom: 10 }]}>
        {FILTER_OPTIONS.map((opt) => (
          <OptionChip
            key={opt.value}
            label={opt.label}
            selected={filterLevel === opt.value}
            onPress={() => {
              hapticSelection();
              onChangeFilterLevel(opt.value);
            }}
          />
        ))}
      </View>

      {moduleOptions.length > 1 ? (
        <View style={[styles.chipRow, { paddingBottom: 10 }]}>
          <OptionChip
            label="全部模块"
            selected={filterModule === 'all'}
            onPress={() => {
              hapticSelection();
              onChangeFilterModule('all');
            }}
          />
          {moduleOptions.map((mod) => (
            <OptionChip
              key={mod}
              label={MODULE_LABELS[mod] ?? mod}
              selected={filterModule === mod}
              onPress={() => {
                hapticSelection();
                onChangeFilterModule(mod);
              }}
            />
          ))}
        </View>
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
                  onToggleExpand(item.id);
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
                    <Text style={{ color: palette.fg, fontSize: 12, fontWeight: '600' }}>
                      {palette.label}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: theme.colors.textSecondary,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {item.module}:{item.event}
                  </Text>
                  <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
                    {formatShortTime(item.ts)}
                  </Text>
                </View>

                <Text
                  style={{
                    color: theme.colors.text,
                    fontSize: 14,
                    marginTop: 4,
                    lineHeight: 18,
                  }}
                >
                  {item.message}
                </Text>

                {hasData ? (
                  isExpanded ? (
                    <View
                      style={{
                        backgroundColor: theme.colors.surface,
                        borderRadius: 8,
                        marginTop: 6,
                        padding: 8,
                      }}
                    >
                      <Text
                        selectable
                        style={{
                          color: theme.colors.textSecondary,
                          fontSize: 12,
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
                        fontSize: 12,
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
  );
}

const styles = StyleSheet.create({
  statsGrid: { flexDirection: 'row' },
  statCell: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, marginTop: 2 },
  emptyBox: { paddingVertical: 28, alignItems: 'center' },
  logRow: { paddingHorizontal: 14, paddingVertical: 10 },
  logHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  levelBadge: { paddingHorizontal: 6, paddingVertical: 2 },
  tabular: { fontVariant: ['tabular-nums'] },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
