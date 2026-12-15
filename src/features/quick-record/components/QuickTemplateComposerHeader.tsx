/**
 * 快捷卡片全屏编辑页顶部栏：
 * - 1:1 对齐完整记一笔顶栏结构（移除转账页签），支持整个顶栏区域跟手下滑返回快捷记账面板
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, type usePanGesture } from 'react-native-gesture-handler';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { QuickRecordType } from '../types';

const TYPE_TABS: readonly { value: QuickRecordType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

export interface QuickTemplateComposerHeaderProps {
  headerDismissPan: ReturnType<typeof usePanGesture>;
  txType: QuickRecordType;
  submitting: boolean;
  canDelete: boolean;
  onBack: () => void;
  onSelectType: (nextType: QuickRecordType) => void;
  onDelete: () => void;
  onOpenCategories: () => void;
}

export function QuickTemplateComposerHeader({
  headerDismissPan,
  txType,
  submitting,
  canDelete,
  onBack,
  onSelectType,
  onDelete,
  onOpenCategories,
}: QuickTemplateComposerHeaderProps): React.JSX.Element {
  const { theme } = useTheme();

  const getTabAccentColor = (tab: QuickRecordType) =>
    tab === 'expense' ? theme.colors.expense : theme.colors.income;

  return (
    <GestureDetector gesture={headerDismissPan}>
      <View
        style={{
          backgroundColor: theme.colors.surfaceRaised,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: theme.borderWidth.hairline,
        }}
      >
        <View
          style={[
            styles.topBar,
            {
              paddingHorizontal: theme.spacing.sm,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回快捷记账"
            disabled={submitting}
            onPress={() => {
              Keyboard.dismiss();
              hapticLight();
              onBack();
            }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.topIconBtn,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="close" size={24} color={theme.colors.text} />
          </Pressable>

          <View style={styles.tabGroup}>
            {TYPE_TABS.map((tab) => {
              const selected = txType === tab.value;
              return (
                <Pressable
                  key={tab.value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  disabled={submitting}
                  onPress={() => onSelectType(tab.value)}
                  style={styles.tabItem}
                >
                  <Text
                    style={{
                      color: selected ? theme.colors.text : theme.colors.textMuted,
                      fontSize: theme.fontSize.base,
                      fontWeight: selected
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
                    }}
                  >
                    {tab.label}
                  </Text>
                  <View
                    style={[
                      styles.tabIndicator,
                      {
                        backgroundColor: selected
                          ? getTabAccentColor(tab.value)
                          : 'transparent',
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>

          {canDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="删除该快捷卡片"
              disabled={submitting}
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
              disabled={submitting}
              onPress={() => {
                Keyboard.dismiss();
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
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
  },
  tabItem: {
    minHeight: 44,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIndicator: {
    width: 24,
    height: 3,
    marginTop: 4,
  },
});
