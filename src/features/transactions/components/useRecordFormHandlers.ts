import React from 'react';
import { Keyboard } from 'react-native';
import { buildCategoryTree } from '../../categories/rules';
import type { Account } from '../../accounts/types';
import type { Category } from '../../categories/types';
import { MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import { hapticSelection, hapticWarning } from '../../../shared/haptics/haptics';
import {
  applyAmountKey,
  centsToAmountExpression,
  evaluateAmountExpression,
  type AmountKey,
} from '../amount-expression';
import {
  isAccountSelectableForTxType,
  resolveRememberedAccountId,
} from '../rules';
import type { CategoryAccountMemory } from '../types';
import type { RecordableTransactionType } from './RecordTopBar';
import type { TransferSlot } from './TransferRoutePanel';

export interface UseRecordFormHandlersParams {
  txType: RecordableTransactionType;
  setTxType: (type: RecordableTransactionType) => void;
  activeTransferSlot: TransferSlot;
  setActiveTransferSlot: (slot: TransferSlot) => void;
  accountId: string;
  setAccountId: React.Dispatch<React.SetStateAction<string>>;
  effectiveToAccountId: string;
  setToAccountId: React.Dispatch<React.SetStateAction<string>>;
  amountExpr: string;
  setAmountExpr: React.Dispatch<React.SetStateAction<string>>;
  categoryId: string | null;
  setCategoryId: (id: string | null) => void;
  setExpandedRootId: (id: string | null | undefined) => void;
  setAccountLocked: (locked: boolean) => void;
  accountLocked: boolean;
  isEditing: boolean;
  prefilledAccountId: string | undefined;
  categories: Category[];
  accounts: Account[];
  accountMemory: CategoryAccountMemory;
  formError: string | null;
  setFormError: (error: string | null) => void;
}

/** 记一笔表单交互处理：类型切换、分类/账户选择、转账互换与计算键盘表达式 */
export function useRecordFormHandlers({
  txType,
  setTxType,
  activeTransferSlot,
  setActiveTransferSlot,
  accountId,
  setAccountId,
  effectiveToAccountId,
  setToAccountId,
  amountExpr,
  setAmountExpr,
  setCategoryId,
  setExpandedRootId,
  setAccountLocked,
  accountLocked,
  isEditing,
  prefilledAccountId,
  categories,
  accounts,
  accountMemory,
  formError,
  setFormError,
}: UseRecordFormHandlersParams) {
  const handleSwapTransferAccounts = () => {
    if (!accountId || !effectiveToAccountId) return;
    const prevFrom = accountId;
    setAccountId(effectiveToAccountId);
    setToAccountId(prevFrom);
    setFormError(null);
  };

  const handleSelectTxType = (nextType: RecordableTransactionType) => {
    Keyboard.dismiss();
    if (nextType === txType) return;
    hapticSelection();
    setTxType(nextType);
    setExpandedRootId(undefined);
    setFormError(null);

    if (nextType === 'transfer') {
      setActiveTransferSlot('source');
    } else {
      const nextDefaultCategoryId =
        buildCategoryTree(categories.filter((c) => c.type === nextType))[0]?.category.id ?? null;
      setCategoryId(nextDefaultCategoryId);

      if (!isEditing && !prefilledAccountId) {
        setAccountLocked(false);
        const rememberedAccountId = resolveRememberedAccountId({
          txType: nextType,
          categoryId: nextDefaultCategoryId,
          categories,
          accounts,
          memory: accountMemory,
        });
        if (rememberedAccountId) setAccountId(rememberedAccountId);
      }
      setAccountId((prev) => {
        const current = accounts.find((a) => a.id === prev);
        if (current && isAccountSelectableForTxType(current, nextType)) return prev;
        return accounts.find((a) => isAccountSelectableForTxType(a, nextType))?.id ?? prev;
      });
    }
  };

  const handleSelectCategory = (pickedCategoryId: string) => {
    Keyboard.dismiss();
    setCategoryId(pickedCategoryId);
    if (formError) setFormError(null);
    if (!accountLocked && txType !== 'transfer') {
      const rememberedAccountId = resolveRememberedAccountId({
        txType,
        categoryId: pickedCategoryId,
        categories,
        accounts,
        memory: accountMemory,
      });
      if (rememberedAccountId && rememberedAccountId !== accountId) {
        setAccountId(rememberedAccountId);
      }
    }
  };

  const handleSelectKeypadAccount = (pickedId: string) => {
    if (txType === 'transfer') {
      if (activeTransferSlot === 'source') {
        if (pickedId === effectiveToAccountId) handleSwapTransferAccounts();
        else {
          setAccountId(pickedId);
          setFormError(null);
        }
      } else if (pickedId === accountId) {
        handleSwapTransferAccounts();
      } else {
        setToAccountId(pickedId);
        setFormError(null);
      }
      return;
    }
    setAccountId(pickedId);
    setAccountLocked(true);
    setFormError(null);
  };

  const handlePressKey = (key: AmountKey) => {
    setAmountExpr((prev) => applyAmountKey(prev, key));
    if (formError) setFormError(null);
  };

  const handleEvaluateExpression = () => {
    const result = evaluateAmountExpression(amountExpr);
    if (result === null || result <= 0) {
      hapticWarning();
      setFormError('计算结果须大于 0');
      return;
    }
    if (result > MAX_AMOUNT_CENTS) {
      hapticWarning();
      setFormError('金额超出上限');
      return;
    }
    setAmountExpr(centsToAmountExpression(result));
    setFormError(null);
  };

  return {
    handleSwapTransferAccounts,
    handleSelectTxType,
    handleSelectCategory,
    handleSelectKeypadAccount,
    handlePressKey,
    handleEvaluateExpression,
  };
}
