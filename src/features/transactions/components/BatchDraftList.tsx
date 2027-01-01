import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { formatRelativeDateLabel } from '../../../shared/date/date';
import { formatCentsToYuan, formatTransactionAmount } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../../categories/types';
import type { QuickRecordButtonItem } from '../../quick-record/types';
import {
  batchRowCents,
  resolveBatchCategoryLabel,
  type BatchDraftRow,
} from '../batch-rules';
import { batchRecordStyles as styles } from './BatchRecordStyles';

interface BatchDraftListProps {
  defaultDate: string;
  baseCurrency: CurrencyCode;
  quickItems: readonly QuickRecordButtonItem[];
  rows: readonly BatchDraftRow[];
  activeId: string | null;
  errorRowId: string | null;
  canClearAll: boolean;
  categories: readonly Category[];
  catById: ReadonlyMap<string, Category>;
  accNameMap: ReadonlyMap<string, string>;
  accCurrencyMap: ReadonlyMap<string, CurrencyCode>;
  onAppendFromQuick: (item: QuickRecordButtonItem) => void;
  onRequestClearAll: () => void;
  onSelectRow: (localId: string) => void;
  onRowLayout: (localId: string, y: number) => void;
  onDuplicateRow: (row: BatchDraftRow) => void;
  onRemoveRow: (localId: string) => void;
  onAppendInheritedRow: () => void;
}

/**
 * 批量记账滚动内容区：
 * - 单行横滑快捷追加条（释放列表首屏空间）+ 轻量清空入口
 * - 紧凑双行草稿行卡片（左侧序号与分类徽章，中栏分类/账户/备注/独立日期角标，右侧金额与大热区复制/删除）
 * - 底部虚线「再加一行（继承上一行）」
 */
