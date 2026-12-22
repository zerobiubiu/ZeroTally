/**
 * 账户模板类型、分类锁定、账户信息扩展字段与三开关层级的权威规则。
 */
import {
  convertMinorUnits,
  DEFAULT_BASE_CURRENCY,
  isCurrencyCode,
  normalizeCurrencyCode,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { isValidIsoDate } from '../../../shared/date/date';
import { formatCentsToYuan, MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import {
  ACCOUNT_CATEGORY_METAS,
  ACCOUNT_GROUP_METAS,
  ACCOUNT_TEMPLATE_METAS,
  type Account,
  type AccountCategory,
  type AccountCategoryMeta,
  type AccountGroupKey,
  type AccountGroupMeta,
  type AccountKind,
  type AccountTemplateMeta,
  type AccountTemplateType,
  type CreateAccountInput,
  type NetWorthSummary,
  type StatementDayRule,
  type UpdateAccountInput,
} from '../types';

export const MAX_ACCOUNT_NAME_LENGTH = 24;
export const MAX_ACCOUNT_NOTE_LENGTH = 80;
export const MAX_CARD_NUMBER_LENGTH = 32;
export const MAX_BANK_TEXT_LENGTH = 40;
export const MAX_COUNTERPARTY_LENGTH = 40;
/** 年利率上限 100%（10000 基点） */
export const MAX_INTEREST_RATE_BP = 10_000;
/** 固定存款存期上限 600 个月（50 年） */
export const MAX_DEPOSIT_TERM_MONTHS = 600;
/** 到期提醒提前天数上限 */
export const MAX_REMINDER_DAYS_BEFORE = 7;

/** 账户信息扩展字段（各模板按需开放，未开放一律归 null） */
export interface AccountExtraInfo {
  statementDay: number | null;
  statementDayRule: StatementDayRule;
  repaymentDay: number | null;
  creditLimitCents: number | null;
  counterparty: string | null;
  interestRateBp: number | null;
  interestStartDate: string | null;
  depositTermMonths: number | null;
  depositStartDate: string | null;
  reminderDaysBefore: number | null;
}

export interface AccountExtraInfoInput {
  statementDay?: number | null;
  statementDayRule?: StatementDayRule;
  repaymentDay?: number | null;
  creditLimitCents?: number | null;
  counterparty?: string | null;
  interestRateBp?: number | null;
  interestStartDate?: string | null;
  depositTermMonths?: number | null;
  depositStartDate?: string | null;
  reminderDaysBefore?: number | null;
}

/** 由细分子类型唯一推导模板类型（新建缺省与存量迁移共用口径） */
export function templateForCategory(category: AccountCategory): AccountTemplateType {
  switch (category) {
    case 'credit':
      return 'credit';
    case 'loan':
      return 'debt';
    case 'investment':
      return 'investment';
    case 'stored':
      return 'stored';
    case 'lent':
      return 'lent';
    default:
      return 'funds';
  }
}

export function getAccountTemplateMeta(templateType: AccountTemplateType): AccountTemplateMeta {
  return (
    ACCOUNT_TEMPLATE_METAS.find((item) => item.value === templateType) ??
    ACCOUNT_TEMPLATE_METAS[1]!
  );
}

/** 账户性质由模板类型唯一决定：credit / debt 为负债，其余为资产 */
export function kindForTemplate(templateType: AccountTemplateType): AccountKind {
  return getAccountTemplateMeta(templateType).kind;
}

/** 账户性质由类型唯一决定（经模板映射，与 kindForTemplate 恒一致） */
export function kindForCategory(category: AccountCategory): AccountKind {
  return kindForTemplate(templateForCategory(category));
}

/** 资产页展示分组归属：debt→信用账户，lent→投资理财 */
export function groupForTemplate(templateType: AccountTemplateType): AccountGroupKey {
  return getAccountTemplateMeta(templateType).groupKey;
}

export function getAccountGroupMeta(groupKey: AccountGroupKey): AccountGroupMeta {
  return (
    ACCOUNT_GROUP_METAS.find((item) => item.value === groupKey) ?? ACCOUNT_GROUP_METAS[1]!
  );
}

/** 账户信息（原卡面信息）所有模板均可填写 */
export function supportsAccountInfo(_category: AccountCategory): boolean {
  return true;
}

/** 欠款 / 借出为虚拟账户：只可转账，禁支出 / 收入 / 退款入账 / 还款（两端均禁） */
export function isTransferOnlyTemplate(templateType: AccountTemplateType): boolean {
  return templateType === 'debt' || templateType === 'lent';
}

/** 可直接记支出的真实账户（排除欠款 / 借出虚拟账户与投资理财） */
export function isSpendableTemplate(templateType: AccountTemplateType): boolean {
  return !isTransferOnlyTemplate(templateType) && templateType !== 'investment';
}

/**
 * 归档 / 删除 / 关闭可选前的保护：至少保留一个未归档、可选且能记支出的账户，否则无法再记账。
 * 返回剩余可用账户数，不满足时抛错。
 */
export function assertSpendableAccountRemains(
  target: Pick<Account, 'id' | 'isArchived' | 'isSelectable' | 'templateType'>,
  activeAccounts: readonly Pick<Account, 'id' | 'isArchived' | 'isSelectable' | 'templateType'>[]
): number {
  const remaining = activeAccounts.filter(
    (acc) =>
      acc.id !== target.id &&
      !acc.isArchived &&
      acc.isSelectable &&
      isSpendableTemplate(acc.templateType)
  ).length;
  const targetCounts =
    !target.isArchived && target.isSelectable && isSpendableTemplate(target.templateType);
  if (targetCounts && remaining === 0) {
    throw new Error('至少需要保留一个可选账户用于记账');
  }
  return remaining;
}

export function getAccountCategoryMeta(category: AccountCategory): AccountCategoryMeta {
  return (
    ACCOUNT_CATEGORY_METAS.find((item) => item.value === category) ??
    ACCOUNT_CATEGORY_METAS[ACCOUNT_CATEGORY_METAS.length - 1]!
  );
}

export function validateAccountName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new Error('请输入账户名称');
  }
  if (trimmed.length > MAX_ACCOUNT_NAME_LENGTH) {
    throw new Error(`账户名称不能超过 ${MAX_ACCOUNT_NAME_LENGTH} 个字符`);
  }
  return trimmed;
}

