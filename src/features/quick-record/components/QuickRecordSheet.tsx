/**
 * 约束简报（Workflow B / C）：
 * - 快捷记账非全屏浮窗：与 SettingsDrawer 同级叠加于主 Tab 顶层（零独立 Modal），支持从底栏无停顿 1:1 跟手向上拉起
 * - 网格态（约 52% 屏高）：
 *   1. 全区任意位置均支持向下滑关、向上滑跨越阈值无缝二次展开完整「记一笔」；
 *   2. 快捷选项 2×3（每页 6 张宽卡）横向左右分页滑动，配底部圆点分页指示；
 *   3. 单个快捷卡片短按轻震动一秒入账并原地变身 3 秒圆环倒计时撤销卡（再点长震动撤回），长按触发震动后上下滑动智能步进调金额、左右滑动切账户（最上层半透明悬浮 QuickScrubOverlay 实时回显，面板零跳动），长按不动松手打开全屏编辑页。
 * - 新增/编辑页（全屏叠加层 QuickTemplateComposer）：1:1 复用完整记一笔（移除转账与日期，备注改为快捷方式卡片名称），自底向上滑入且支持顶栏及分类区顶部跟手下滑退回本面板（不关闭快捷记账）。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Animated,
  Keyboard,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticLight } from '../../../shared/haptics/haptics';
import { SHEET_MAX_WIDTH } from '../../../shared/layout/content-width-rules';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { useTheme } from '../../../theme/theme-context';
import type { QuickRecordButtonItem } from '../types';
import {
  paginateQuickGridCells,
  QuickRecordGridPager,
  type QuickGridCell,
} from './QuickRecordGridPager';
import { QuickRecordRecommendations } from './QuickRecordRecommendations';
import { QuickRecordFloatingToast, QuickRecordSheetHeader } from './QuickRecordSheetChrome';
import type { ActiveQuickScrubState } from './QuickRecordTile';
import { QuickScrubOverlay } from './QuickScrubOverlay';
import {
  QuickTemplateComposer,
  type QuickTemplateComposerInitialValue,
} from './QuickTemplateComposer';
import { useQuickRecordSheetData } from './useQuickRecordSheetData';
import { useQuickRecordSheetGestures } from './useQuickRecordSheetGestures';

/** 常用推荐区固定占位高度（两行紧凑行 + 区头），参与面板高度预算保证网格不缩水 */
const RECOMMEND_SECTION_HEIGHT = 120;

export function computeQuickSheetHeight(
  windowHeight: number,
  hasRecommendations = true
): number {
  const base = Math.min(
    Math.max(420, Math.round(windowHeight * 0.54)),
    Math.round(windowHeight * 0.64)
  );
  if (!hasRecommendations) {
    return base;
  }
  return Math.min(base + RECOMMEND_SECTION_HEIGHT, Math.round(windowHeight * 0.78));
}

export interface QuickRecordSheetProps {
  open: boolean;
  onClose: () => void;
  /** 上滑跨越阈值或轻点顶部拖动条时，展开完整记一笔页面 */
  onExpandFullRecord: () => void;
  /** 由主布局共享的拉起进度（0 = 藏于底边，1 = 占下半屏就位） */
  pullProgress?: Animated.Value;
  /** 外部底栏是否正在跟手拉起中 */
  pullingOpen?: boolean;
}

