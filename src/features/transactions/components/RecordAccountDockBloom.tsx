/**
 * 记一笔 / 转账 / 还款 / 快捷卡片账户展开层（方案 A：紧凑抬头 + 按大类分组 3 列白卡）：
 * - 收起态横向账户条向上或向下滑动 >=8dp 均可跟手撑满底部输入区；
 * - 展开后上下滑动仅自由滚动账户列表，绝不触发收起；
 * - 仅通过点选任意账户、点击右上角关闭按钮、点击面板空白/卡缝/上方分类区或返回键收起（取消时保留原账户）。
 */
import React, { useCallback, useEffect, useMemo, useRef, type ComponentRef } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useTheme } from '../../../theme/theme-context';
import { groupForTemplate } from '../../accounts/rules';
import { ACCOUNT_GROUP_METAS, type Account } from '../../accounts/types';
import type { LeadingAccountOption } from './RecordKeypadAccountCard';
import { RecordAccountDockCard, type DockAccountItem } from './RecordAccountDockCard';
import { RecordAccountPanelHeader } from './RecordAccountPanelHeader';
import {
  DOCK_BLOOM_BG_FADE_END,
  DOCK_BLOOM_CARD_HEIGHT,
  DOCK_BLOOM_COLUMN_GAP,
  DOCK_BLOOM_FEATHER_WIDTH,
  DOCK_BLOOM_PADDING_BOTTOM,
  DOCK_BLOOM_PADDING_X,
  DOCK_BLOOM_RADIUS,
  DOCK_BLOOM_ROW_GAP,
  DOCK_BLOOM_STRIP_LEFT,
  DOCK_BLOOM_WIDTH_PROGRESS_END,
  computeDockSelectedScrollX,
  type DockAccountLayout,
  type DockBloomGeometry,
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

interface DockAccountGroup {
  key: string;
  label: string;
  items: DockAccountItem[];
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
  const accountLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const blankTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectingRef = useRef(false);
  const pickTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settledOpenRef = useRef(settledOpen);

  useEffect(() => {
    settledOpenRef.current = settledOpen;
    if (!settledOpen) {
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

  const groupedItems = useMemo<DockAccountGroup[]>(() => {
    const out: DockAccountGroup[] = [];
    if (leadingAccountOption) {
      out.push({
        key: 'leading',
        label: '其他方式',
        items: [
          {
            kind: 'leading',
            id: leadingAccountOption.id,
            option: leadingAccountOption,
          },
        ],
      });
    }
    const bucket = new Map<string, DockAccountItem[]>();
    for (const meta of ACCOUNT_GROUP_METAS) {
      bucket.set(meta.value, []);
    }
    for (const account of accounts) {
      const key = groupForTemplate(account.templateType);
      const list = bucket.get(key);
      if (list) {
        list.push({ kind: 'account', id: account.id, account });
      }
    }
    for (const meta of ACCOUNT_GROUP_METAS) {
      const groupList = bucket.get(meta.value) ?? [];
      if (groupList.length > 0) {
        out.push({ key: meta.value, label: meta.label, items: groupList });
      }
    }
    return out;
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
        onRequestClose();
      }, 70);
    },
    [settledOpen, onSelectExpandedAccount, collectLayouts, geometry.collapsedWidth, onRequestClose]
  );

  // 收起态上下拖动 >=8dp 均可锁定展开；横向滑动交给 ScrollView 不误触发
  const expandVerticalPan = usePanGesture({
    enabled: !settledOpen && !noteFocused,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: [-8, 8],
    failOffsetX: [-8, 8],
    onActivate: () => {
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

  const leftAnimated = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_WIDTH_PROGRESS_END],
    outputRange: [DOCK_BLOOM_STRIP_LEFT, 0],
    extrapolate: 'clamp',
  });
  const topAnimated = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [stripTop, 0],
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
  const stripOpacity = progress.interpolate({
    inputRange: [0, 0.16],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const contentOpacity = progress.interpolate({
    inputRange: [0.18, 0.85],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const contentTranslateY = progress.interpolate({
    inputRange: [0.18, 1],
    outputRange: [12, 0],
    extrapolate: 'clamp',
  });

  const fadeGradient = useMemo(
    () => buildCollapsedFadeGradient(theme.colors.surface),
    [theme.colors.surface]
  );

  // 向下取整避免 Android 浮点误差导致 3 列末卡意外折行
  const gridCardWidth = Math.floor(geometry.cardWidth);

  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.root]}>
      {/* 收起态横向直选条：上滑或下滑 >=8dp 均可展开，展开中快速淡出避免叠字 */}
      <GestureDetector gesture={expandVerticalPan}>
        <Animated.View
          pointerEvents={active ? 'none' : 'auto'}
          style={[
            styles.collapsedViewport,
            {
              left: DOCK_BLOOM_STRIP_LEFT,
              top: stripTop,
              width: geometry.collapsedWidth,
              height: DOCK_BLOOM_CARD_HEIGHT,
              opacity: stripOpacity,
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
        </Animated.View>
      </GestureDetector>

      {/* 双向 ExpandDockShell：方案 A（紧凑抬头 + 按大类分组 3 列白卡），展开后自由上下滚动不收起 */}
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
            styles.expandedInner,
            {
              opacity: contentOpacity,
              transform: [{ translateY: contentTranslateY }],
            },
          ]}
        >
          <RecordAccountPanelHeader
            count={items.length}
            disabled={!settledOpen}
            onClose={() => onRequestClose()}
          />

          <ScrollView
            ref={gridScrollRef}
            style={styles.flex}
            showsVerticalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            scrollEnabled={settledOpen}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {/* 空白区轻点层：仅位移 <8dp 的原地轻点才收起，在空白或卡缝上下滑动绝不误关 */}
            <Pressable
              accessible={false}
              importantForAccessibility="no"
              disabled={!settledOpen}
              onPressIn={(event) => {
                blankTouchStartRef.current = {
                  x: event.nativeEvent.pageX,
                  y: event.nativeEvent.pageY,
                };
              }}
              onPress={(event) => {
                const start = blankTouchStartRef.current;
                blankTouchStartRef.current = null;
                if (!start) return;
                const moved = Math.hypot(
                  event.nativeEvent.pageX - start.x,
                  event.nativeEvent.pageY - start.y
                );
                if (moved < 8) {
                  onRequestClose();
                }
              }}
              style={StyleSheet.absoluteFill}
            />

            {groupedItems.map((group) => (
              <View key={group.key} style={styles.groupBlock} pointerEvents="box-none">
                <Text
                  pointerEvents="none"
                  style={[
                    styles.groupLabel,
                    {
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {`${group.label} · ${group.items.length}`}
                </Text>
                <View style={styles.gridWrap} pointerEvents="box-none">
                  {group.items.map((item) => (
                    <RecordAccountDockCard
                      key={item.id}
                      item={item}
                      variant="grid"
                      showSelectedCheck
                      selected={item.id === selectedAccountId}
                      counterpartAccountId={counterpartAccountId}
                      counterpartBadge={counterpartBadge}
                      cardWidth={gridCardWidth}
                      onPress={() => handleSelectExpanded(item.id)}
                    />
                  ))}
                </View>
              </View>
            ))}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 2 },
  flex: { flex: 1 },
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
  expandedInner: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: DOCK_BLOOM_PADDING_X,
    paddingTop: 10,
    paddingBottom: DOCK_BLOOM_PADDING_BOTTOM,
    gap: 12,
  },
  groupBlock: {
    gap: 6,
  },
  groupLabel: {
    paddingHorizontal: 2,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: DOCK_BLOOM_COLUMN_GAP,
    rowGap: DOCK_BLOOM_ROW_GAP,
  },
});
