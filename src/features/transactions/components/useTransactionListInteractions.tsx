/**
 * 明细列表交互编排 Hook：
 * 统一管理左滑单行展开、长按滑选动作菜单、下半屏详情浮窗、退款弹窗、修改/复制跳转与删除确认，
 * 供「明细」首页、「账户详情」页与搜索页复用，消除跨页面重复状态与逻辑。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Dimensions } from 'react-native';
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

export function useTransactionListInteractions(): TransactionListInteractions {
  const router = useRouter();
  const { db, notifyChange } = useDatabase();

  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<TransactionListItem | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundSheetTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TransactionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pressMenu, setPressMenu] = useState<TransactionPressMenuState | null>(null);
  const pressMenuRef = useRef<TransactionPressMenuState | null>(null);

  const closeAllSwipes = useCallback(() => {
    setOpenSwipeId(null);
    pressMenuRef.current = null;
    setPressMenu(null);
  }, []);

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
      const layout = computePressMenuLayout(row, window.width, window.height, actions.length);
      const next: TransactionPressMenuState = { actions, layout, originX, originY, activeIndex: null };
      pressMenuRef.current = next;
      setPressMenu(next);
      setOpenSwipeId(null);
      hapticMedium();
    },
    []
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
    pressMenuRef.current = next;
    setPressMenu(next);
    if (nextIndex !== null) {
      hapticSelection();
    }
  }, []);

  const finishPressMenu = useCallback((commit: boolean) => {
    const current = pressMenuRef.current;
    if (!current) {
      return;
    }
    pressMenuRef.current = null;
    setPressMenu(null);
    if (!commit || current.activeIndex === null) {
      return;
    }
    const picked = current.actions[current.activeIndex];
    if (!picked) {
      return;
    }
    hapticLight();
    picked.onPress();
  }, []);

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
      <TransactionPressMenuOverlay menu={pressMenu} />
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
