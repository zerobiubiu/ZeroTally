/**
 * 周期账单快捷入账状态机：
 * 统一承接「入账前提醒 → 二次确认 → 入账 → 撤回」流程，供周期账单页与首页快捷条复用。
 */
import { useCallback, useRef, useState } from 'react';
import type { SqlExecutor } from '../../db/types';
import { hapticSuccess, hapticWarning } from '../../shared/haptics/haptics';
import { normalizeCurrencyCode } from '../../shared/currency/currency';
import { maskSensitiveAmount } from '../security/rules';
import { useSecurity } from '../security/security-context';
import { formatCentsToYuan } from '../../shared/money/money';
import {
  getRecurringPostingWarnings,
  postFixedExpensePlan,
  postMortgageInstallment,
  undoLastRecurringPosting,
} from './service';
import type { RecurringPlan, RecurringPostingWarning } from './types';

export interface RecurringPostingToast {
  text: string;
  /** 非空时展示「撤回」入口 */
  undoPlanId?: string;
}

export function useRecurringPosting(params: {
  db: SqlExecutor;
  todayIso: string;
  onChanged: () => void;
}): {
  pending: { plan: RecurringPlan; warnings: RecurringPostingWarning[]; accountId?: string } | null;
  pickingAccountPlan: RecurringPlan | null;
  postingPlanId: string | null;
  toast: RecurringPostingToast | null;
  setToast: (toast: RecurringPostingToast | null) => void;
  requestPost: (plan: RecurringPlan, accountId?: string) => Promise<void>;
  confirmAccountPick: (accountId: string) => Promise<void>;
  cancelAccountPick: () => void;
  confirmPending: () => Promise<void>;
  cancelPending: () => void;
  undo: (planId: string) => Promise<void>;
} {
  const { db, todayIso, onChanged } = params;
  const { amountsHidden } = useSecurity();
  const [pending, setPending] = useState<{
    plan: RecurringPlan;
    warnings: RecurringPostingWarning[];
    accountId?: string;
  } | null>(null);
  const [pickingAccountPlan, setPickingAccountPlan] = useState<RecurringPlan | null>(null);
  const [postingPlanId, setPostingPlanId] = useState<string | null>(null);
  const [toast, setToast] = useState<RecurringPostingToast | null>(null);
  // 警告查询与入账之间没有渲染屏障，用同步 ref 锁防止连点造成同月两笔
  const busyRef = useRef(false);

  const post = useCallback(
    async (plan: RecurringPlan, overrideAccountId?: string) => {
      if (busyRef.current) {
        return;
      }
      busyRef.current = true;
      setPostingPlanId(plan.id);
      try {
        const result =
          plan.kind === 'mortgage'
            ? await postMortgageInstallment(db, plan.id, todayIso, 'manual', overrideAccountId)
            : await postFixedExpensePlan(
                db,
                plan.id,
                todayIso,
                undefined,
                'manual',
                overrideAccountId
              );
        onChanged();
        hapticSuccess();
        const txCurrency = normalizeCurrencyCode(result.transaction.currency);
        const switchHint = result.switchedAccount
          ? `（${result.switchedAccount.fromName}不足，已从 ${result.switchedAccount.toName} 扣款）`
          : '';
        setToast({
          text: `已记账：${plan.name} ${maskSensitiveAmount(formatCentsToYuan(result.transaction.amountCents, txCurrency), amountsHidden)}${switchHint}`,
          undoPlanId: plan.id,
        });
      } catch (err) {
        hapticWarning();
        setToast({ text: err instanceof Error ? err.message : '入账失败' });
      } finally {
        busyRef.current = false;
        setPostingPlanId(null);
      }
    },
    [amountsHidden, db, onChanged, todayIso]
  );

  const requestPost = useCallback(
    async (plan: RecurringPlan, accountId?: string) => {
      if (
        busyRef.current ||
        postingPlanId ||
        (plan.kind !== 'mortgage' && plan.kind !== 'fixed_expense')
      ) {
        return;
      }
      if (plan.deductMode === 'manual' && !accountId) {
        setPickingAccountPlan(plan);
        return;
      }
      busyRef.current = true;
      const warnings = await getRecurringPostingWarnings(db, plan, todayIso, accountId).finally(
        () => {
          busyRef.current = false;
        }
      );
      if (warnings.length > 0) {
        setPending({ plan, warnings, accountId });
        return;
      }
      await post(plan, accountId);
    },
    [db, post, postingPlanId, todayIso]
  );

  const confirmAccountPick = useCallback(
    async (accountId: string) => {
      const target = pickingAccountPlan;
      setPickingAccountPlan(null);
      if (!target) {
        return;
      }
      await requestPost(target, accountId);
    },
    [pickingAccountPlan, requestPost]
  );

  const cancelAccountPick = useCallback(() => setPickingAccountPlan(null), []);

  const confirmPending = useCallback(async () => {
    if (!pending) {
      return;
    }
    const { plan, accountId } = pending;
    setPending(null);
    await post(plan, accountId);
  }, [pending, post]);

  const cancelPending = useCallback(() => setPending(null), []);

  const undo = useCallback(
    async (planId: string) => {
      try {
        const result = await undoLastRecurringPosting(db, planId);
        onChanged();
        hapticSuccess();
        setToast({
          text: result.transactionRemoved
            ? '已撤回本期入账，账户余额与房贷剩余期数已恢复'
            : '入账流水已不存在，已恢复本期未入账状态',
        });
      } catch (err) {
        hapticWarning();
        setToast({ text: err instanceof Error ? err.message : '撤回失败' });
      }
    },
    [db, onChanged]
  );

  return {
    pending,
    pickingAccountPlan,
    postingPlanId,
    toast,
    setToast,
    requestPost,
    confirmAccountPick,
    cancelAccountPick,
    confirmPending,
    cancelPending,
    undo,
  };
}