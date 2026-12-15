/**
 * 记账键盘横向账户条单卡组件：
 * - RecordKeypadLeadingAccountCard：首位特殊选项卡片（如还款模式「无账户支出」）
 * - RecordKeypadAccountCard：常规账户直选卡片（含品牌/线框图标、对端角标与隐私脱敏余额）
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../../accounts/rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';

export interface LeadingAccountOption {
  id: string;
  label: string;
  caption?: string;
}

export interface AccountChipColors {
  border: string;
  bg: string;
  text: string;
}

export interface RecordKeypadLeadingAccountCardProps {
  option: LeadingAccountOption;
  selected: boolean;
  chipColors: AccountChipColors;
  onLayout: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}

export function RecordKeypadLeadingAccountCard({
  option,
  selected,
  chipColors,
  onLayout,
  onPress,
}: RecordKeypadLeadingAccountCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={option.caption ? `${option.label}，${option.caption}` : option.label}
      accessibilityState={{ selected }}
      onLayout={onLayout}
      onPress={onPress}
      style={({ pressed }) => [
        styles.accountCard,
        {
          backgroundColor: selected ? chipColors.bg : theme.colors.surface,
          borderColor: selected ? chipColors.border : theme.colors.border,
          borderWidth: selected ? theme.borderWidth.focus : theme.borderWidth.hairline,
          paddingHorizontal: selected ? 8 : 9,
          paddingVertical: selected ? 4 : 5,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <View
        style={[
          styles.accountLogoBox,
          { backgroundColor: theme.colors.surfaceGrouped, borderRadius: theme.radius.sm },
        ]}
      >
        <AppIcon
          name="remove-circle-outline"
          size={14}
          color={selected ? chipColors.text : theme.colors.textMuted}
        />
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            color: selected ? chipColors.text : theme.colors.text,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {option.label}
        </Text>
        {option.caption ? (
          <Text
            numberOfLines={1}
            style={{
              color: selected ? chipColors.text : theme.colors.textMuted,
              fontSize: 11,
              marginTop: 1,
            }}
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
  chipColors: AccountChipColors;
  onLayout: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}

export function RecordKeypadAccountCard({
  account,
  selected,
  isCounterpart,
  counterpartBadge,
  amountsHidden,
  chipColors,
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
      accessibilityState={{ selected }}
      onLayout={onLayout}
      onPress={onPress}
      style={({ pressed }) => [
        styles.accountCard,
        {
          backgroundColor: selected ? chipColors.bg : theme.colors.surface,
          borderColor: selected
            ? chipColors.border
            : isCounterpart
              ? theme.colors.borderStrong
              : theme.colors.border,
          borderWidth: selected ? theme.borderWidth.focus : theme.borderWidth.hairline,
          paddingHorizontal: selected ? 8 : 9,
          paddingVertical: selected ? 4 : 5,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <View
        style={
          isFullColorBrandIconName(account.icon)
            ? styles.accountLogoPlain
            : [
                styles.accountLogoBox,
                { backgroundColor: `${account.color}1F`, borderRadius: theme.radius.sm },
              ]
        }
      >
        <AppIcon
          name={account.icon}
          size={isFullColorBrandIconName(account.icon) ? 22 : 14}
          color={account.color}
        />
      </View>
      <View style={{ flexShrink: 1 }}>
        <View style={styles.accountNameRow}>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: selected ? chipColors.text : theme.colors.text,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {account.name}
          </Text>
          {isCounterpart && counterpartBadge ? (
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: 10,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: 4,
              }}
            >
              {counterpartBadge}
            </Text>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.tabular,
            {
              color: selected ? chipColors.text : theme.colors.textMuted,
              fontSize: 11,
              marginTop: 1,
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
    minHeight: 46,
    minWidth: 112,
    maxWidth: 164,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accountLogoPlain: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountLogoBox: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
