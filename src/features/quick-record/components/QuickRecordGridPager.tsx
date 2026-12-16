/**
 * 快捷记账 2×3 横向分页网格区：
 * - 负责分页数据切分、首次加载态、空态、自定义快捷卡片分页视图、末尾新增虚线卡及底部圆点指示器
 */
import React from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  GestureDetector,
  Pressable as GesturePressable,
  type usePanGesture,
} from 'react-native-gesture-handler';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import type { QuickScrubAxis } from '../scrub-rules';
import type { QuickRecordButtonItem } from '../types';
import {
  QUICK_TILE_HEIGHT,
  QuickRecordTile,
  type ActiveQuickScrubState,
  type QuickCardUndoState,
} from './QuickRecordTile';

const GRID_COLUMNS = 2;
const GRID_ROWS_PER_PAGE = 3;
const ITEMS_PER_PAGE = GRID_COLUMNS * GRID_ROWS_PER_PAGE;

export type QuickGridCell =
  | { kind: 'item'; item: QuickRecordButtonItem }
  | { kind: 'add' };

export function paginateQuickGridCells(
  cells: readonly QuickGridCell[]
): (QuickGridCell | null)[][][] {
  const pages: (QuickGridCell | null)[][][] = [];
  for (let p = 0; p < cells.length; p += ITEMS_PER_PAGE) {
    const slice = cells.slice(p, p + ITEMS_PER_PAGE);
    const rows: (QuickGridCell | null)[][] = [];
    for (let r = 0; r < GRID_ROWS_PER_PAGE; r += 1) {
      const row: (QuickGridCell | null)[] = [];
      for (let c = 0; c < GRID_COLUMNS; c += 1) {
        row.push(slice[r * GRID_COLUMNS + c] ?? null);
      }
      if (row.some((cell) => cell !== null)) {
        rows.push(row);
      }
    }
    pages.push(rows);
  }
  return pages;
}

export interface QuickRecordGridPagerProps {
  loading: boolean;
  itemCount: number;
  hasRecommendations: boolean;
  pages: readonly (QuickGridCell | null)[][][];
  windowWidth: number;
  clampedPageIndex: number;
  pagerTranslateX: Animated.Value;
  horizontalPagerGesture: ReturnType<typeof usePanGesture>;
  activeExpenseAccounts: readonly Account[];
  activeIncomeAccounts: readonly Account[];
  recordingId: string | null;
  undoCards: Readonly<Record<string, QuickCardUndoState>>;
  activeScrub: ActiveQuickScrubState | null;
  onSpringToPage: (targetPage: number) => void;
  onOpenAddComposer: () => void;
  onQuickTap: (item: QuickRecordButtonItem) => void;
  onUndoTap: (item: QuickRecordButtonItem, txId: string) => void;
  onOpenEdit: (item: QuickRecordButtonItem) => void;
  onScrubStart: (state: ActiveQuickScrubState) => void;
  onScrubChange: (state: ActiveQuickScrubState) => void;
  onScrubEnd: (
    item: QuickRecordButtonItem,
    result: { axis: QuickScrubAxis; amountCents: number; accountId: string }
  ) => void;
}

