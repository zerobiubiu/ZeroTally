/**
 * 周期账单入账前提醒弹窗：列出重复入账 / 逾期 / 本月已有同类支出等风险，由用户决定是否继续。
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useTheme } from '../../../theme/theme-context';
import type { RecurringPlan, RecurringPostingWarning } from '../types';

export interface RecurringPostingWarningDialogProps {
  pending: { plan: RecurringPlan; warnings: RecurringPostingWarning[] } | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function RecurringPostingWarningDialog({
  pending,
  onCancel,
  onConfirm,
}: RecurringPostingWarningDialogProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <ConfirmDialog
      visible={pending !== null}
      title="入账前请确认"
      message={pending ? `计划「${pending.plan.name}」` : undefined}
      icon="alert-circle-outline"
      tone="warning"
      cancelLabel="先不记"
      confirmLabel="仍然入账"
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <View style={{ gap: 8 }}>
        {(pending?.warnings ?? []).map((warning) => (
          <View
            key={warning.code}
            style={[
              styles.row,
              { backgroundColor: theme.colors.warningSubtle, borderRadius: theme.radius.sm },
            ]}
          >
            <AppIcon name="alert-circle-outline" size={15} color={theme.colors.warning} />
            <Text
              style={{
                flex: 1,
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                lineHeight: 19,
              }}
            >
              {warning.message}
            </Text>
          </View>
        ))}
      </View>
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});