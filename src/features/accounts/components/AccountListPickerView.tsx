/**
 * 约束简报（Workflow B）：
 * - 统一垂直列表式账户二级选择视图，供周期账单、退款、报销核销等底部浮窗内部切换使用（零双层 Modal 冲突、零横向滑动条）
 * - 信息层级：主（账户名 + 选中高亮与勾选图标）、次（余额/欠款语义金额）、弱（全彩/线框图标徽章与归档标记）
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../rules';
import type { Account } from '../types';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';

export interface AccountListPickerViewProps {
  accounts: readonly Account[];
  selectedAccountId: string | null;
  onSelect: (accountId: string) => void;
  onBack: () => void;
  title?: string;
  backLabel?: string;
  emptyText?: string;
  maxBodyHeight?: number;
}

export function AccountListPickerView({
  accounts,
  selectedAccountId,
  onSelect,
  onBack,
  title = '选择账户',
  backLabel = '返回',
  emptyText = '暂无可选账户',
  maxBodyHeight = 360,
}: AccountListPickerViewProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  return (
    <View>
      <View
        style={[
          styles.headerRow,
          {
            borderBottomColor: theme.colors.border,
            borderBottomWidth: theme.borderWidth.hairline,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.md,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          hitSlop={10}
          onPress={() => {
            hapticLight();
            onBack();
          }}
          style={({ pressed }) => [
            styles.backLink,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="chevron-back" size={18} color={theme.colors.action} />
          <Text
            style={{
              color: theme.colors.action,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {backLabel}
          </Text>
        </Pressable>

        <Text
          numberOfLines={1}
          style={[
            styles.headerTitle,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            },
          ]}
        >
          {title}
        </Text>

        <View style={styles.headerSpacer} />
      </View>

      <GestureScrollView
        style={{ maxHeight: maxBodyHeight }}
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.xs,
        }}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
      >
        {accounts.length === 0 ? (
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.sm,
              textAlign: 'center',
              paddingVertical: theme.spacing.xxl,
            }}
          >
            {emptyText}
          </Text>
        ) : (
          accounts.map((acc) => {
            const selected = acc.id === selectedAccountId;
            const fullColor = isFullColorBrandIconName(acc.icon);
            const balance = describeAccountBalance(acc);
            return (
              <Pressable
                key={acc.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  hapticSelection();
                  onSelect(acc.id);
                }}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: selected
                      ? theme.colors.actionSurface
                      : theme.colors.surface,
                    borderRadius: theme.radius.md,
                    paddingHorizontal: theme.spacing.md,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    fullColor
                      ? null
                      : {
                          backgroundColor:
                            acc.kind === 'liability'
                              ? theme.colors.warningSubtle
                              : theme.colors.actionSubtle,
                          borderRadius: theme.radius.sm,
                        },
                  ]}
                >
                  <AppIcon
                    name={acc.icon}
                    size={fullColor ? 32 : 17}
                    color={
                      acc.kind === 'liability'
                        ? theme.colors.warningTextOnSubtle
                        : theme.colors.actionTextOnSubtle
                    }
                  />
                </View>

                <View style={styles.flex}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: selected ? theme.colors.actionTextOnSubtle : theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight: selected
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
                    }}
                  >
                    {acc.name}
                    {acc.isArchived ? '（已归档）' : ''}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color: balance.isDebt ? theme.colors.expense : theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {balance.caption} {maskSensitiveAmount(balance.amountText, amountsHidden)}
                  </Text>
                </View>

                {selected ? (
                  <AppIcon name="checkmark-circle" size={20} color={theme.colors.action} />
                ) : null}
              </Pressable>
            );
          })
        )}
      </GestureScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minWidth: 64,
    paddingVertical: 4,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    minWidth: 64,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingVertical: 8,
    gap: 12,
  },
  iconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
