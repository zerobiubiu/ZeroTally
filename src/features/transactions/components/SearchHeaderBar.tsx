import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { TransactionType } from '../types';

const TYPE_OPTIONS: readonly { value: TransactionType | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
  { value: 'refund', label: '退款' },
  { value: 'repayment', label: '还款' },
  { value: 'adjustment', label: '调账' },
];

export interface SearchActiveTag {
  key: string;
  label: string;
  onRemove: () => void;
}

export function SearchHeaderBar({
  keyword,
  selectedType,
  customTitle,
  autoFocus,
  advancedFilterCount,
  activeTags,
  onBack,
  onChangeKeyword,
  onOpenFilter,
  onChangeType,
  onResetAll,
}: {
  keyword: string;
  selectedType: TransactionType | 'all';
  customTitle?: string;
  autoFocus: boolean;
  advancedFilterCount: number;
  activeTags: readonly SearchActiveTag[];
  onBack: () => void;
  onChangeKeyword: (value: string) => void;
  onOpenFilter: () => void;
  onChangeType: (value: TransactionType | 'all') => void;
  onResetAll: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderBottomColor: theme.colors.divider,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={8}
          onPress={() => {
            hapticLight();
            onBack();
          }}
          style={({ pressed }) => [styles.iconBtn, pressed && { opacity: theme.opacity.pressed }]}
        >
          <AppIcon name="arrow-back" size={22} color={theme.colors.text} />
        </Pressable>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
          ]}
        >
          <AppIcon name="search-outline" size={17} color={theme.colors.placeholder} />
          <TextInput
            accessibilityLabel="搜索账单"
            value={keyword}
            onChangeText={onChangeKeyword}
            autoFocus={autoFocus}
            returnKeyType="search"
            placeholder={customTitle ? `在「${customTitle}」中搜索` : '搜备注、分类或账户'}
            placeholderTextColor={theme.colors.placeholder}
            style={[styles.searchInput, { color: theme.colors.text }]}
          />
          {keyword.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空搜索词"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                onChangeKeyword('');
              }}
            >
              <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="多维筛选"
          hitSlop={8}
          onPress={onOpenFilter}
          style={({ pressed }) => [
            styles.filterTriggerBtn,
            {
              backgroundColor:
                advancedFilterCount > 0 ? theme.colors.actionSurface : 'transparent',
              borderRadius: 10,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon
            name="options-outline"
            size={20}
            color={advancedFilterCount > 0 ? theme.colors.action : theme.colors.text}
          />
          {advancedFilterCount > 0 ? (
            <View style={[styles.badgeDot, { backgroundColor: theme.colors.action }]}>
              <Text style={[styles.badgeText, { color: theme.colors.onAction }]}>
                {advancedFilterCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={{ backgroundColor: theme.colors.surfaceRaised, paddingBottom: 10 }}>
        <View style={styles.typeStrip}>
          {TYPE_OPTIONS.map((opt) => {
            const active = selectedType === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticLight();
                  onChangeType(opt.value);
                }}
                style={({ pressed }) => [
                  styles.typePill,
                  {
                    backgroundColor: active
                      ? theme.colors.actionSurface
                      : theme.colors.chipInactive,
                    borderRadius: 10,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: active
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: active ? theme.fontWeight.semibold : theme.fontWeight.regular,
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {activeTags.length > 0 ? (
          <View style={[styles.typeStrip, { marginTop: 8 }]}>
            {activeTags.map((tag) => (
              <Pressable
                key={tag.key}
                accessibilityRole="button"
                accessibilityLabel={`移除筛选 ${tag.label}`}
                onPress={() => {
                  hapticLight();
                  tag.onRemove();
                }}
                style={({ pressed }) => [
                  styles.activeFilterTag,
                  { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: 12,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {tag.label}
                </Text>
                <AppIcon name="close" size={13} color={theme.colors.action} />
              </Pressable>
            ))}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重置全部筛选"
              onPress={onResetAll}
              style={({ pressed }) => [
                styles.resetTag,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>重置</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
  },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  searchBox: {
    flex: 1,
    height: 38,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    height: 38,
    fontSize: 14,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  filterTriggerBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badgeDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 15,
    height: 15,
    borderRadius: 9999,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '600' },
  typeStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
    alignItems: 'center',
  },
  typePill: { height: 30, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  activeFilterTag: {
    height: 28,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  resetTag: { height: 28, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
});
