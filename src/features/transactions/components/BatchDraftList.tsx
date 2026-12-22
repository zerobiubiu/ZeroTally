import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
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
  quickItems: readonly QuickRecordButtonItem[];
  rows: readonly BatchDraftRow[];
  activeId: string | null;
  categories: readonly Category[];
  catById: ReadonlyMap<string, Category>;
  accNameMap: ReadonlyMap<string, string>;
  accCurrencyMap: ReadonlyMap<string, CurrencyCode>;
  onAppendFromQuick: (item: QuickRecordButtonItem) => void;
  onSelectRow: (localId: string) => void;
  onRowLayout: (localId: string, y: number) => void;
  onDuplicateRow: (row: BatchDraftRow) => void;
  onRemoveRow: (localId: string) => void;
  onAppendInheritedRow: () => void;
}

/**
 * 批量记账滚动内容区：模板与常用推荐一键追加条 + 批量草稿行列表 + 新增继承行按钮。
 */
export function BatchDraftList({
  quickItems,
  rows,
  activeId,
  categories,
   catById,
   accNameMap,
   accCurrencyMap,
   onAppendFromQuick,
  onSelectRow,
  onRowLayout,
  onDuplicateRow,
  onRemoveRow,
  onAppendInheritedRow,
}: BatchDraftListProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      {/* 模板与常用推荐一键追加条 */}
      {quickItems.length > 0 ? (
        <View>
          <Text
            style={[
              styles.sectionTitle,
              { color: theme.colors.textMuted, marginBottom: theme.spacing.xs },
            ]}
          >
            点按模板 / 推荐追加一行
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
            {quickItems.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`追加${item.type === 'expense' ? '支出' : '收入'} ${item.name} ${formatCentsToYuan(item.amountCents, normalizeCurrencyCode(item.currency))}`}
                onPress={() => onAppendFromQuick(item)}
                style={({ pressed }) => [
                  styles.quickChip,
                  {
                    backgroundColor: theme.colors.surfaceRaised,
                    borderRadius: theme.radius.sm,
                  },
                  pressed && { opacity: theme.opacity.pressed },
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
                  style={{
                    color: theme.colors.text,
                    fontSize: theme.fontSize.sm,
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
                      marginLeft: theme.spacing.xs,
                    },
                  ]}
                >
                  {formatCentsToYuan(item.amountCents, normalizeCurrencyCode(item.currency))}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* 批量草稿行：点按选中交由底部内置键盘编辑；行尾复制 / 删除 */}
      {rows.map((row, idx) => {
        const isActive = row.localId === activeId;
        const rowCurrency = normalizeCurrencyCode(accCurrencyMap.get(row.accountId));
        const cents = batchRowCents(row, rowCurrency);
        const cat = catById.get(row.categoryId);
        const label = resolveBatchCategoryLabel(categories, row.categoryId);
        const typeColor = row.type === 'income' ? theme.colors.income : theme.colors.expense;
        const amountText =
          cents !== null
            ? formatTransactionAmount(row.type, cents, undefined, rowCurrency)
            : row.amountExpr || '待输入';
        return (
          <Pressable
            key={row.localId}
            accessibilityRole="button"
            accessibilityLabel={`第 ${idx + 1} 行，${row.type === 'expense' ? '支出' : '收入'} ${label || '未选分类'}，${amountText}${isActive ? '，编辑中' : ''}`}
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
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.md,
                borderColor: isActive ? theme.colors.action : 'transparent',
                borderWidth: isActive ? theme.borderWidth.focus : theme.borderWidth.hairline,
                padding: isActive ? 11 : 12,
              },
            ]}
          >
            <View style={styles.rowHeader}>
              <Text
                style={[
                  styles.tabular,
                  { color: theme.colors.placeholder, fontSize: theme.fontSize.xs },
                ]}
              >
                #{idx + 1}
              </Text>
              {cat ? (
                <AppIcon name={toCategoryLineIcon(cat.icon)} size={15} color={typeColor} />
              ) : null}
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
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                }}
              >
                {accNameMap.get(row.accountId) ?? '选账户'}
              </Text>
              <View style={styles.flex} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`复制第 ${idx + 1} 行到下一行`}
                hitSlop={8}
                onPress={() => onDuplicateRow(row)}
                style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
              >
                <AppIcon name="copy-outline" size={17} color={theme.colors.textSecondary} />
              </Pressable>
              {rows.length > 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`删除第 ${idx + 1} 行`}
                  hitSlop={8}
                  onPress={() => onRemoveRow(row.localId)}
                  style={({ pressed }) => [
                    { marginLeft: theme.spacing.sm },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="close-circle" size={18} color={theme.colors.placeholder} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.rowAmountLine}>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    color:
                      cents !== null
                        ? typeColor
                        : row.amountExpr
                          ? theme.colors.expense
                          : theme.colors.placeholder,
                    fontSize: theme.fontSize.lg,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {amountText}
              </Text>
              {row.note ? (
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    color: theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                  }}
                >
                  {row.note}
                </Text>
              ) : null}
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
          { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.md },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="add-circle-outline" size={18} color={theme.colors.action} />
        <Text
          style={{
            color: theme.colors.action,
            fontSize: theme.fontSize.base,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          再加一行（继承上一行）
        </Text>
      </Pressable>
    </>
  );
}
