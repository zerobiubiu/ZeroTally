/**
 * 明细列表交互编排 Hook：
 * 统一管理左滑单行展开、长按滑选动作菜单、下半屏详情浮窗、退款弹窗、修改/复制跳转与删除确认，
 * 供「明细」首页、「账户详情」页与搜索页复用，消除跨页面重复状态与逻辑。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Platform, StatusBar as RNStatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../../db/database-context';
import { hapticLight, hapticMedium, hapticSelection } from '../../../shared/haptics/haptics';
import {
  computePressMenuLayout,
  hitTestPressMenuOption,
  type PressMenuLayout,
  type PressMenuRowRect,
  type RowAction,
} from '../row-actions-rules';
import { deleteTransaction } from '../service';
import type { TransactionListItem } from '../types';
import { DeleteTransactionDialog } from './DeleteTransactionDialog';
import { RefundSheet, type RefundSheetTarget } from './RefundSheet';
import { TransactionDetailSheet } from './TransactionDetailSheet';
import { TransactionPressMenuOverlay } from './TransactionPressMenuOverlay';

/** 长按滑选菜单的顶层浮层状态（状态存于 Hook 而非行内，FlatList 回收不影响） */
export interface TransactionPressMenuState {
  actions: RowAction[];
  layout: PressMenuLayout;
  /** 长按激活瞬间的手指屏幕坐标（取消死区原点） */
  originX: number;
  originY: number;
  activeIndex: number | null;
}

/** 行上长按 PanGesture 与浮层之间的控制通道 */
export interface TransactionPressMenuControls {
  open: (actions: RowAction[], row: PressMenuRowRect, originX: number, originY: number) => void;
  update: (fingerX: number, fingerY: number) => void;
  finish: (commit: boolean) => void;
}

export interface TransactionListInteractions {
  openSwipeId: string | null;
  closeAllSwipes: () => void;
  handleSwipeOpen: (id: string) => void;
  handleSwipeClose: (id: string) => void;
  handleInspect: (item: TransactionListItem) => void;
  handleEdit: (item: TransactionListItem) => void;
  handleCopy: (item: TransactionListItem) => void;
  handleRefund: (item: TransactionListItem) => void;
  handleDelete: (item: TransactionListItem) => void;
  pressMenuControls: TransactionPressMenuControls;
  overlays: React.JSX.Element;
}

export interface UseTransactionListInteractionsOptions {
  /** 可选：将长按滑选菜单交给外层更高层级容器（如 Tabs 根层）渲染，避免被底栏裁切 */
  externalPressMenuHost?: (menu: TransactionPressMenuState | null) => void;
  /** 可选：额外底部避让高度（如主底栏高度） */
  bottomSafeExtra?: number;
}

