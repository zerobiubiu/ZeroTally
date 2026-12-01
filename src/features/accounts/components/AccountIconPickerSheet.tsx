/**
 * 约束简报（Workflow B / C）：
 * - 基于全应用统一 BottomSheet 的两段展开 + 内置滚动协同模式（expandable + scrollable）：
 *   标题栏、搜索栏与分组标签固定于 header 插槽，分组分页网格直挂于主体滚动区（flex: 1），
 *   上滑展开时内容区同步铺满全屏高度，彻底杜绝半截留白并保持顶部无缝下滑收起
 * - 双模式品牌图标按「全彩 / 线框」拆分独立分组罗列（组内纯净），点选即按各自变体保存（brand: / brand-line:）
 * - 网格区按分组横向分页：原生 ScrollView pagingEnabled 横滑切换（不与下拉关闭/上滑展开手势竞争），
 *   分组条点按直达对应页、横滑时选中态同步跟随；搜索态退化为跨组单页结果列表
 */
import React, { useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isBrandIconName, isBrandLineIconName } from '../../../shared/ui/brand-icons';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import {
  ACCOUNT_ICON_GROUPS,
  findIconGroupKey,
  getIconDisplayLabel,
  searchIconsInGroups,
} from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';

export interface AccountIconPickerSheetProps {
  visible: boolean;
  selectedIcon: string;
  onSelect: (iconName: string) => void;
  onClose: () => void;
}

const GRID_COLUMNS = 4;
/** 搜索结果上限：「银行」这类宽泛词会命中数百个矢量图标 */
const MAX_SEARCH_RESULTS = 120;