export function validateAccountBalanceCents(balanceCents: number): number {
  if (
    !Number.isSafeInteger(balanceCents) ||
    Math.abs(balanceCents) > MAX_AMOUNT_CENTS
  ) {
    throw new Error('账户余额超出有效范围');
  }
  return balanceCents;
}

/** 校验模板类型与子类型匹配（新建时强制；不匹配直接拒绝） */
export function validateTemplateCategoryMatch(
  templateType: AccountTemplateType,
  category: AccountCategory
): void {
  const meta = getAccountTemplateMeta(templateType);
  if (!meta.categories.includes(category)) {
    throw new Error(`账户类型「${getAccountCategoryMeta(category).label}」不属于「${meta.label}」模板`);
  }
}

/** 账户信息字段统一裁剪（所有模板可填）；开户日期须为合法 ISO 日期或空串 */
export function normalizeAccountCardInfo(input: {
  cardNumber?: string;
  bankName?: string;
  bankBranch?: string;
  openedOn?: string;
}): { cardNumber: string; bankName: string; bankBranch: string; openedOn: string } {
  const cardNumber = (input.cardNumber ?? '').trim();
  const bankName = (input.bankName ?? '').trim();
  const bankBranch = (input.bankBranch ?? '').trim();
  const openedOn = (input.openedOn ?? '').trim();
  if (cardNumber.length > MAX_CARD_NUMBER_LENGTH) {
    throw new Error(`卡号不能超过 ${MAX_CARD_NUMBER_LENGTH} 个字符`);
  }
  if (bankName.length > MAX_BANK_TEXT_LENGTH || bankBranch.length > MAX_BANK_TEXT_LENGTH) {
    throw new Error(`银行信息不能超过 ${MAX_BANK_TEXT_LENGTH} 个字符`);
  }
  if (openedOn && !isValidIsoDate(openedOn)) {
    throw new Error('开户日期格式无效');
  }
  return { cardNumber, bankName, bankBranch, openedOn };
}

function normalizeDayOfMonth(value: number | null | undefined, label: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Number.isInteger(value) || value < 1 || value > 31) {
    throw new Error(`${label}须为 1-31 的整数`);
  }
  return value;
}

function normalizeOptionalIsoDate(value: string | null | undefined, label: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (!isValidIsoDate(trimmed)) {
    throw new Error(`${label}格式无效`);
  }
  return trimmed;
}

