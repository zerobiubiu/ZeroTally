/**
 * 约束简报（Workflow B / C）：
 * - 全局双壳层框架：顶部固定共享应用栏 + 底部固定半高双栏与居中凸起「+」记一笔主按钮
 * - 连贯多向手势：[设置抽屉] ⇄ [明细页] ⇄ [资产页]（横向跟手）；底栏上滑拉出「快捷记账半屏窗」；长按「+」扇形滑选极速入账
 */
import {
  createBaseTabProps,
  createStandardRouterNavigator,
  TabRouter,
  useRouter,
  type IntegrateWithRouterOptions,
  type NavigatorContentProps,
  type TabNavigationState,
} from 'expo-router';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../src/db/database-context';
import {
  SwipeTabsBottomBar,
  SwipeTabsTopBar,
  TAB_BAR_BODY_HEIGHT,
  TAB_FAB_LABEL_BLOCK_HEIGHT,
  TAB_FAB_OUTER_SIZE,
  TAB_FAB_PROTRUSION,
} from '../../src/features/navigation/components/SwipeTabsChrome';
import {
  useSwipeTabsGestures,
  type DrawerGestureBridgeValue,
} from '../../src/features/navigation/components/useSwipeTabsGestures';
import { MainDrawerContext, useMainDrawer } from '../../src/features/navigation/drawer-context';
import {
  appendMissingPlaceholderDescriptors,
  isPlaceholderTabDescriptor,
  normalizeOrderedTabState,
} from '../../src/features/navigation/tab-routes';
import {
  getShouldShowFirstLaunchGuide,
  markFirstLaunchGuideSeen,
} from '../../src/features/onboarding';
import { FirstLaunchGuideSheet } from '../../src/features/onboarding/components/FirstLaunchGuideSheet';
import { QuickRadialOverlay } from '../../src/features/quick-record/components/QuickRadialOverlay';
import {
  computeQuickSheetHeight,
  QuickRecordSheet,
} from '../../src/features/quick-record/components/QuickRecordSheet';
import { hitTestRadialOption } from '../../src/features/quick-record/radial-menu-rules';
import { fillRadialQuickItems } from '../../src/features/quick-record/recommendation-rules';
import {
  executeQuickRecord,
  listQuickRecordButtons,
} from '../../src/features/quick-record/service';
import type { QuickRecordButtonItem } from '../../src/features/quick-record/types';
import { maskSensitiveAmount } from '../../src/features/security/rules';
import { useSecurity } from '../../src/features/security/security-context';
import {
  computeSettingsDrawerWidth,
  SettingsDrawer,
} from '../../src/features/settings/components/SettingsDrawer';
import type { LedgerPeriodMode, TransactionPressMenuState } from '../../src/features/transactions';
import { TransactionPressMenuOverlay } from '../../src/features/transactions/components/TransactionPressMenuOverlay';
import { hapticLight, hapticSelection, hapticWarning } from '../../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../../src/shared/money/money';
import { AppIcon } from '../../src/shared/ui/AppIcon';
import { SafeScreen } from '../../src/shared/ui/SafeScreen';
import { useTheme } from '../../src/theme/theme-context';

const DrawerGestureBridgeContext = createContext<DrawerGestureBridgeValue | null>(null);

type SwipeTabOptions = { title?: string };
type SwipeTabEventMap = { tabPress: { data: undefined; canPreventDefault: true } };
type SwipeTabsCreateProps = ReturnType<typeof createBaseTabProps>;
type SwipeTabsContentProps = NavigatorContentProps<
  SwipeTabOptions,
  SwipeTabEventMap,
  object,
  SwipeTabsCreateProps
>;
type BaseTabState = TabNavigationState<Record<string, object | undefined>>;
type SwipeTabRouterOptions = IntegrateWithRouterOptions<
  BaseTabState,
  SwipeTabsCreateProps,
  SwipeTabOptions,
  SwipeTabEventMap
>;
type ProcessTabDescriptors = NonNullable<SwipeTabRouterOptions['processDescriptors']>;
type ProcessTabState = NonNullable<SwipeTabRouterOptions['processState']>;

const appendMissingTabDescriptors: ProcessTabDescriptors = (descriptors, state, describe) =>
  appendMissingPlaceholderDescriptors(descriptors, state, describe);
const normalizeTabRoutesState: ProcessTabState = (state, descriptors) =>
  normalizeOrderedTabState(state, descriptors);