export function useTransactionListInteractions(
  options?: UseTransactionListInteractionsOptions
): TransactionListInteractions {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();
  const externalHostRef = useRef(options?.externalPressMenuHost);
  useEffect(() => {
    externalHostRef.current = options?.externalPressMenuHost;
  }, [options?.externalPressMenuHost]);
  const bottomSafeExtra = options?.bottomSafeExtra ?? 0;

  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<TransactionListItem | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundSheetTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TransactionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pressMenu, setPressMenu] = useState<TransactionPressMenuState | null>(null);
  const pressMenuRef = useRef<TransactionPressMenuState | null>(null);

  const publishPressMenu = useCallback((next: TransactionPressMenuState | null) => {
    pressMenuRef.current = next;
    if (externalHostRef.current) {
      externalHostRef.current(next);
    } else {
      setPressMenu(next);
    }
  }, []);

  useEffect(() => {
    return () => {
      externalHostRef.current?.(null);
    };
  }, []);

  const closeAllSwipes = useCallback(() => {
    setOpenSwipeId(null);
    publishPressMenu(null);
  }, [publishPressMenu]);

  const handleSwipeOpen = useCallback((id: string) => {
    setOpenSwipeId(id);
  }, []);

  const handleSwipeClose = useCallback((id: string) => {
    setOpenSwipeId((current) => (current === id ? null : current));
  }, []);

  const handleInspect = useCallback((item: TransactionListItem) => {
    setOpenSwipeId(null);
    setDetailItem(item);
  }, []);

  const handleEdit = useCallback(
    (item: TransactionListItem) => {
      setOpenSwipeId(null);
      if (item.type === 'refund') {
        setRefundTarget({ mode: 'edit', refund: item });
        return;
      }
      if (item.type === 'repayment') {
        router.push({ pathname: '/repayment', params: { id: item.id } });
        return;
      }
      router.push({ pathname: '/record', params: { id: item.id } });
    },
    [router]
  );

  const handleCopy = useCallback(
    (item: TransactionListItem) => {
      setOpenSwipeId(null);
      if (item.type === 'refund' || item.type === 'repayment') {
        return;
      }
      router.push({ pathname: '/record', params: { copyFromId: item.id } });
    },
    [router]
  );

  const handleRefund = useCallback((item: TransactionListItem) => {
    setOpenSwipeId(null);
    if (item.type !== 'expense') {
      return;
    }
    setRefundTarget({ mode: 'create', expense: item });
  }, []);

  const handleDelete = useCallback((item: TransactionListItem) => {
    setOpenSwipeId(null);
    setDeleteError(null);
    setDeleteTarget(item);
  }, []);

  const openPressMenu = useCallback(
    (actions: RowAction[], row: PressMenuRowRect, originX: number, originY: number) => {
      if (actions.length === 0) {
        return;
      }
      const window = Dimensions.get('window');
      const topInset =
        Platform.OS === 'android'
          ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
          : insets.top;
      const layout = computePressMenuLayout(row, window.width, window.height, actions.length, {
        top: topInset,
        bottom: insets.bottom + bottomSafeExtra,
      });
      const next: TransactionPressMenuState = { actions, layout, originX, originY, activeIndex: null };
      publishPressMenu(next);
      setOpenSwipeId(null);
      hapticMedium();
    },
    [bottomSafeExtra, insets.bottom, insets.top, publishPressMenu]
  );

  const updatePressMenu = useCallback((fingerX: number, fingerY: number) => {
    const current = pressMenuRef.current;
    if (!current) {
      return;
    }
    const nextIndex = hitTestPressMenuOption(
      fingerX,
      fingerY,
      current.layout,
      current.originX,
      current.originY
    );
    if (nextIndex === current.activeIndex) {
      return;
    }
    const next = { ...current, activeIndex: nextIndex };
    publishPressMenu(next);
    if (nextIndex !== null) {
      hapticSelection();
    }
  }, [publishPressMenu]);

  const finishPressMenu = useCallback((commit: boolean) => {
    const current = pressMenuRef.current;
    if (!current) {
      return;
    }
    publishPressMenu(null);
    if (!commit || current.activeIndex === null) {
      return;
    }
    const picked = current.actions[current.activeIndex];
    if (!picked) {
      return;
    }
    hapticLight();
    picked.onPress();
  }, [publishPressMenu]);

  const pressMenuControls = useMemo<TransactionPressMenuControls>(
    () => ({ open: openPressMenu, update: updatePressMenu, finish: finishPressMenu }),
    [openPressMenu, updatePressMenu, finishPressMenu]
  );

  const handleCancelDelete = useCallback(() => {
    if (deleting) {
      return;
    }
    setDeleteTarget(null);
    setDeleteError(null);
  }, [deleting]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget || deleting) {
      return;
    }
    const targetId = deleteTarget.id;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTransaction(db, targetId);
      setDetailItem((current) => (current?.id === targetId ? null : current));
      setDeleteTarget(null);
      notifyChange();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : '无法删除该记录');
    } finally {
      setDeleting(false);
    }
  }, [db, deleteTarget, deleting, notifyChange]);

  const overlays = (
    <>
      <TransactionDetailSheet
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onSelectItem={(next) => setDetailItem(next)}
        onEdit={handleEdit}
        onRefund={handleRefund}
        onCopy={handleCopy}
        onDelete={handleDelete}
      />
      {options?.externalPressMenuHost ? null : <TransactionPressMenuOverlay menu={pressMenu} />}
      <RefundSheet
        target={refundTarget}
        onClose={() => setRefundTarget(null)}
        onSaved={() => setDetailItem(null)}
      />
      <DeleteTransactionDialog
        item={deleteTarget}
        loading={deleting}
        error={deleteError}
        onCancel={handleCancelDelete}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );

  return {
    openSwipeId,
    closeAllSwipes,
    handleSwipeOpen,
    handleSwipeClose,
    handleInspect,
    handleEdit,
    handleCopy,
    handleRefund,
    handleDelete,
    pressMenuControls,
    overlays,
  };
}