/**
 * 模板专属扩展字段规整：
 * - statementDay / creditLimitCents 仅 credit；repaymentDay 与到期提醒 credit / debt / lent 开放；
 * - interestRateBp debt / lent / investment 开放；interestStartDate 仅 debt / lent；
 * - depositTermMonths / depositStartDate 仅 investment；counterparty 全模板开放；
 * - 未开放模板一律清空为 null，避免脏数据落库。
 */
export function normalizeAccountExtraInfo(
  templateType: AccountTemplateType,
  input: AccountExtraInfoInput
): AccountExtraInfo {
  const isCredit = templateType === 'credit';
  const hasDueDay = isCredit || templateType === 'debt' || templateType === 'lent';
  const hasDailyInterest = templateType === 'debt' || templateType === 'lent';
  const hasInterestRate = hasDailyInterest || templateType === 'investment';
  const isInvestment = templateType === 'investment';
  const hasReminder = hasDueDay || isInvestment;

  const counterpartyRaw = (input.counterparty ?? '').trim();
  if (counterpartyRaw.length > MAX_COUNTERPARTY_LENGTH) {
    throw new Error(`对方 / 归属人不能超过 ${MAX_COUNTERPARTY_LENGTH} 个字符`);
  }

  let creditLimitCents: number | null = null;
  if (isCredit && input.creditLimitCents !== null && input.creditLimitCents !== undefined) {
    if (
      !Number.isSafeInteger(input.creditLimitCents) ||
      input.creditLimitCents < 0 ||
      input.creditLimitCents > MAX_AMOUNT_CENTS
    ) {
      throw new Error('信用额度须为非负整数（分）且在有效范围内');
    }
    creditLimitCents = input.creditLimitCents;
  }

  let interestRateBp: number | null = null;
  if (hasInterestRate && input.interestRateBp !== null && input.interestRateBp !== undefined) {
    if (
      !Number.isInteger(input.interestRateBp) ||
      input.interestRateBp < 0 ||
      input.interestRateBp > MAX_INTEREST_RATE_BP
    ) {
      throw new Error(`年利率须为 0-${MAX_INTEREST_RATE_BP} 的基点整数（1bp=0.01%）`);
    }
    interestRateBp = input.interestRateBp;
  }

  let depositTermMonths: number | null = null;
  if (isInvestment && input.depositTermMonths !== null && input.depositTermMonths !== undefined) {
    if (
      !Number.isInteger(input.depositTermMonths) ||
      input.depositTermMonths < 1 ||
      input.depositTermMonths > MAX_DEPOSIT_TERM_MONTHS
    ) {
      throw new Error(`存期须为 1-${MAX_DEPOSIT_TERM_MONTHS} 的整数月`);
    }
    depositTermMonths = input.depositTermMonths;
  }

  let reminderDaysBefore: number | null = null;
  if (hasReminder && input.reminderDaysBefore !== null && input.reminderDaysBefore !== undefined) {
    if (
      !Number.isInteger(input.reminderDaysBefore) ||
      input.reminderDaysBefore < 0 ||
      input.reminderDaysBefore > MAX_REMINDER_DAYS_BEFORE
    ) {
      throw new Error(`提前提醒天数须为 0-${MAX_REMINDER_DAYS_BEFORE} 的整数（0=不提醒）`);
    }
    reminderDaysBefore = input.reminderDaysBefore;
  }

  let statementDayRule: StatementDayRule = 'next';
  if (isCredit && input.statementDayRule !== undefined) {
    if (input.statementDayRule !== 'next' && input.statementDayRule !== 'current') {
      throw new Error('出账日消费归属规则无效');
    }
    statementDayRule = input.statementDayRule;
  }

  return {
    statementDay: isCredit ? normalizeDayOfMonth(input.statementDay, '出账日') : null,
    statementDayRule,
    repaymentDay: hasDueDay ? normalizeDayOfMonth(input.repaymentDay, '还款 / 收款日') : null,
    creditLimitCents,
    counterparty: counterpartyRaw || null,
    interestRateBp,
    interestStartDate: hasDailyInterest
      ? normalizeOptionalIsoDate(input.interestStartDate, '起息日')
      : null,
    depositTermMonths,
    depositStartDate: isInvestment
      ? normalizeOptionalIsoDate(input.depositStartDate, '起存日')
      : null,
    reminderDaysBefore,
  };
}