function chunkIntoRows(items: readonly string[], columns: number): string[][] {
  const rows: string[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

export function AccountIconPickerSheet({
  visible,
  selectedIcon,
  onSelect,
  onClose,
}: AccountIconPickerSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const pagerRef = useRef<ScrollViewInstance>(null);
  const chipsRef = useRef<ScrollViewInstance>(null);
  const pagerWidthRef = useRef(0);
  const chipOffsetsRef = useRef<Record<string, number>>({});

  const [wasVisible, setWasVisible] = useState(visible);
  const [activeGroupKey, setActiveGroupKey] = useState(() =>
    findIconGroupKey(ACCOUNT_ICON_GROUPS, selectedIcon)
  );
  const [searchQuery, setSearchQuery] = useState('');

  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setActiveGroupKey(findIconGroupKey(ACCOUNT_ICON_GROUPS, selectedIcon));
      setSearchQuery('');
    }
  }

  const isSearching = searchQuery.trim().length > 0;
  const searchResults = useMemo(
    () => (isSearching ? searchIconsInGroups(ACCOUNT_ICON_GROUPS, searchQuery) : []),
    [isSearching, searchQuery]
  );
  const searchRows = useMemo(
    () => chunkIntoRows(searchResults.slice(0, MAX_SEARCH_RESULTS), GRID_COLUMNS),
    [searchResults]
  );
  const activeGroupIndex = ACCOUNT_ICON_GROUPS.findIndex((group) => group.key === activeGroupKey);

  /** 分组条选中态跟随：把对应胶囊平滑滚入可视区 */
  const revealChip = (groupKey: string) => {
    const offset = chipOffsetsRef.current[groupKey];
    if (offset !== undefined) {
      chipsRef.current?.scrollTo({ x: Math.max(0, offset - 48), animated: true });
    }
  };

  const jumpToGroup = (groupKey: string) => {
    setActiveGroupKey(groupKey);
    revealChip(groupKey);
    const idx = ACCOUNT_ICON_GROUPS.findIndex((g) => g.key === groupKey);
    if (idx >= 0 && pagerWidthRef.current > 0) {
      pagerRef.current?.scrollTo({ x: idx * pagerWidthRef.current, animated: true });
    }
  };

  const handlePagerSettled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const width = pagerWidthRef.current;
    if (width <= 0) {
      return;
    }
    const idx = Math.round(e.nativeEvent.contentOffset.x / width);
    const group = ACCOUNT_ICON_GROUPS[idx];
    if (group && group.key !== activeGroupKey) {
      setActiveGroupKey(group.key);
      revealChip(group.key);
    }
  };

  const handlePick = (iconName: string) => {
    Keyboard.dismiss();
    hapticLight();
    // 全彩与线框分属不同分组，点选即按图标自身变体保存，无全局覆盖
    onSelect(iconName);
    if (sheetRef.current) {
      sheetRef.current.dismiss();
    } else {
      onClose();
    }
  };

  const handleClose = () => {
    Keyboard.dismiss();
    hapticLight();
    if (sheetRef.current) {
      sheetRef.current.dismiss();
    } else {
      onClose();
    }
  };

  const renderIconCell = (iconName: string) => {
    const selected = selectedIcon === iconName;
    const label = getIconDisplayLabel(iconName);
    // 全彩品牌图标自带底板即本体，满幅 34dp 撑大展示；线框/普通图标保持 22dp（cell 底色表达选中态）
    const isFullColorBrand = isBrandIconName(iconName) && !isBrandLineIconName(iconName);
    return (
      <Pressable
        key={iconName}
        accessibilityRole="button"
        accessibilityLabel={`${label}图标`}
        accessibilityState={{ selected }}
        onPress={() => handlePick(iconName)}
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
            fontSize: 11,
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
  };

  const renderRow = (row: readonly string[]) => (
    <View key={row[0]} style={styles.row}>
      {row.map(renderIconCell)}
      {row.length < GRID_COLUMNS
        ? Array.from({ length: GRID_COLUMNS - row.length }).map((_, padIdx) => (
            <View key={`pad_${padIdx}`} style={styles.cellPlaceholder} />
          ))
        : null}
    </View>
  );

  const sheetHeader = (
    <View
      style={[
        styles.headerBlock,
        {
          borderBottomColor: theme.colors.divider,
          borderBottomWidth: theme.borderWidth.hairline,
        },
      ]}
    >
      {/* 标题栏 + 关闭按钮 */}
      <View
        style={[
          styles.titleRow,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.sm,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            color: theme.colors.text,
            fontSize: theme.fontSize.base,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          选择账户图标
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={handleClose}
          hitSlop={10}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      {/* 轻量搜索栏：支持银行简称、App 名与英文检索 */}
      <View
        style={[
          styles.searchWrap,
          {
            marginHorizontal: theme.spacing.lg,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
          },
        ]}
      >
        <AppIcon name="search-outline" size={16} color={theme.colors.textMuted} />
        <TextInput
          accessibilityLabel="搜索账户、银行或 App 图标"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="搜索银行、支付 App 或类型（如 招行 / 微信 / 花呗）"
          placeholderTextColor={theme.colors.placeholder}
          returnKeyType="search"
          style={[styles.searchInput, { color: theme.colors.text, fontSize: theme.fontSize.sm }]}
        />
        {searchQuery.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空搜索"
            onPress={() => setSearchQuery('')}
            hitSlop={8}
          >
            <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
          </Pressable>
        ) : null}
      </View>

      {/* 分组标签栏（搜索时隐藏以释放可视空间）：点按直达对应分页 */}
      {!isSearching ? (
        <ScrollView
          ref={chipsRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.sm,
            paddingBottom: theme.spacing.sm,
            gap: theme.spacing.xs,
          }}
        >
          {ACCOUNT_ICON_GROUPS.map((group) => {
            const selected = group.key === activeGroupKey;
            return (
              <Pressable
                key={group.key}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onLayout={(e) => {
                  chipOffsetsRef.current[group.key] = e.nativeEvent.layout.x;
                }}
                onPress={() => {
                  hapticSelection();
                  jumpToGroup(group.key);
                }}
                style={[
                  styles.groupChip,
                  {
                    backgroundColor: selected
                      ? theme.colors.actionSurface
                      : theme.colors.chipInactive,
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
        </ScrollView>
      ) : (
        <View style={{ height: theme.spacing.sm }} />
      )}
    </View>
  );

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      backdropLabel="关闭图标选择"
      header={sheetHeader}
      expandable
      scrollable
      collapsedRatio={0.62}
      avoidKeyboard
      contentContainerStyle={
        isSearching
          ? [
              styles.grid,
              {
                paddingHorizontal: theme.spacing.lg,
                paddingTop: theme.spacing.md,
                paddingBottom: theme.spacing.xl,
              },
            ]
          : undefined
      }
    >
      {({ expanded }) =>
        isSearching ? (
          searchRows.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
                未找到匹配的图标，换个关键词试试
              </Text>
            </View>
          ) : (
            searchRows.map(renderRow)
          )
        ) : (
          /* 分组横向分页：每组一页 4 列网格，页内独立纵向滚动；
             半屏态禁用内部滚动，让上滑展开/下拉关闭手势直达 BottomSheet 基座 */
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            style={styles.pager}
            onLayout={(e) => {
              const width = e.nativeEvent.layout.width;
              const prev = pagerWidthRef.current;
              pagerWidthRef.current = width;
              if (width > 0 && Math.abs(width - prev) > 1) {
                const idx = ACCOUNT_ICON_GROUPS.findIndex((g) => g.key === activeGroupKey);
                if (idx > 0) {
                  pagerRef.current?.scrollTo({ x: idx * width, animated: false });
                }
              }
            }}
            onMomentumScrollEnd={handlePagerSettled}
            onScrollEndDrag={(e) => {
              // 慢速拖拽不足半页时原生分页可能不触发 momentum，按落点兜底同步选中态
              handlePagerSettled(e);
            }}
          >
            {ACCOUNT_ICON_GROUPS.map((group, index) => {
              // 银行图标数量多：只渲染当前页与左右相邻页，页内再按可视区虚拟化
              const mounted = Math.abs(index - activeGroupIndex) <= 1;
              const rows = chunkIntoRows(group.icons, GRID_COLUMNS);
              return (
                <View key={group.key} style={styles.page}>
                  <FlatList
                    data={mounted ? rows : []}
                    keyExtractor={(row) => row[0] ?? ''}
                    renderItem={({ item }) => renderRow(item)}
                    initialNumToRender={8}
                    windowSize={5}
                    style={styles.pageScroll}
                    scrollEnabled={expanded}
                    bounces={false}
                    overScrollMode="never"
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={[
                      styles.grid,
                      {
                        paddingHorizontal: theme.spacing.lg,
                        paddingTop: theme.spacing.md,
                        paddingBottom: theme.spacing.xl,
                      },
                    ]}
                  />
                </View>
              );
            })}
          </ScrollView>
        )
      }
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  headerBlock: {},
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    height: 40,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
  },
  groupChip: {
    height: 30,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pager: {
    flexGrow: 1,
  },
  page: {
    flex: 1,
  },
  pageScroll: {
    flex: 1,
  },
  grid: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  cell: {
    flex: 1,
    minHeight: 68,
    paddingHorizontal: 4,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellPlaceholder: {
    flex: 1,
  },
  checkDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 14,
    height: 14,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
});
