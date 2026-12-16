import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { TransactionListItem } from '../../transactions/types';
import type { AccountBreakdownItem, AnalyticsKind, TopTransactionItem } from '../types';
import { analyticsStyles as styles } from './AnalyticsStyles';

interface AnalyticsTopAndAccountCardsProps {
  kind: AnalyticsKind;
  periodTitle: string;
  topList: readonly TopTransactionItem[];
  accountList: readonly AccountBreakdownItem[];
  amountsHidden: boolean;
  onInspectTransaction: (tx: TransactionListItem) => void;
  onDrillDownAccount: (accountId: string, title: string) => void;
}

/**
 * 大额单笔排行 Top 5 与账户分布卡片。
 */
export function AnalyticsTopAndAccountCards({
  kind,
  periodTitle,
  topList,
  accountList,
  amountsHidden,
  onInspectTransaction,
  onDrillDownAccount,
}: AnalyticsTopAndAccountCardsProps): React.JSX.Element {
  const { theme } = useTheme();
  const money = (cents: number): string =>
    maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);
  const barFillColor = kind === 'expense' ? theme.colors.expense : theme.colors.income;

  return (
    <>
      {/* 大额单笔排行 Top 5（点击直达详情浮窗） */}
      {topList.length > 0 ? (
        <View style={{ marginTop: theme.spacing.lg }}>
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginBottom: 8,
              paddingHorizontal: 4,
            }}
          >
            {kind === 'expense' ? '大额支出排行' : '大额收入排行'}
          </Text>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: 16,
                paddingHorizontal: theme.spacing.lg,
                paddingVertical: theme.spacing.xs,
              },
            ]}
          >
            {topList.map((entry, idx) => {
              const tx = entry.transaction;
              const title = tx.type === 'refund'
                ? `退款 · ${tx.categoryName ?? '支出'}`
                : tx.note.trim() || tx.categoryName || '未分类';
              const adjusted = entry.effectiveCents !== tx.amountCents;
              const subtitle = `${adjusted ? '冲减后 · ' : ''}${tx.occurredOn} · ${tx.accountName}`;
              return (
                <Pressable
                  key={tx.id}
                  accessibilityRole="button"
                  accessibilityLabel={`查看 ${title} 详情，${subtitle}，${money(entry.effectiveCents)}`}
                  onPress={() => {
                    hapticLight();
                    onInspectTransaction(tx);
                  }}
                  style={({ pressed }) => [
                    styles.topTxRow,
                    idx < topList.length - 1 && {
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.divider,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <View
                    style={[
                      styles.rankNumBadge,
                      {
                        backgroundColor:
                          idx === 0 ? theme.colors.actionSurface : theme.colors.chipInactive,
                        borderRadius: 8,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: idx === 0 ? theme.colors.action : theme.colors.textMuted,
                          fontSize: 12,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {idx + 1}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.tabular,
                        { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                      ]}
                    >
                      {subtitle}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: barFillColor,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {money(entry.effectiveCents)}
                  </Text>
                  <AppIcon name="chevron-forward" size={14} color={theme.colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* 账户分布（点击下钻对应账户该周期明细） */}
      {accountList.length > 0 ? (
        <View style={{ marginTop: theme.spacing.lg }}>
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginBottom: 8,
              paddingHorizontal: 4,
            }}
          >
            账户分布
          </Text>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: 16,
                paddingHorizontal: theme.spacing.lg,
                paddingVertical: theme.spacing.xs,
              },
            ]}
          >
            {accountList.map((acc, idx) => (
              <Pressable
                key={acc.accountId}
                accessibilityRole="button"
                accessibilityLabel={`查看 ${acc.name} ${kind === 'expense' ? '支出' : '收入'}明细`}
                onPress={() => onDrillDownAccount(acc.accountId, `${periodTitle} · ${acc.name}`)}
                style={({ pressed }) => [
                  styles.accountRow,
                  {
                    borderBottomColor: theme.colors.divider,
                    borderBottomWidth:
                      idx < accountList.length - 1 ? 1 : 0,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <View style={styles.rankTitleGroup}>
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      color: theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {acc.name}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      marginLeft: theme.spacing.xs,
                    }}
                  >
                    {acc.count} 笔
                  </Text>
                </View>

                <View style={styles.rankValueGroup}>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {money(acc.totalCents)}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginLeft: theme.spacing.sm,
                        minWidth: 42,
                        textAlign: 'right',
                      },
                    ]}
                  >
                    {acc.percentage.toFixed(1)}%
                  </Text>
                  <View style={{ marginLeft: 4 }}>
                    <AppIcon name="chevron-forward" size={14} color={theme.colors.textMuted} />
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </>
  );
}
