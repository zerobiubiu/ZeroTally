import type { SqlExecutor } from '../../../db/types';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { centsToInputString } from '../../../shared/money/money';
import { ACCOUNT_USAGE_WINDOW_DAYS } from '../../accounts/rules/account-order-rules';
import { listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { countAccountUsage } from '../../accounts/usage-query';
import { buildCategoryTree } from '../../categories/rules';
import { listCategories } from '../../categories/service';
import type { Category, CategoryTreeNode } from '../../categories/types';
import { isAccountSelectableForTxType, resolveRememberedAccountId } from '../rules';
import { getCategoryAccountMemory, getTransactionById } from '../service';
import type { CategoryAccountMemory, TransactionListItem } from '../types';
import type { RecordableTransactionType } from './RecordTopBar';

export interface RecordBootstrapResult {
  visibleAccounts: Account[];
  visibleCategories: Category[];
  accountMemory: CategoryAccountMemory;
  accountUsage: Record<string, number>;
  editingItem: TransactionListItem | null;
  initialFields?: {
    txType: RecordableTransactionType;
    amountExpr?: string;
    toAmountExpr?: string;
    existingExchangeRate?: number | null;
    categoryId?: string | null;
    accountId: string;
    toAccountId: string;
    occurredOn?: string;
    note?: string;
    counterparty?: string;
    accountLocked: boolean;
  };
}

export async function loadRecordBootstrap(
  db: SqlExecutor,
  params: {
    editId?: string;
    copyFromId?: string;
    prefilledAccountId?: string;
    prefilledType?: string;
    isFirstInit: boolean;
  },
): Promise<RecordBootstrapResult> {
  const { editId, copyFromId, prefilledAccountId, prefilledType, isFirstInit } = params;
  const sourceTxId = editId ?? copyFromId;
  const [allAccounts, allCategories, loadedTx, memory, usage] = await Promise.all([
    listAccounts(db, { includeArchived: true }),
    listCategories(db, { includeArchived: true }),
    sourceTxId ? getTransactionById(db, sourceTxId) : Promise.resolve(null),
    getCategoryAccountMemory(db),
    countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
  ]);

  const existingTx = editId ? loadedTx : null;
  const templateTx = !editId && copyFromId ? loadedTx : null;

  const visibleAccounts = allAccounts.filter(
    (acc) =>
      (!acc.isArchived && acc.isSelectable) ||
      (existingTx && (acc.id === existingTx.accountId || acc.id === existingTx.toAccountId)) ||
      (!existingTx &&
        !acc.isArchived &&
        prefilledType === 'transfer' &&
        prefilledAccountId === acc.id &&
        ((acc.templateType === 'debt' && acc.balanceCents < 0) ||
          (acc.templateType === 'lent' && acc.balanceCents > 0))),
  );

  const existingCategory = existingTx?.categoryId
    ? allCategories.find((c) => c.id === existingTx.categoryId)
    : undefined;
  const visibleCategories = allCategories.filter(
    (cat) =>
      !cat.isArchived ||
      (existingCategory &&
        (cat.id === existingCategory.id || cat.id === existingCategory.parentId)),
  );

  let initialFields: RecordBootstrapResult['initialFields'];
  if (isFirstInit) {
    if (
      existingTx &&
      existingTx.type !== 'refund' &&
      existingTx.type !== 'repayment' &&
      existingTx.type !== 'adjustment'
    ) {
      const sourceAccount = visibleAccounts.find((a) => a.id === existingTx.accountId);
      const targetAccount = visibleAccounts.find((a) => a.id === existingTx.toAccountId);
      const sourceCurrency = normalizeCurrencyCode(sourceAccount?.currency);
      const targetCurrency = normalizeCurrencyCode(targetAccount?.currency ?? sourceCurrency);
      initialFields = {
        txType: existingTx.type,
        amountExpr: centsToInputString(existingTx.amountCents, sourceCurrency),
        toAmountExpr:
          existingTx.type === 'transfer'
            ? centsToInputString(existingTx.toAmountMinor ?? existingTx.amountCents, targetCurrency)
            : undefined,
        existingExchangeRate: existingTx.exchangeRate ?? null,
        categoryId: existingTx.categoryId,
        accountId: existingTx.accountId,
        toAccountId: existingTx.toAccountId ?? '',
        occurredOn: existingTx.occurredOn,
        note: existingTx.note,
        counterparty: existingTx.counterparty,
        accountLocked: true,
      };
    } else if (
      templateTx &&
      templateTx.type !== 'refund' &&
      templateTx.type !== 'repayment' &&
      templateTx.type !== 'adjustment'
    ) {
      const copiedCategoryId =
        templateTx.categoryId && visibleCategories.some((c) => c.id === templateTx.categoryId)
          ? templateTx.categoryId
          : null;
      const rawCopiedAccount = visibleAccounts.find((a) => a.id === templateTx.accountId);
      const copiedSourceValid =
        rawCopiedAccount && isAccountSelectableForTxType(rawCopiedAccount, templateTx.type);
      const copiedSource = copiedSourceValid
        ? rawCopiedAccount.id
        : templateTx.type === 'transfer'
          ? (visibleAccounts[0]?.id ?? '')
          : resolveRememberedAccountId({
              txType: templateTx.type,
              categoryId: copiedCategoryId,
              categories: visibleCategories,
              accounts: visibleAccounts,
              memory,
            });
      const copiedTarget =
        (templateTx.toAccountId &&
          visibleAccounts.find((a) => a.id === templateTx.toAccountId)?.id) ||
        visibleAccounts.find((a) => a.id !== copiedSource)?.id ||
        '';
      const copiedSourceAccount = visibleAccounts.find((a) => a.id === copiedSource);
      const copiedTargetAccount = visibleAccounts.find((a) => a.id === copiedTarget);
      const copiedSourceCurrency = normalizeCurrencyCode(copiedSourceAccount?.currency);
      const copiedTargetCurrency = normalizeCurrencyCode(
        copiedTargetAccount?.currency ?? copiedSourceCurrency
      );
      initialFields = {
        txType: templateTx.type,
        amountExpr: centsToInputString(templateTx.amountCents, copiedSourceCurrency),
        toAmountExpr:
          templateTx.type === 'transfer'
            ? centsToInputString(templateTx.toAmountMinor ?? templateTx.amountCents, copiedTargetCurrency)
            : undefined,
        categoryId: copiedCategoryId,
        accountId: copiedSource,
        toAccountId: copiedTarget,
        occurredOn: getTodayIsoDate(),
        note: templateTx.note,
        counterparty: templateTx.counterparty,
        accountLocked: Boolean(copiedSourceValid),
      };
    } else {
      const initialType: RecordableTransactionType =
        prefilledType === 'income' || prefilledType === 'transfer' ? prefilledType : 'expense';
      const prefilledAcc = prefilledAccountId
        ? visibleAccounts.find((a) => a.id === prefilledAccountId)?.id
        : undefined;
      const prefilledUsable =
        prefilledAcc &&
        isAccountSelectableForTxType(
          visibleAccounts.find((a) => a.id === prefilledAcc)!,
          initialType,
        )
          ? prefilledAcc
          : undefined;

      let initialSource = prefilledUsable ?? '';
      if (!initialSource && initialType !== 'transfer') {
        const firstCategoryId =
          buildCategoryTree(visibleCategories.filter((c) => c.type === initialType))[0]?.category
            .id ?? null;
        initialSource = resolveRememberedAccountId({
          txType: initialType,
          categoryId: firstCategoryId,
          categories: visibleCategories,
          accounts: visibleAccounts,
          memory,
        });
      }
      if (!initialSource) {
        initialSource = visibleAccounts[0]?.id ?? '';
      }
      let initialTarget = visibleAccounts.find((a) => a.id !== initialSource)?.id ?? '';
      const prefilledAccount = visibleAccounts.find((a) => a.id === prefilledUsable);
      if (initialType === 'transfer' && prefilledAccount?.templateType === 'debt') {
        const payer = visibleAccounts.find(
          (a) => a.id !== prefilledAccount.id && isAccountSelectableForTxType(a, 'expense'),
        );
        initialTarget = prefilledAccount.id;
        initialSource = payer?.id ?? initialSource;
        if (initialSource === initialTarget) {
          initialSource = visibleAccounts.find((a) => a.id !== initialTarget)?.id ?? '';
        }
      }

      initialFields = {
        txType: initialType,
        accountId: initialSource,
        toAccountId: initialTarget,
        accountLocked: Boolean(prefilledAcc),
      };
    }
  }

  return {
    visibleAccounts,
    visibleCategories,
    accountMemory: memory,
    accountUsage: usage,
    editingItem: existingTx,
    initialFields,
  };
}

export function validateRecordSubmission(params: {
  txType: RecordableTransactionType;
  amountCents: number | null;
  maxAmountCents: number;
  occurredOnValid: boolean;
  accountId: string;
  effectiveToAccountId: string;
  effectiveCategoryId: string | null;
}): string | null {
  const {
    txType,
    amountCents,
    maxAmountCents,
    occurredOnValid,
    accountId,
    effectiveToAccountId,
    effectiveCategoryId,
  } = params;
  if (amountCents === null || amountCents <= 0) return '请输入大于 0 的金额';
  if (amountCents > maxAmountCents) return '金额超出上限';
  if (!occurredOnValid) return '日期格式无效';
  if (!accountId) return '请选择账户';
  if (txType === 'transfer') {
    if (!effectiveToAccountId || effectiveToAccountId === accountId) {
      return '转出与转入账户不能相同';
    }
  } else if (!effectiveCategoryId) {
    return '请选择分类';
  }
  return null;
}

export function resolveRepaymentSubmission(params: {
  amountExpr: string;
  evaluatedAmount: number | null;
  defaultAmountCents: number;
  maxAmountCents: number;
  isEditing: boolean;
  hasLiabilityAccount: boolean;
  hasEditingItem: boolean;
  totalDebtCents: number;
  feeInput: string;
  parsedFeeCents: number | null;
  isDirectRepayment: boolean;
  occurredOnValid: boolean;
  finalSourceId: string | null;
}): { ok: true; amountCents: number; feeCents: number } | { ok: false; error: string } {
  let amountCents: number;
  if (params.amountExpr.trim().length === 0) {
    if (params.defaultAmountCents > 0) {
      amountCents = params.defaultAmountCents;
    } else {
      return { ok: false, error: '请输入大于 0 的还款金额' };
    }
  } else {
    if (params.evaluatedAmount === null || params.evaluatedAmount <= 0) {
      return { ok: false, error: '请输入大于 0 的还款金额' };
    }
    if (params.evaluatedAmount > params.maxAmountCents) {
      return { ok: false, error: '金额超出上限' };
    }
    amountCents = params.evaluatedAmount;
  }

  if (!params.isEditing && params.hasLiabilityAccount && amountCents > params.totalDebtCents) {
    return { ok: false, error: '还款金额不能超过当前总欠款' };
  }

  let feeCents = 0;
  if (params.feeInput.trim()) {
    if (params.parsedFeeCents === null) {
      return { ok: false, error: '手续费格式无效（最多两位小数）' };
    }
    feeCents = params.parsedFeeCents;
  }
  if (feeCents > 0 && params.isDirectRepayment) {
    return { ok: false, error: '无账户直接还款不支持手续费，请先选择付款账户' };
  }
  if (!params.occurredOnValid) {
    return { ok: false, error: '还款日期格式无效' };
  }
  if (!params.isDirectRepayment && !params.finalSourceId) {
    return { ok: false, error: '请选择付款账户，或选择「无账户支出」' };
  }
  if (!params.hasLiabilityAccount && !params.hasEditingItem) {
    return { ok: false, error: '缺少目标信用账户' };
  }
  return { ok: true, amountCents, feeCents };
}

export interface RecordCategorySelectionState {
  categoryTree: CategoryTreeNode[];
  effectiveCategoryId: string | null;
  selectedCategoryInfo: { rootId: string; label: string } | null;
  effectiveExpandedRootId: string | null;
}

export function deriveRecordCategoryState(params: {
  txType: RecordableTransactionType;
  categories: Category[];
  categoryId: string | null;
  expandedRootId: string | null | undefined;
}): RecordCategorySelectionState {
  const { txType, categories, categoryId, expandedRootId } = params;
  const activeCategories = txType === 'transfer' ? [] : categories.filter((c) => c.type === txType);
  const categoryTree = buildCategoryTree(activeCategories);
  const effectiveCategoryId =
    txType === 'transfer'
      ? null
      : categoryId && activeCategories.some((c) => c.id === categoryId)
        ? categoryId
        : (categoryTree[0]?.category.id ?? null);

  let selectedCategoryInfo: { rootId: string; label: string } | null = null;
  if (effectiveCategoryId) {
    const selected = activeCategories.find((c) => c.id === effectiveCategoryId);
    if (selected) {
      if (selected.parentId) {
        const parent = activeCategories.find((c) => c.id === selected.parentId);
        selectedCategoryInfo = {
          rootId: parent ? parent.id : selected.id,
          label: parent ? `${parent.name} · ${selected.name}` : selected.name,
        };
      } else {
        selectedCategoryInfo = { rootId: selected.id, label: selected.name };
      }
    }
  }

  let effectiveExpandedRootId: string | null = null;
  if (expandedRootId === null) {
    effectiveExpandedRootId = null;
  } else if (expandedRootId !== undefined) {
    const exists = categoryTree.some(
      (n) => n.category.id === expandedRootId && n.children.length > 0,
    );
    effectiveExpandedRootId = exists ? expandedRootId : null;
  } else {
    const defaultRootId = selectedCategoryInfo?.rootId ?? categoryTree[0]?.category.id ?? null;
    if (defaultRootId) {
      const targetNode = categoryTree.find((n) => n.category.id === defaultRootId);
      effectiveExpandedRootId =
        targetNode && targetNode.children.length > 0 ? defaultRootId : null;
    }
  }

  return {
    categoryTree,
    effectiveCategoryId,
    selectedCategoryInfo,
    effectiveExpandedRootId,
  };
}
