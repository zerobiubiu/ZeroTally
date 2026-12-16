import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { TransactionType } from '../types';

export type RecordableTransactionType = Exclude<
  TransactionType,
  'refund' | 'repayment' | 'adjustment'
>;

const TYPE_TABS: readonly { value: RecordableTransactionType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
];

export function RecordTopBar({
  gesture,
  txType,
  isEditing,
  onClose,
  onSelectType,
  onDelete,
  onOpenCategories,
}: {
  gesture: PanGesture;
  txType: RecordableTransactionType;
  isEditing: boolean;
  onClose: () => void;
  onSelectType: (type: RecordableTransactionType) => void;
  onDelete: () => void;
  onOpenCategories: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();

  const getTabAccentColor = (tab: RecordableTransactionType) =>
    tab === 'expense'
      ? theme.colors.expense
      : tab === 'income'
        ? theme.colors.income
        : theme.colors.transfer;

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={{
          backgroundColor: theme.colors.surfaceRaised,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: theme.borderWidth.hairline,
        }}
      >
        <View style={styles.dragIndicatorRow}>
          <View
            style={[
              styles.dragIndicatorBar,
              { backgroundColor: theme.colors.borderStrong, borderRadius: theme.radius.full },
            ]}
          />
        </View>

        <View style={[styles.topBar, { paddingHorizontal: theme.spacing.sm }]}>
          <View style={styles.sideSlot}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭"
              onPress={() => {
                hapticLight();
                onClose();
              }}
              hitSlop={8}
              style={({ pressed }) => [
                styles.topIconBtn,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon name="close" size={24} color={theme.colors.text} />
            </Pressable>
          </View>

          <View style={styles.tabGroup}>
            {TYPE_TABS.map((tab) => {
              const selected = txType === tab.value;
              return (
                <Pressable
                  key={tab.value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectType(tab.value)}
                  style={styles.tabItem}
                >
                  <Text
                    maxFontSizeMultiplier={1.25}
                    style={{
                      color: selected ? theme.colors.text : theme.colors.textMuted,
                      fontSize: theme.fontSize.base,
                      fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    {tab.label}
                  </Text>
                  <View
                    style={[
                      styles.tabIndicator,
                      {
                        backgroundColor: selected ? getTabAccentColor(tab.value) : 'transparent',
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.sideSlot, styles.sideSlotRight]}>
            {isEditing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="删除记录"
                onPress={onDelete}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.topIconBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="trash-outline" size={21} color={theme.colors.expense} />
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="分类管理"
                onPress={() => {
                  hapticLight();
                  onOpenCategories();
                }}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.topIconBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="options-outline" size={22} color={theme.colors.textSecondary} />
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  dragIndicatorRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
  dragIndicatorBar: { width: 34, height: 4 },
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sideSlot: { width: 44, alignItems: 'flex-start' },
  sideSlotRight: { alignItems: 'flex-end' },
  topIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tabGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  tabItem: { minHeight: 44, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  tabIndicator: { width: 24, height: 3, marginTop: 4 },
});
