import {
  convertMinorUnits,
  isValidExchangeRate,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { isValidIsoDate } from '../../shared/date/date';
import {
  MAX_AMOUNT_CENTS,
  formatCompactCurrencyAmount,
} from '../../shared/money/money';
import { isTransferOnlyTemplate } from '../accounts/rules';
import type { Account, AccountTemplateType } from '../accounts/types';
import type { Category } from '../categories/types';
import type {
  AdjustmentKind,
  BalanceDelta,
  CategoryAccountMemory,
  CreateRepaymentInput,
  CreateTransactionInput,
  DailyTransactionSection,
  MonthlySummary,
  Transaction,
  TransactionListItem,
  UpdateRefundInput,
  UpdateRepaymentInput,
} from './types';

export const MAX_TRANSACTION_NOTE_LENGTH = 120;

/**
 * 明细行左下时间槽：created_at 与 occurred_on 的本地日期一致时显示 HH:mm；
 * 跨日补记或时间非法时显示「补记」。
 */
export function formatLocalTimeOrBackdate(occurredOn: string, createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return '补记';
  }
  const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
  if (localDate !== occurredOn) {
    return '补记';
  }
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 退款副文案的紧凑金额：整数主单位省略小数，否则保留标准小数位。 */
export function formatCompactYuan(
  cents: number,
  currency: CurrencyCode = 'CNY'
): string {
  return formatCompactCurrencyAmount(cents, currency);
}

/** 交易原币（缺省兼容 CNY） */
export function resolveTransactionCurrency(tx: { currency?: CurrencyCode }): CurrencyCode {
  return normalizeCurrencyCode(tx.currency);
}

/** 把交易原币金额折算为基准币最小单位（rateToBase：1 原币 = X 基准币） */
export function convertTransactionAmountToBase(
  amountMinor: number,
  currency: CurrencyCode,
  baseCurrency: CurrencyCode,
  rateToBase: number
): number {
  return convertMinorUnits(amountMinor, currency, baseCurrency, rateToBase);
}

/** 调账子类型中文展示标签 */
export function formatAdjustmentKindLabel(kind: AdjustmentKind | null | undefined): string {
  switch (kind) {
    case 'settle':
      return '平账';
    case 'interest':
      return '利息入账';
    case 'opening':
      return '期初余额';
    default:
      return '调账';
  }
}

/** 手续费支出流水的默认备注（与还款记录经 feeOfId 关联，备注可自由修改） */
export const REPAYMENT_FEE_NOTE = '还款手续费';

export const MAX_COUNTERPARTY_LENGTH = 40;

function normalizeCounterparty(value: string | undefined): string {
  const counterparty = (value ?? '').trim();
  if (counterparty.length > MAX_COUNTERPARTY_LENGTH) {
    throw new Error(`对方名称不能超过 ${MAX_COUNTERPARTY_LENGTH} 个字符`);
  }
  return counterparty;
}

/**
 * 计算删除一批流水时必须连带清除的全部记录：
 * 原支出的退款、还款的手续费，以及手续费自身的退款（逐层展开直到不再新增）。
 */
export function collectCascadeRemovals(
  all: readonly Transaction[],
  isSeed: (item: Transaction) => boolean
): Transaction[] {
  const removed = new Map(all.filter(isSeed).map((item) => [item.id, item]));
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of all) {
      const parentId = item.refundOfId ?? item.feeOfId;
      if (parentId !== null && removed.has(parentId) && !removed.has(item.id)) {
        removed.set(item.id, item);
        grew = true;
      }
    }
  }
  return [...removed.values()];
}

export interface CounterpartyBalance {
  /** 对方名称；空串表示未归属 */
  counterparty: string;
  balanceCents: number;
}

