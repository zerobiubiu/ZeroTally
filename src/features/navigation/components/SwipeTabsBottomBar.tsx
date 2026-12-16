import React, { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, type ComposedGesture, type PanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { contentContainerLayoutStyle } from '../../../shared/layout/content-width-rules';
import { useContentWidth } from '../../../shared/layout/use-content-width';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import {
  computeBottomBarMetrics,
  TAB_BAR_BODY_HEIGHT,
  TAB_CENTER_SLOT_WIDTH,
  TAB_FAB_SIZE,
  TAB_INDICATOR_HEIGHT,
  TAB_INDICATOR_WIDTH,
} from '../bottom-dock-rules';

const TAB_ITEMS: Record<string, { label: string; icon: string; activeIcon: string }> = {
  index: { label: '明细', icon: 'receipt-outline', activeIcon: 'receipt' },
  assets: { label: '资产', icon: 'wallet-outline', activeIcon: 'wallet' },
};

export function SwipeTabsBottomBar({
  activeRouteName,
  scrollProgress,
  bottomBarGesture,
  fabRadialPanGesture,
  onPressTab,
  onPressFab,
}: {
  activeRouteName: string;
  scrollProgress: Animated.AnimatedInterpolation<number>;
  bottomBarGesture: ComposedGesture;
  fabRadialPanGesture: PanGesture;
  onPressTab: (routeName: 'index' | 'assets') => void;
  onPressFab: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const reducedMotion = useReducedMotion();
  const metrics = computeBottomBarMetrics(insets.bottom);

  const [showSwipeHint, setShowSwipeHint] = useState(true);
  const [hintOpacity] = useState(() => new Animated.Value(0));
  const [hintTranslateY] = useState(() => new Animated.Value(8));

  useEffect(() => {
    let cancelled = false;
    let animation: Animated.CompositeAnimation;
    if (reducedMotion) {
      hintTranslateY.setValue(0);
      animation = Animated.sequence([
        Animated.timing(hintOpacity, { toValue: 1, duration: 120, useNativeDriver: true }),
        Animated.delay(900),
        Animated.timing(hintOpacity, { toValue: 0, duration: 120, useNativeDriver: true }),
      ]);
    } else {
      const upwardPulse = (): Animated.CompositeAnimation[] => [
        Animated.parallel([
          Animated.timing(hintOpacity, { toValue: 1, duration: 160, useNativeDriver: true }),
          Animated.timing(hintTranslateY, { toValue: -2, duration: 220, useNativeDriver: true }),
        ]),
        Animated.parallel([
          Animated.timing(hintOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
          Animated.timing(hintTranslateY, { toValue: -14, duration: 300, useNativeDriver: true }),
        ]),
        Animated.timing(hintTranslateY, { toValue: 8, duration: 0, useNativeDriver: true }),
      ];
      animation = Animated.sequence([...upwardPulse(), ...upwardPulse()]);
    }
    animation.start(({ finished }) => {
      if (finished && !cancelled) {
        setShowSwipeHint(false);
      }
    });
    return () => {
      cancelled = true;
      animation.stop();
    };
  }, [hintOpacity, hintTranslateY, reducedMotion]);

  // 1:1 跟随页面横向 scrollProgress（0=明细，1=资产）驱动底栏双端指示条与图标/文字平滑交接
  const indexActiveOpacity = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const indexInactiveOpacity = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const assetsActiveOpacity = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const assetsInactiveOpacity = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  // 顶边短指示条双端收拢/舒展交接：完美避开居中「+」圆钮，零穿帮
  const indexIndicatorOpacity = scrollProgress.interpolate({
    inputRange: [0, 0.52, 1],
    outputRange: [1, 0, 0],
    extrapolate: 'clamp',
  });
  const indexIndicatorScaleX = scrollProgress.interpolate({
    inputRange: [0, 0.52, 1],
    outputRange: [1, 0.25, 0],
    extrapolate: 'clamp',
  });
  const assetsIndicatorOpacity = scrollProgress.interpolate({
    inputRange: [0, 0.48, 1],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });
  const assetsIndicatorScaleX = scrollProgress.interpolate({
    inputRange: [0, 0.48, 1],
    outputRange: [0, 0.25, 1],
    extrapolate: 'clamp',
  });

  const indexIconScale = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.92],
    extrapolate: 'clamp',
  });
  const assetsIconScale = scrollProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
    extrapolate: 'clamp',
  });

  const renderTabButton = (routeName: 'index' | 'assets'): React.JSX.Element => {
    const isFocused = activeRouteName === routeName;
    const isIndex = routeName === 'index';
    const meta = TAB_ITEMS[routeName] ?? {
      label: routeName,
      icon: 'ellipse-outline',
      activeIcon: 'ellipse',
    };
    const activeOpacity = isIndex ? indexActiveOpacity : assetsActiveOpacity;
    const inactiveOpacity = isIndex ? indexInactiveOpacity : assetsInactiveOpacity;
    const indicatorOpacity = isIndex ? indexIndicatorOpacity : assetsIndicatorOpacity;
    const indicatorScaleX = isIndex ? indexIndicatorScaleX : assetsIndicatorScaleX;
    const iconScale = isIndex ? indexIconScale : assetsIconScale;

    return (
      <Pressable
        key={routeName}
        accessibilityRole="tab"
        accessibilityLabel={meta.label}
        accessibilityHint={isFocused ? `再次点按返回${meta.label}页顶部` : `切换到${meta.label}页`}
        accessibilityState={{ selected: isFocused }}
        onPress={() => {
          onPressTab(routeName);
        }}
        style={({ pressed }) => [
          styles.tabItem,
          { height: TAB_BAR_BODY_HEIGHT },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.topIndicator,
            {
              backgroundColor: theme.colors.action,
              opacity: indicatorOpacity,
              transform: reducedMotion ? undefined : [{ scaleX: indicatorScaleX }],
            },
          ]}
        />

        <View style={styles.tabIconBox}>
          <Animated.View
            pointerEvents="none"
            style={[styles.tabIconLayer, { opacity: inactiveOpacity }]}
          >
            <AppIcon name={meta.icon} size={20} color={theme.colors.textMuted} />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.tabIconLayer,
              {
                opacity: activeOpacity,
                transform: reducedMotion ? undefined : [{ scale: iconScale }],
              },
            ]}
          >
            <AppIcon name={meta.activeIcon} size={20} color={theme.colors.action} />
          </Animated.View>
        </View>

        <View style={[styles.tabLabelBox, { marginTop: theme.spacing.xs }]}>
          <Text
            aria-hidden
            maxFontSizeMultiplier={1.25}
            style={[
              styles.tabLabelGhost,
              {
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {meta.label}
          </Text>
          <Animated.Text
            maxFontSizeMultiplier={1.25}
            style={[
              styles.tabLabelLayer,
              {
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.regular,
                opacity: inactiveOpacity,
              },
            ]}
          >
            {meta.label}
          </Animated.Text>
          <Animated.Text
            maxFontSizeMultiplier={1.25}
            style={[
              styles.tabLabelLayer,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
                opacity: activeOpacity,
              },
            ]}
          >
            {meta.label}
          </Animated.Text>
        </View>
      </Pressable>
    );
  };

  return (
    <GestureDetector gesture={bottomBarGesture}>
      <View
        pointerEvents="box-none"
        style={[styles.outerContainer, { height: metrics.containerHeight }]}
      >
        <View
          style={[
            styles.barBackdrop,
            {
              height: metrics.barTotalHeight,
              backgroundColor: theme.colors.surfaceRaised,
              borderTopColor: theme.colors.border,
              borderTopWidth: theme.borderWidth.hairline,
            },
          ]}
        />

        {showSwipeHint ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.swipeUpHint,
              {
                bottom: metrics.swipeHintBottom,
                opacity: hintOpacity,
                transform: [{ translateY: hintTranslateY }],
              },
            ]}
          >
            <AppIcon name="arrow-up" size={18} color={theme.colors.action} />
          </Animated.View>
        ) : null}

        <View
          pointerEvents="box-none"
          style={[
            styles.itemsRow,
            contentContainerLayoutStyle(contentLayout),
            {
              paddingLeft: insets.left + theme.spacing.md,
              paddingRight: insets.right + theme.spacing.md,
              paddingBottom: metrics.effectiveBottomInset,
              height: metrics.containerHeight,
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
                hitSlop={4}
                onPress={onPressFab}
                style={({ pressed }) => [
                  styles.fabButton,
                  theme.elevation.floating,
                  {
                    width: TAB_FAB_SIZE,
                    height: TAB_FAB_SIZE,
                    marginBottom: metrics.fabBottomOffset,
                    borderRadius: theme.radius.full,
                    backgroundColor: theme.colors.action,
                  },
                  pressed &&
                    (reducedMotion
                      ? { opacity: theme.opacity.pressed }
                      : { transform: [{ scale: 0.94 }] }),
                ]}
              >
                <AppIcon name="add" size={26} color={theme.colors.onAction} />
              </Pressable>
            </GestureDetector>
          </View>

          {renderTabButton('assets')}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  outerContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  barBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  itemsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  topIndicator: {
    position: 'absolute',
    top: 0,
    width: TAB_INDICATOR_WIDTH,
    height: TAB_INDICATOR_HEIGHT,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  tabIconBox: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabIconLayer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabelBox: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabelGhost: {
    opacity: 0,
    lineHeight: 16,
  },
  tabLabelLayer: {
    position: 'absolute',
    lineHeight: 16,
  },
  centerSlot: {
    width: TAB_CENTER_SLOT_WIDTH,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  fabButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeUpHint: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