/** 汇总可一键复制的账户信息文本（空项自动省略） */
export function formatAccountCardCopyText(
  account: Pick<
    Account,
    | 'name'
    | 'cardNumber'
    | 'bankName'
    | 'bankBranch'
    | 'openedOn'
    | 'counterparty'
    | 'statementDay'
    | 'repaymentDay'
    | 'creditLimitCents'
    | 'templateType'
  > &
    Partial<
      Pick<
        Account,
        | 'currency'
        | 'statementDayRule'
        | 'interestRateBp'
        | 'interestStartDate'
        | 'depositTermMonths'
        | 'depositStartDate'
        | 'note'
      >
    >
): string {
  const lines: string[] = [`名称：${account.name}`];
  if (account.counterparty) {
    lines.push(`对方：${account.counterparty}`);
  }
  if (account.bankName) {
    lines.push(`银行：${account.bankName}`);
  }
  if (account.bankBranch) {
    lines.push(`开户行：${account.bankBranch}`);
  }
  if (account.cardNumber) {
    lines.push(`卡号：${account.cardNumber}`);
  }
  if (account.openedOn) {
    lines.push(`开户日期：${account.openedOn}`);
  }
  if (account.statementDay !== null) {
    const ruleText =
      account.statementDayRule === 'current' ? '（当天消费计入本期）' : '（当天消费计入下一期）';
    lines.push(`出账日：每月 ${account.statementDay} 日${ruleText}`);
  }
  if (account.repaymentDay !== null) {
    const label = account.templateType === 'lent' ? '收款日' : '还款日';
    lines.push(`${label}：每月 ${account.repaymentDay} 日`);
  }
  if (account.creditLimitCents !== null) {
    lines.push(
      `额度：${formatCentsToYuan(
        account.creditLimitCents,
        normalizeCurrencyCode(account.currency)
      )}`
    );
  }
  if (account.interestRateBp !== undefined && account.interestRateBp !== null) {
    lines.push(`年利率：${(account.interestRateBp / 100).toFixed(2)}%`);
  }
  if (account.interestStartDate) {
    lines.push(`起息日：${account.interestStartDate}`);
  }
  if (account.depositTermMonths !== undefined && account.depositTermMonths !== null) {
    lines.push(`固定存期：${account.depositTermMonths} 个月`);
  }
  if (account.depositStartDate) {
    lines.push(`起存日：${account.depositStartDate}`);
  }
  if (account.note) {
    lines.push(`备注：${account.note}`);
  }
  return lines.join('\n');
}

/**
 * 三开关层级不变式（净资产 ⊆ 总资产）：
 * 关闭「计入总资产」时强制关闭「计入净资产」；开启净资产必须同时计入总资产。
 */
export function enforceSwitchHierarchy(flags: {
  includeInTotalAssets: boolean;
  includeInNetWorth: boolean;
}): { includeInTotalAssets: boolean; includeInNetWorth: boolean } {
  if (!flags.includeInTotalAssets) {
    return { includeInTotalAssets: false, includeInNetWorth: false };
  }
  return { includeInTotalAssets: true, includeInNetWorth: flags.includeInNetWorth };
}

export function normalizeCreateAccountInput(
  input: CreateAccountInput,
  defaultCurrency: CurrencyCode = DEFAULT_BASE_CURRENCY
): CreateAccountInput {
  const name = validateAccountName(input.name);
  const initialBalanceCents = validateAccountBalanceCents(input.initialBalanceCents);
  const currency = input.currency ?? defaultCurrency;
  if (!isCurrencyCode(currency)) {
    throw new Error('不支持的账户结算货币');
  }
  const note = (input.note ?? '').trim();
  if (note.length > MAX_ACCOUNT_NOTE_LENGTH) {
    throw new Error(`账户备注不能超过 ${MAX_ACCOUNT_NOTE_LENGTH} 个字符`);
  }
  const templateType = input.templateType ?? templateForCategory(input.category);
  validateTemplateCategoryMatch(templateType, input.category);
  const includeInNetWorth = input.includeInNetWorth ?? true;
  const switches = enforceSwitchHierarchy({
    includeInTotalAssets: input.includeInTotalAssets ?? includeInNetWorth,
    includeInNetWorth,
  });
  return {
    ...input,
    name,
    templateType,
    currency,
    initialBalanceCents,
    ...switches,
    isSelectable: input.isSelectable ?? true,
    note,
    ...normalizeAccountCardInfo(input),
    ...normalizeAccountExtraInfo(templateType, input),
  };
}

