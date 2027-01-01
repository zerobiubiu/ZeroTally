/**
 * 快捷记账面板数据加载与业务操作 Hook：
 * - 统一管理快捷模板、常用推荐、分类、账户与近 90 天使用频次查询
 * - 编排一秒入账、3 秒原地撤销倒计时（防重排）、长按微调持久化、推荐转常驻及模板增删改与排序
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDatabase } from '../../../db/database-context';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import {
  hapticLight,
  hapticLongAlert,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../../accounts/rules/account-order-rules';
import { listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { countAccountUsage } from '../../accounts/usage-query';
import { listCategories } from '../../categories/service';
import type { Category } from '../../categories/types';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { isAccountSelectableForTxType } from '../../transactions/rules';
import { deleteTransaction } from '../../transactions/service';
import type { QuickScrubAxis } from '../scrub-rules';
import {
  createQuickTemplate,
  deleteQuickTemplate,
  executeQuickRecord,
  listQuickRecordButtons,
  reorderQuickTemplates,
  updateQuickTemplate,
} from '../service';
import type { CreateQuickTemplateInput, QuickRecordButtonItem } from '../types';
import { QUICK_UNDO_DURATION_MS, type QuickCardUndoState } from './QuickRecordTile';

export interface QuickBannerToast {
  text: string;
}

export function useQuickRecordSheetData(mounted: boolean) {
  const { amountsHidden } = useSecurity();
  const { db, revision, notifyChange } = useDatabase();

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [items, setItems] = useState<QuickRecordButtonItem[]>([]);
  const [recommendations, setRecommendations] = useState<QuickRecordButtonItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [undoCards, setUndoCards] = useState<Record<string, QuickCardUndoState>>({});
  const [bannerToast, setBannerToast] = useState<QuickBannerToast | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingReloadAfterUndoRef = useRef(false);

  const orderedAccounts = useMemo(
    () => orderAccountsForRecording(accounts, usageMap),
    [accounts, usageMap]
  );
  const activeAccounts = useMemo(
    () => orderedAccounts.filter((a) => !a.isArchived && a.isSelectable),
    [orderedAccounts]
  );
  const activeExpenseAccounts = useMemo(
    () => activeAccounts.filter((a) => isAccountSelectableForTxType(a, 'expense')),
    [activeAccounts]
  );
  const activeIncomeAccounts = useMemo(
    () => activeAccounts.filter((a) => isAccountSelectableForTxType(a, 'income')),
    [activeAccounts]
  );

  const reloadData = useCallback(async () => {
    const sinceIso = shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS);
    const [buttonData, allCats, allAccs, usage] = await Promise.all([
      listQuickRecordButtons(db),
      listCategories(db),
      listAccounts(db),
      countAccountUsage(db, sinceIso),
    ]);
    if (!isMountedRef.current) {
      return;
    }
    setItems(buttonData.custom);
    setRecommendations(buttonData.recommendations);
    setCategories(allCats);
    setAccounts(allAccs);
    setUsageMap(usage);
    setLoading(false);
  }, [db]);

  useEffect(() => {
    if (!mounted) {
      return;
    }
    // 3 秒原地撤销倒计时期间暂缓重排网格与推荐顺序，避免目标撤销卡从用户指尖跳走
    if (Object.keys(undoTimersRef.current).length > 0) {
      pendingReloadAfterUndoRef.current = true;
      return;
    }
    let active = true;
    void (async () => {
      const sinceIso = shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS);
      const [buttonData, allCats, allAccs, usage] = await Promise.all([
        listQuickRecordButtons(db),
        listCategories(db),
        listAccounts(db),
        countAccountUsage(db, sinceIso),
      ]);
      if (!active) {
        return;
      }
      pendingReloadAfterUndoRef.current = false;
      setItems(buttonData.custom);
      setRecommendations(buttonData.recommendations);
      setCategories(allCats);
      setAccounts(allAccs);
      setUsageMap(usage);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [db, mounted, revision]);

  const clearAllUndoTimers = useCallback(() => {
    for (const timer of Object.values(undoTimersRef.current)) {
      clearTimeout(timer);
    }
    undoTimersRef.current = {};
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      clearAllUndoTimers();
    };
  }, [clearAllUndoTimers]);

  const resetTransientState = useCallback(() => {
    clearAllUndoTimers();
    setUndoCards({});
    setActionError(null);
  }, [clearAllUndoTimers]);

  const showToast = useCallback((toast: QuickBannerToast) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setBannerToast(toast);
    toastTimerRef.current = setTimeout(() => {
      setBannerToast(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const handleQuickTap = useCallback(
    async (item: QuickRecordButtonItem) => {
      if (recordingId) {
        return;
      }
      setRecordingId(item.id);
      setActionError(null);
      try {
        const created = await executeQuickRecord(db, item);
        // 先登记撤销计时器再通知刷新，确保 3 秒撤销窗口内不会重排推荐卡片位置
        if (undoTimersRef.current[item.id]) {
          clearTimeout(undoTimersRef.current[item.id]);
        }
        undoTimersRef.current[item.id] = setTimeout(() => {
          delete undoTimersRef.current[item.id];
          setUndoCards((prev) => {
            if (!(item.id in prev)) {
              return prev;
            }
            const next = { ...prev };
            delete next[item.id];
            return next;
          });
          if (
            pendingReloadAfterUndoRef.current &&
            Object.keys(undoTimersRef.current).length === 0
          ) {
            pendingReloadAfterUndoRef.current = false;
            void reloadData();
          }
        }, QUICK_UNDO_DURATION_MS);

        // 输入轻震动，原卡片原地变身为 3 秒圆环倒计时撤销卡片
        hapticLight();
        setUndoCards((prev) => ({
          ...prev,
          [item.id]: {
            txId: created.id,
            startedAt: Date.now(),
            amountCents: item.amountCents,
            type: item.type,
          },
        }));
        notifyChange();
      } catch (err) {
        hapticWarning();
        setActionError(err instanceof Error ? err.message : '快捷记账失败');
      } finally {
        setRecordingId(null);
      }
    },
    [db, notifyChange, recordingId, reloadData]
  );

  const handleUndoCardTap = useCallback(
    async (item: QuickRecordButtonItem, txId: string) => {
      if (recordingId) {
        return;
      }
      if (undoTimersRef.current[item.id]) {
        clearTimeout(undoTimersRef.current[item.id]);
        delete undoTimersRef.current[item.id];
      }
      setRecordingId(item.id);
      setActionError(null);
      try {
        await deleteTransaction(db, txId);
        // 撤回长震动提醒，与轻震动输入形成清晰体感区分
        hapticLongAlert();
        setUndoCards((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        notifyChange();
      } catch (err) {
        hapticWarning();
        setActionError(err instanceof Error ? err.message : '撤销失败');
      } finally {
        setRecordingId(null);
      }
    },
    [db, notifyChange, recordingId]
  );

  // 单卡长按滑动结束：若金额或账户有变更则直接持久化保存（推荐项自动保存为自定义快捷卡）
  const handleScrubEnd = useCallback(
    async (
      item: QuickRecordButtonItem,
      result: { axis: QuickScrubAxis; amountCents: number; accountId: string }
    ) => {
      if (result.axis === 'none') {
        return;
      }
      const changed =
        result.amountCents !== item.amountCents || result.accountId !== item.accountId;
      if (!changed) {
        return;
      }

      setActionError(null);
      try {
        const nextPayload: CreateQuickTemplateInput = {
          name: item.name.trim().slice(0, 12),
          type: item.type,
          amountCents: result.amountCents,
          categoryId: item.categoryId,
          accountId: result.accountId,
          note: '',
        };
        if (item.source === 'template') {
          await updateQuickTemplate(db, item.id, nextPayload);
        } else {
          await createQuickTemplate(db, nextPayload);
        }
        hapticSuccess();
        notifyChange();
        await reloadData();
        const nextAccount = activeAccounts.find((a) => a.id === result.accountId);
        const accName = nextAccount?.name ?? item.accountName;
        const sign = item.type === 'expense' ? '-' : '+';
        const resultCurrency = normalizeCurrencyCode(nextAccount?.currency ?? item.currency);
        showToast({
          text:
            result.axis === 'amount'
              ? `已调金额 · ${item.name} ${maskSensitiveAmount(`${sign}${formatCentsToYuan(result.amountCents, resultCurrency)}`, amountsHidden)}`
              : `已切账户 · ${item.name} · ${accName}`,
        });
      } catch (err) {
        hapticWarning();
        setActionError(err instanceof Error ? err.message : '保存微调失败');
      }
    },
    [activeAccounts, amountsHidden, db, notifyChange, reloadData, showToast]
  );

  // 常用推荐「常驻」：把高频记账模式一键固化为自定义快捷模板（名称取分类名），随后该项因被覆盖自动退出推荐区
  const handlePromoteRecommendation = useCallback(
    async (item: QuickRecordButtonItem) => {
      if (recordingId || promotingId) {
        return;
      }
      setPromotingId(item.id);
      setActionError(null);
      try {
        const safeName = item.name.trim().slice(0, 12);
        await createQuickTemplate(db, {
          name: safeName,
          type: item.type,
          amountCents: item.amountCents,
          categoryId: item.categoryId,
          accountId: item.accountId,
          note: '',
        });
        hapticSuccess();
        notifyChange();
        await reloadData();
        showToast({ text: `已常驻 · ${safeName}` });
      } catch (err) {
        hapticWarning();
        setActionError(err instanceof Error ? err.message : '转为常驻失败');
      } finally {
        setPromotingId(null);
      }
    },
    [db, notifyChange, promotingId, recordingId, reloadData, showToast]
  );

  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const handleSaveOrder = useCallback(
    async (fromIndex: number, toIndex: number): Promise<boolean> => {
      const previous = itemsRef.current;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= previous.length ||
        toIndex >= previous.length
      ) {
        return false;
      }
      const next = [...previous];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) {
        return false;
      }
      next.splice(toIndex, 0, moved);

      // 乐观更新避免松手闪回旧槽位，写入失败时立即回滚并提示重试
      setItems(next);
      setSavingOrder(true);
      setActionError(null);
      try {
        await reorderQuickTemplates(db, next.map((item) => item.id));
        notifyChange();
        // 松手落座时已触发 hapticDrop，落库成功不再补震避免单次换位连震两下
        showToast({ text: '已保存卡片顺序' });
        return true;
      } catch {
        setItems(previous);
        hapticWarning();
        setActionError('顺序未保存，请重试');
        return false;
      } finally {
        setSavingOrder(false);
      }
    },
    [db, notifyChange, showToast]
  );

  const handleSaveTemplate = useCallback(
    async (input: CreateQuickTemplateInput, editingId?: string) => {
      if (editingId) {
        await updateQuickTemplate(db, editingId, input);
      } else {
        await createQuickTemplate(db, input);
      }
      notifyChange();
      await reloadData();
    },
    [db, notifyChange, reloadData]
  );

  const handleDeleteTemplate = useCallback(
    async (editingId: string) => {
      const targetName = itemsRef.current.find((item) => item.id === editingId)?.name;
      await deleteQuickTemplate(db, editingId);
      notifyChange();
      await reloadData();
      if (targetName) {
        showToast({ text: `已删除 · ${targetName}` });
      }
    },
    [db, notifyChange, reloadData, showToast]
  );

  return {
    items,
    recommendations,
    categories,
    orderedAccounts,
    activeExpenseAccounts,
    activeIncomeAccounts,
    loading,
    promotingId,
    savingOrder,
    recordingId,
    undoCards,
    bannerToast,
    actionError,
    resetTransientState,
    handleQuickTap,
    handleUndoCardTap,
    handleScrubEnd,
    handlePromoteRecommendation,
    handleSaveOrder,
    handleSaveTemplate,
    handleDeleteTemplate,
  };
}
