import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { MoneyText } from '../../../shared/ui/MoneyText';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { useTheme } from '../../../theme/theme-context';
import { useSecurity } from '../../security/security-context';
import type { StatementDraftRow } from '../types';

interface StatementPreviewRowProps {
  row: StatementDraftRow;
  currency: CurrencyCode;
  categoryName: string;
  onToggleSelect: () => void;
  onToggleType: () => void;
  onOpenCategory: () => void;
}

/** 账单导入预览行：左侧勾选、中间对方与备注/重复提示、右侧金额与收支/分类切换。 */
export function StatementPreviewRow({
  row,
  currency,
  categoryName,
  onToggleSelect,
  onToggleType,
  onOpenCategory,
}: StatementPreviewRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const isExpense = row.type === 'expense';

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: 12,
          borderColor: row.duplicate ? theme.colors.warning : 'transparent',
          borderWidth: row.duplicate ? theme.borderWidth.hairline : 0,
          paddingVertical: 10,
          paddingHorizontal: 10,
        },
      ]}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${row.selected ? '取消选择' : '选择'} ${row.occurredOn} ${row.counterparty || '未填对方'} 流水`}
        accessibilityState={{ checked: row.selected }}
        onPress={onToggleSelect}
        hitSlop={6}
        style={styles.checkBtn}
      >
        <AppIcon
          name={row.selected ? 'checkbox' : 'square-outline'}
          size={22}
          color={row.selected ? theme.colors.action : theme.colors.placeholder}
        />
      </Pressable>

      <View style={styles.main}>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.text,
            fontSize: 14,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {row.counterparty || row.note || '未填交易对方'}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.textMuted,
            fontSize: 12,
            marginTop: 2,
          }}
        >
          {row.occurredOn} · 源文件第 {row.sourceRow} 行
          {row.counterparty && row.note ? ` · ${row.note}` : ''}
        </Text>
        {row.duplicate ? (
          <View style={styles.duplicateRow}>
            <StatusBadge
              label="疑似重复"
              tone="warning"
              icon="copy-outline"
              size="sm"
            />
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              默认不勾选，确需重复入账请先勾选
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.right}>
        <MoneyText
          text={`${isExpense ? '-' : '+'}${formatCentsToYuan(row.amountCents, currency)}`}
          amountsHidden={amountsHidden}
          tone={isExpense ? 'expense' : 'income'}
          fontSize={14}
          kind={isExpense ? 'expense' : 'income'}
          numberOfLines={1}
          style={styles.tabular}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`切换收支类型，当前为${isExpense ? '支出' : '收入'}`}
          onPress={onToggleType}
          hitSlop={6}
          style={[
            styles.typePill,
            {
              backgroundColor: isExpense
                ? theme.colors.expenseSubtle
                : theme.colors.actionSubtle,
              borderRadius: 7,
              minHeight: 28,
            },
          ]}
        >
          <Text
            style={{
              color: isExpense
                ? theme.colors.expenseTextOnSubtle
                : theme.colors.actionTextOnSubtle,
              fontSize: 12,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {isExpense ? '支出' : '收入'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`选择分类，当前为 ${categoryName}`}
          onPress={onOpenCategory}
          hitSlop={6}
          style={styles.categoryBtn}
        >
          <Text
            numberOfLines={1}
            style={{
              color: row.categoryId ? theme.colors.textSecondary : theme.colors.expense,
              fontSize: 12,
              maxWidth: 78,
            }}
          >
            {categoryName}
          </Text>
          <AppIcon name="chevron-down" size={12} color={theme.colors.placeholder} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  checkBtn: {
    width: 36,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingRight: 2,
  },
  duplicateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  right: {
    alignItems: 'flex-end',
    gap: 4,
  },
  typePill: {
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 32,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