/** 按对方拆分欠款 / 借出账户余额：转账对方优先，余下差额（期初、平账）归入账户默认对方 */
export function splitBalanceByCounterparty(
  account: Pick<Account, 'id' | 'balanceCents' | 'counterparty'>,
  transactions: readonly Transaction[]
): CounterpartyBalance[] {
  const fallback = account.counterparty ?? '';
  const byName = new Map<string, number>();
  let residual = account.balanceCents;
  for (const item of transactions) {
    for (const delta of computeBalanceDeltas(item)) {
      if (delta.accountId === account.id) {
        const name = item.counterparty || fallback;
        byName.set(name, (byName.get(name) ?? 0) + delta.deltaCents);
        residual -= delta.deltaCents;
      }
    }
  }
  if (residual !== 0) {
    byName.set(fallback, (byName.get(fallback) ?? 0) + residual);
  }
  return [...byName.entries()]
    .filter(([, balanceCents]) => balanceCents !== 0)
    .map(([counterparty, balanceCents]) => ({ counterparty, balanceCents }))
    .sort((a, b) => Math.abs(b.balanceCents) - Math.abs(a.balanceCents));
}

/** 物理删除顺序：先退款、再手续费、最后其余，满足自引用外键 */
export function sortForDeletion(items: readonly Transaction[]): Transaction[] {
  const rank = (item: Transaction) => (item.refundOfId ? 0 : item.feeOfId ? 1 : 2);
  return [...items].sort((a, b) => rank(a) - rank(b));
}

/** 手续费校验：>= 0 整数分且不超上限；> 0 必须有付款来源账户（无账户直接还款无处扣费） */
export function validateRepaymentFeeCents(
  feeCents: number | null | undefined,
  sourceAccountId: string | null
): number {
  const fee = feeCents ?? 0;
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > MAX_AMOUNT_CENTS) {
    throw new Error('还款手续费须为不小于 0 的有效金额');
  }
  if (fee > 0 && !sourceAccountId) {
    throw new Error('无账户直接还款不支持手续费，请先选择付款账户');
  }
  return fee;
}

/**
 * 账户模板交易限制（服务边界强制，纯函数）：
 * - debt / lent 虚拟账户：只可转账（两端均可），禁支出 / 收入 / 退款入账 / 还款（目标与来源均禁）；
 * - investment：禁支出（含还款手续费；理财本金只随转账 / 平账变动），收入 / 转账 / 退款 / 还款来源允许；
 * - 平账（settle / adjust）不受此限制——它是余额校准通道（利息入账走平账）。
 * 返回错误文案；null 表示允许。
 */
export function checkAccountTransactionRestriction(params: {
  templateType: AccountTemplateType;
  accountName: string;
  txType: 'expense' | 'income' | 'transfer' | 'refund' | 'repayment';
  role: 'account' | 'transferTarget' | 'repaymentSource';
}): string | null {
  const { templateType, accountName, txType, role } = params;
  if (isTransferOnlyTemplate(templateType)) {
    if (txType !== 'transfer') {
      const label = templateType === 'debt' ? '欠款' : '借出';
      return `「${accountName}」为${label}虚拟账户，仅支持转账，利息等变动请使用平账`;
    }
    return null;
  }
  if (templateType === 'investment' && txType === 'expense' && role === 'account') {
    return `「${accountName}」为投资理财账户，不支持直接支出，请使用转账或平账`;
  }
  return null;
}

/** 账户条过滤口径：当前记账类型下该账户是否可选（transfer 两端保留全部；其余剔除 debt / lent，expense 再剔除 investment） */
export function isAccountSelectableForTxType(
  account: Pick<Account, 'templateType'>,
  txType: 'expense' | 'income' | 'transfer' | 'refund' | 'repayment'
): boolean {
  if (txType === 'transfer') {
    return true;
  }
  if (isTransferOnlyTemplate(account.templateType)) {
    return false;
  }
  if (txType === 'expense' && account.templateType === 'investment') {
    return false;
  }
  return true;
}

