import React from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, type ComposedGesture, type PanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import type { LedgerPeriodMode } from '../../transactions';

export const TAB_BAR_BODY_HEIGHT = 54;
export const TAB_FAB_INNER_SIZE = 54;
export const TAB_FAB_RING_WIDTH = 4;
export const TAB_FAB_OUTER_SIZE = TAB_FAB_INNER_SIZE + TAB_FAB_RING_WIDTH * 2;
export const TAB_FAB_LABEL_BLOCK_HEIGHT = 18;
export const TAB_FAB_PROTRUSION =
  TAB_FAB_OUTER_SIZE + TAB_FAB_LABEL_BLOCK_HEIGHT - TAB_BAR_BODY_HEIGHT;

const PERIOD_MODE_OPTIONS: readonly { value: LedgerPeriodMode; label: string }[] = [
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' },
  { value: 'all', label: '全部' },
];

const TAB_ITEMS: Record<string, { label: string; icon: string; activeIcon: string }> = {
  index: { label: '明细', icon: 'receipt-outline', activeIcon: 'receipt' },
  assets: { label: '资产', icon: 'wallet-outline', activeIcon: 'wallet' },
};

export function SwipeTabsTopBar({
  activeIndex,
  scrollProgress,
  ledgerPeriodMode,
  onChangePeriodMode,
  onPressHeaderTitle,
  onPressAddAccount,
}: {
  activeIndex: number;
  scrollProgress: Animated.AnimatedInterpolation<number>;
  ledgerPeriodMode: LedgerPeriodMode;
  onChangePeriodMode: (mode: LedgerPeriodMode) => void;
  onPressHeaderTitle: () => void;
  onPressAddAccount: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();

  const ledgerOpacity = scrollProgress.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [1, 0, 0],
    extrapolate: 'clamp',
  });
  const ledgerTranslateX = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -10],
    extrapolate: 'clamp',
  });
  const assetsOpacity = scrollProgress.interpolate({
    inputRange: [0, 0.45, 1],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });
  const assetsTranslateX = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={[
        styles.sharedTopBar,
        { paddingHorizontal: theme.spacing.lg, backgroundColor: theme.colors.surface },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          activeIndex === 0 ? 'ZeroTally，点击打开设置菜单' : '资产，点击打开设置菜单'
        }
        accessibilityHint="点击或自左向右滑动打开侧边设置抽屉"
        onPress={onPressHeaderTitle}
        hitSlop={{ top: 8, bottom: 8, left: 6, right: 16 }}
        style={({ pressed }) => [styles.titleTrigger, pressed && { opacity: theme.opacity.pressed }]}
      >
        <Text
          aria-hidden
          style={[
            styles.titleGhost,
            { fontSize: theme.fontSize.xxl, fontWeight: theme.fontWeight.semibold },
          ]}
        >
          ZeroTally
        </Text>

        <Animated.Text
          numberOfLines={1}
          style={[
            styles.titleLayer,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.xxl,
              fontWeight: theme.fontWeight.semibold,
              letterSpacing: -0.4,
              opacity: ledgerOpacity,
              transform: [{ translateX: ledgerTranslateX }],
            },
          ]}
        >
          ZeroTally
        </Animated.Text>

        <Animated.Text
          numberOfLines={1}
          style={[
            styles.titleLayer,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.xxl,
              fontWeight: theme.fontWeight.semibold,
              opacity: assetsOpacity,
              transform: [{ translateX: assetsTranslateX }],
            },
          ]}
        >
          资产
        </Animated.Text>
      </Pressable>

      <View style={styles.rightActionsSlot}>
        <Animated.View
          pointerEvents={activeIndex === 0 ? 'auto' : 'none'}
          style={[
            styles.rightActionLayer,
            { opacity: ledgerOpacity, transform: [{ translateX: ledgerTranslateX }] },
          ]}
        >
          <SlidingSegmentedControl
            options={PERIOD_MODE_OPTIONS}
            value={ledgerPeriodMode}
            onChange={onChangePeriodMode}
            height={38}
            minSegmentWidth={46}
            textSize="xs"
          />
        </Animated.View>

        <Animated.View
          pointerEvents={activeIndex === 1 ? 'auto' : 'none'}
          style={[
            styles.rightActionLayer,
            { opacity: assetsOpacity, transform: [{ translateX: assetsTranslateX }] },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="新增账户"
            onPress={() => {
              hapticLight();
              onPressAddAccount();
            }}
            hitSlop={4}
            style={({ pressed }) => [
              styles.addAccountBtn,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.borderStrong,
                borderWidth: theme.borderWidth.hairline,
                borderRadius: theme.radius.full,
                paddingHorizontal: theme.spacing.md,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="add" size={18} color={theme.colors.action} />
            <Text
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: theme.spacing.xs,
              }}
            >
              新增
            </Text>
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

export function SwipeTabsBottomBar({
  activeRouteName,
  bottomBarGesture,
  fabRadialPanGesture,
  onPressTab,
  onPressFab,
}: {
  activeRouteName: string;
  bottomBarGesture: ComposedGesture;
  fabRadialPanGesture: PanGesture;
  onPressTab: (routeName: 'index' | 'assets') => void;
  onPressFab: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, theme.spacing.xs);
  const barTotalHeight = TAB_BAR_BODY_HEIGHT + bottomInset;
  const containerHeight = barTotalHeight + TAB_FAB_PROTRUSION;

  const renderTabButton = (routeName: 'index' | 'assets'): React.JSX.Element => {
    const isFocused = activeRouteName === routeName;
    const meta = TAB_ITEMS[routeName] ?? {
      label: routeName,
      icon: 'ellipse-outline',
      activeIcon: 'ellipse',
    };
    const color = isFocused ? theme.colors.action : theme.colors.textMuted;

    return (
      <Pressable
        key={routeName}
        accessibilityRole="tab"
        accessibilityLabel={meta.label}
        accessibilityState={{ selected: isFocused }}
        onPress={() => onPressTab(routeName)}
        style={({ pressed }) => [
          styles.tabItem,
          { height: TAB_BAR_BODY_HEIGHT },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name={isFocused ? meta.activeIcon : meta.icon} size={20} color={color} />
        <Text
          style={{
            color,
            fontSize: theme.fontSize.xs,
            fontWeight: isFocused ? theme.fontWeight.semibold : theme.fontWeight.regular,
            marginTop: 2,
          }}
        >
          {meta.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <GestureDetector gesture={bottomBarGesture}>
      <View pointerEvents="box-none" style={[styles.outerContainer, { height: containerHeight }]}>
        <View
          style={[
            styles.barBackdrop,
            {
              height: barTotalHeight,
              backgroundColor: theme.colors.surfaceRaised,
              borderTopColor: theme.colors.border,
              borderTopWidth: theme.borderWidth.hairline,
            },
          ]}
        />

        <View
          pointerEvents="box-none"
          style={[
            styles.itemsRow,
            {
              paddingLeft: insets.left,
              paddingRight: insets.right,
              paddingBottom: bottomInset,
              height: containerHeight,
            },
          ]}
        >
          {renderTabButton('index')}

          <View pointerEvents="box-none" style={styles.centerSlot}>
            <GestureDetector gesture={fabRadialPanGesture}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="记一笔"
                accessibilityHint="点击进入完整记一笔，向上滑动呼出快捷记账，长按滑动扇形极速入账"
                onPress={onPressFab}
                style={({ pressed }) => [
                  styles.fabOuterRing,
                  {
                    width: TAB_FAB_OUTER_SIZE,
                    height: TAB_FAB_OUTER_SIZE,
                    borderRadius: theme.radius.full,
                    backgroundColor: theme.colors.surface,
                  },
                  pressed && { transform: [{ scale: 0.96 }] },
                ]}
              >
                <View
                  style={[
                    styles.fabInner,
                    theme.elevation.floating,
                    {
                      width: TAB_FAB_INNER_SIZE,
                      height: TAB_FAB_INNER_SIZE,
                      borderRadius: theme.radius.full,
                      backgroundColor: theme.colors.action,
                    },
                  ]}
                >
                  <AppIcon name="add" size={30} color={theme.colors.onAction} />
                </View>
              </Pressable>
            </GestureDetector>
            <Text
              style={{
                color: theme.colors.action,
                fontSize: theme.fontSize.xs,
                lineHeight: 14,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
                marginBottom: 2,
              }}
            >
              记一笔
            </Text>
          </View>

          {renderTabButton('assets')}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  sharedTopBar: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleTrigger: { minHeight: 44, justifyContent: 'center', position: 'relative' },
  titleGhost: { opacity: 0 },
  titleLayer: { position: 'absolute', left: 0 },
  rightActionsSlot: {
    height: 40,
    minWidth: 152,
    justifyContent: 'center',
    alignItems: 'flex-end',
    position: 'relative',
  },
  rightActionLayer: { position: 'absolute', right: 0 },
  addAccountBtn: { height: 40, flexDirection: 'row', alignItems: 'center' },
  outerContainer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  barBackdrop: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  itemsRow: { flexDirection: 'row', alignItems: 'flex-end' },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerSlot: { width: 96, alignItems: 'center', justifyContent: 'flex-end' },
  fabOuterRing: { alignItems: 'center', justifyContent: 'center' },
  fabInner: { alignItems: 'center', justifyContent: 'center' },
});
