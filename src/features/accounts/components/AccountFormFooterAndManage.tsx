import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../types';
import {
  ACCOUNT_FORM_CARD_RADIUS,
  ACCOUNT_FORM_CONTROL_RADIUS,
  accountFormStyles as styles,
} from './AccountFormStyles';
import type { AccountFormFlagItem } from './useAccountForm';

/**
 * 统计与记账属性单行胶囊（计入总资产 / 计入净资产 / 记账时可选）。
 */
export function AccountFormFlagsRow({
  flags,
}: {
  flags: readonly AccountFormFlagItem[];
}): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View style={[styles.chipsRow, styles.moduleGap]}>
      {flags.map((flag) => (
        <Pressable
          key={flag.key}
          accessibilityRole="checkbox"
          accessibilityLabel={flag.label}
          accessibilityState={{ checked: flag.checked, disabled: flag.disabled }}
          disabled={flag.disabled}
          onPress={flag.onToggle}
          hitSlop={{ top: 5, bottom: 5 }}
          style={({ pressed }) => [
            styles.checkChip,
            {
              backgroundColor: flag.checked
                ? theme.colors.actionSurface
                : theme.colors.chipInactive,
              borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
            },
            pressed && !flag.disabled && { opacity: theme.opacity.pressed },
            flag.disabled && { opacity: theme.opacity.disabled },
          ]}
        >
          {flag.checked ? (
            <AppIcon name="checkmark" size={14} color={theme.colors.action} />
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              color: flag.checked ? theme.colors.actionTextOnSubtle : theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              fontWeight: flag.checked ? theme.fontWeight.semibold : theme.fontWeight.regular,
            }}
          >
            {flag.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * 账户管理卡片（仅编辑态展示：归档 / 恢复 / 删除）。
 */
export function AccountFormManageSection({
  account,
  restoreLoading,
  manageError,
  onPressArchiveOrRestore,
  onPressDelete,
}: {
  account: Account;
  restoreLoading: boolean;
  manageError: string | null;
  onPressArchiveOrRestore: () => void;
  onPressDelete: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const cardSurfaceStyle = {
    backgroundColor: theme.colors.surfaceRaised,
    borderRadius: ACCOUNT_FORM_CARD_RADIUS,
  };

  return (
    <View style={styles.manageSection}>
      <Text
        style={[
          styles.sectionTitle,
          styles.sectionTitleCard,
          { color: theme.colors.textMuted },
        ]}
      >
        账户管理
      </Text>
      <View style={[styles.card, cardSurfaceStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={account.isArchived ? '恢复账户' : '归档账户'}
          disabled={restoreLoading}
          onPress={() => {
            hapticLight();
            onPressArchiveOrRestore();
          }}
          style={({ pressed }) => [
            styles.manageRow,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon
            name={account.isArchived ? 'refresh-outline' : 'archive-outline'}
            size={19}
            color={account.isArchived ? theme.colors.action : theme.colors.warning}
          />
          <Text
            style={{
              flex: 1,
              color: account.isArchived ? theme.colors.action : theme.colors.text,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: 10,
            }}
          >
            {account.isArchived ? '恢复账户' : '归档账户'}
          </Text>
          <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
        </Pressable>

        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="删除账户"
          onPress={() => {
            hapticLight();
            onPressDelete();
          }}
          style={({ pressed }) => [
            styles.manageRow,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="trash-outline" size={19} color={theme.colors.expense} />
          <Text
            style={{
              flex: 1,
              color: theme.colors.expense,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: 10,
            }}
          >
            删除账户
          </Text>
          <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
        </Pressable>
      </View>
      {manageError ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: theme.colors.expenseTextOnSubtle,
            fontSize: theme.fontSize.xs,
            marginTop: 6,
            paddingHorizontal: 4,
          }}
        >
          {manageError}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * 固定底部安全区主操作栏（含常驻可见的校验错误条）。
 */
export function AccountFormFooterBar({
  bottomInset,
  formError,
  saving,
  saveDisabled,
  onSave,
}: {
  bottomInset: number;
  formError: string | null;
  saving: boolean;
  saveDisabled: boolean;
  onSave: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.footerBar,
        {
          backgroundColor: theme.colors.surfaceGrouped,
          borderTopColor: theme.colors.divider,
          paddingBottom: Math.max(bottomInset, 14),
        },
      ]}
    >
      {formError ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.errorBanner,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={16}
            color={theme.colors.expenseTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: 6,
              flex: 1,
            }}
          >
            {formError}
          </Text>
        </View>
      ) : null}

      <Button
        label="保存"
        onPress={onSave}
        loading={saving}
        disabled={saveDisabled}
        style={{ borderRadius: ACCOUNT_FORM_CONTROL_RADIUS }}
      />
    </View>
  );
}
