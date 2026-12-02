/**
 * 约束简报（Workflow B）：
 * - 信息层级：主（净资产 30px/600）、次（总资产与总负债 18px/600）、弱（标签 heroSubtext 12px）
 * - 令牌：heroBg / heroText / heroSubtext / heroDivider
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import type { NetWorthSummary } from '../types';

interface NetWorthCardProps {
  summary: NetWorthSummary;
  /** 点击数据区直达「资产变化趋势分析」（与明细卡直达账务分析同交互形态） */
  onPressTrend?: () => void;
}

export function NetWorthCard({ summary, onPressTrend }: NetWorthCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const { config, amountsHidden, toggleAmountsHidden } = useSecurity();

  return (
    <Pressable
      accessibilityRole={onPressTrend ? 'button' : 'none'}
      accessibilityLabel={onPressTrend ? '进入资产变化趋势分析' : undefined}
      disabled={!onPressTrend}
      onPress={
        onPressTrend
          ? () => {
              hapticLight();
              onPressTrend();
            }
          : undefined
      }
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.colors.heroBg,
          borderColor: theme.colors.heroDivider,
          borderWidth: theme.mode === 'dark' ? theme.borderWidth.hairline : 0,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.lg,
        },
        pressed && onPressTrend ? { opacity: theme.opacity.pressed } : null,
      ]}
    >
      <View style={styles.topRow}>
        <Text
          style={{
            color: theme.colors.heroSubtext,
            fontSize: theme.fontSize.xs,
          }}
        >
          净资产
        </Text>
        <View style={styles.topRightRow}>
          {config.showAmountPrivacyToggle ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={amountsHidden ? '显示金额' : '隐藏金额'}
              hitSlop={10}
              onPress={(e) => {
                e.stopPropagation();
                hapticLight();
                toggleAmountsHidden();
              }}
              style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
            >
              <AppIcon
                name={amountsHidden ? 'eye-off-outline' : 'eye-outline'}
                size={18}
                color={theme.colors.heroSubtext}
              />
            </Pressable>
          ) : null}
          {onPressTrend ? (
            <View style={styles.trendCue}>
              <AppIcon name="bar-chart-outline" size={14} color={theme.colors.heroSubtext} />
              <Text
                style={{
                  color: theme.colors.heroSubtext,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: 4,
                }}
              >
                趋势
              </Text>
              <AppIcon name="chevron-forward" size={14} color={theme.colors.heroSubtext} />
            </View>
          ) : null}
        </View>
      </View>

      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[
          styles.tabular,
          {
            color: theme.colors.heroText,
            fontSize: theme.fontSize.hero,
            fontWeight: theme.fontWeight.semibold,
            marginTop: theme.spacing.xs,
          },
        ]}
      >
        {maskSensitiveAmount(formatCentsToYuan(summary.netWorthCents), amountsHidden)}
      </Text>

      <View
        style={[
          styles.divider,
          {
            backgroundColor: theme.colors.heroDivider,
            marginVertical: theme.spacing.md,
          },
        ]}
      />

      <View style={styles.metricsRow}>
        <View style={styles.metricCol}>
          <Text style={{ color: theme.colors.heroSubtext, fontSize: theme.fontSize.xs }}>
            总资产
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.heroText,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(formatCentsToYuan(summary.totalAssetsCents), amountsHidden)}
          </Text>
        </View>

        <View style={styles.metricCol}>
          <Text style={{ color: theme.colors.heroSubtext, fontSize: theme.fontSize.xs }}>
            总负债
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.heroText,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(formatCentsToYuan(summary.totalLiabilitiesCents), amountsHidden)}
          </Text>
        </View>
      </View>

      {summary.excludedCount > 0 ? (
        <Text
          style={{
            color: theme.colors.heroSubtext,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.md,
          }}
        >
          不含 {summary.excludedCount} 个未计入账户
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {},
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  trendCue: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  divider: {
    height: 1,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  metricCol: {
    flex: 1,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