export function QuickRecordSheet({
  open,
  onClose,
  onExpandFullRecord,
  pullProgress,
  pullingOpen = false,
}: QuickRecordSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const sheetWidth = Math.min(windowWidth, SHEET_MAX_WIDTH);

  /** 单卡长按上下/左右微调实时态 */
  const [activeScrub, setActiveScrub] = useState<ActiveQuickScrubState | null>(null);

  /** 全屏新增/编辑页开关（叠加于本面板之上，下滑或返回仅关闭编辑页，保留本快捷面板） */
  const [composing, setComposing] = useState(false);
  const [composerInitial, setComposerInitial] =
    useState<QuickTemplateComposerInitialValue | null>(null);
  const [composerSessionKey, setComposerSessionKey] = useState(0);

  const shouldShow = open || pullingOpen;
  const [dataMounted, setDataMounted] = useState(shouldShow);
  if (shouldShow && !dataMounted) {
    setDataMounted(true);
  }

  const data = useQuickRecordSheetData(dataMounted);
  const { resetTransientState } = data;
  const gridSheetHeight = computeQuickSheetHeight(windowHeight, data.recommendations.length > 0);

  const pages = useMemo(() => {
    if (data.items.length === 0) {
      return [];
    }
    const cells: QuickGridCell[] = data.items.map((item) => ({ kind: 'item', item }));
    cells.push({ kind: 'add' });
    return paginateQuickGridCells(cells);
  }, [data.items]);

  const handleDismissComposer = useCallback(() => {
    setComposing(false);
  }, []);

  const handleCloseAnimationFinished = useCallback(() => {
    resetTransientState();
    setActiveScrub(null);
    setComposing(false);
    setDataMounted(false);
  }, [resetTransientState]);

  const gestures = useQuickRecordSheetGestures({
    open,
    pullingOpen,
    pullProgress,
    gridSheetHeight,
    windowWidth: sheetWidth,
    pageCount: Math.max(1, pages.length),
    hasMultiplePages: pages.length > 1,
    composing,
    isScrubbing: activeScrub !== null,
    onClose,
    onExpandFullRecord,
    onDismissComposer: handleDismissComposer,
    onCloseAnimationFinished: handleCloseAnimationFinished,
  });

  const handleOpenAddComposer = useCallback(() => {
    hapticLight();
    setActiveScrub(null);
    setComposerInitial(null);
    setComposerSessionKey((k) => k + 1);
    setComposing(true);
  }, []);

  const handleOpenEditComposer = useCallback((item: QuickRecordButtonItem) => {
    setActiveScrub(null);
    setComposerInitial({
      id: item.source === 'template' ? item.id : undefined,
      name: item.name,
      type: item.type,
      amountCents: item.amountCents,
      categoryId: item.categoryId,
      accountId: item.accountId,
    });
    setComposerSessionKey((k) => k + 1);
    setComposing(true);
  }, []);

  const handlePressBatchRecord = useCallback(() => {
    hapticLight();
    onClose();
    router.push('/batch-record');
  }, [onClose, router]);

  if (!gestures.mounted) {
    return null;
  }

  const baseTranslateY = gestures.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [gridSheetHeight + 24, 0],
    extrapolate: 'clamp',
  });

  const scrimOpacity = gestures.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const sheetCard = (
    <Animated.View
      style={[
        styles.sheet,
        theme.elevation.floating,
        {
          width: sheetWidth,
          height: gridSheetHeight,
          alignSelf: 'center',
          backgroundColor: theme.colors.surfaceRaised,
          borderTopLeftRadius: theme.radius.lg,
          borderTopRightRadius: theme.radius.lg,
          paddingBottom: Math.max(insets.bottom, theme.spacing.sm),
          opacity: reducedMotion ? gestures.progress : 1,
          transform: reducedMotion
            ? [{ translateY: gestures.expandLiftY }]
            : [{ translateY: baseTranslateY }, { translateY: gestures.expandLiftY }],
        },
      ]}
    >
      {/* 二次向上滑动拉升垫底，防止屏底露出缝隙 */}
      <View
        pointerEvents="none"
        style={[styles.overdragFiller, { backgroundColor: theme.colors.surfaceRaised }]}
      />

      {/* 网格态：全区上下滑收起/展开 + 3×2 横向分页 + 单卡长按调金额/切账户 */}
      <View style={styles.flex}>
        <QuickRecordSheetHeader
          readyToExpandFull={gestures.readyToExpandFull}
          onExpandFull={gestures.triggerExpandFull}
          onPressBatchRecord={handlePressBatchRecord}
          onPressAdd={handleOpenAddComposer}
        />

        <QuickRecordGridPager
          loading={data.loading}
          itemCount={data.items.length}
          hasRecommendations={data.recommendations.length > 0}
          pages={pages}
          windowWidth={sheetWidth}
          clampedPageIndex={gestures.clampedPageIndex}
          pagerTranslateX={gestures.pagerTranslateX}
          horizontalPagerGesture={gestures.horizontalPagerGesture}
          activeExpenseAccounts={data.activeExpenseAccounts}
          activeIncomeAccounts={data.activeIncomeAccounts}
          recordingId={data.recordingId}
          undoCards={data.undoCards}
          activeScrub={activeScrub}
          onSpringToPage={gestures.springToPage}
          onOpenAddComposer={handleOpenAddComposer}
          onQuickTap={(tapped) => void data.handleQuickTap(tapped)}
          onUndoTap={(tapped, txId) => void data.handleUndoCardTap(tapped, txId)}
          onOpenEdit={handleOpenEditComposer}
          onScrubStart={setActiveScrub}
          onScrubChange={setActiveScrub}
          onScrubEnd={(target, res) => {
            setActiveScrub(null);
            void data.handleScrubEnd(target, res);
          }}
        />

        {/* 常用推荐 / 推荐模板：低于自定义模板区视觉权重的紧凑区，高频项为空时展示冷启动推荐模板 */}
        <QuickRecordRecommendations
          recommendations={data.recommendations}
          undoCards={data.undoCards}
          recordingId={data.recordingId}
          promotingId={data.promotingId}
          onQuickTap={(rec) => void data.handleQuickTap(rec)}
          onUndoTap={(rec, txId) => void data.handleUndoCardTap(rec, txId)}
          onPromote={(rec) => void data.handlePromoteRecommendation(rec)}
        />
      </View>
    </Animated.View>
  );

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.overlayRoot]}
      pointerEvents={open ? 'auto' : 'none'}
    >
      {/* 背景暗色遮罩 */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: scrimOpacity },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭快捷记账面板"
          onPress={() => {
            Keyboard.dismiss();
            hapticLight();
            onClose();
          }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <GestureDetector gesture={gestures.gridVerticalPanGesture}>{sheetCard}</GestureDetector>

      {/* 最上层半透明悬浮交互 HUD：长按上下调金额 / 左右切账户时独立浮于最顶层，零面板跳动 */}
      <QuickScrubOverlay
        scrub={composing ? null : activeScrub}
        accounts={
          activeScrub?.item.type === 'income'
            ? data.activeIncomeAccounts
            : data.activeExpenseAccounts
        }
        anchorBottom={gridSheetHeight + 24}
      />

      {/* 顶层悬浮轻提示胶囊（微调保存或错误反馈，独立于面板流式布局不挤压卡片） */}
      <QuickRecordFloatingToast
        visible={!composing && !activeScrub}
        bottomOffset={gridSheetHeight + 20}
        actionError={data.actionError}
        toastText={data.bannerToast?.text ?? null}
      />

      {/* 全屏快捷卡片新增/编辑页（1:1 同款完整记一笔；下滑收起仅退回下方快捷面板） */}
      <QuickTemplateComposer
        visible={composing}
        sessionKey={composerSessionKey}
        initialValue={composerInitial}
        categories={data.categories}
        accounts={data.orderedAccounts}
        onBack={handleDismissComposer}
        onSave={data.handleSaveTemplate}
        onDelete={data.handleDeleteTemplate}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  overlayRoot: {
    zIndex: 95,
    elevation: 14,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    overflow: 'visible',
  },
  overdragFiller: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -140,
    height: 144,
  },
});
