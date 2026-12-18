/**
 * 记一笔账户「上滑抬升 · 双向原地撑满全输入区（Plan A 共享卡片各归各位 FLIP）」叠加层：
 * - 外层 ExpandDockShell 仅动画 top/left/width/height/borderRadius，overflow hidden + collapsable=false
 * - 内层固定 dockWidth/dockHeight 并反向补偿 (shellLeft, shellTop)，所有卡片锁定在 DockRect 坐标系
 * - 激活瞬间抓取横滑 scrollX 与各卡实时矩形快照；共享卡 FLIP 飞入固定槽位，非共享卡错峰延迟浮现
 * - 未换卡收起保持快照原路飞回；点选新卡在收起前静默滚动底层横滑条并重算快照，落地零跳变
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import {
  GestureDetector,
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import type { LeadingAccountOption } from './RecordKeypadAccountCard';
import { RecordAccountDockCard, type DockAccountItem } from './RecordAccountDockCard';
import { RecordAccountDockFlipCards } from './RecordAccountDockFlipCards';
import {
  DOCK_BLOOM_BG_FADE_END,
  DOCK_BLOOM_CARD_HEIGHT,
  DOCK_BLOOM_FEATHER_WIDTH,
  DOCK_BLOOM_RADIUS,
  DOCK_BLOOM_SHELL_FADE_END,
  DOCK_BLOOM_SHELL_FADE_START,
  DOCK_BLOOM_STRIP_LEFT,
  DOCK_BLOOM_WIDTH_PROGRESS_END,
  captureDockBloomSnapshot,
  computeDockBloomContentHeight,
  computeDockSelectedScrollX,
  type DockAccountLayout,
  type DockBloomGeometry,
  type DockBloomSnapshot,
} from './record-account-expand-rules';

export interface RecordAccountDockBloomProps {
  progress: Animated.Value;
  active: boolean;
  settledOpen: boolean;
  noteFocused: boolean;
  geometry: DockBloomGeometry;
  stripTop: number;
  leadingAccountOption: LeadingAccountOption | null;
  accounts: readonly Account[];
  selectedAccountId: string;
  counterpartAccountId: string | null;
  counterpartBadge: string | null;
  onBeginDrag: (keepSettledOpen?: boolean) => void;
  onUpdateDrag: (translationY: number) => void;
  onEndDrag: (velocityY: number) => void;
  onSelectCollapsed: (id: string) => void;
  onSelectExpandedAccount: (id: string) => void;
  onRequestClose: () => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) {
    return `rgba(0, 0, 0, ${alpha})`;
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildCollapsedFadeGradient(baseHex: string): ViewStyle['backgroundImage'] {
  return [
    {
      type: 'linear-gradient',
      direction: 'to right',
      colorStops: [
        { color: hexToRgba(baseHex, 0), positions: ['0%'] },
        { color: baseHex, positions: ['100%'] },
      ],
    },
  ];
}

export function RecordAccountDockBloom({
  progress,
  active,
  settledOpen,
  noteFocused,
  geometry,
  stripTop,
  leadingAccountOption,
  accounts,
  selectedAccountId,
  counterpartAccountId,
  counterpartBadge,
  onBeginDrag,
  onUpdateDrag,
  onEndDrag,
  onSelectCollapsed,
  onSelectExpandedAccount,
  onRequestClose,
}: RecordAccountDockBloomProps): React.JSX.Element {
  const { theme } = useTheme();
  const collapsedScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const gridScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollOffsetXRef = useRef(0);
  const scrollContentWidthRef = useRef(0);
  const gridScrollYRef = useRef(0);
  const downAbortedRef = useRef(false);
  const accountLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const selectingRef = useRef(false);
  const pickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settledOpenRef = useRef(settledOpen);
  const [snapshot, setSnapshot] = useState<DockBloomSnapshot | null>(null);

  useEffect(() => {
    settledOpenRef.current = settledOpen;
    if (!settledOpen) {
      gridScrollYRef.current = 0;
      gridScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [settledOpen]);

  useEffect(
    () => () => {
      if (pickTimeoutRef.current) {
        clearTimeout(pickTimeoutRef.current);
        pickTimeoutRef.current = null;
      }
    },
    []
  );

  const items = useMemo<DockAccountItem[]>(() => {
    const list: DockAccountItem[] = [];
    if (leadingAccountOption) {
      list.push({
        kind: 'leading',
        id: leadingAccountOption.id,
        option: leadingAccountOption,
      });
    }
    for (const account of accounts) {
      list.push({ kind: 'account', id: account.id, account });
    }
    return list;
  }, [accounts, leadingAccountOption]);

  const collectLayouts = useCallback((): DockAccountLayout[] => {
    const fallbackStep = geometry.cardWidth + geometry.columnGap;
    return items.map((item, index) => {
      const layout = accountLayoutsRef.current[item.id];
      return {
        id: item.id,
        x: layout ? layout.x : index * fallbackStep,
        width: layout && layout.width > 0 ? layout.width : geometry.cardWidth,
      };
    });
  }, [items, geometry.cardWidth, geometry.columnGap]);

  const ensureAccountVisible = useCallback(
    (targetId: string, animated: boolean) => {
      const layout = accountLayoutsRef.current[targetId];
      const viewport = geometry.collapsedWidth;
      const contentWidth = scrollContentWidthRef.current;
      if (!targetId || !layout || viewport <= 0 || contentWidth <= viewport) {
        return;
      }
      const leftClearance = 8;
      const rightClearance = 28;
      const visibleLeft = scrollOffsetXRef.current + leftClearance;
      const visibleRight = scrollOffsetXRef.current + viewport - rightClearance;
      if (layout.x >= visibleLeft && layout.x + layout.width <= visibleRight) {
        return;
      }
      const maxOffset = Math.max(0, contentWidth - viewport);
      const targetOffset = Math.max(
        0,
        Math.min(maxOffset, layout.x - (viewport - layout.width) / 2)
      );
      collapsedScrollRef.current?.scrollTo({ x: targetOffset, animated });
      if (!animated) {
        scrollOffsetXRef.current = targetOffset;
      }
    },
    [geometry.collapsedWidth]
  );

  const handleCollapsedCardLayout = useCallback(
    (id: string, x: number, width: number) => {
      accountLayoutsRef.current[id] = { x, width };
      if (!active && id === selectedAccountId) {
        ensureAccountVisible(selectedAccountId, false);
      }
    },
    [active, selectedAccountId, ensureAccountVisible]
  );

  const handleSelectCollapsed = useCallback(
    (id: string) => {
      if (active) return;
      onSelectCollapsed(id);
    },
    [active, onSelectCollapsed]
  );

  const handleSelectExpanded = useCallback(
    (id: string) => {
      if (!settledOpen || selectingRef.current) {
        return;
      }
      selectingRef.current = true;
      onSelectExpandedAccount(id);
      pickTimeoutRef.current = setTimeout(() => {
        pickTimeoutRef.current = null;
        selectingRef.current = false;
        if (!settledOpenRef.current) {
          return;
        }
        const layouts = collectLayouts();
        const nextScrollX = computeDockSelectedScrollX({
          layouts,
          selectedId: id,
          viewportWidth: geometry.collapsedWidth,
          fallbackScrollX: scrollOffsetXRef.current,
        });
        scrollOffsetXRef.current = nextScrollX;
        collapsedScrollRef.current?.scrollTo({ x: nextScrollX, animated: false });
        const nextSnapshot = captureDockBloomSnapshot({
          layouts,
          scrollX: nextScrollX,
          geometry,
          stripTop,
        });
        setSnapshot(nextSnapshot);
        onRequestClose();
      }, 70);
    },
    [
      settledOpen,
      onSelectExpandedAccount,
      collectLayouts,
      geometry,
      stripTop,
      onRequestClose,
    ]
  );

  // 收起态向上拖动 >=8dp 锁定展开；激活瞬间抓取横滑快照（零 scrollX 特殊分支）
  const expandUpPan = usePanGesture({
    enabled: !settledOpen && !noteFocused,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: -8,
    failOffsetX: [-8, 8],
    onActivate: () => {
      const layouts = collectLayouts();
      setSnapshot(
        captureDockBloomSnapshot({
          layouts,
          scrollX: scrollOffsetXRef.current,
          geometry,
          stripTop,
        })
      );
      gridScrollYRef.current = 0;
      gridScrollRef.current?.scrollTo({ y: 0, animated: false });
      onBeginDrag();
    },
    onUpdate: (event) => {
      onUpdateDrag(event.translationY);
    },
    onDeactivate: (event) => {
      onEndDrag(event.velocityY);
    },
    onFinalize: () => {
      onEndDrag(0);
    },
  });

  // 展开态向下拖动 >=8dp 跟手回缩；网格已向下滚动时交还原生 ScrollView
  const nativeScrollGesture = useNativeGesture({ disableReanimated: true });
  const downPan = usePanGesture({
    enabled: active && !noteFocused,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 8,
    failOffsetX: [-16, 16],
    onActivate: () => {
      downAbortedRef.current = false;
      if (geometry.canScroll && gridScrollYRef.current > 0.5) {
        downAbortedRef.current = true;
        return;
      }
      onBeginDrag(true);
    },
    onUpdate: (event) => {
      if (downAbortedRef.current) {
        return;
      }
      if (geometry.canScroll && gridScrollYRef.current > 0.5) {
        downAbortedRef.current = true;
        return;
      }
      onUpdateDrag(event.translationY);
    },
    onDeactivate: (event) => {
      const aborted = downAbortedRef.current;
      downAbortedRef.current = false;
      onEndDrag(aborted ? 0 : event.velocityY);
    },
    onFinalize: () => {
      downAbortedRef.current = false;
      onEndDrag(0);
    },
  });
  const gridScrollGesture = useSimultaneousGestures(downPan, nativeScrollGesture);
  const activeGridGesture =
    settledOpen && geometry.canScroll ? gridScrollGesture : downPan;

  const leftAnimated = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_WIDTH_PROGRESS_END],
    outputRange: [DOCK_BLOOM_STRIP_LEFT, 0],
    extrapolate: 'clamp',
  });
  const innerTranslateX = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_WIDTH_PROGRESS_END],
    outputRange: [-DOCK_BLOOM_STRIP_LEFT, 0],
    extrapolate: 'clamp',
  });
  const topAnimated = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [stripTop, 0],
    extrapolate: 'clamp',
  });
  const innerTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-stripTop, 0],
    extrapolate: 'clamp',
  });
  const widthAnimated = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_WIDTH_PROGRESS_END],
    outputRange: [geometry.collapsedWidth, geometry.expandedWidth],
    extrapolate: 'clamp',
  });
  const heightAnimated = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [geometry.collapsedHeight, geometry.expandedHeight],
    extrapolate: 'clamp',
  });
  const radiusAnimated = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [DOCK_BLOOM_RADIUS, 0],
    extrapolate: 'clamp',
  });
  const bgOpacity = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_BG_FADE_END],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const shellEdgeFadeOpacity = progress.interpolate({
    inputRange: [DOCK_BLOOM_SHELL_FADE_START, DOCK_BLOOM_SHELL_FADE_END],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const fadeGradient = useMemo(
    () => buildCollapsedFadeGradient(theme.colors.surface),
    [theme.colors.surface]
  );
  const contentHeight = computeDockBloomContentHeight(geometry, stripTop);

  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.root]}>
      {/* 收起态横向直选条：p=0 时显示；上滑接管后立即隐身，由叠加层卡片完全接管渲染 */}
      <GestureDetector gesture={expandUpPan}>
        <View
          style={[
            styles.collapsedViewport,
            {
              left: DOCK_BLOOM_STRIP_LEFT,
              top: stripTop,
              width: geometry.collapsedWidth,
              height: DOCK_BLOOM_CARD_HEIGHT,
              opacity: active ? 0 : 1,
            },
          ]}
        >
          <ScrollView
            ref={collapsedScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            scrollEnabled={!active}
            scrollEventThrottle={16}
            style={StyleSheet.absoluteFill}
            onScroll={(event) => {
              scrollOffsetXRef.current = event.nativeEvent.contentOffset.x;
            }}
            onContentSizeChange={(contentWidth) => {
              scrollContentWidthRef.current = contentWidth;
              if (!active && selectedAccountId) {
                ensureAccountVisible(selectedAccountId, false);
              }
            }}
            contentContainerStyle={[
              styles.collapsedTrack,
              { gap: geometry.columnGap },
            ]}
          >
            {items.map((item) => (
              <RecordAccountDockCard
                key={item.id}
                item={item}
                variant="strip"
                selected={item.id === selectedAccountId}
                counterpartAccountId={counterpartAccountId}
                counterpartBadge={counterpartBadge}
                cardWidth={geometry.cardWidth}
                onLayout={(event: LayoutChangeEvent) => {
                  handleCollapsedCardLayout(
                    item.id,
                    event.nativeEvent.layout.x,
                    event.nativeEvent.layout.width
                  );
                }}
                onPress={() => handleSelectCollapsed(item.id)}
              />
            ))}
          </ScrollView>
          <View
            pointerEvents="none"
            style={[styles.collapsedFade, { backgroundImage: fadeGradient }]}
          />
        </View>
      </GestureDetector>

      {/* 双向 ExpandDockShell：top/left/width/height/borderRadius 统一由 p 驱动，内部锁定 DockRect 坐标 */}
      <Animated.View
        collapsable={false}
        pointerEvents={active ? 'auto' : 'none'}
        style={[
          styles.shell,
          {
            display: active ? 'flex' : 'none',
            top: topAnimated,
            left: leftAnimated,
            width: widthAnimated,
            height: heightAnimated,
            borderRadius: radiusAnimated,
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: theme.colors.accountPanelBg, opacity: bgOpacity },
          ]}
        />

        <Animated.View
          style={[
            styles.innerFixed,
            {
              width: geometry.expandedWidth,
              height: geometry.expandedHeight,
              transform: [
                { translateX: innerTranslateX },
                { translateY: innerTranslateY },
              ],
            },
          ]}
        >
          <GestureDetector gesture={activeGridGesture}>
            <ScrollView
              ref={gridScrollRef}
              style={StyleSheet.absoluteFill}
              showsVerticalScrollIndicator={false}
              bounces={false}
              overScrollMode="never"
              scrollEnabled={settledOpen && geometry.canScroll}
              scrollEventThrottle={16}
              onScroll={(event) => {
                gridScrollYRef.current = Math.max(
                  0,
                  event.nativeEvent.contentOffset.y
                );
              }}
              contentContainerStyle={{
                width: geometry.expandedWidth,
                height: contentHeight,
              }}
            >
              <View
                style={{
                  width: geometry.expandedWidth,
                  height: contentHeight,
                }}
              >
                {/* 空白区透明点击层：位于卡片下方，覆盖卡缝、四周内边距与底部灰底空白 */}
                <Pressable
                  accessible={false}
                  importantForAccessibility="no"
                  disabled={!settledOpen}
                  onPress={() => onRequestClose()}
                  style={StyleSheet.absoluteFill}
                />
                <RecordAccountDockFlipCards
                  progress={progress}
                  snapshot={snapshot}
                  items={items}
                  geometry={geometry}
                  selectedAccountId={selectedAccountId}
                  counterpartAccountId={counterpartAccountId}
                  counterpartBadge={counterpartBadge}
                  onSelectItem={handleSelectExpanded}
                />
              </View>
            </ScrollView>
          </GestureDetector>
        </Animated.View>

        {/* 壳右缘 28dp 羽化遮罩：与收起态右内壁衔接，柔化共享卡在壳右缘的裁切 */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shellRightFade,
            {
              opacity: shellEdgeFadeOpacity,
              backgroundImage: fadeGradient,
            },
          ]}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 2 },
  collapsedViewport: {
    position: 'absolute',
    overflow: 'hidden',
  },
  collapsedTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    height: DOCK_BLOOM_CARD_HEIGHT,
  },
  collapsedFade: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: DOCK_BLOOM_FEATHER_WIDTH,
  },
  shell: {
    position: 'absolute',
    zIndex: 30,
    overflow: 'hidden',
  },
  innerFixed: { position: 'absolute', top: 0, left: 0 },
  shellRightFade: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: DOCK_BLOOM_FEATHER_WIDTH,
  },
});
