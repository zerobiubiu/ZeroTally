/**
 * 记账账户 Dock Bloom 卡片（收起态横滑条与展开 3 列网格共用）：
 * - 原型 1:1 紧凑「左图右文」：60dp 高、12dp 圆角、纯白卡底 + 1px 清晰细描边
 * - 左 24dp 图标（去厚重外框）+ 右双行文字（12sp 名称 / 11sp tabular 余额）
 * - 选中态：薄荷绿底 + 1.5dp 墨绿描边 + 绿色金额
 * - 首位特殊选项（还款「无账户支出」）复用同一容器与排版
 */
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../../accounts/rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';

export interface LeadingAccountOption {
  id: string;
  label: string;
  caption?: string;
}

export interface RecordKeypadLeadingAccountCardProps {
  option: LeadingAccountOption;
  selected: boolean;
  variant?: 'strip' | 'grid';
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}

export function RecordKeypadLeadingAccountCard({
  option,
  selected,
  variant = 'grid',
  accessibilityHint,
  style,
  onLayout,
  onPress,
}: RecordKeypadLeadingAccountCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={option.caption ? `${option.label}，${option.caption}` : option.label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      onLayout={onLayout}
      onPress={onPress}
      style={({ pressed }) => [
        styles.accountCard,
        {
          backgroundColor: selected
            ? theme.colors.accountCardSelectedBg
            : theme.colors.accountCardBg,
          borderWidth: selected ? theme.borderWidth.selection : theme.borderWidth.hairline,
          borderColor: selected
            ? theme.colors.accountCardSelectedBorder
            : variant === 'strip'
              ? theme.colors.accountCardCollapsedBorder
              : theme.colors.accountCardBorder,
          borderRadius: theme.radius.md,
        },
        style,
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <View style={styles.accountIcon}>
        <AppIcon
          name="remove-circle-outline"
          size={24}
          color={selected ? theme.colors.accountCardSelectedAmount : theme.colors.textMuted}
        />
      </View>
      <View style={styles.textBlock}>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[
            styles.primaryText,
            {
              color: theme.colors.accountCardTitle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              lineHeight: 16,
            },
          ]}
        >
          {option.label}
        </Text>
        {option.caption ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[
              styles.secondaryText,
              {
                color: selected
                  ? theme.colors.accountCardSelectedAmount
                  : theme.colors.accountCardBalance,
                fontSize: theme.fontSize.caption,
                fontWeight: theme.fontWeight.regular,
              },
            ]}
          >
            {option.caption}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export interface RecordKeypadAccountCardProps {
  account: Account;
  selected: boolean;
  isCounterpart: boolean;
  counterpartBadge: string | null;
  amountsHidden: boolean;
  variant?: 'strip' | 'grid';
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}

export function RecordKeypadAccountCard({
  account,
  selected,
  isCounterpart,
  counterpartBadge,
  amountsHidden,
  variant = 'grid',
  accessibilityHint,
  style,
  onLayout,
  onPress,
}: RecordKeypadAccountCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const bal = describeAccountBalance(account);
  const maskedBalance = maskSensitiveAmount(bal.amountText, amountsHidden);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${account.name}，${bal.caption} ${maskedBalance}${isCounterpart && counterpartBadge ? `，${counterpartBadge}` : ''}`}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      onLayout={onLayout}
      onPress={onPress}
      style={({ pressed }) => [
        styles.accountCard,
        {
          backgroundColor: selected
            ? theme.colors.accountCardSelectedBg
            : theme.colors.accountCardBg,
          borderWidth: selected ? theme.borderWidth.selection : theme.borderWidth.hairline,
          borderColor: selected
            ? theme.colors.accountCardSelectedBorder
            : variant === 'strip'
              ? theme.colors.accountCardCollapsedBorder
              : theme.colors.accountCardBorder,
          borderRadius: theme.radius.md,
        },
        style,
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <View style={styles.accountIcon}>
        <AppIcon name={account.icon} size={24} color={account.color} />
        {isCounterpart && counterpartBadge ? (
          <View
            pointerEvents="none"
            style={[
              styles.counterpartBadge,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.transfer,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="clip"
              style={[
                styles.counterpartBadgeText,
                {
                  color: theme.colors.transfer,
                  fontSize: theme.fontSize.caption,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {counterpartBadge}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.textBlock}>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[
            styles.primaryText,
            {
              color: theme.colors.accountCardTitle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              lineHeight: 16,
            },
          ]}
        >
          {account.name}
        </Text>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[
            styles.secondaryText,
            {
              color: selected
                ? theme.colors.accountCardSelectedAmount
                : theme.colors.accountCardBalance,
              fontSize: theme.fontSize.caption,
              fontWeight: theme.fontWeight.regular,
            },
          ]}
        >
          {maskedBalance}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  accountCard: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 6,
    paddingVertical: 0,
  },
  accountIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  primaryText: {
    lineHeight: 16,
  },
  secondaryText: {
    lineHeight: 15,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  counterpartBadge: {
    position: 'absolute',
    right: -4,
    bottom: -8,
    zIndex: 2,
    width: 28,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterpartBadgeText: {
    lineHeight: 12,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