export function BatchDraftList({
  defaultDate,
  baseCurrency,
  quickItems,
  rows,
  activeId,
  errorRowId,
  canClearAll,
  categories,
  catById,
  accNameMap,
  accCurrencyMap,
  onAppendFromQuick,
  onRequestClearAll,
  onSelectRow,
  onRowLayout,
  onDuplicateRow,
  onRemoveRow,
  onAppendInheritedRow,
}: BatchDraftListProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      <View style={styles.quickSection}>
        <View style={styles.quickHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.colors.textMuted }]}>
            {quickItems.length > 0 ? '快捷追加' : `草稿明细（${rows.length}）`}
          </Text>
          {canClearAll ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空全部草稿"
              hitSlop={8}
              onPress={onRequestClearAll}
              style={({ pressed }) => [styles.clearBtn, pressed && { opacity: theme.opacity.pressed }]}
            >
              <AppIcon name="trash-outline" size={13} color={theme.colors.textMuted} />
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                清空
              </Text>
            </Pressable>
          ) : null}
        </View>

        {quickItems.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.quickScrollContent}
          >
            {quickItems.map((item) => {
              const cur = normalizeCurrencyCode(item.currency);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`追加${item.type === 'expense' ? '支出' : '收入'} ${item.name} ${formatCentsToYuan(item.amountCents, cur)}`}
                  onPress={() => onAppendFromQuick(item)}
                  style={({ pressed }) => [
                    styles.quickChip,
                    {
                      backgroundColor: theme.colors.surfaceRaised,
                      borderColor: theme.colors.border,
                      borderRadius: theme.radius.full,
                    },
                    pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.96 }] },
                  ]}
                >
                  <View
                    style={[
                      styles.typeDot,
                      {
                        backgroundColor:
                          item.type === 'expense' ? theme.colors.expense : theme.colors.income,
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginLeft: 4,
                      },
                    ]}
                  >
                    {formatCentsToYuan(item.amountCents, cur)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {rows.map((row, idx) => {
        const isActive = row.localId === activeId;
        const isError = row.localId === errorRowId;
        const rowCurrency = normalizeCurrencyCode(accCurrencyMap.get(row.accountId));
        const cents = batchRowCents(row, rowCurrency);
        const cat = catById.get(row.categoryId);
        const label = resolveBatchCategoryLabel(categories, row.categoryId);
        const typeColor = row.type === 'income' ? theme.colors.income : theme.colors.expense;
        const accName = accNameMap.get(row.accountId) ?? '选账户';
        const showCurrencyCode = rowCurrency !== baseCurrency;
        const customDate =
          row.occurredOn && row.occurredOn !== defaultDate
            ? formatRelativeDateLabel(row.occurredOn)
            : null;
        const amountText =
          cents !== null
            ? formatTransactionAmount(row.type, cents, undefined, rowCurrency)
            : row.amountExpr || '待输入';
        const subMeta = [showCurrencyCode ? `${accName} · ${rowCurrency}` : accName, row.note]
          .filter(Boolean)
          .join(' · ');

        const cardBg = isError ? theme.colors.expenseSubtle : theme.colors.surfaceRaised;
        const cardBorder = isError
          ? theme.colors.expense
          : isActive
            ? theme.colors.action
            : theme.colors.border;

        return (
          <Pressable
            key={row.localId}
            accessibilityRole="button"
            accessibilityLabel={`第 ${idx + 1} 行，${row.type === 'expense' ? '支出' : '收入'} ${label || '未选分类'}，${amountText}${customDate ? `，${customDate}` : ''}${isError ? '，输入有误' : isActive ? '，编辑中' : ''}`}
            accessibilityState={{ selected: isActive }}
            onPress={() => {
              if (!isActive) {
                onSelectRow(row.localId);
              }
            }}
            onLayout={(e) => onRowLayout(row.localId, e.nativeEvent.layout.y)}
            style={[
              styles.rowCard,
              {
                backgroundColor: cardBg,
                borderRadius: theme.radius.md,
                borderColor: cardBorder,
                borderWidth: isActive || isError ? theme.borderWidth.selection : theme.borderWidth.hairline,
                paddingHorizontal: 10,
                paddingVertical: 9,
              },
            ]}
          >
            <Text
              style={[
                styles.rowRank,
                styles.tabular,
                {
                  color: isError
                    ? theme.colors.expense
                    : isActive
                      ? theme.colors.action
                      : theme.colors.placeholder,
                },
              ]}
            >
              {idx + 1}
            </Text>

            <View
              style={[
                styles.rowIconCircle,
                {
                  backgroundColor: cat ? `${cat.color}1C` : theme.colors.chipInactive,
                  borderRadius: theme.radius.full,
                },
              ]}
            >
              <AppIcon
                name={cat ? toCategoryLineIcon(cat.icon) : 'pricetag-outline'}
                size={17}
                color={cat ? cat.color : theme.colors.textMuted}
              />
            </View>

            <View style={styles.rowBody}>
              <View style={styles.rowTitleLine}>
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    color: label ? theme.colors.text : theme.colors.placeholder,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {label || '选分类'}
                </Text>
                {customDate ? (
                  <View
                    style={[
                      styles.rowDateBadge,
                      {
                        backgroundColor: theme.colors.actionSurface,
                        borderRadius: theme.radius.sm,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.actionTextOnSubtle,
                          fontSize: 10,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {customDate}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text
                numberOfLines={1}
                style={{
                  color: isError ? theme.colors.expenseTextOnSubtle : theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                }}
              >
                {subMeta}
              </Text>
            </View>

            <View style={styles.rowRight}>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    color:
                      cents !== null
                        ? typeColor
                        : row.amountExpr || isError
                          ? theme.colors.expense
                          : theme.colors.placeholder,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {amountText}
              </Text>
              <View style={styles.rowActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`复制第 ${idx + 1} 行到下一行`}
                  hitSlop={6}
                  onPress={() => onDuplicateRow(row)}
                  style={({ pressed }) => [
                    styles.rowIconBtn,
                    {
                      backgroundColor: theme.colors.surfaceGrouped,
                      borderRadius: theme.radius.full,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="copy-outline" size={14} color={theme.colors.textSecondary} />
                </Pressable>
                {rows.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`删除第 ${idx + 1} 行`}
                    hitSlop={6}
                    onPress={() => onRemoveRow(row.localId)}
                    style={({ pressed }) => [
                      styles.rowIconBtn,
                      {
                        backgroundColor: theme.colors.surfaceGrouped,
                        borderRadius: theme.radius.full,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="trash-outline" size={14} color={theme.colors.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            </View>
          </Pressable>
        );
      })}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="再加一行，继承上一行分类与账户"
        onPress={onAppendInheritedRow}
        style={({ pressed }) => [
          styles.addRowBtn,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.borderStrong,
            borderRadius: theme.radius.md,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="add-circle-outline" size={17} color={theme.colors.action} />
        <Text
          style={{
            color: theme.colors.action,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          再加一行（继承上一行）
        </Text>
      </Pressable>
    </>
  );
}