/** 编辑规整：模板类型与子类型创建后锁定（沿用原值），其余字段可改 */
export function normalizeUpdateAccountInput(
  existing: Pick<Account, 'templateType' | 'category'> &
    Partial<Pick<Account, 'statementDayRule' | 'currency'>>,
  input: UpdateAccountInput
): UpdateAccountInput {
  const name = validateAccountName(input.name);
  const currency = input.currency ?? existing.currency ?? DEFAULT_BASE_CURRENCY;
  if (!isCurrencyCode(currency)) {
    throw new Error('不支持的账户结算货币');
  }
  const note = input.note.trim();
  if (note.length > MAX_ACCOUNT_NOTE_LENGTH) {
    throw new Error(`账户备注不能超过 ${MAX_ACCOUNT_NOTE_LENGTH} 个字符`);
  }
  const switches = enforceSwitchHierarchy({
    includeInTotalAssets: input.includeInTotalAssets,
    includeInNetWorth: input.includeInNetWorth,
  });
  return {
    ...input,
    name,
    currency,
    ...switches,
    note,
    ...normalizeAccountCardInfo(input),
    ...normalizeAccountExtraInfo(existing.templateType, {
      ...input,
      statementDayRule: input.statementDayRule ?? existing.statementDayRule ?? 'next',
    }),
  };
}

/**
 * 权威汇总规则：计算总资产、总负债与净资产（净资产 ⊆ 总资产，归档一律排除）。
 * - 总资产 = 未归档且 includeInTotalAssets 的账户中 balanceCents >= 0 之和。
 * - 总负债 = 未归档且计入统计（总资产或净资产开关）的账户中 balanceCents < 0 的绝对值之和。
 * - 净资产 = 未归档且 includeInNetWorth 的账户 balanceCents 之和（正余额自然计入净资产）。
 */
export function computeNetWorthSummary(
  accounts: readonly Account[],
  conversion?: { baseCurrency: CurrencyCode; rates: Readonly<Record<string, number>> }
): NetWorthSummary {
  const baseCurrency = conversion?.baseCurrency ?? DEFAULT_BASE_CURRENCY;
  let totalAssetsCents = 0;
  let totalLiabilitiesCents = 0;
  let netWorthCents = 0;
  let includedCount = 0;
  let excludedCount = 0;

  for (const account of accounts) {
    if (account.isArchived) {
      continue;
    }
    const currency = normalizeCurrencyCode(account.currency);
    let balance = account.balanceCents;
    if (currency !== baseCurrency) {
      const rate =
        (conversion
          ? rateToBaseFromRatesPerBase(conversion.rates, baseCurrency, currency)
          : null) ?? 1;
      balance = convertMinorUnits(account.balanceCents, currency, baseCurrency, rate);
    }
    const counted = account.includeInTotalAssets || account.includeInNetWorth;
    if (account.includeInTotalAssets && balance >= 0) {
      totalAssetsCents += balance;
    }
    if (account.includeInNetWorth) {
      netWorthCents += balance;
    }
    if (counted && balance < 0) {
      totalLiabilitiesCents += Math.abs(balance);
    }
    if (counted) {
      includedCount += 1;
    } else {
      excludedCount += 1;
    }
  }

  return {
    totalAssetsCents,
    totalLiabilitiesCents,
    netWorthCents,
    includedCount,
    excludedCount,
  };
}

/**
 * 将账户净余额转为清晰的中文展示语义（避免负债账户负号造成理解负担）。
 */
export function describeAccountBalance(
  account: Pick<Account, 'kind' | 'balanceCents'> & { currency?: CurrencyCode }
): {
  caption: string;
  amountText: string;
  isDebt: boolean;
} {
  const currency = normalizeCurrencyCode(account.currency);
  if (account.kind === 'liability') {
    if (account.balanceCents < 0) {
      return {
        caption: '待还欠款',
        amountText: formatCentsToYuan(Math.abs(account.balanceCents), currency),
        isDebt: true,
      };
    }
    if (account.balanceCents > 0) {
      return {
        caption: '溢缴款',
        amountText: formatCentsToYuan(account.balanceCents, currency),
        isDebt: false,
      };
    }
    return {
      caption: '暂无欠款',
      amountText: formatCentsToYuan(0, currency),
      isDebt: false,
    };
  }

  if (account.balanceCents < 0) {
    return {
      caption: '已透支',
      amountText: formatCentsToYuan(account.balanceCents, currency),
      isDebt: true,
    };
  }
  return {
    caption: '当前余额',
    amountText: formatCentsToYuan(account.balanceCents, currency),
    isDebt: false,
  };
}
