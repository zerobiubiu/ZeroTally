/**
 * 账目详情底部贴底操作栏：
 * - 与列表左滑/长按菜单共用固定全序「修改 → 复制 → 删除 → 退款」，按交易类型动态过滤可见项
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { availableRowActionKeys, buildRowActions } from '../row-actions-rules';
import type { TransactionListItem } from '../types';

export interface TransactionDetailFooterProps {
  item: TransactionListItem;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onRefund: () => void;
}

export function TransactionDetailFooter({
  item,
  onEdit,
  onCopy,
  onDelete,
  onRefund,
}: TransactionDetailFooterProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  const actionKeys = availableRowActionKeys(item.type);
  const canEdit = actionKeys.includes('edit');
  const canRefund = actionKeys.includes('refund');
  const canCopy = actionKeys.includes('copy');
  const refundActionLabel =
    buildRowActions(item, { onRefund: () => {} }).find((a) => a.key === 'refund')?.label ?? '退款';

  return (
    <View
      style={[
        styles.footerBar,
        {
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.borderWidth.hairline,
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.md,
          paddingBottom: Math.max(insets.bottom, theme.spacing.lg),
          gap: theme.spacing.sm,
        },
      ]}
    >
      {canEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="修改账目"
          onPress={onEdit}
          style={({ pressed }) => [
            styles.footerAction,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="create-outline" size={18} color={theme.colors.onAction} />
          <Text
            style={{
              color: theme.colors.onAction,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
            }}
          >
            修改
          </Text>
        </Pressable>
      ) : null}

      {canCopy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="复制再记"
          onPress={onCopy}
          style={({ pressed }) => [
            styles.footerAction,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="copy-outline" size={18} color={theme.colors.textSecondary} />
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
            }}
          >
            复制
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="删除账目"
        onPress={onDelete}
        style={({ pressed }) => [
          styles.footerAction,
          {
            backgroundColor: theme.colors.expenseSubtle,
            borderRadius: theme.radius.md,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="trash-outline" size={18} color={theme.colors.expenseTextOnSubtle} />
        <Text
          style={{
            color: theme.colors.expenseTextOnSubtle,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.semibold,
            marginLeft: theme.spacing.xs,
          }}
        >
          删除
        </Text>
      </Pressable>

      {canRefund ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={refundActionLabel}
          onPress={onRefund}
          style={({ pressed }) => [
            styles.footerAction,
            {
              backgroundColor: theme.colors.warningSubtle,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon
            name="return-down-back-outline"
            size={18}
            color={theme.colors.warningTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.warningTextOnSubtle,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
            }}
          >
            {refundActionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerAction: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
