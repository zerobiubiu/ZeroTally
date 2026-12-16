/**
 * 约束简报（Workflow B / C）：
 * - 容器归属：顶部安全区与全局共享顶栏由 app/(tabs)/_layout.tsx 统一固定承接，本页专注净资产总览卡与四分组账户列表
 * - 信息层级：主（净资产总览卡，点击数据区直达资产变化趋势分析）、次（信用 / 资金 / 投资理财 / 储值四分组列表，信用置顶便于看透支）、弱（「已归档」二级页入口行）
 * - 交互：组内长按 260ms 拖拽排序（跨组不允许），边缘追随自动滚动，松手单事务批量落库 sort_order
 * - 文案密度：简短名词与动作词，空状态不堆叠说明文案
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { RefreshControl, ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../src/db/database-context';
import { AccountRow } from '../../src/features/accounts/components/AccountRow';
import { NetWorthCard } from '../../src/features/accounts/components/NetWorthCard';
import {
  computeAutoScrollStep,
  computeDragTargetIndex,
  computeEffectiveDragOffset,
  computeRowShiftOffset,
  moveItemInArray,
  resolveGroupRowStride,
} from '../../src/features/accounts/rules/drag-sort-rules';
import { groupForTemplate } from '../../src/features/accounts/rules';
import {
  getAssetOverview,
  reorderAccounts,
  type AssetOverview,
} from '../../src/features/accounts/service';
import {
  ACCOUNT_GROUP_METAS,
  type Account,
  type AccountGroupKey,
} from '../../src/features/accounts/types';
import { shouldScrollTabToTop } from '../../src/features/navigation/bottom-dock-rules';
import { useMainDrawer } from '../../src/features/navigation/drawer-context';
import { useReducedMotion } from '../../src/shared/motion/use-reduced-motion';
import { ContextualTipBanner } from '../../src/features/onboarding/components/ContextualTipBanner';
import { contentContainerLayoutStyle } from '../../src/shared/layout/content-width-rules';
import { useContentWidth } from '../../src/shared/layout/use-content-width';
import { hapticSelection, hapticSuccess } from '../../src/shared/haptics/haptics';
import { AppIcon } from '../../src/shared/ui/AppIcon';
import { EmptyState } from '../../src/shared/ui/EmptyState';
import { AssetsSkeleton } from '../../src/shared/ui/Skeleton';
import { useTheme } from '../../src/theme/theme-context';

const EMPTY_OVERVIEW: AssetOverview = {
  summary: {
    totalAssetsCents: 0,
    totalLiabilitiesCents: 0,
    netWorthCents: 0,
    includedCount: 0,
    excludedCount: 0,
  },
  assetAccounts: [],
  liabilityAccounts: [],
  archivedAccounts: [],
};

interface DragSortState {
  groupKey: AccountGroupKey;
  itemId: string;
  fromIndex: number;
  toIndex: number;
  activeCount: number;
  rowStride: number;
}

export default function AssetsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { setAccountDragging, registerTabScrollTopHandler } = useMainDrawer();
  const reducedMotion = useReducedMotion();

  const [overview, setOverview] = useState<AssetOverview>(EMPTY_OVERVIEW);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // 组内拖拽排序状态与追随滚动容器
  const [dragState, setDragState] = useState<DragSortState | null>(null);
  const dragStateRef = useRef<DragSortState | null>(null);
  const rowHeightsRef = useRef<Record<string, number>>({});
  const reorderSeqRef = useRef(0);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewportBoxRef = useRef<ComponentRef<typeof View>>(null);
  const viewportTopRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const scrollOffsetYRef = useRef(0);
  const dragStartScrollYRef = useRef(0);
  const latestFingerTranslationYRef = useRef(0);
  const latestPointerAbsoluteYRef = useRef(0);
  const autoScrollRafRef = useRef<number | null>(null);
  const lastAutoScrollTsRef = useRef<number | null>(null);
  const [activeDragY] = useState(() => new Animated.Value(0));

  useEffect(() => {
    return registerTabScrollTopHandler('assets', () => {
      if (!shouldScrollTabToTop(scrollOffsetYRef.current)) {
        return false;
      }
      scrollViewRef.current?.scrollTo({ y: 0, animated: !reducedMotion });
      return true;
    });
  }, [reducedMotion, registerTabScrollTopHandler]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await getAssetOverview(db);
      if (active) {
        setOverview(data);
        setInitialLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  // 四分组按 templateType 归属（debt→信用、lent→投资理财），组序沿用 ACCOUNT_GROUP_METAS 权威顺序（信用置顶）
  const groupedAccounts = useMemo(() => {
    const groups = new Map<AccountGroupKey, Account[]>(
      ACCOUNT_GROUP_METAS.map((meta) => [meta.value, []])
    );
    const active = [...overview.liabilityAccounts, ...overview.assetAccounts];
    for (const acc of active) {
      groups.get(groupForTemplate(acc.templateType))!.push(acc);
    }
    // 组内按手动 sortOrder 升序（findAllAccounts 已排序，跨数组拼接后需重排）
    for (const list of groups.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return groups;
  }, [overview]);

  const groupedAccountsRef = useRef(groupedAccounts);
  useEffect(() => {
    groupedAccountsRef.current = groupedAccounts;
  }, [groupedAccounts]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await getAssetOverview(db);
      setOverview(data);
    } finally {
      setRefreshing(false);
    }
  }, [db]);

  const handlePressAccount = useCallback(
    (account: Account) => {
      router.push({ pathname: '/account-detail', params: { id: account.id } });
    },
    [router]
  );

  const measureViewport = useCallback(() => {
    viewportBoxRef.current?.measureInWindow((_x, y, _w, h) => {
      if (h > 0) {
        viewportTopRef.current = y;
        viewportHeightRef.current = h;
      }
    });
  }, []);

  const stopAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
    lastAutoScrollTsRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopAutoScrollLoop();
      setAccountDragging(false);
    };
  }, [setAccountDragging, stopAutoScrollLoop]);

  const syncDragOffsetAndTarget = useCallback(() => {
    const current = dragStateRef.current;
    if (!current) {
      return;
    }
    const effectiveOffsetY = computeEffectiveDragOffset({
      fingerTranslationY: latestFingerTranslationYRef.current,
      startScrollY: dragStartScrollYRef.current,
      currentScrollY: scrollOffsetYRef.current,
      fromIndex: current.fromIndex,
      activeCount: current.activeCount,
      rowStride: current.rowStride,
    });
    activeDragY.setValue(effectiveOffsetY);

    const nextTo = computeDragTargetIndex({
      effectiveOffsetY,
      fromIndex: current.fromIndex,
      activeCount: current.activeCount,
      rowStride: current.rowStride,
    });
    if (nextTo !== current.toIndex) {
      hapticSelection();
      const updated = { ...current, toIndex: nextTo };
      dragStateRef.current = updated;
      setDragState(updated);
    }
  }, [activeDragY]);

  const startAutoScrollLoop = useCallback(() => {
    stopAutoScrollLoop();

    const tick = (ts: number) => {
      const current = dragStateRef.current;
      if (!current) {
        stopAutoScrollLoop();
        return;
      }

      const dt = lastAutoScrollTsRef.current !== null ? ts - lastAutoScrollTsRef.current : 16.67;
      lastAutoScrollTsRef.current = ts;

      const maxScrollY = Math.max(0, contentHeightRef.current - viewportHeightRef.current);
      const deltaY = computeAutoScrollStep({
        pointerAbsoluteY: latestPointerAbsoluteYRef.current,
        viewportTop: viewportTopRef.current,
        viewportHeight: viewportHeightRef.current,
        currentScrollY: scrollOffsetYRef.current,
        maxScrollY,
        canScrollUp: current.toIndex > 0,
        canScrollDown: current.toIndex < current.activeCount - 1,
        frameScale: dt / 16.67,
      });

      if (Math.abs(deltaY) > 0.1) {
        const nextScrollY = Math.max(0, Math.min(maxScrollY, scrollOffsetYRef.current + deltaY));
        scrollOffsetYRef.current = nextScrollY;
        scrollViewRef.current?.scrollTo({ y: nextScrollY, animated: false });
        syncDragOffsetAndTarget();
      }

      autoScrollRafRef.current = requestAnimationFrame(tick);
    };

    autoScrollRafRef.current = requestAnimationFrame(tick);
  }, [stopAutoScrollLoop, syncDragOffsetAndTarget]);

  const handleDragStart = useCallback(
    (groupKey: AccountGroupKey, accountId: string, fromIndex: number, absoluteY: number) => {
      measureViewport();
      const groupAccounts = groupedAccountsRef.current.get(groupKey) ?? [];
      const activeCount = groupAccounts.length;
      const rowStride = resolveGroupRowStride(
        groupAccounts.map((account) => rowHeightsRef.current[account.id])
      );
      const next: DragSortState = {
        groupKey,
        itemId: accountId,
        fromIndex,
        toIndex: fromIndex,
        activeCount,
        rowStride,
      };
      dragStateRef.current = next;
      dragStartScrollYRef.current = scrollOffsetYRef.current;
      latestFingerTranslationYRef.current = 0;
      latestPointerAbsoluteYRef.current = absoluteY;
      activeDragY.setValue(0);
      setAccountDragging(true);
      setDragState(next);
      startAutoScrollLoop();
    },
    [activeDragY, measureViewport, setAccountDragging, startAutoScrollLoop]
  );

  const handleMeasureAccountHeight = useCallback((accountId: string, height: number) => {
    if (height > 0) {
      rowHeightsRef.current[accountId] = height;
    }
  }, []);

  const handleDragMove = useCallback(
    (translationY: number, absoluteY: number) => {
      if (!dragStateRef.current) {
        return;
      }
      latestFingerTranslationYRef.current = translationY;
      latestPointerAbsoluteYRef.current = absoluteY;
      syncDragOffsetAndTarget();
    },
    [syncDragOffsetAndTarget]
  );

  const handleDragEnd = useCallback(() => {
    stopAutoScrollLoop();
    setAccountDragging(false);
    const current = dragStateRef.current;
    dragStateRef.current = null;
    activeDragY.setValue(0);
    setDragState(null);

    if (!current || current.fromIndex === current.toIndex) {
      return;
    }

    const groupList = groupedAccountsRef.current.get(current.groupKey) ?? [];
    const reordered = moveItemInArray(groupList, current.fromIndex, current.toIndex);

    // 按四分组权威顺序拼接全局 ID 序列，仅替换被拖拽分组的切片，绝不跨组重写或交叉混排 sortOrder
    const globalOrder: string[] = [];
    for (const groupMeta of ACCOUNT_GROUP_METAS) {
      const slice =
        groupMeta.value === current.groupKey
          ? reordered
          : (groupedAccountsRef.current.get(groupMeta.value) ?? []);
      for (const acc of slice) {
        globalOrder.push(acc.id);
      }
    }

    // 乐观更新全局 sortOrder，与后端 reorderAccounts 步长 10 严格一致，防止松手闪跳或跨组污染
    const globalOrderMap = new Map(globalOrder.map((id, i) => [id, (i + 1) * 10]));
    setOverview((prev) => {
      const patch = (list: Account[]) =>
        list.map((acc) =>
          globalOrderMap.has(acc.id) ? { ...acc, sortOrder: globalOrderMap.get(acc.id)! } : acc
        );
      return {
        ...prev,
        assetAccounts: patch(prev.assetAccounts),
        liabilityAccounts: patch(prev.liabilityAccounts),
      };
    });

    const seq = ++reorderSeqRef.current;
    hapticSuccess();
    void reorderAccounts(db, globalOrder)
      .then(() => {
        if (reorderSeqRef.current === seq) {
          notifyChange();
        }
      })
      .catch(() => {
        // 仅在无更新拖拽提交时回读真实排序，避免旧失败覆盖新拖拽
        if (reorderSeqRef.current === seq) {
          void getAssetOverview(db).then(setOverview);
        }
      });
  }, [activeDragY, db, notifyChange, setAccountDragging, stopAutoScrollLoop]);

  const hasActiveAccounts =
    overview.assetAccounts.length > 0 || overview.liabilityAccounts.length > 0;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
      <View
        ref={viewportBoxRef}
        style={styles.scroll}
        onLayout={() => {
          measureViewport();
        }}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.scroll}
          scrollEnabled={dragState === null}
          scrollEventThrottle={16}
          onContentSizeChange={(_, h) => {
            contentHeightRef.current = h;
          }}
          onScroll={(e) => {
            scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
          }}
          contentContainerStyle={[
            contentContainerLayoutStyle(contentLayout),
            {
              paddingTop: theme.spacing.sm,
              paddingHorizontal: theme.spacing.lg,
              paddingBottom: 100 + insets.bottom,
            },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={theme.colors.action}
            />
          }
        >
          {!initialLoaded ? (
            <AssetsSkeleton />
          ) : (
            <>
              <NetWorthCard
                summary={overview.summary}
                onPressTrend={() => router.push('/asset-trend')}
              />
              <ContextualTipBanner
                db={db}
                tipId="assets-drag-sort"
                enabled={
                  overview.assetAccounts.length + overview.liabilityAccounts.length >= 3
                }
                revision={revision}
                message="长按任意账户可在本组内拖动调整顺序。"
                style={{ marginTop: theme.spacing.md }}
              />

              {!hasActiveAccounts ? (
            <View style={{ marginTop: theme.spacing.xl }}>
              <EmptyState
                icon="wallet-outline"
                title="暂无可用账户"
                actionLabel="新增账户"
                onAction={() => router.push('/account-form')}
              />
            </View>
          ) : (
            ACCOUNT_GROUP_METAS.map((groupMeta) => {
              const groupList = groupedAccounts.get(groupMeta.value)!;
              if (groupList.length === 0) {
                return null;
              }
              const isDraggingThisGroup = dragState?.groupKey === groupMeta.value;
              return (
                <View key={groupMeta.value} style={{ marginTop: theme.spacing.xl }}>
                  <Text
                    style={{
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                      marginBottom: theme.spacing.sm,
                      paddingHorizontal: 4,
                    }}
                  >
                    {groupMeta.label}（{groupList.length}）
                  </Text>
                  <View
                    style={[
                      styles.groupCard,
                      theme.elevation.card,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.lg,
                        overflow: isDraggingThisGroup ? 'visible' : 'hidden',
                      },
                    ]}
                  >
                    {groupList.map((acc, idx) => {
                      const isDraggingThis = isDraggingThisGroup && dragState.itemId === acc.id;
                      const shift =
                        isDraggingThisGroup && !isDraggingThis
                          ? computeRowShiftOffset(
                              idx,
                              dragState.rowStride,
                              dragState.fromIndex,
                              dragState.toIndex
                            )
                          : 0;
                      return (
                        <AccountRow
                          key={acc.id}
                          account={acc}
                          onPress={handlePressAccount}
                          showDivider={idx < groupList.length - 1}
                          index={idx}
                          activeSiblingCount={groupList.length}
                          dragEnabled
                          isDraggingThis={isDraggingThis}
                          activeDragTranslateY={isDraggingThis ? activeDragY : undefined}
                          shiftOffsetY={shift}
                          onDragStart={(id, fromIndex, absoluteY) =>
                            handleDragStart(groupMeta.value, id, fromIndex, absoluteY)
                          }
                          onDragMove={handleDragMove}
                          onDragEnd={handleDragEnd}
                          onMeasureHeight={handleMeasureAccountHeight}
                        />
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}

              {overview.archivedAccounts.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="查看已归档账户"
              onPress={() => router.push('/archived-accounts')}
              style={({ pressed }) => [
                styles.archiveToggle,
                { marginTop: theme.spacing.xl },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                已归档（{overview.archivedAccounts.length}）
              </Text>
              <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
            </Pressable>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  groupCard: {
    overflow: 'hidden',
  },
  archiveToggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
});