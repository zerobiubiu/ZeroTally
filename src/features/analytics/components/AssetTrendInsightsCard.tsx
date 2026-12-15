import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMonthTitle } from '../../../shared/date/date';
import { maskSensitiveAmount } from '../../security/rules';
import { formatCentsToYuan } from '../../../shared/money/money';
import { useTheme } from '../../../theme/theme-context';
import type { AssetTrendMonthInsights, AssetTrendPoint } from '../asset-trend-rules';

export interface AssetTrendInsightsCardProps {
  point: AssetTrendPoint;
  insights: AssetTrendMonthInsights | null;
  amountsHidden: boolean;
}

function formatSignedCents(cents: number): string {
  return `${cents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(cents))}`;
}

function formatPercent(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

/** 选中月份的净资产/总资产/总负债、增长率、负债率与变化来源拆解卡。 */
export function AssetTrendInsightsCard({
  point,
  insights,
  amountsHidden,
}: AssetTrendInsightsCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const deltaCents = insights?.deltaCents ?? null;
  const attribution = insights?.attribution ?? null;
  const attributionRows: { label: string; cents: number }[] = [];
  if (attribution) {
    const rows: { label: string; cents: number }[] = [
      { label: '收入流入', cents: attribution.incomeCents },
      { label: '支出流出', cents: attribution.expenseCents },
      { label: '退款回流', cents: attribution.refundCents },
      { label: '转账与还款净额', cents: attribution.transferCents },
      { label: '平账 / 利息调账', cents: attribution.adjustmentCents },
      { label: '其他流水', cents: attribution.otherCents },
    ];
    for (const row of rows) {
      if (row.cents !== 0) attributionRows.push(row);
    }
    if (attribution.residualCents !== 0) {
      attributionRows.push({ label: '口径差异（期初 / 余额调整）', cents: attribution.residualCents });
    }
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: 14,
          padding: theme.spacing.lg,
          marginTop: theme.spacing.lg,
        },
      ]}
    >
      <View style={styles.sectionHeader}>
        <Text
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {formatMonthTitle(point.monthKey)}
          {point.isCurrent ? '（至今）' : '末'}
        </Text>
        {deltaCents !== null ? (
          <Text
            style={[
              styles.tabular,
              {
                color: deltaCents >= 0 ? theme.colors.income : theme.colors.expense,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            环比{' '}
            {maskSensitiveAmount(
              `${deltaCents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(deltaCents))}`,
              amountsHidden
            )}
          </Text>
        ) : null}
      </View>
      <View style={[styles.kpiGrid, { marginTop: theme.spacing.md }]}>
        <View style={styles.kpiItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            净资产
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: point.netWorthCents < 0 ? theme.colors.expense : theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(formatCentsToYuan(point.netWorthCents), amountsHidden)}
          </Text>
        </View>
        <View style={styles.kpiItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            总资产
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(formatCentsToYuan(point.totalAssetsCents), amountsHidden)}
          </Text>
        </View>
        <View style={styles.kpiItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            总负债
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color:
                  point.totalLiabilitiesCents > 0
                    ? theme.colors.expense
                    : theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(formatCentsToYuan(point.totalLiabilitiesCents), amountsHidden)}
          </Text>
        </View>
      </View>

      {insights ? (
        <View style={{ marginTop: theme.spacing.md, gap: 8 }}>
          <View style={styles.insightRow}>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              较上月净资产增长率
            </Text>
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.text,
                  fontSize: 13,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {insights.growthPercent === null
                ? '基期非正或无上月，不计算'
                : formatPercent(insights.growthPercent)}
            </Text>
          </View>
          <View style={styles.insightRow}>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              资产负债率（总负债 / 总资产）
            </Text>
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.text,
                  fontSize: 13,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {insights.debtRatioPercent === null
                ? '总资产为 0，不计算'
                : `${insights.debtRatioPercent.toFixed(1)}%`}
            </Text>
          </View>

          {attribution ? (
            <View
              style={{
                marginTop: 4,
                paddingTop: 10,
                borderTopWidth: theme.borderWidth.hairline,
                borderTopColor: theme.colors.divider,
                gap: 6,
              }}
            >
              <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
                当月净资产变化来源
              </Text>
              {attributionRows.length === 0 ? (
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                  本月无已入账变化
                </Text>
              ) : (
                attributionRows.map((row) => (
                  <View key={row.label} style={styles.insightRow}>
                    <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                      {row.label}
                    </Text>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: row.cents >= 0 ? theme.colors.income : theme.colors.expense,
                          fontSize: 12,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {maskSensitiveAmount(formatSignedCents(row.cents), amountsHidden)}
                    </Text>
                  </View>
                ))
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {},
  tabular: { fontVariant: ['tabular-nums'] },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  insightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
});
