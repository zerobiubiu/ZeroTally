/**
 * 分类编辑弹窗第二步：图标选择页面（搜索、分组切换与 5 列网格）
 */
import React, { useMemo } from 'react';
import { Keyboard, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isBrandIconName, toBrandIconVariant } from '../../../shared/ui/brand-icons';
import {
  CATEGORY_ICON_GROUPS,
  getIconDisplayLabel,
  searchIconsInGroups,
} from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import {
  categoryEditorStyles as styles,
  chunkItems,
  ICON_COLS,
} from './CategoryEditorStyles';

export interface CategoryEditorIconPageProps {
  typeLabel: string;
  pendingIcon: string;
  effectiveColor: string;
  saving: boolean;
  iconSearch: string;
  activeGroupKey: string;
  groupPickerOpen: boolean;
  onBack: () => void;
  onCancel: () => void;
  onChangeSearch: (value: string) => void;
  onToggleGroupPicker: () => void;
  onSelectGroup: (groupKey: string) => void;
  onSelectPendingIcon: (iconName: string) => void;
  onConfirm: () => void;
}

export function CategoryEditorIconPage({
  typeLabel,
  pendingIcon,
  effectiveColor,
  saving,
  iconSearch,
  activeGroupKey,
  groupPickerOpen,
  onBack,
  onCancel,
  onChangeSearch,
  onToggleGroupPicker,
  onSelectGroup,
  onSelectPendingIcon,
  onConfirm,
}: CategoryEditorIconPageProps): React.JSX.Element {
  const { theme } = useTheme();

  const activeGroup = useMemo(
    () => CATEGORY_ICON_GROUPS.find((g) => g.key === activeGroupKey) ?? CATEGORY_ICON_GROUPS[0]!,
    [activeGroupKey]
  );

  const isSearchingIcons = iconSearch.trim().length > 0;
  const visibleIcons = useMemo(
    () =>
      isSearchingIcons
        ? searchIconsInGroups(CATEGORY_ICON_GROUPS, iconSearch)
        : activeGroup.icons,
    [activeGroup.icons, iconSearch, isSearchingIcons]
  );
  const iconRows = useMemo(() => chunkItems(visibleIcons, ICON_COLS), [visibleIcons]);
  const currentIconLabel = getIconDisplayLabel(pendingIcon);

  return (
    <>
      <View style={[styles.header, { paddingHorizontal: theme.spacing.lg }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回分类编辑"
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: theme.opacity.pressed }]}
        >
          <AppIcon name="chevron-back" size={22} color={theme.colors.textSecondary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            选择图标
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {typeLabel} · 当前：{currentIconLabel}
          </Text>
        </View>
        <View
          style={[
            styles.currentIconTile,
            { backgroundColor: `${effectiveColor}1F`, borderRadius: theme.radius.md },
          ]}
        >
          <AppIcon name={pendingIcon} size={20} color={effectiveColor} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          disabled={saving}
          onPress={() => {
            Keyboard.dismiss();
            onCancel();
          }}
          hitSlop={10}
          style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: theme.opacity.pressed }]}
        >
          <AppIcon name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xs }}>
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <AppIcon name="search-outline" size={15} color={theme.colors.textMuted} />
          <TextInput
            accessibilityLabel="搜索分类图标"
            value={iconSearch}
            onChangeText={onChangeSearch}
            placeholder="搜索图标或品牌，如 咖啡 / 麦当劳 / 车"
            placeholderTextColor={theme.colors.placeholder}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.colors.text }]}
          />
          {iconSearch.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空图标搜索"
              onPress={() => onChangeSearch('')}
              hitSlop={8}
            >
              <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
            </Pressable>
          ) : null}
        </View>

        {!isSearchingIcons ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="选择图标主题"
            onPress={() => {
              hapticSelection();
              onToggleGroupPicker();
            }}
            style={[
              styles.groupSelector,
              {
                backgroundColor: groupPickerOpen ? theme.colors.actionSubtle : theme.colors.surface,
                borderColor: groupPickerOpen ? theme.colors.action : theme.colors.border,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            <Text
              style={{
                flex: 1,
                color: groupPickerOpen
                  ? theme.colors.actionTextOnSubtle
                  : theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {activeGroup.label}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              {activeGroup.icons.length} 个
            </Text>
            <AppIcon
              name={groupPickerOpen ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={theme.colors.textMuted}
            />
          </Pressable>
        ) : (
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: theme.spacing.sm }}>
            找到 {visibleIcons.length} 个匹配图标
          </Text>
        )}

        {groupPickerOpen && !isSearchingIcons ? (
          <View style={styles.groupGrid}>
            {CATEGORY_ICON_GROUPS.map((group) => {
              const selected = group.key === activeGroup.key;
              return (
                <Pressable
                  key={group.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    hapticSelection();
                    onSelectGroup(group.key);
                  }}
                  style={[
                    styles.groupChip,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSubtle
                        : theme.colors.surface,
                      borderColor: selected ? theme.colors.action : theme.colors.border,
                      borderRadius: theme.radius.full,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected
                        ? theme.colors.actionTextOnSubtle
                        : theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: selected
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
                    }}
                  >
                    {group.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: 12 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.iconGrid,
            { backgroundColor: theme.colors.surface, borderRadius: theme.radius.md },
          ]}
        >
          {iconRows.length === 0 ? (
            <View style={styles.emptyIcons}>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                未找到匹配图标，换个关键词试试
              </Text>
            </View>
          ) : (
            iconRows.map((row, rowIndex) => (
              <View key={rowIndex} style={styles.iconGridRow}>
                {row.map((baseIconName) => {
                  const isBrand = isBrandIconName(baseIconName);
                  const candidateName = isBrand
                    ? toBrandIconVariant(baseIconName, 'outline')
                    : baseIconName;
                  const selected = candidateName === pendingIcon;
                  const label = getIconDisplayLabel(baseIconName);

                  return (
                    <Pressable
                      key={baseIconName}
                      accessibilityRole="button"
                      accessibilityLabel={`图标 ${label}`}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        hapticSelection();
                        onSelectPendingIcon(candidateName);
                      }}
                      style={({ pressed }) => [
                        isBrand ? styles.brandIconCell : styles.iconCell,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSubtle
                            : 'transparent',
                          borderColor: selected ? effectiveColor : 'transparent',
                          borderWidth: selected ? theme.borderWidth.focus : 0,
                          borderRadius: theme.radius.md,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon
                        name={candidateName}
                        size={isBrand ? 20 : 22}
                        color={selected ? effectiveColor : theme.colors.textSecondary}
                        styleOverride={isBrand ? 'outline' : undefined}
                      />
                      {isBrand ? (
                        <Text
                          numberOfLines={1}
                          style={{
                            color: selected ? theme.colors.text : theme.colors.textMuted,
                            fontSize: 12,
                            marginTop: 2,
                          }}
                        >
                          {label}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
                {row.length < ICON_COLS
                  ? Array.from({ length: ICON_COLS - row.length }).map((_, padIndex) => (
                      <View key={`pad_${padIndex}`} style={styles.iconCell} />
                    ))
                  : null}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          { borderTopColor: theme.colors.divider, paddingHorizontal: theme.spacing.lg },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回分类编辑"
          onPress={onBack}
          style={({ pressed }) => [
            styles.footerBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}>
            取消
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`使用图标 ${currentIconLabel}`}
          onPress={onConfirm}
          style={({ pressed }) => [
            styles.footerBtn,
            { backgroundColor: theme.colors.action, borderColor: theme.colors.action, borderRadius: theme.radius.md },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.onAction, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}
          >
            使用「{currentIconLabel}」
          </Text>
        </Pressable>
      </View>
    </>
  );
}
