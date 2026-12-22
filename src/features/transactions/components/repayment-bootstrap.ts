import type { SqlExecutor } from '../../../db/types';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { formatCentsPlain } from '../../../shared/money/money';
import { ACCOUNT_USAGE_WINDOW_DAYS } from '../../accounts/rules/account-order-rules';
import { getAccountById, listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { countAccountUsage } from '../../accounts/usage-query';
import {
  getCreditCycles,
  getTransactionById,
  listRepaymentFeeRows,
  type CreditCycle,
} from '../service';
import type { TransactionListItem } from '../types';

export const DIRECT_REPAYMENT_OPTION_ID = '__direct_repayment__';

export interface RepaymentBootstrapResult {
  liabilityAccount: Account | null;
  selectableAssets: Account[];
  editingItem: TransactionListItem | null;
  usageCounts: Record<string, number>;
  cycleOptions: CreditCycle[];
  initialFields?: {
    repayMode?: 'full' | 'cycle' | 'advance';
    selectedCycleDate?: string | null;
    defaultAmountCents: number;
    selectedSourceId: string;
    occurredOn: string;
    note: string;
    feeInput: string;
  };
}

export async function loadRepaymentBootstrap(
  db: SqlExecutor,
  params: {
    editId?: string;
    paramLiabilityId?: string;
    paramStatementDate?: string;
    isFirstInit: boolean;
  },
): Promise<RepaymentBootstrapResult> {
  const { editId, paramLiabilityId, paramStatementDate, isFirstInit } = params;
  const [allAccounts, loadedTx, usage] = await Promise.all([
    listAccounts(db, { includeArchived: true }),
    editId ? getTransactionById(db, editId) : Promise.resolve(null),
    countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
  ]);

  const editingItem = loadedTx && loadedTx.type === 'repayment' ? loadedTx : null;
  const resolvedLiabilityId = editingItem ? editingItem.accountId : (paramLiabilityId ?? '');
  const resolvedLiability = resolvedLiabilityId
    ? await getAccountById(db, resolvedLiabilityId)
    : null;

  const currentSourceId = editingItem ? editingItem.toAccountId : null;
  const selectableAssets = allAccounts.filter(
    (acc) =>
      acc.kind === 'asset' &&
      acc.templateType !== 'debt' &&
      acc.templateType !== 'lent' &&
      ((!acc.isArchived && acc.isSelectable) || acc.id === currentSourceId),
  );

  const cycleOptions = resolvedLiability ? await getCreditCycles(db, resolvedLiability) : [];

  if (!isFirstInit) {
    return {
      liabilityAccount: resolvedLiability,
      selectableAssets,
      editingItem,
      usageCounts: usage,
      cycleOptions,
    };
  }

  let repayMode: 'full' | 'cycle' | 'advance' | undefined;
  let selectedCycleDate: string | null | undefined;
  let defaultAmountCents = 0;
  let matchedParamCycle = false;

  if (cycleOptions.length > 0) {
    const paramCycle = paramStatementDate
      ? cycleOptions.find((o) => o.statementDate === paramStatementDate)
      : undefined;
    if (paramCycle) {
      matchedParamCycle = true;
      repayMode = 'cycle';
      selectedCycleDate = paramCycle.statementDate;
      defaultAmountCents = paramCycle.remainingCents;
    } else {
      const latestIssued = [...cycleOptions].reverse().find((o) => o.issued);
      selectedCycleDate =
        latestIssued?.statementDate ?? cycleOptions.at(-1)?.statementDate ?? null;
    }
  }

  let selectedSourceId: string;
  let occurredOn: string;
  let note: string;
  let feeInput = '';

  if (editingItem) {
    defaultAmountCents = editingItem.amountCents;
    selectedSourceId = editingItem.toAccountId ?? DIRECT_REPAYMENT_OPTION_ID;
    occurredOn = editingItem.occurredOn;
    note = editingItem.note;
    if (editingItem.toAccountId) {
      const feeRows = await listRepaymentFeeRows(db, editingItem.id);
      const feeTotal = feeRows.reduce((sum, row) => sum + row.amountCents, 0);
      const sourceAccount = allAccounts.find((acc) => acc.id === editingItem.toAccountId);
      const sourceCurrency: CurrencyCode = normalizeCurrencyCode(
        sourceAccount?.currency ?? editingItem.toAccountCurrency
      );
      feeInput = feeTotal > 0 ? formatCentsPlain(feeTotal, false, sourceCurrency) : '';
    }
  } else {
    if (!matchedParamCycle) {
      defaultAmountCents =
        resolvedLiability && resolvedLiability.balanceCents < 0
          ? Math.abs(resolvedLiability.balanceCents)
          : 0;
    }
    selectedSourceId = selectableAssets[0]?.id ?? DIRECT_REPAYMENT_OPTION_ID;
    occurredOn = getTodayIsoDate();
    note = '';
  }

  return {
    liabilityAccount: resolvedLiability,
    selectableAssets,
    editingItem,
    usageCounts: usage,
    cycleOptions,
    initialFields: {
      repayMode,
      selectedCycleDate,
      defaultAmountCents,
      selectedSourceId,
      occurredOn,
      note,
      feeInput,
    },
  };
}