export function normalizeRepaymentInput(input: CreateRepaymentInput): CreateRepaymentInput {
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_AMOUNT_CENTS
  ) {
    throw new Error('请输入大于 0 且在有效范围内的还款金额');
  }

  if (!isValidIsoDate(input.occurredOn)) {
    throw new Error('还款日期格式无效，应为 YYYY-MM-DD');
  }

  const liabilityAccountId = input.liabilityAccountId.trim();
  if (!liabilityAccountId) {
    throw new Error('缺少需要还款的负债账户');
  }

  const sourceAccountId =
    input.sourceAccountId && input.sourceAccountId.trim().length > 0
      ? input.sourceAccountId.trim()
      : null;
  if (sourceAccountId && sourceAccountId === liabilityAccountId) {
    throw new Error('付款账户与还款负债账户不能相同');
  }

  const note = (input.note ?? '').trim();
  if (note.length > MAX_TRANSACTION_NOTE_LENGTH) {
    throw new Error(`备注不能超过 ${MAX_TRANSACTION_NOTE_LENGTH} 个字符`);
  }

  const cycleStatementDate = input.cycleStatementDate ?? null;
  if (cycleStatementDate !== null && !isValidIsoDate(cycleStatementDate)) {
    throw new Error('还款账期格式无效');
  }

  if (input.exchangeRate !== undefined && !isValidExchangeRate(input.exchangeRate)) {
    throw new Error('汇率无效，请输入大于 0 的有效汇率');
  }
  if (input.toAmountMinor !== undefined) {
    if (
      !Number.isSafeInteger(input.toAmountMinor) ||
      input.toAmountMinor <= 0 ||
      input.toAmountMinor > MAX_AMOUNT_CENTS
    ) {
      throw new Error('付款账户扣款金额无效');
    }
  }
  return {
    liabilityAccountId,
    sourceAccountId,
    amountCents: input.amountCents,
    exchangeRate: input.exchangeRate,
    toAmountMinor: input.toAmountMinor,
    occurredOn: input.occurredOn,
    note,
    feeCents: validateRepaymentFeeCents(input.feeCents, sourceAccountId),
    cycleStatementDate,
  };
}

export function normalizeUpdateRepaymentInput(
  liabilityAccountId: string,
  input: UpdateRepaymentInput
): CreateRepaymentInput {
  return normalizeRepaymentInput({
    liabilityAccountId,
    sourceAccountId: input.sourceAccountId,
    amountCents: input.amountCents,
    exchangeRate: input.exchangeRate,
    toAmountMinor: input.toAmountMinor,
    occurredOn: input.occurredOn,
    note: input.note,
    feeCents: input.feeCents,
    cycleStatementDate: input.cycleStatementDate,
  });
}

export function normalizeRefundInput(input: UpdateRefundInput): UpdateRefundInput {
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_AMOUNT_CENTS
  ) {
    throw new Error('请输入大于 0 且在有效范围内的退款金额');
  }

  if (!isValidIsoDate(input.occurredOn)) {
    throw new Error('退款日期格式无效，应为 YYYY-MM-DD');
  }

  if (!input.accountId.trim()) {
    throw new Error('请选择退款入账账户');
  }

  const note = (input.note ?? '').trim();
  if (note.length > MAX_TRANSACTION_NOTE_LENGTH) {
    throw new Error(`备注不能超过 ${MAX_TRANSACTION_NOTE_LENGTH} 个字符`);
  }

  if (input.exchangeRate !== undefined && !isValidExchangeRate(input.exchangeRate)) {
    throw new Error('汇率无效，请输入大于 0 的有效汇率');
  }
  return {
    amountCents: input.amountCents,
    accountId: input.accountId,
    exchangeRate: input.exchangeRate,
    occurredOn: input.occurredOn,
    note,
  };
}

