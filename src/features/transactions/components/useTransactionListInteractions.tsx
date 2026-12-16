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
import { useToast } from '../../../shared/ui/ToastProvider';
import { getReimbursementReferenceForTransaction } from '../../reimbursement';
import {
  canDeleteDirectlyWithUndo,
  toTransactionSnapshot,
} from '../delete-undo-rules';
import {
  computePressMenuLayout,
  hitTestPressMenuOption,
  type RowAction,
  type TransactionPressMenuControls,
  type TransactionPressMenuState,
} from '../row-actions-rules';
import { deleteTransaction, restoreTransaction } from '../service';
import type { TransactionListItem } from '../types';
import { DeleteTransactionDialog } from './DeleteTransactionDialog';
import { RefundSheet, type RefundSheetTarget } from './RefundSheet';
import { TransactionDetailSheet } from './TransactionDetailSheet';
import { TransactionPressMenuOverlay } from './TransactionPressMenuOverlay';

export type { TransactionPressMenuControls, TransactionPressMenuState };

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
  const { showToast } = useToast();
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
  const pressMenuEverHighlightedRef = useRef(false);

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
      if (item.type === 'adjustment') {
        return;
      }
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
      if (item.type === 'refund' || item.type === 'repayment' || item.type === 'adjustment') {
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

  const handleDirectDeleteWithUndo = useCallback(
    async (item: TransactionListItem) => {
      let hasReimbursementLink = false;
      try {
        hasReimbursementLink =
          (await getReimbursementReferenceForTransaction(db, item.id)) !== null;
      } catch {
        hasReimbursementLink = true;
      }
      if (hasReimbursementLink) {
        setDeleteTarget(item);
        return;
      }
      const snapshot = toTransactionSnapshot(item);
      setDetailItem((current) => (current?.id === item.id ? null : current));
      try {
        await deleteTransaction(db, item.id);
        notifyChange();
        showToast({
          message: '已删除 1 笔账目',
          actionLabel: '撤销',
          durationMs: 5000,
          onAction: async () => {
            try {
              await restoreTransaction(db, snapshot);
              notifyChange();
              showToast({ message: '已恢复这笔账目', durationMs: 2500 });
            } catch (err) {
              showToast({
                message: err instanceof Error ? err.message : '恢复失败',
                tone: 'warning',
                durationMs: 4000,
              });
            }
          },
        });
      } catch (err) {
        setDeleteError(err instanceof Error ? err.message : '无法删除该记录');
        setDeleteTarget(item);
      }
    },
    [db, notifyChange, showToast]
  );

  const handleDelete = useCallback(
    (item: TransactionListItem) => {
      setOpenSwipeId(null);
      setDeleteError(null);
      if (canDeleteDirectlyWithUndo(item)) {
        void handleDirectDeleteWithUndo(item);
        return;
      }
      setDeleteTarget(item);
    },
    [handleDirectDeleteWithUndo]
  );

  const dismissPressMenu = useCallback(() => {
    pressMenuEverHighlightedRef.current = false;
    publishPressMenu(null);
  }, [publishPressMenu]);

  const selectPressMenuAction = useCallback(
    (index: number) => {
      const current = pressMenuRef.current;
      pressMenuEverHighlightedRef.current = false;
      publishPressMenu(null);
      const picked = current?.actions[index];
      if (!picked) {
        return;
      }
      hapticLight();
      picked.onPress();
    },
    [publishPressMenu]
  );

  const openPressMenu = useCallback(
    (actions: RowAction[], originX: number, originY: number) => {
      if (actions.length === 0) {
        return;
      }
      const window = Dimensions.get('window');
      const topInset =
        Platform.OS === 'android'
          ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
          : insets.top;
      const layout = computePressMenuLayout(originX, originY, window.width, window.height, actions.length, {
        top: topInset,
        bottom: insets.bottom + bottomSafeExtra,
      });
      pressMenuEverHighlightedRef.current = false;
      const next: TransactionPressMenuState = {
        actions,
        layout,
        originX,
        originY,
        activeIndex: null,
        pinned: false,
        onSelectAction: selectPressMenuAction,
        onDismiss: dismissPressMenu,
      };
      publishPressMenu(next);
      setOpenSwipeId(null);
      hapticMedium();
    },
    [bottomSafeExtra, dismissPressMenu, insets.bottom, insets.top, publishPressMenu, selectPressMenuAction]
  );

  const updatePressMenu = useCallback((fingerX: number, fingerY: number) => {
    const current = pressMenuRef.current;
    if (!current || current.pinned) {
      return;
    }
    const nextIndex = hitTestPressMenuOption(
      fingerX,
      fingerY,
      current.layout,
      current.originX,
      current.originY
    );
    if (nextIndex !== null) {
      pressMenuEverHighlightedRef.current = true;
    }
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
    if (!current || current.pinned) {
      return;
    }
    if (!commit) {
      pressMenuEverHighlightedRef.current = false;
      publishPressMenu(null);
      return;
    }
    if (current.activeIndex !== null) {
      selectPressMenuAction(current.activeIndex);
      return;
    }
    // 若用户滑入过选项又滑出菜单松手，视为取消关闭；若长按后未滑选任何选项直接松手，保留菜单进入停留态
    if (pressMenuEverHighlightedRef.current) {
      pressMenuEverHighlightedRef.current = false;
      publishPressMenu(null);
      return;
    }
    publishPressMenu({ ...current, pinned: true, activeIndex: null });
  }, [publishPressMenu, selectPressMenuAction]);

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
