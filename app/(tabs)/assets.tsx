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
  ACCOUNT_DRAG_STRIDE,
  computeAutoScrollStep,
  computeDragTargetIndex,
  computeEffectiveDragOffset,
  computeRowShiftOffset,
  moveItemInArray,
} from '../../src/features/accounts/drag-sort-rules';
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
import { hapticSelection, hapticSuccess } from '../../src/shared/haptics/haptics';
import { AppIcon } from '../../src/shared/ui/AppIcon';
import { EmptyState } from '../../src/shared/ui/EmptyState';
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
}

export default function AssetsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();

  const [overview, setOverview] = useState<AssetOverview>(EMPTY_OVERVIEW);
  const [refreshing, setRefreshing] = useState(false);

  // 组内拖拽排序状态与追随滚动容器
  const [dragState, setDragState] = useState<DragSortState | null>(null);
  const dragStateRef = useRef<DragSortState | null>(null);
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
    let active = true;
    void (async () => {
      const data = await getAssetOverview(db);
      if (active) {
        setOverview(data);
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
    };
  }, [stopAutoScrollLoop]);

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
      rowStride: ACCOUNT_DRAG_STRIDE,
    });
    activeDragY.setValue(effectiveOffsetY);

    const nextTo = computeDragTargetIndex({
      effectiveOffsetY,
      fromIndex: current.fromIndex,
      activeCount: current.activeCount,
      rowStride: ACCOUNT_DRAG_STRIDE,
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
        canScrollUp: true,
        canScrollDown: true,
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
      const activeCount = groupedAccountsRef.current.get(groupKey)?.length ?? 0;
      const next: DragSortState = {
        groupKey,
        itemId: accountId,
        fromIndex,
        toIndex: fromIndex,
        activeCount,
      };
      dragStateRef.current = next;
      dragStartScrollYRef.current = scrollOffsetYRef.current;
      latestFingerTranslationYRef.current = 0;
      latestPointerAbsoluteYRef.current = absoluteY;
      activeDragY.setValue(0);
      setDragState(next);
      startAutoScrollLoop();
    },
    [activeDragY, measureViewport, startAutoScrollLoop]
  );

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
    const current = dragStateRef.current;
    dragStateRef.current = null;
    activeDragY.setValue(0);
    setDragState(null);

    if (!current || current.fromIndex === current.toIndex) {
      return;
    }

    const groupList = groupedAccountsRef.current.get(current.groupKey) ?? [];
    const reordered = moveItemInArray(groupList, current.fromIndex, current.toIndex);
    const orderedIds = reordered.map((acc) => acc.id);

    // 乐观更新组内排序，避免松手瞬间闪烁回跳；落库以全局序列（其余账户保持相对顺序）提交
    const orderMap = new Map(orderedIds.map((id, i) => [id, (i + 1) * 10]));
    setOverview((prev) => {
      const patch = (list: Account[]) =>
        list.map((acc) => (orderMap.has(acc.id) ? { ...acc, sortOrder: orderMap.get(acc.id)! } : acc));
      return {
        ...prev,
        assetAccounts: patch(prev.assetAccounts),
        liabilityAccounts: patch(prev.liabilityAccounts),
      };
    });

    const allActive = [
      ...groupedAccountsRef.current.get('credit')!,
      ...groupedAccountsRef.current.get('funds')!,
      ...groupedAccountsRef.current.get('investment')!,
      ...groupedAccountsRef.current.get('stored')!,
    ];
    const globalOrder = allActive
      .map((acc) => (orderMap.has(acc.id) ? { ...acc, sortOrder: orderMap.get(acc.id)! } : acc))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((acc) => acc.id);

    hapticSuccess();
    void reorderAccounts(db, globalOrder)
      .then(() => {
        notifyChange();
      })
      .catch(() => {
        // 落库失败时回读真实排序，撤销乐观更新
        void getAssetOverview(db).then(setOverview);
      });
  }, [activeDragY, db, notifyChange, stopAutoScrollLoop]);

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
          contentContainerStyle={{
            paddingTop: theme.spacing.sm,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: 100 + insets.bottom,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={theme.colors.action}
            />
          }
        >
          <NetWorthCard
            summary={overview.summary}
            onPressTrend={() => router.push('/asset-trend')}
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
                              ACCOUNT_DRAG_STRIDE,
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