export function normalizeTransactionInput(input: CreateTransactionInput): CreateTransactionInput {
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_AMOUNT_CENTS
  ) {
    throw new Error('请输入大于 0 且在有效范围内的金额');
  }

  if (!isValidIsoDate(input.occurredOn)) {
    throw new Error('交易日期格式无效，应为 YYYY-MM-DD');
  }

  if (!input.accountId.trim()) {
    throw new Error('请选择账户');
  }

  const note = (input.note ?? '').trim();
  if (note.length > MAX_TRANSACTION_NOTE_LENGTH) {
    throw new Error(`备注不能超过 ${MAX_TRANSACTION_NOTE_LENGTH} 个字符`);
  }
  if (input.exchangeRate !== undefined && !isValidExchangeRate(input.exchangeRate)) {
    throw new Error('汇率无效，请输入大于 0 的有效汇率');
  }
  if (input.toAmountMinor !== undefined && input.type !== 'transfer') {
    throw new Error('仅转账支持转入账户金额');
  }
  if (input.toAmountMinor !== undefined) {
    if (
      !Number.isSafeInteger(input.toAmountMinor) ||
      input.toAmountMinor <= 0 ||
      input.toAmountMinor > MAX_AMOUNT_CENTS
    ) {
      throw new Error('转入金额无效');
    }
  }

  if (input.type === 'transfer') {
    if (!input.toAccountId || !input.toAccountId.trim()) {
      throw new Error('请选择转入账户');
    }
    if (input.toAccountId === input.accountId) {
      throw new Error('转出账户与转入账户不能相同');
    }
    return {
      ...input,
      categoryId: null,
      toAccountId: input.toAccountId,
      note,
      counterparty: normalizeCounterparty(input.counterparty),
    };
  }

  if (!input.categoryId || !input.categoryId.trim()) {
    throw new Error('请选择收支分类');
  }

  return {
    ...input,
    categoryId: input.categoryId,
    toAccountId: null,
    toAmountMinor: undefined,
    note,
    counterparty: '',
  };
}

/**
 * 权威余额联动规则：根据交易类型与金额计算受影响账户的余额增量。
 * - expense：支出账户扣减 amountCents
 * - income：收入账户增加 amountCents
 * - refund：退款入账账户增加 amountCents（资金退回）
 * - transfer：转出账户扣减 amountCents，转入账户增加 amountCents
 * - repayment：负债账户（accountId）增加 amountCents（欠款减少）；若指定付款来源资产账户（toAccountId），同时扣减该资产账户 amountCents
 * - adjustment：账户按有符号 adjustmentDeltaCents 变动（正数增余额/减欠款，负数减余额/增欠款）
 */
export function computeBalanceDeltas(
  tx: Pick<Transaction, 'type' | 'amountCents' | 'accountId' | 'toAccountId'> & {
    adjustmentDeltaCents?: number | null;
    toAmountMinor?: number | null;
  }
): BalanceDelta[] {
  switch (tx.type) {
    case 'expense':
      return [{ accountId: tx.accountId, deltaCents: -tx.amountCents }];
    case 'income':
    case 'refund':
      return [{ accountId: tx.accountId, deltaCents: tx.amountCents }];
    case 'transfer':
      if (!tx.toAccountId) {
        throw new Error('转账记录缺少转入账户');
      }
      return [
        { accountId: tx.accountId, deltaCents: -tx.amountCents },
        { accountId: tx.toAccountId, deltaCents: tx.toAmountMinor ?? tx.amountCents },
      ];
    case 'repayment': {
      const deltas: BalanceDelta[] = [
        { accountId: tx.accountId, deltaCents: tx.amountCents },
      ];
      if (tx.toAccountId) {
        deltas.push({
          accountId: tx.toAccountId,
          deltaCents: -(tx.toAmountMinor ?? tx.amountCents),
        });
      }
      return deltas;
    }
    case 'adjustment': {
      const delta = tx.adjustmentDeltaCents;
      if (typeof delta !== 'number' || !Number.isSafeInteger(delta) || delta === 0) {
        throw new Error('调账记录缺少有效的变动差额');
      }
      return [{ accountId: tx.accountId, deltaCents: delta }];
    }
    default: {
      const exhaustive: never = tx.type;
      throw new Error(`不支持的交易类型：${String(exhaustive)}`);
    }
  }
}

/**
 * 取反余额增量，用于编辑或删除账目时回滚历史影响。
 */
