import { useState } from 'react';
import type { SqlExecutor } from '../../../db/types';
import { useToast } from '../../../shared/ui/ToastProvider';
import { deleteAccountWithTransactions } from '../../transactions/service';
import { archiveAccount, restoreAccount } from '../service';
import type { Account } from '../types';

interface UseAccountManageActionsParams {
  db: SqlExecutor;
  loadedAccount: Account | null;
  notifyChange: () => void;
  onExitBack: () => void;
  onExitDeleted: () => void;
}

/**
 * 账户编辑页底部账户管理操作（归档 / 恢复 / 三重确认删除）状态与动作编排 Hook。
 */
export function useAccountManageActions({
  db,
  loadedAccount,
  notifyChange,
  onExitBack,
  onExitDeleted,
}: UseAccountManageActionsParams) {
  const { showToast } = useToast();
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [deleteFlowOpen, setDeleteFlowOpen] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  const handleArchive = async () => {
    if (!loadedAccount || archiveLoading) {
      return;
    }
    const accountId = loadedAccount.id;
    setArchiveLoading(true);
    setManageError(null);
    try {
      await archiveAccount(db, accountId);
      notifyChange();
      showToast({
        message: '已归档账户',
        actionLabel: '撤销',
        durationMs: 4500,
        onAction: async () => {
          try {
            await restoreAccount(db, accountId);
            notifyChange();
            showToast({ message: '已恢复账户', durationMs: 2200 });
          } catch (err) {
            showToast({
              message: err instanceof Error ? err.message : '恢复账户失败',
              tone: 'warning',
              durationMs: 4000,
            });
          }
        },
      });
      onExitBack();
    } catch (err) {
      const message = err instanceof Error ? err.message : '归档账户失败';
      setManageError(message);
      showToast({ message, tone: 'warning', durationMs: 4000 });
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleRestore = async () => {
    if (!loadedAccount || restoreLoading) {
      return;
    }
    setRestoreLoading(true);
    setManageError(null);
    try {
      await restoreAccount(db, loadedAccount.id);
      notifyChange();
      onExitBack();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : '恢复账户失败');
    } finally {
      setRestoreLoading(false);
    }
  };

  const handleArchiveAccountForDeleteFlow = async () => {
    if (!loadedAccount) {
      return;
    }
    const accountId = loadedAccount.id;
    await archiveAccount(db, accountId);
    notifyChange();
    showToast({
      message: '已归档账户',
      actionLabel: '撤销',
      durationMs: 4500,
      onAction: async () => {
        try {
          await restoreAccount(db, accountId);
          notifyChange();
          showToast({ message: '已恢复账户', durationMs: 2200 });
        } catch (err) {
          showToast({
            message: err instanceof Error ? err.message : '恢复账户失败',
            tone: 'warning',
            durationMs: 4000,
          });
        }
      },
    });
  };

  const handleDeleteAccount = async () => {
    if (!loadedAccount) {
      return;
    }
    await deleteAccountWithTransactions(db, loadedAccount.id);
    notifyChange();
  };

  const handleDeletedExit = () => {
    setDeleteFlowOpen(false);
    onExitDeleted();
  };

  return {
    archiveLoading,
    restoreLoading,
    deleteFlowOpen,
    setDeleteFlowOpen,
    manageError,
    setManageError,
    handleArchive,
    handleRestore,
    handleArchiveAccountForDeleteFlow,
    handleDeleteAccount,
    handleDeletedExit,
  };
}