export function QuickRecordGridPager({
  loading,
  itemCount,
  hasRecommendations,
  pages,
  windowWidth,
  clampedPageIndex,
  pagerTranslateX,
  horizontalPagerGesture,
  activeExpenseAccounts,
  activeIncomeAccounts,
  recordingId,
  undoCards,
  activeScrub,
  onSpringToPage,
  onOpenAddComposer,
  onQuickTap,
  onUndoTap,
  onOpenEdit,
  onScrubStart,
  onScrubChange,
  onScrubEnd,
}: QuickRecordGridPagerProps): React.JSX.Element {
  const { theme } = useTheme();

  if (loading && itemCount === 0 && !hasRecommendations) {
    return (
      <View style={styles.emptyWrap}>
        <ActivityIndicator size="small" color={theme.colors.action} />
      </View>
    );
  }

  if (itemCount === 0 && !hasRecommendations) {
    return (
      <View style={[styles.emptyWrap, { paddingHorizontal: theme.spacing.xl }]}>
        <View
          style={[
            styles.emptyIconCircle,
            {
              backgroundColor: theme.colors.actionSubtle,
              borderRadius: theme.radius.full,
            },
          ]}
        >
          <AppIcon name="flash-outline" size={26} color={theme.colors.action} />
        </View>
        <Text
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.base,
            fontWeight: theme.fontWeight.semibold,
            marginTop: theme.spacing.sm,
          }}
        >
          点一下图标，一秒入账
        </Text>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: 4,
            textAlign: 'center',
          }}
        >
          把高频消费设成快捷卡片；长按可上下调金额、左右切账户
        </Text>
        <View style={[styles.emptyBtnRow, { marginTop: theme.spacing.md }]}>
          <Pressable
            accessibilityRole="button"
            onPress={onOpenAddComposer}
            style={({ pressed }) => [
              styles.emptyPrimaryBtn,
              {
                backgroundColor: theme.colors.action,
                borderRadius: theme.radius.md,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="add" size={16} color={theme.colors.onAction} />
            <Text
              style={{
                color: theme.colors.onAction,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: 4,
              }}
            >
              添加快捷项
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (itemCount === 0) {
    return (
      <View style={[styles.emptyWrap, { paddingHorizontal: theme.spacing.xl, gap: 10 }]}>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            textAlign: 'center',
          }}
        >
          还没有自定义快捷卡片，可随时添加或把下方推荐设为常驻
        </Text>
        <GesturePressable
          accessibilityRole="button"
          accessibilityLabel="添加快捷记账卡片"
          onPress={onOpenAddComposer}
          style={({ pressed }) => [
            styles.emptyPrimaryBtn,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="add" size={16} color={theme.colors.onAction} />
          <Text
            style={{
              color: theme.colors.onAction,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: 4,
            }}
          >
            添加快捷卡片
          </Text>
        </GesturePressable>
      </View>
    );
  }

  return (
    <View style={styles.pagerSection}>
      <GestureDetector gesture={horizontalPagerGesture}>
        <View style={styles.pagerViewport}>
          <Animated.View
            style={[
              styles.pagerTrack,
              {
                width: windowWidth * pages.length,
                transform: [{ translateX: pagerTranslateX }],
              },
            ]}
          >
            {pages.map((pageRows, pIdx) => (
              <View
                key={`page_${pIdx}`}
                style={[
                  styles.pageFrame,
                  {
                    width: windowWidth,
                    paddingHorizontal: theme.spacing.lg,
                    paddingTop: theme.spacing.md,
                    gap: 10,
                  },
                ]}
              >
                {pageRows.map((row, rowIdx) => {
                  const rowHasActiveScrub =
                    activeScrub !== null &&
                    row.some(
                      (cell) => cell?.kind === 'item' && cell.item.id === activeScrub.item.id
                    );
                  return (
                    <View
                      key={`p${pIdx}_r${rowIdx}`}
                      style={[
                        styles.gridRow,
                        { gap: 10, zIndex: rowHasActiveScrub ? 20 : 1 },
                      ]}
                    >
                      {row.map((cell, colIdx) => {
                        if (!cell) {
                          return <View key={`spacer_${colIdx}`} style={styles.gridCell} />;
                        }
                        if (cell.kind === 'add') {
                          return (
                            <View key="add_quick_tile" style={[styles.gridCell, { zIndex: 2 }]}>
                              {/* 走 RNGH 原生 Touchable(yieldsToContinuousGestures=true)，不传 requireToFail 以规避 StatefulPressable 在 Android 抬手吞点击 */}
                              <GesturePressable
                                accessibilityRole="button"
                                accessibilityLabel="添加快捷记账卡片"
                                onPress={onOpenAddComposer}
                                style={({ pressed }) => [
                                  styles.addTile,
                                  {
                                    borderColor: theme.colors.borderStrong,
                                    borderRadius: theme.radius.lg,
                                    backgroundColor: theme.colors.surface,
                                  },
                                  pressed && {
                                    opacity: theme.opacity.pressed,
                                    transform: [{ scale: 0.97 }],
                                  },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.addIconCircle,
                                    {
                                      backgroundColor: theme.colors.surfaceRaised,
                                      borderRadius: theme.radius.full,
                                    },
                                  ]}
                                >
                                  <AppIcon name="add" size={20} color={theme.colors.action} />
                                </View>
                                <View style={styles.addTextCol}>
                                  <Text
                                    numberOfLines={1}
                                    style={{
                                      color: theme.colors.textSecondary,
                                      fontSize: theme.fontSize.sm,
                                      fontWeight: theme.fontWeight.semibold,
                                      includeFontPadding: false,
                                    }}
                                  >
                                    添加快捷
                                  </Text>
                                  <Text
                                    numberOfLines={1}
                                    style={{
                                      color: theme.colors.textMuted,
                                      fontSize: 12,
                                      includeFontPadding: false,
                                    }}
                                  >
                                    长按卡片微调
                                  </Text>
                                </View>
                              </GesturePressable>
                            </View>
                          );
                        }

                        const { item } = cell;
                        const isActiveCell = activeScrub?.item.id === item.id;
                        const tileAccounts =
                          item.type === 'expense' ? activeExpenseAccounts : activeIncomeAccounts;
                        return (
                          <View
                            key={item.id}
                            style={[styles.gridCell, { zIndex: isActiveCell ? 20 : 1 }]}
                          >
                            <QuickRecordTile
                              item={item}
                              accounts={tileAccounts}
                              busy={recordingId === item.id}
                              disabled={Boolean(recordingId)}
                              undoState={undoCards[item.id] ?? null}
                              scrubPreview={activeScrub}
                              onQuickTap={onQuickTap}
                              onUndoTap={onUndoTap}
                              onOpenEdit={onOpenEdit}
                              onScrubStart={onScrubStart}
                              onScrubChange={onScrubChange}
                              onScrubEnd={onScrubEnd}
                            />
                          </View>
                        );
                      })}
                    </View>
                  );
                })}
              </View>
            ))}
          </Animated.View>
        </View>
      </GestureDetector>

      {/* 底部极简分页指示圆点 */}
      {pages.length > 1 ? (
        <View style={styles.dotsRow}>
          {pages.map((_, idx) => {
            const active = idx === clampedPageIndex;
            return (
              <Pressable
                key={`dot_${idx}`}
                accessibilityRole="button"
                accessibilityLabel={`第 ${idx + 1} 页快捷选项`}
                hitSlop={8}
                onPress={() => onSpringToPage(idx)}
                style={[
                  styles.dot,
                  {
                    width: active ? 18 : 6,
                    backgroundColor: active ? theme.colors.action : theme.colors.borderStrong,
                    borderRadius: theme.radius.full,
                  },
                ]}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pagerSection: {
    flex: 1,
    justifyContent: 'space-between',
  },
  pagerViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    flexDirection: 'row',
  },
  pageFrame: {
    flex: 1,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  // 所有网格格位统一套一层等宽等高纯 View，隔离 GestureDetector（display: contents）对 Flex 列宽均分的影响
  gridCell: {
    flex: 1,
    minWidth: 0,
    height: QUICK_TILE_HEIGHT,
  },
  addTile: {
    width: '100%',
    height: '100%',
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addIconCircle: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  addTextCol: {
    flex: 1,
    gap: 3,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 8,
    paddingBottom: 6,
  },
  dot: {
    height: 6,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: 18,
  },
});