export function invertBalanceDeltas(deltas: readonly BalanceDelta[]): BalanceDelta[] {
  return deltas.map((item) => ({
    accountId: item.accountId,
    deltaCents: -item.deltaCents,
  }));
}

/**
 * 合并同一账户的多笔增量，剔除净变动为 0 的冗余更新。
 */
export function mergeBalanceDeltas(deltas: readonly BalanceDelta[]): BalanceDelta[] {
  const byAccount = new Map<string, number>();
  for (const item of deltas) {
    byAccount.set(item.accountId, (byAccount.get(item.accountId) ?? 0) + item.deltaCents);
  }

  const merged: BalanceDelta[] = [];
  for (const [accountId, deltaCents] of byAccount.entries()) {
    if (deltaCents !== 0) {
      merged.push({ accountId, deltaCents });
    }
  }
  return merged;
}

/** 收支归属与实际流水类型分离。冲减模式下退款本身只保留到账记录。 */
export function ledgerKind(item: TransactionListItem): 'expense' | 'income' | null {
  if (item.type === 'expense' || item.type === 'income') return item.type;
  return item.type === 'refund' && !item.offsetRefunds ? 'income' : null;
}

/**
 * 对应 ledger_transactions 的基准币收支金额（最小单位）。已退额跨日期、账户和分页，超退保留负支出。
 * 统计/预算/分析统一使用基准币口径；单账户原币视角请使用 ledgerNativeAmountCents。
 */
export function ledgerAmountCents(item: TransactionListItem): number {
  const baseAmount = item.baseAmountMinor ?? item.amountCents;
  if (item.type === 'expense') {
    if (!item.offsetRefunds) {
      return baseAmount;
    }
    const baseRefunded = item.refundedBaseMinor ?? item.refundedCents;
    return baseAmount - baseRefunded;
  }
  return ledgerKind(item) === 'income' ? baseAmount : 0;
}

/** 对应账户币种的收支金额（单账户看板等原币口径使用） */
export function ledgerNativeAmountCents(item: TransactionListItem): number {
  if (item.type === 'expense') {
    return item.offsetRefunds ? item.amountCents - item.refundedCents : item.amountCents;
  }
  return ledgerKind(item) === 'income' ? item.amountCents : 0;
}

function addLedgerItem(
  totals: Pick<MonthlySummary, 'expenseCents' | 'incomeCents' | 'refundCents'>,
  item: TransactionListItem
): void {
  if (item.type === 'expense') totals.expenseCents += ledgerAmountCents(item);
  else if (ledgerKind(item) === 'income') totals.incomeCents += item.baseAmountMinor ?? item.amountCents;
  if (item.type === 'refund') totals.refundCents += item.baseAmountMinor ?? item.amountCents;
}

/** 周期与单日共用收支规则；转账、还款、调账均不参与结余。 */
export function computeMonthlySummary(items: readonly TransactionListItem[]): MonthlySummary {
  const summary: MonthlySummary = {
    expenseCents: 0,
    incomeCents: 0,
    balanceCents: 0,
    transferCents: 0,
    refundCents: 0,
    transactionCount: items.length,
  };
  for (const item of items) {
    addLedgerItem(summary, item);
    if (item.type === 'transfer') summary.transferCents += item.baseAmountMinor ?? item.amountCents;
  }
  summary.balanceCents = summary.incomeCents - summary.expenseCents;
  return summary;
}

/** 按流水实际发生日分组；无收支贡献的退款仍可查看、修改或删除。 */
export function groupTransactionsByDay(
  items: readonly TransactionListItem[],
  amountMode: 'base' | 'native' = 'base'
): DailyTransactionSection[] {
  const sections: DailyTransactionSection[] = [];
  const sectionMap = new Map<string, DailyTransactionSection>();

  for (const item of items) {
    let section = sectionMap.get(item.occurredOn);
    if (!section) {
      section = {
        occurredOn: item.occurredOn,
        expenseCents: 0,
        incomeCents: 0,
        refundCents: 0,
        items: [],
      };
      sectionMap.set(item.occurredOn, section);
      sections.push(section);
    }

    section.items.push(item);
    if (amountMode === 'native') {
      if (item.type === 'expense') {
        section.expenseCents += ledgerNativeAmountCents(item);
      } else if (ledgerKind(item) === 'income') {
        section.incomeCents += item.amountCents;
      }
      if (item.type === 'refund') {
        section.refundCents += item.amountCents;
      }
    } else {
      addLedgerItem(section, item);
    }
  }

  return sections;
}

