import React from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import type { LedgerPeriodMode } from '../../transactions';

export { SwipeTabsBottomBar } from './SwipeTabsBottomBar';

const PERIOD_MODE_OPTIONS: readonly { value: LedgerPeriodMode; label: string }[] = [
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' },
  { value: 'all', label: '全部' },
];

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
            maxFontSizeMultiplier={1.25}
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
});
