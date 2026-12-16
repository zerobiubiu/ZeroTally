/**
 * 账户图标选择弹窗虚拟化网格列表：用于搜索结果页与各分组分页
 */
import React, { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FlatList as GestureFlatList } from 'react-native-gesture-handler';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { getIconDisplayLabel } from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import {
  accountIconPickerStyles as styles,
  GRID_COLUMNS,
} from './AccountIconPickerStyles';

export interface AccountIconGridListProps {
  rows: readonly string[][];
  resolvedSelectedIcon: string;
  listBottomPadding: number;
  onPick: (iconName: string) => void;
}

export function AccountIconGridList({
  rows,
  resolvedSelectedIcon,
  listBottomPadding,
  onPick,
}: AccountIconGridListProps): React.JSX.Element {
  const { theme } = useTheme();

  const renderIconCell = useCallback(
    (iconName: string) => {
      const selected = resolvedSelectedIcon === iconName;
      const label = getIconDisplayLabel(iconName);
      // 全彩品牌图标自带底板即本体，满幅 34dp 撑大展示；线框图标保持 22dp（cell 底色表达选中态）
      const isFullColorBrand = isFullColorBrandIconName(iconName);
      return (
        <Pressable
          key={iconName}
          accessibilityRole="button"
          accessibilityLabel={`${label}图标`}
          accessibilityState={{ selected }}
          onPress={() => onPick(iconName)}
          style={({ pressed }) => [
            styles.cell,
            {
              backgroundColor: selected
                ? theme.colors.actionSurface
                : theme.colors.chipInactive,
              borderRadius: 12,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon
            name={iconName}
            size={isFullColorBrand ? 34 : 22}
            color={selected ? theme.colors.action : theme.colors.textSecondary}
          />
          <Text
            numberOfLines={1}
            style={{
              color: selected ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary,
              fontSize: 12,
              fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
              marginTop: 5,
            }}
          >
            {label}
          </Text>
          {selected ? (
            <View style={[styles.checkDot, { backgroundColor: theme.colors.action }]}>
              <AppIcon name="checkmark" size={9} color={theme.colors.onAction} />
            </View>
          ) : null}
        </Pressable>
      );
    },
    [onPick, resolvedSelectedIcon, theme]
  );

  const renderRow = useCallback(
    ({ item: row }: { item: readonly string[] }) => (
      <View style={styles.row}>
        {row.map(renderIconCell)}
        {row.length < GRID_COLUMNS
          ? Array.from({ length: GRID_COLUMNS - row.length }).map((_, padIdx) => (
              <View key={`pad_${padIdx}`} style={styles.cellPlaceholder} />
            ))
          : null}
      </View>
    ),
    [renderIconCell]
  );

  return (
    <GestureFlatList
      data={rows as string[][]}
      keyExtractor={(row) => row[0] ?? ''}
      renderItem={renderRow}
      initialNumToRender={10}
      maxToRenderPerBatch={10}
      windowSize={5}
      style={styles.pageScroll}
      scrollEnabled
      bounces={false}
      overScrollMode="never"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.grid,
        {
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.md,
          paddingBottom: listBottomPadding,
        },
      ]}
    />
  );
}