export const EMPTY_CATEGORY_ACCOUNT_MEMORY: CategoryAccountMemory = {
  byCategoryId: {},
  byRootCategoryId: {},
  byType: {},
};

export interface ResolveRememberedAccountParams {
  txType: 'expense' | 'income';
  categoryId: string | null;
  categories: readonly Pick<Category, 'id' | 'parentId'>[];
  accounts: readonly (Pick<Account, 'id' | 'isArchived' | 'isSelectable'> & {
    templateType?: AccountTemplateType;
  })[];
  memory: CategoryAccountMemory;
}

/**
 * 权威收支分类账户记忆解析规则（四层回退，始终优先返回活跃且允许该交易类型的账户）：
 * 1. 精确分类记忆：该分类（一级或二级）最近一次使用的活跃账户；
 * 2. 所属大类兜底：回退至所属一级大类（含自身及同级兄弟子分类）最近一次使用的活跃账户；
 * 3. 同收支类型兜底：回退至同类型（expense / income）全局最近一次使用的活跃账户；
 * 4. 默认首账户：无历史匹配时返回第 1 个活跃且允许该交易类型的账户。
 */
export function resolveRememberedAccountId({
  txType,
  categoryId,
  categories,
  accounts,
  memory,
}: ResolveRememberedAccountParams): string {
  const activeAccountIds = new Set<string>();
  let firstActiveAccountId = '';
  for (const acc of accounts) {
    const allowed =
      acc.templateType === undefined ||
      isAccountSelectableForTxType({ templateType: acc.templateType }, txType);
    if (!acc.isArchived && acc.isSelectable && allowed) {
      activeAccountIds.add(acc.id);
      if (!firstActiveAccountId) {
        firstActiveAccountId = acc.id;
      }
    }
  }

  const pickIfActive = (candidateId: string | undefined): string | null =>
    candidateId && activeAccountIds.has(candidateId) ? candidateId : null;

  if (categoryId) {
    const exactMatch = pickIfActive(memory.byCategoryId[categoryId]);
    if (exactMatch) {
      return exactMatch;
    }

    const currentCat = categories.find((c) => c.id === categoryId);
    const rootId = currentCat?.parentId ?? categoryId;
    const rootMatch = pickIfActive(memory.byRootCategoryId[rootId]);
    if (rootMatch) {
      return rootMatch;
    }
  }

  const typeMatch = pickIfActive(memory.byType[txType]);
  if (typeMatch) {
    return typeMatch;
  }

  return firstActiveAccountId || accounts[0]?.id || '';
}

/**
 * 在「保存并再记」后立即在内存中同步刚写入的收支记忆，避免异步刷新窗口内切换分类读到旧值。
 */
export function recordCategoryAccountMemory(
  memory: CategoryAccountMemory,
  params: {
    txType: 'expense' | 'income';
    categoryId: string;
    accountId: string;
    categories: readonly Pick<Category, 'id' | 'parentId'>[];
  }
): CategoryAccountMemory {
  const currentCat = params.categories.find((c) => c.id === params.categoryId);
  const rootId = currentCat?.parentId ?? params.categoryId;
  return {
    byCategoryId: {
      ...memory.byCategoryId,
      [params.categoryId]: params.accountId,
    },
    byRootCategoryId: {
      ...memory.byRootCategoryId,
      [rootId]: params.accountId,
    },
    byType: {
      ...memory.byType,
      [params.txType]: params.accountId,
    },
  };
}
