import { useState } from 'react';
import type { SqlExecutor } from '../../../db/types';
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
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [deleteFlowOpen, setDeleteFlowOpen] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  const handleArchiveConfirm = async () => {
    if (!loadedAccount || archiveLoading) {
      return;
    }
    setArchiveLoading(true);
    setArchiveError(null);
    try {
      await archiveAccount(db, loadedAccount.id);
      notifyChange();
      onExitBack();
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : '归档账户失败');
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
    await archiveAccount(db, loadedAccount.id);
    notifyChange();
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
    archiveConfirmOpen,
    setArchiveConfirmOpen,
    archiveLoading,
    archiveError,
    setArchiveError,
    restoreLoading,
    deleteFlowOpen,
    setDeleteFlowOpen,
    manageError,
    setManageError,
    handleArchiveConfirm,
    handleRestore,
    handleArchiveAccountForDeleteFlow,
    handleDeleteAccount,
    handleDeletedExit,
  };
}
