import React from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { describeAccountBalance } from '../rules';
import type { Account } from '../types';
import { accountDetailStyles as styles } from './AccountDetailStyles';

interface AccountDetailMiniCardProps {
  account: Account;
  balanceInfo: ReturnType<typeof describeAccountBalance>;
  maskedBalanceText: string;
  isFullColorBrand: boolean;
  isCreditWithDebt: boolean;
  isDebtWithDebt: boolean;
  isLentWithReceivable: boolean;
  miniCardShowsRecord: boolean;
  interactive: boolean;
  opacity: Animated.AnimatedInterpolation<number>;
  translateY: Animated.AnimatedInterpolation<number>;
  onExpandHeroCard: () => void;
  onOpenRepayment: () => void;
  onOpenRecord: () => void;
  onOpenSettle: () => void;
}

/**
 * 上滑后吸顶收起的紧凑小卡片（点按余额区平滑回顶展开大卡片）。
 */
export function AccountDetailMiniCard({
  account,
  balanceInfo,
  maskedBalanceText,
  isFullColorBrand,
  isCreditWithDebt,
  isDebtWithDebt,
  isLentWithReceivable,
  miniCardShowsRecord,
  interactive,
  opacity,
  translateY,
  onExpandHeroCard,
  onOpenRepayment,
  onOpenRecord,
  onOpenSettle,
}: AccountDetailMiniCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <Animated.View
      pointerEvents={interactive ? 'auto' : 'none'}
      style={[
        styles.miniCardWrap,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: theme.borderWidth.hairline,
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="回到顶部展开账户详情"
        onPress={onExpandHeroCard}
        style={({ pressed }) => [
          styles.miniCardLeft,
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <View
          style={[
            styles.miniIconCircle,
            isFullColorBrand
              ? null
              : {
                  backgroundColor:
                    account.kind === 'liability'
                      ? theme.colors.warningSubtle
                      : theme.colors.actionSubtle,
                  borderRadius: theme.radius.sm,
                },
          ]}
        >
          <AppIcon
            name={account.icon}
            size={isFullColorBrand ? 32 : 16}
            color={
              account.kind === 'liability'
                ? theme.colors.warningTextOnSubtle
                : theme.colors.actionTextOnSubtle
            }
          />
        </View>
        <View style={styles.miniBalanceCol}>
          <Text numberOfLines={1} style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            {balanceInfo.caption}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.tabular,
              {
                color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {maskedBalanceText}
          </Text>
        </View>
      </Pressable>

      <View style={styles.miniCardActions}>
        {isCreditWithDebt ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="信用还款"
            onPress={onOpenRepayment}
            style={({ pressed }) => [
              styles.miniPillBtn,
              {
                backgroundColor: theme.colors.actionSubtle,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              还款
            </Text>
          </Pressable>
        ) : isDebtWithDebt || isLentWithReceivable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isDebtWithDebt ? '转账还款' : '转账收款'}
            onPress={onOpenRecord}
            style={({ pressed }) => [
              styles.miniPillBtn,
              {
                backgroundColor: theme.colors.actionSubtle,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {isDebtWithDebt ? '转账还款' : '转账收款'}
            </Text>
          </Pressable>
        ) : null}
        {miniCardShowsRecord ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`记一笔（${account.name}）`}
            onPress={onOpenRecord}
            style={({ pressed }) => [
              styles.miniPillBtn,
              {
                backgroundColor: theme.colors.action,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.onAction,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              记一笔
            </Text>
          </Pressable>
        ) : !account.isArchived ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="平账"
            onPress={onOpenSettle}
            style={({ pressed }) => [
              styles.miniPillBtn,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.borderStrong,
                borderWidth: theme.borderWidth.hairline,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              平账
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

interface AccountDetailFloatingCtaProps {
  accountName: string;
  label: string;
  icon: string;
  bottomInset: number;
  fabVisible: boolean;
  fabAnim: Animated.Value;
  onPress: () => void;
}

/**
 * 底部悬浮主按钮（信用/资金/理财/储值恒为「记一笔」，欠款/借出为「转账还款/转账收款」）。
 */
export function AccountDetailFloatingCta({
  accountName,
  label,
  icon,
  bottomInset,
  fabVisible,
  fabAnim,
  onPress,
}: AccountDetailFloatingCtaProps): React.JSX.Element {
  const { theme } = useTheme();
  const fabTranslateY = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [96, 0],
  });
  const fabScale = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.floatingBarContainer,
        {
          bottom: Math.max(bottomInset, theme.spacing.lg) + 6,
        },
      ]}
    >
      <Animated.View
        pointerEvents={fabVisible ? 'auto' : 'none'}
        style={{
          opacity: fabAnim,
          transform: [{ translateY: fabTranslateY }, { scale: fabScale }],
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}（${accountName}）`}
          onPress={onPress}
          style={({ pressed }) => [
            styles.floatingRecordBtn,
            theme.elevation.floating,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.full,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name={icon} size={20} color={theme.colors.onAction} />
          <Text
            style={{
              color: theme.colors.onAction,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
            }}
          >
            {label}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}