function SwipeTabsContent({
  state,
  descriptors,
  actions,
  emitter,
  preload,
}: SwipeTabsContentProps): React.JSX.Element {
  const { theme } = useTheme();
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { isDrawerOpen, openDrawer, ledgerPeriodMode, setLedgerPeriodMode } = useMainDrawer();
  const drawerBridge = useContext(DrawerGestureBridgeContext);

  const activeIndex = state.index;
  const pageCount = state.routes.length;
  const maxIndex = Math.max(0, pageCount - 1);
  const drawerWidth = computeSettingsDrawerWidth(windowWidth);
  const quickSheetHeight = computeQuickSheetHeight(windowHeight);

  useEffect(() => {
    const pendingNames = state.routes
      .filter((route) => {
        const descriptor = descriptors[route.key];
        return descriptor && isPlaceholderTabDescriptor(descriptor);
      })
      .map((route) => route.name);

    if (pendingNames.length === 0) return;

    const triggerPreload = () => {
      for (const name of pendingNames) {
        preload(name);
      }
    };

    triggerPreload();
    const retryFast = setTimeout(triggerPreload, 80);
    const retrySlow = setTimeout(triggerPreload, 260);
    return () => {
      clearTimeout(retryFast);
      clearTimeout(retrySlow);
    };
  }, [descriptors, preload, state.routes]);

  const {
    translateX,
    navigateToIndex,
    pagerPanGesture,
    bottomBarGesture,
    fabRadialPanGesture,
    shouldSuppressFabTap,
  } = useSwipeTabsGestures({
    activeIndex,
    maxIndex,
    windowWidth,
    drawerWidth,
    quickSheetHeight,
    routes: state.routes,
    isDrawerOpen,
    openDrawer,
    drawerBridge,
    onNavigateRouteName: actions.navigate,
  });

  const safeWidth = Math.max(1, windowWidth);
  const scrollProgress = translateX.interpolate({
    inputRange: [-safeWidth, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const handlePressTab = (routeName: 'index' | 'assets') => {
    const routeIndex = state.routes.findIndex((r) => r.name === routeName);
    const route = routeIndex >= 0 ? state.routes[routeIndex] : undefined;
    const isFocused = routeIndex >= 0 && state.index === routeIndex;
    if (!route || routeIndex < 0) {
      actions.navigate(routeName);
      return;
    }
    const event = emitter.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });
    if (!isFocused && !event.defaultPrevented) {
      navigateToIndex(routeIndex);
    }
  };

  const activeRouteName = state.routes[activeIndex]?.name ?? 'index';

  return (
    <GestureDetector gesture={pagerPanGesture}>
      <SafeScreen edges={['top', 'left', 'right']}>
        <View style={[styles.viewport, { backgroundColor: theme.colors.surface }]}>
          <SwipeTabsTopBar
            activeIndex={activeIndex}
            scrollProgress={scrollProgress}
            ledgerPeriodMode={ledgerPeriodMode}
            onChangePeriodMode={setLedgerPeriodMode}
            onPressHeaderTitle={() => {
              hapticLight();
              openDrawer();
            }}
            onPressAddAccount={() => router.push('/account-form')}
          />

          <Animated.View
            style={[
              styles.track,
              { width: windowWidth * Math.max(1, pageCount), transform: [{ translateX }] },
            ]}
          >
            {state.routes.map((route) => {
              const descriptor = descriptors[route.key];
              const isMountedRoute = Boolean(descriptor && !isPlaceholderTabDescriptor(descriptor));
              return (
                <View key={route.name} style={[styles.page, { width: windowWidth }]}>
                  {isMountedRoute ? descriptor?.render() : null}
                </View>
              );
            })}
          </Animated.View>

          <SwipeTabsBottomBar
            activeRouteName={activeRouteName}
            bottomBarGesture={bottomBarGesture}
            fabRadialPanGesture={fabRadialPanGesture}
            onPressTab={handlePressTab}
            onPressFab={() => {
              if (shouldSuppressFabTap()) return;
              hapticLight();
              router.push('/record');
            }}
          />
        </View>
      </SafeScreen>
    </GestureDetector>
  );
}

const SwipeTabs = createStandardRouterNavigator(SwipeTabsContent, TabRouter, {
  activityDefaultThreshold: 2,
  processDescriptors: appendMissingTabDescriptors,
  processState: normalizeTabRoutesState,
  createProps: createBaseTabProps,
});

export default function TabsLayout(): React.JSX.Element {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isPullingDrawer, setIsPullingDrawer] = useState(false);
  const [isQuickSheetOpen, setIsQuickSheetOpen] = useState(false);
  const [isPullingQuickSheet, setIsPullingQuickSheet] = useState(false);
  const [ledgerPeriodMode, setLedgerPeriodMode] = useState<LedgerPeriodMode>('month');
  const [tabPressMenu, setTabPressMenu] = useState<TransactionPressMenuState | null>(null);
  const [isAccountDragging, setAccountDragging] = useState(false);
  const [drawerProgress] = useState(() => new Animated.Value(0));
  const [quickProgress] = useState(() => new Animated.Value(0));

  const [isRadialOpen, setIsRadialOpen] = useState(false);
  const [radialItems, setRadialItems] = useState<QuickRecordButtonItem[]>([]);
  const [radialActiveIndex, setRadialActiveIndex] = useState<number | null>(null);
  const [radialDoneNotice, setRadialDoneNotice] = useState<string | null>(null);
  const [showFirstLaunchGuide, setShowFirstLaunchGuide] = useState(false);

  const onboardingCheckedRef = useRef(false);
  const radialItemsRef = useRef<QuickRecordButtonItem[]>([]);
  const radialActiveIndexRef = useRef<number | null>(null);
  const radialSubmittingRef = useRef(false);
  const radialToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    let active = true;
    void getShouldShowFirstLaunchGuide(db)
      .then((shouldShow) => {
        if (active && shouldShow) setShowFirstLaunchGuide(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db]);

  const dismissFirstLaunchGuide = useCallback(() => {
    setShowFirstLaunchGuide(false);
    void markFirstLaunchGuideSeen(db)
      .then(() => notifyChange())
      .catch(() => {});
  }, [db, notifyChange]);

  const openFullGesturesGuide = useCallback(() => {
    setShowFirstLaunchGuide(false);
    void markFirstLaunchGuideSeen(db)
      .then(() => notifyChange())
      .catch(() => {});
    router.push('/gestures-guide');
  }, [db, notifyChange, router]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await listQuickRecordButtons(db);
      if (!active) return;
      const sliced = fillRadialQuickItems(res.custom, res.recommendations);
      radialItemsRef.current = sliced;
      setRadialItems(sliced);
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  useEffect(() => {
    return () => {
      if (radialToastTimerRef.current) clearTimeout(radialToastTimerRef.current);
    };
  }, []);

  const showRadialDoneToast = useCallback((text: string) => {
    if (radialToastTimerRef.current) clearTimeout(radialToastTimerRef.current);
    setRadialDoneNotice(text);
    radialToastTimerRef.current = setTimeout(() => {
      setRadialDoneNotice(null);
      radialToastTimerRef.current = null;
    }, 1500);
  }, []);

  const startRadialMenu = useCallback(() => {
    radialActiveIndexRef.current = null;
    setRadialActiveIndex(null);
    setIsRadialOpen(true);
  }, []);

  const updateRadialSelection = useCallback((dx: number, dy: number) => {
    const nextIdx = hitTestRadialOption(dx, dy, radialItemsRef.current.length);
    if (nextIdx !== radialActiveIndexRef.current) {
      radialActiveIndexRef.current = nextIdx;
      setRadialActiveIndex(nextIdx);
      if (nextIdx !== null) hapticSelection();
    }
  }, []);

  const finishRadialMenu = useCallback(
    (commit: boolean) => {
      const pickedIdx = radialActiveIndexRef.current;
      radialActiveIndexRef.current = null;
      setRadialActiveIndex(null);
      setIsRadialOpen(false);

      if (!commit || pickedIdx === null || radialSubmittingRef.current) return;
      const picked = radialItemsRef.current[pickedIdx];
      if (!picked) return;
      radialSubmittingRef.current = true;
      void (async () => {
        try {
          await executeQuickRecord(db, picked);
          hapticLight();
          notifyChange();
          const sign = picked.type === 'expense' ? '-' : '+';
          showRadialDoneToast(
            `已记 · ${picked.name} ${maskSensitiveAmount(`${sign}${formatCentsToYuan(picked.amountCents)}`, amountsHidden)}`,
          );
        } catch {
          hapticWarning();
        } finally {
          radialSubmittingRef.current = false;
        }
      })();
    },
    [amountsHidden, db, notifyChange, showRadialDoneToast],
  );

  const openDrawer = useCallback(() => {
    setIsQuickSheetOpen(false);
    setIsDrawerOpen(true);
  }, []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const startDrawerPull = useCallback(() => setIsPullingDrawer(true), []);
  const endDrawerPull = useCallback(() => setIsPullingDrawer(false), []);
  const openQuickSheet = useCallback(() => {
    setIsDrawerOpen(false);
    setIsQuickSheetOpen(true);
  }, []);
  const closeQuickSheet = useCallback(() => setIsQuickSheetOpen(false), []);
  const startQuickPull = useCallback(() => setIsPullingQuickSheet(true), []);
  const endQuickPull = useCallback(() => setIsPullingQuickSheet(false), []);

  const handleExpandFullRecord = useCallback(() => {
    setIsQuickSheetOpen(false);
    setIsPullingQuickSheet(false);
    quickProgress.setValue(0);
    router.push('/record');
  }, [quickProgress, router]);

  const drawerContextValue = useMemo(
    () => ({
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      ledgerPeriodMode,
      setLedgerPeriodMode,
      setTabPressMenu,
      setAccountDragging,
    }),
    [closeDrawer, isDrawerOpen, ledgerPeriodMode, openDrawer],
  );

  const drawerBridgeValue = useMemo(
    () => ({
      drawerProgress,
      startDrawerPull,
      endDrawerPull,
      isQuickSheetOpen,
      quickProgress,
      startQuickPull,
      endQuickPull,
      openQuickSheet,
      isRadialOpen,
      isAccountDragging,
      radialItemsCount: radialItems.length,
      startRadialMenu,
      updateRadialSelection,
      finishRadialMenu,
    }),
    [
      drawerProgress,
      endDrawerPull,
      endQuickPull,
      finishRadialMenu,
      isAccountDragging,
      isQuickSheetOpen,
      isRadialOpen,
      openQuickSheet,
      quickProgress,
      radialItems.length,
      startDrawerPull,
      startQuickPull,
      startRadialMenu,
      updateRadialSelection,
    ],
  );

  const bottomInset = Math.max(insets.bottom, theme.spacing.xs);
  const radialOriginBottom = bottomInset + TAB_FAB_LABEL_BLOCK_HEIGHT + TAB_FAB_OUTER_SIZE / 2;

  return (
    <MainDrawerContext.Provider value={drawerContextValue}>
      <DrawerGestureBridgeContext.Provider value={drawerBridgeValue}>
        <View style={styles.root}>
          <SwipeTabs activityEnabled={false}>
            <SwipeTabs.Screen name="index" options={{ title: '明细' }} />
            <SwipeTabs.Screen name="assets" options={{ title: '资产' }} />
          </SwipeTabs>

          <TransactionPressMenuOverlay menu={tabPressMenu} />

          <QuickRecordSheet
            open={isQuickSheetOpen}
            onClose={closeQuickSheet}
            onExpandFullRecord={handleExpandFullRecord}
            pullProgress={quickProgress}
            pullingOpen={isPullingQuickSheet}
          />

          <QuickRadialOverlay
            visible={isRadialOpen}
            items={radialItems}
            activeIndex={radialActiveIndex}
            originBottom={radialOriginBottom}
          />

          {radialDoneNotice ? (
            <View
              pointerEvents="none"
              style={[
                styles.radialDoneWrap,
                { bottom: bottomInset + TAB_BAR_BODY_HEIGHT + TAB_FAB_PROTRUSION + 16 },
              ]}
            >
              <View
                style={[
                  styles.radialDonePill,
                  theme.elevation.floating,
                  {
                    backgroundColor: theme.colors.heroBg,
                    borderColor: theme.colors.heroDivider,
                    borderWidth: theme.mode === 'dark' ? theme.borderWidth.hairline : 0,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <AppIcon name="checkmark-circle" size={16} color={theme.colors.heroText} />
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.heroText,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                      marginLeft: 6,
                    },
                  ]}
                >
                  {radialDoneNotice}
                </Text>
              </View>
            </View>
          ) : null}

          <SettingsDrawer
            open={isDrawerOpen}
            onClose={closeDrawer}
            dragProgress={drawerProgress}
            draggingOpen={isPullingDrawer}
          />

          <FirstLaunchGuideSheet
            visible={showFirstLaunchGuide}
            onDismiss={dismissFirstLaunchGuide}
            onOpenFullGuide={openFullGesturesGuide}
          />
        </View>
      </DrawerGestureBridgeContext.Provider>
    </MainDrawerContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  viewport: { flex: 1, overflow: 'hidden' },
  track: { flex: 1, flexDirection: 'row' },
  page: { flex: 1 },
  radialDoneWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 109,
    elevation: 22,
  },
  radialDonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
