import { useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, type ScrollView, type TextInput } from 'react-native';
import type { SqlExecutor } from '../../../db/types';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import {
  hapticLight,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import { centsToInputString, formatCentsToYuan } from '../../../shared/money/money';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../../accounts/rules/account-order-rules';
import { listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { countAccountUsage } from '../../accounts/usage-query';
import { buildCategoryTree } from '../../categories/rules';
import { listCategories } from '../../categories/service';
import type { Category } from '../../categories/types';
import { listQuickRecordButtons } from '../../quick-record/service';
import type { QuickRecordButtonItem } from '../../quick-record/types';
import { useCurrency } from '../../currency';
import {
  applyAmountKey,
  sanitizeAmountExpressionForCurrency,
  type AmountKey,
} from '../amount-expression';
import {
  batchRowCents,
  buildBatchInputs,
  copyBatchRow,
  createInheritedRow,
  insertRowAfter,
  isBatchRowEmpty,
  resolveBatchCategoryLabel,
  settleRowAmountExpr,
  summarizeBatchRows,
  type BatchDraftRow,
} from '../batch-rules';
import {
  EMPTY_CATEGORY_ACCOUNT_MEMORY,
  isAccountSelectableForTxType,
  resolveRememberedAccountId,
} from '../rules';
import { createTransactionsBatch, getCategoryAccountMemory } from '../service';

const UNDO_DELETE_TIMEOUT_MS = 4000;

let draftSeq = 1;
function nextDraftId(): string {
  draftSeq += 1;
  return `draft_${draftSeq}`;
}

export interface DeletedBatchRowUndo {
  row: BatchDraftRow;
  index: number;
  label: string;
}

interface UseBatchRecordParams {
  db: SqlExecutor;
  notifyChange: () => void;
  onExitBack: () => void;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  noteInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
}

/**
 * 快捷批量记账状态与事务编排 Hook：
 * 支持整批默认日期与单行独立日期覆盖、错误行自动聚焦滚动、误删草稿 4 秒撤销、
 * 一键清空确认、返回防丢失判定与多币种折算提示。
 */
export function useBatchRecord({
  db,
  notifyChange,
  onExitBack,
  scrollRef,
  noteInputRef,
}: UseBatchRecordParams) {
  const { baseCurrency, convertToBase } = useCurrency();
  const [occurredOn, setOccurredOn] = useState(getTodayIsoDate());
  const [dateTarget, setDateTarget] = useState<'default' | 'row' | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [quickItems, setQuickItems] = useState<QuickRecordButtonItem[]>([]);
  const [rows, setRows] = useState<BatchDraftRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [errorRowId, setErrorRowId] = useState<string | null>(null);
  const [deletedUndo, setDeletedUndo] = useState<DeletedBatchRowUndo | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [noteFocused, setNoteFocused] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [memory, setMemory] = useState(EMPTY_CATEGORY_ACCOUNT_MEMORY);
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});

  const rowLayoutsRef = useRef<Record<string, number>>({});
  const pendingScrollIdRef = useRef<string | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearUndoTimer = () => {
    if (undoTimerRef.current !== null) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  };

  useEffect(() => () => clearUndoTimer(), []);

  // 监听系统键盘收起（如 Android 硬件返回键收起备注键盘），及时恢复内置 4×4 计算键盘
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      setNoteFocused(false);
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [accs, cats, quick, loadedMemory, usage] = await Promise.all([
        listAccounts(db),
        listCategories(db),
        listQuickRecordButtons(db),
        getCategoryAccountMemory(db).catch(() => EMPTY_CATEGORY_ACCOUNT_MEMORY),
        countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
      ]);
      if (!active) {
        return;
      }
      const selectableAccs = accs.filter((a) => !a.isArchived && a.isSelectable);
      const expenseCandidateAccs = orderAccountsForRecording(
        selectableAccs.filter((a) => isAccountSelectableForTxType(a, 'expense')),
        usage
      );
      const activeCats = cats.filter((c) => !c.isArchived);
      setAccounts(selectableAccs);
      setAccountUsage(usage);
      setMemory(loadedMemory);
      setCategories(activeCats);
      // 模板优先，其后追加未被模板覆盖的常用推荐，均可一键追加草稿行
      setQuickItems([...quick.custom, ...quick.recommendations]);

      const defaultExpCatId =
        buildCategoryTree(activeCats.filter((c) => c.type === 'expense'))[0]?.category.id ?? '';
      const defaultAccId = resolveRememberedAccountId({
        txType: 'expense',
        categoryId: defaultExpCatId || null,
        categories: activeCats,
        accounts: expenseCandidateAccs,
        memory: loadedMemory,
      });
      const firstRow = createInheritedRow({
        newId: nextDraftId(),
        previous: null,
        fallbackCategoryId: defaultExpCatId,
        fallbackAccountId: defaultAccId,
      });
      setRows((prev) => (prev.length > 0 ? prev : [firstRow]));
      setActiveId((prev) => prev ?? firstRow.localId);
    })();
    return () => {
      active = false;
    };
  }, [db]);

  const activeRow = rows.find((r) => r.localId === activeId) ?? null;
  const activeIndex = activeRow ? rows.findIndex((r) => r.localId === activeRow.localId) : -1;

  // 账户选择浮窗顺序 = 近 90 天常用度 + 手动 sortOrder；按当前行收支类型过滤模板交易限制，
  // 已选账户始终保留（不改任何默认选中推导）
  const pickerAccounts = useMemo(() => {
    const rowType = activeRow?.type ?? 'expense';
    const filtered = accounts.filter(
      (acc) => isAccountSelectableForTxType(acc, rowType) || acc.id === activeRow?.accountId
    );
    return orderAccountsForRecording(filtered, accountUsage);
  }, [accounts, activeRow?.type, activeRow?.accountId, accountUsage]);

  const catById = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const accNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      map.set(a.id, a.name);
    }
    return map;
  }, [accounts]);

  const accCurrencyMap = useMemo(() => {
    const map = new Map<string, CurrencyCode>();
    for (const a of accounts) {
      map.set(a.id, normalizeCurrencyCode(a.currency));
    }
    return map;
  }, [accounts]);

  const accountCurrency = (accountId: string): CurrencyCode =>
    accCurrencyMap.get(accountId) ?? 'CNY';
  const rowCurrency = (row: BatchDraftRow): CurrencyCode => accountCurrency(row.accountId);

  const stats = useMemo(
    () =>
      summarizeBatchRows(rows, {
        rowCurrency: (row) => accCurrencyMap.get(row.accountId) ?? 'CNY',
        convertToBase,
      }),
    [rows, accCurrencyMap, convertToBase]
  );

  const hasMixedCurrency = useMemo(
    () =>
      rows.some((row) => {
        const cur = accCurrencyMap.get(row.accountId) ?? 'CNY';
        return cur !== baseCurrency && batchRowCents(row, cur) !== null;
      }),
    [rows, accCurrencyMap, baseCurrency]
  );

  const nonEmptyCount = useMemo(
    () => rows.filter((row) => !isBatchRowEmpty(row)).length,
    [rows]
  );
  const hasUnsavedChanges = nonEmptyCount > 0 && !committed;
  const canClearAll = rows.length >= 2 || nonEmptyCount > 0;

  // 入账成功后先让 hasUnsavedChanges 变为 false 并完成一次提交，再退出页面，防止触发返回拦截弹窗
  useEffect(() => {
    if (committed) {
      onExitBack();
    }
  }, [committed, onExitBack]);

  // 新增/复制/下一笔/报错定位产生的新焦点行自动滚入视野（点按已有行不触发滚动）
  useEffect(() => {
    const targetId = pendingScrollIdRef.current;
    if (!targetId) {
      return;
    }
    const y = rowLayoutsRef.current[targetId];
    if (y !== undefined) {
      pendingScrollIdRef.current = null;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }
  }, [activeId, rows, scrollRef]);

  const activateNewRow = (row: BatchDraftRow) => {
    pendingScrollIdRef.current = row.localId;
    setActiveId(row.localId);
  };

  const clearError = (localId?: string) => {
    setFormError(null);
    if (!localId || errorRowId === localId) {
      setErrorRowId(null);
    }
  };

  const updateRow = (localId: string, patch: Partial<BatchDraftRow>) => {
    clearError(localId);
    setRows((prev) =>
      prev.map((r) => {
        if (r.localId !== localId) {
          return r;
        }
        if (
          patch.accountId !== undefined &&
          patch.accountId !== r.accountId &&
          patch.amountExpr === undefined
        ) {
          return {
            ...r,
            ...patch,
            amountExpr: sanitizeAmountExpressionForCurrency(
              r.amountExpr,
              accountCurrency(patch.accountId)
            ),
          };
        }
        return { ...r, ...patch };
      })
    );
  };

  const dismissSystemKeyboard = () => {
    if (noteFocused) {
      noteInputRef.current?.blur();
      Keyboard.dismiss();
      setNoteFocused(false);
    }
  };

  const resolveFallbackAccountId = (txType: 'expense' | 'income'): string => {
    const candidates = orderAccountsForRecording(
      accounts.filter((a) => isAccountSelectableForTxType(a, txType)),
      accountUsage
    );
    return candidates[0]?.id ?? '';
  };

  const createEmptyDefaultRow = (): BatchDraftRow => {
    const defaultExpCatId =
      buildCategoryTree(categories.filter((c) => c.type === 'expense'))[0]?.category.id ?? '';
    const expenseCandidateAccs = orderAccountsForRecording(
      accounts.filter((a) => isAccountSelectableForTxType(a, 'expense')),
      accountUsage
    );
    const defaultAccId = resolveRememberedAccountId({
      txType: 'expense',
      categoryId: defaultExpCatId || null,
      categories,
      accounts: expenseCandidateAccs,
      memory,
    });
    return createInheritedRow({
      newId: nextDraftId(),
      previous: null,
      fallbackCategoryId: defaultExpCatId,
      fallbackAccountId: defaultAccId,
    });
  };

  const handleSelectRow = (localId: string) => {
    hapticSelection();
    dismissSystemKeyboard();
    setFormError(null);
    setActiveId(localId);
  };

  const handleRowLayout = (localId: string, y: number) => {
    rowLayoutsRef.current[localId] = y;
  };

  const appendInheritedRow = () => {
    hapticLight();
    clearError();
    dismissSystemKeyboard();
    const created = createInheritedRow({
      newId: nextDraftId(),
      previous: rows[rows.length - 1] ?? null,
      fallbackCategoryId:
        buildCategoryTree(categories.filter((c) => c.type === 'expense'))[0]?.category.id ?? '',
      fallbackAccountId: resolveFallbackAccountId('expense'),
    });
    setRows((prev) => [...prev, created]);
    activateNewRow(created);
  };

  const appendFromQuick = (item: QuickRecordButtonItem) => {
    hapticLight();
    clearError();
    dismissSystemKeyboard();
    const itemCurrency = normalizeCurrencyCode(item.currency ?? accCurrencyMap.get(item.accountId));
    const created: BatchDraftRow = {
      localId: nextDraftId(),
      type: item.type,
      amountExpr: centsToInputString(item.amountCents, itemCurrency),
      categoryId: item.categoryId,
      accountId: item.accountId,
      note: item.note || item.name,
    };
    setRows((prev) => {
      const isSingleEmpty = prev.length === 1 && isBatchRowEmpty(prev[0]!);
      return isSingleEmpty ? [created] : [...prev, created];
    });
    activateNewRow(created);
  };

  /** 完整复制指定行并插入其下一行，焦点落到副本便于改数；支持连续复制 */
  const duplicateRow = (source: BatchDraftRow) => {
    hapticLight();
    clearError();
    dismissSystemKeyboard();
    const created = copyBatchRow(source, nextDraftId());
    setRows((prev) => insertRowAfter(prev, source.localId, created));
    activateNewRow(created);
  };

  const removeRow = (localId: string) => {
    if (rows.length <= 1) {
      return;
    }
    const idx = rows.findIndex((r) => r.localId === localId);
    const target = rows[idx];
    if (!target) {
      return;
    }
    hapticLight();
    clearError(localId);
    const nextRows = rows.filter((r) => r.localId !== localId);
    setRows(nextRows);
    if (activeId === localId) {
      const neighbor = nextRows[Math.min(idx, nextRows.length - 1)];
      setActiveId(neighbor?.localId ?? null);
    }
    // 非空行提供 4 秒原位撤销，防止误删已填内容
    if (!isBatchRowEmpty(target)) {
      const cur = rowCurrency(target);
      const cents = batchRowCents(target, cur);
      const catLabel = resolveBatchCategoryLabel(categories, target.categoryId) || '草稿';
      const label =
        cents !== null ? `${catLabel} ${formatCentsToYuan(cents, cur)}` : catLabel;
      clearUndoTimer();
      setDeletedUndo({ row: target, index: idx, label });
      undoTimerRef.current = setTimeout(() => {
        undoTimerRef.current = null;
        setDeletedUndo(null);
      }, UNDO_DELETE_TIMEOUT_MS);
    }
  };

  const undoRemoveRow = () => {
    if (!deletedUndo) {
      return;
    }
    hapticSelection();
    clearUndoTimer();
    const { row: restored, index } = deletedUndo;
    setDeletedUndo(null);
    setRows((prev) => {
      const insertAt = Math.min(index, prev.length);
      return [...prev.slice(0, insertAt), restored, ...prev.slice(insertAt)];
    });
    activateNewRow(restored);
  };

  const confirmClearAll = () => {
    hapticLight();
    clearUndoTimer();
    setDeletedUndo(null);
    setConfirmClearOpen(false);
    clearError();
    dismissSystemKeyboard();
    const first = createEmptyDefaultRow();
    setRows([first]);
    setActiveId(first.localId);
  };

  const handlePressKey = (key: AmountKey) => {
    if (!activeRow) {
      return;
    }
    hapticSelection();
    const activeCurrency = rowCurrency(activeRow);
    updateRow(activeRow.localId, {
      amountExpr: applyAmountKey(activeRow.amountExpr, key, activeCurrency),
    });
  };

  /** 「下一笔」：落当前行（运算先求值）并在其后插入继承行，金额空聚焦 */
  const handleNextRow = () => {
    if (!activeRow || saving) {
      return;
    }
    const settled = settleRowAmountExpr(activeRow, rowCurrency(activeRow));
    if (settled === null) {
      hapticWarning();
      setErrorRowId(activeRow.localId);
      setFormError(`第 ${activeIndex + 1} 行金额无效，请输入大于 0 的金额`);
      return;
    }
    hapticSelection();
    dismissSystemKeyboard();
    clearError();
    const settledRow: BatchDraftRow = { ...activeRow, amountExpr: settled };
    const created = createInheritedRow({
      newId: nextDraftId(),
      previous: settledRow,
      fallbackCategoryId: '',
      fallbackAccountId: resolveFallbackAccountId(settledRow.type),
    });
    setRows((prev) =>
      insertRowAfter(
        prev.map((r) => (r.localId === settledRow.localId ? settledRow : r)),
        settledRow.localId,
        created
      )
    );
    activateNewRow(created);
  };

  const handleConfirmCategory = (type: 'expense' | 'income', categoryId: string) => {
    if (!activeRow) {
      return;
    }
    hapticSelection();
    const current = accounts.find((acc) => acc.id === activeRow.accountId);
    const eligibleAccounts = orderAccountsForRecording(
      accounts.filter((acc) => isAccountSelectableForTxType(acc, type)),
      accountUsage
    );
    const accountId =
      current && isAccountSelectableForTxType(current, type)
        ? current.id
        : resolveRememberedAccountId({
            txType: type,
            categoryId,
            categories,
            accounts: eligibleAccounts,
            memory,
          });
    updateRow(activeRow.localId, { type, categoryId, accountId });
    setCategorySheetOpen(false);
  };

  const handleSelectDate = (iso: string) => {
    if (dateTarget === 'row' && activeRow) {
      hapticSelection();
      updateRow(activeRow.localId, {
        occurredOn: iso === occurredOn ? undefined : iso,
      });
    } else if (dateTarget === 'default') {
      hapticSelection();
      setOccurredOn(iso);
    }
    setDateTarget(null);
  };

  const handleSubmitBatch = async () => {
    if (saving) {
      return;
    }
    clearError();
    const result = buildBatchInputs({ rows, occurredOn, rowCurrency });
    if (!result.ok) {
      hapticWarning();
      setFormError(result.message);
      if (result.errorLocalId) {
        setErrorRowId(result.errorLocalId);
        pendingScrollIdRef.current = result.errorLocalId;
        setActiveId(result.errorLocalId);
      }
      return;
    }
    dismissSystemKeyboard();
    setSaving(true);
    try {
      await createTransactionsBatch(db, result.inputs);
      notifyChange();
      hapticSuccess();
      setCommitted(true);
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '批量入账失败');
    } finally {
      setSaving(false);
    }
  };

  const activeCategory = activeRow ? catById.get(activeRow.categoryId) : undefined;
  const activeCategoryLabel = activeRow
    ? resolveBatchCategoryLabel(categories, activeRow.categoryId)
    : '';
  const activeAccountName = activeRow ? (accNameMap.get(activeRow.accountId) ?? '') : '';
  const activeCurrency: CurrencyCode = activeRow ? rowCurrency(activeRow) : baseCurrency;
  const activeRowDate = activeRow?.occurredOn ?? occurredOn;
  const activeHasCustomDate = Boolean(activeRow?.occurredOn && activeRow.occurredOn !== occurredOn);

  return {
    occurredOn,
    dateTarget,
    setDateTarget,
    activeRowDate,
    activeHasCustomDate,
    handleSelectDate,
    categories,
    quickItems,
    rows,
    activeId,
    errorRowId,
    activeRow,
    activeIndex,
    activeCategory,
    activeCategoryLabel,
    activeAccountName,
    pickerAccounts,
    catById,
    accNameMap,
    accCurrencyMap,
    activeCurrency,
    baseCurrency,
    hasMixedCurrency,
    stats,
    nonEmptyCount,
    hasUnsavedChanges,
    canClearAll,
    deletedUndo,
    undoRemoveRow,
    confirmClearOpen,
    setConfirmClearOpen,
    confirmClearAll,
    categorySheetOpen,
    setCategorySheetOpen,
    accountSheetOpen,
    setAccountSheetOpen,
    noteFocused,
    setNoteFocused,
    formError,
    saving,
    updateRow,
    dismissSystemKeyboard,
    handleSelectRow,
    handleRowLayout,
    appendInheritedRow,
    appendFromQuick,
    duplicateRow,
    removeRow,
    handlePressKey,
    handleNextRow,
    handleConfirmCategory,
    handleSubmitBatch,
  };
}
