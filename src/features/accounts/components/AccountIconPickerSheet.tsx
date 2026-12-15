/**
 * 约束简报（Workflow B / C）：
 * - 基于全应用统一 BottomSheet（expandable + dragHandleOnly + avoidKeyboard）：
 *   顶栏拖拽条/标题/搜索/分组条承载上滑展开与下滑收起，主体网格区完全独立、半屏与全屏态均可随时流畅上下滚动；
 * - 全部账户图标按「全彩 / 线框」1:1 拆分 10 个纯净分组（含通用与统一银行组），点选即按图标自身变体保存；
 * - 横向滑切分组采用 RNGH PanGesture + Animated.View 跟手轨道（与主界面双 Tab 翻页同源配方），搭配 RNGH FlatList 虚拟化滚动，
 *   消除 Android 嵌套 ScrollView 手势争抢，横滑切换同步跟随分组条并触发轻量选择震动。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import {
  GestureDetector,
  ScrollView as GestureScrollView,
  usePanGesture,
} from 'react-native-gesture-handler';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import {
  ACCOUNT_ICON_GROUPS,
  findIconGroupKey,
  resolveAccountCatalogIconName,
  searchIconsInGroups,
} from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import { AccountIconGridList } from './AccountIconGrid';
import {
  accountIconPickerStyles as styles,
  chunkIntoRows,
  EDGE_RESISTANCE,
  GRID_COLUMNS,
  GROUP_ROWS_BY_KEY,
  MAX_SEARCH_RESULTS,
} from './AccountIconPickerStyles';

export interface AccountIconPickerSheetProps {
  visible: boolean;
  selectedIcon: string;
  onSelect: (iconName: string) => void;
  onClose: () => void;
}

export function AccountIconPickerSheet({
  visible,
  selectedIcon,
  onSelect,
  onClose,
}: AccountIconPickerSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const chipsRef = useRef<ScrollViewInstance>(null);
  const [pagerWidth, setPagerWidth] = useState(0);
  const chipOffsetsRef = useRef<Record<string, number>>({});
  const [pagerTranslateX] = useState(() => new Animated.Value(0));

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
  const activeGroupIndex = Math.max(
    0,
    ACCOUNT_ICON_GROUPS.findIndex((group) => group.key === activeGroupKey)
  );

  const pagerWidthRef = useRef(pagerWidth);
  const activeIndexRef = useRef(activeGroupIndex);
  const isDraggingPagerRef = useRef(false);
  const maxGroupIndex = Math.max(0, ACCOUNT_ICON_GROUPS.length - 1);

  useEffect(() => {
    pagerWidthRef.current = pagerWidth;
  }, [pagerWidth]);

  useEffect(() => {
    activeIndexRef.current = activeGroupIndex;
  }, [activeGroupIndex]);

  /** 分组条选中态跟随：把对应胶囊平滑滚入可视区 */
  const revealChip = useCallback((groupKey: string, animated = true) => {
    const offset = chipOffsetsRef.current[groupKey];
    if (offset !== undefined) {
      chipsRef.current?.scrollTo({ x: Math.max(0, offset - 48), animated });
    }
  }, []);

  const springToGroupIndex = useCallback(
    (targetIndex: number, velocityPxPerSec = 0) => {
      const width = pagerWidthRef.current;
      if (width <= 0) {
        return;
      }
      const clampedVelocity = Math.max(-3.5, Math.min(3.5, velocityPxPerSec / 1000));
      Animated.spring(pagerTranslateX, {
        toValue: -targetIndex * width,
        useNativeDriver: true,
        stiffness: 320,
        damping: 32,
        mass: 0.85,
        velocity: clampedVelocity,
        overshootClamping: true,
      }).start();
    },
    [pagerTranslateX]
  );

  const navigateToGroupIndex = useCallback(
    (targetIndex: number, velocityPxPerSec = 0, emitHaptic = true) => {
      const clamped = Math.max(0, Math.min(maxGroupIndex, targetIndex));
      const group = ACCOUNT_ICON_GROUPS[clamped];
      if (!group) {
        return;
      }
      springToGroupIndex(clamped, velocityPxPerSec);
      if (clamped !== activeIndexRef.current) {
        activeIndexRef.current = clamped;
        setActiveGroupKey(group.key);
        revealChip(group.key, true);
        if (emitHaptic) {
          hapticSelection();
        }
      }
    },
    [maxGroupIndex, revealChip, springToGroupIndex]
  );

  // 打开浮窗、清空搜索返回分页态或容器宽度变化时，将轨道瞬时定位到当前选中分组（不打断手势动画）
  useEffect(() => {
    if (!visible || isSearching || pagerWidth <= 0 || isDraggingPagerRef.current) {
      return;
    }
    pagerTranslateX.stopAnimation();
    pagerTranslateX.setValue(-activeIndexRef.current * pagerWidth);
    const currentGroup = ACCOUNT_ICON_GROUPS[activeIndexRef.current];
    if (currentGroup) {
      const timer = setTimeout(() => {
        revealChip(currentGroup.key, false);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [visible, isSearching, pagerWidth, pagerTranslateX, revealChip]);

  // 横向 12px 激活跟手切组，纵向 14px 即让位给页内 FlatList 垂直滚动，彻底避免 Android 嵌套滚动互抢
  const horizontalPagerGesture = usePanGesture({
    enabled: visible && !isSearching && pagerWidth > 0,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      Keyboard.dismiss();
      isDraggingPagerRef.current = true;
      pagerTranslateX.stopAnimation();
    },
    onUpdate: (event) => {
      const width = pagerWidthRef.current;
      if (width <= 0) {
        return;
      }
      const base = -activeIndexRef.current * width;
      const minX = -maxGroupIndex * width;
      const raw = base + event.translationX;
      let next: number;
      if (raw > 0) {
        next = raw * EDGE_RESISTANCE;
      } else if (raw < minX) {
        next = minX + (raw - minX) * EDGE_RESISTANCE;
      } else {
        next = raw;
      }
      pagerTranslateX.setValue(next);
    },
    onDeactivate: (event) => {
      isDraggingPagerRef.current = false;
      const width = pagerWidthRef.current;
      if (width <= 0) {
        return;
      }
      const current = activeIndexRef.current;
      const projected = event.translationX + event.velocityX * 0.14;
      let target = current;
      if (projected < -width * 0.2 && current < maxGroupIndex) {
        target = current + 1;
      } else if (projected > width * 0.2 && current > 0) {
        target = current - 1;
      }
      navigateToGroupIndex(target, event.velocityX, true);
    },
    onFinalize: () => {
      if (isDraggingPagerRef.current) {
        isDraggingPagerRef.current = false;
        springToGroupIndex(activeIndexRef.current);
      }
    },
  });

  const jumpToGroup = (groupKey: string) => {
    const idx = ACCOUNT_ICON_GROUPS.findIndex((g) => g.key === groupKey);
    if (idx < 0) {
      return;
    }
    hapticSelection();
    navigateToGroupIndex(idx, 0, false);
  };

  const handlePick = useCallback(
    (iconName: string) => {
      Keyboard.dismiss();
      hapticLight();
      // 全彩与线框分属不同分组，点选即按图标自身变体保存，无全局覆盖
      onSelect(iconName);
      if (sheetRef.current) {
        sheetRef.current.dismiss();
      } else {
        onClose();
      }
    },
    [onClose, onSelect]
  );

  const handleClose = () => {
    Keyboard.dismiss();
    hapticLight();
    if (sheetRef.current) {
      sheetRef.current.dismiss();
    } else {
      onClose();
    }
  };

  const resolvedSelectedIcon = resolveAccountCatalogIconName(selectedIcon);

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
          placeholder="搜索银行、支付 App 或类型（如 招行 / 微信 / 钱包）"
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
        <GestureScrollView
          ref={chipsRef as never}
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
                onPress={() => jumpToGroup(group.key)}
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
        </GestureScrollView>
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
      dragHandleOnly
      collapsedRatio={0.62}
      avoidKeyboard
    >
      {({ collapsedScrollExtraPadding }) => {
        const listBottomPadding =
          theme.spacing.xl + (collapsedScrollExtraPadding > 0 ? collapsedScrollExtraPadding : 0);

        if (isSearching) {
          if (searchRows.length === 0) {
            return (
              <View style={styles.emptyBox}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
                  未找到匹配的图标，换个关键词试试
                </Text>
              </View>
            );
          }
          return (
            <AccountIconGridList
              rows={searchRows}
              resolvedSelectedIcon={resolvedSelectedIcon}
              listBottomPadding={listBottomPadding}
              onPick={handlePick}
            />
          );
        }

        return (
          <GestureDetector gesture={horizontalPagerGesture}>
            <View
              style={styles.pagerViewport}
              onLayout={(e) => {
                const nextW = Math.round(e.nativeEvent.layout.width);
                if (nextW > 0 && Math.abs(nextW - pagerWidth) > 1) {
                  setPagerWidth(nextW);
                }
              }}
            >
              {pagerWidth > 0 ? (
                <Animated.View
                  style={[
                    styles.pagerTrack,
                    {
                      width: pagerWidth * ACCOUNT_ICON_GROUPS.length,
                      transform: [{ translateX: pagerTranslateX }],
                    },
                  ]}
                >
                  {ACCOUNT_ICON_GROUPS.map((group, index) => {
                    const mounted = Math.abs(index - activeGroupIndex) <= 1;
                    const rows = GROUP_ROWS_BY_KEY[group.key] ?? [];
                    return (
                      <View key={group.key} style={{ width: pagerWidth, flex: 1 }}>
                        {mounted ? (
                          <AccountIconGridList
                            rows={rows}
                            resolvedSelectedIcon={resolvedSelectedIcon}
                            listBottomPadding={listBottomPadding}
                            onPick={handlePick}
                          />
                        ) : null}
                      </View>
                    );
                  })}
                </Animated.View>
              ) : null}
            </View>
          </GestureDetector>
        );
      }}
    </BottomSheet>
  );
}
