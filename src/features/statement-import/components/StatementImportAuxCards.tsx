import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../../../shared/ui/Button';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { STATEMENT_SOURCE_LABELS } from '../rules';
import type {
  ParsedStatement,
  StatementBatchRecord,
} from '../types';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatBatchTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

export interface StatementImportAuxCardsProps {
  parsed: ParsedStatement | null;
  draftsCount: number;
  selectedCount: number;
  duplicateCount: number;
  batches: readonly StatementBatchRecord[];
  accountNameById: ReadonlyMap<string, string>;
  undoing: boolean;
  onSelectAllNonDuplicate: () => void;
  onClearSelection: () => void;
  onCancelPreview: () => void;
  onUndoRequest: (batch: StatementBatchRecord) => void;
  /** 预览区筛选胶囊（由页面提供，位于摘要卡与导入历史之间） */
  previewFilterControls?: React.ReactNode;
}

/** 解析结果摘要卡与导入历史批次列表。 */
export function StatementImportAuxCards({
  parsed,
  draftsCount,
  selectedCount,
  duplicateCount,
  batches,
  accountNameById,
  undoing,
  onSelectAllNonDuplicate,
  onClearSelection,
  onCancelPreview,
  onUndoRequest,
  previewFilterControls,
}: StatementImportAuxCardsProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      {parsed ? (
        <SurfaceCard padding="md">
          <View style={styles.betweenRow}>
            <View style={styles.flex}>
              <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: '600' }}>
                {STATEMENT_SOURCE_LABELS[parsed.source]}
                {parsed.sheetName ? ` · ${parsed.sheetName}` : ''}
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                {parsed.filename}
              </Text>
            </View>
          </View>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 8 }}>
            有效流水 {parsed.rows.length} 笔 · 跳过 {parsed.skippedCount} 笔 · 疑似重复{' '}
            {duplicateCount} 笔（默认不勾选）
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4 }}>
            已勾选 {selectedCount} / {draftsCount} 笔
          </Text>
          {parsed.skippedReasons.length > 0 ? (
            <Text
              style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4, lineHeight: 16 }}
            >
              跳过原因：
              {parsed.skippedReasons
                .slice(0, 3)
                .map((item) => `${item.reason} ${item.count}`)
                .join('，')}
            </Text>
          ) : null}
          {parsed.warnings.map((warning) => (
            <Text
              key={warning}
              style={{
                color: theme.colors.warningTextOnSubtle,
                backgroundColor: theme.colors.warningSubtle,
                fontSize: 12,
                lineHeight: 16,
                padding: 8,
                borderRadius: 8,
                marginTop: 8,
              }}
            >
              {warning}
            </Text>
          ))}
          <View style={styles.actionRow}>
            <Button
              label="全选非重复"
              variant="secondary"
              size="sm"
              onPress={onSelectAllNonDuplicate}
              style={styles.flex}
            />
            <Button
              label="取消全选"
              variant="secondary"
              size="sm"
              onPress={onClearSelection}
              style={styles.flex}
            />
            <Button
              label="取消预览"
              variant="ghost"
              size="sm"
              onPress={onCancelPreview}
              style={styles.flex}
            />
          </View>
          {previewFilterControls ? (
            <View style={{ marginTop: 12 }}>{previewFilterControls}</View>
          ) : null}
        </SurfaceCard>
      ) : (
        <Text style={{ color: theme.colors.textMuted, fontSize: 12, paddingHorizontal: 4 }}>
          选择文件后将在此展示可导入流水，你可以逐笔调整收支方向与分类后再导入。
        </Text>
      )}

      {batches.length > 0 ? (
        <View>
          <SectionHeader title={`导入历史 (${batches.length})`} />
          <SurfaceCard>
            {batches.slice(0, 10).map((batch, idx) => (
              <View key={batch.id}>
                <View style={styles.batchRow}>
                  <View style={styles.flex}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: 14,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {batch.filename}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.textMuted,
                        fontSize: 12,
                        marginTop: 2,
                      }}
                    >
                      {STATEMENT_SOURCE_LABELS[batch.source]} ·{' '}
                      {accountNameById.get(batch.accountId) ?? '已删除账户'} · {batch.rowCount} 笔 ·{' '}
                      {formatBatchTime(batch.importedAt)}
                    </Text>
                  </View>
                  <Button
                    label="撤销"
                    variant="secondary"
                    size="sm"
                    disabled={undoing}
                    accessibilityLabel={`撤销 ${batch.filename} 导入批次`}
                    onPress={() => onUndoRequest(batch)}
                  />
                </View>
                {idx < Math.min(batches.length, 10) - 1 ? (
                  <View
                    style={[
                      styles.rowDivider,
                      {
                        backgroundColor: theme.colors.divider,
                        height: theme.borderWidth.hairline,
                      },
                    ]}
                  />
                ) : null}
              </View>
            ))}
          </SurfaceCard>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  betweenRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  batchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowDivider: { marginHorizontal: 14 },
});
