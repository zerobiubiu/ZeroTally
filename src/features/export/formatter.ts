import {
  convertMinorUnits,
  isCurrencyCode,
  isValidExchangeRate,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { isValidIsoDate } from '../../shared/date/date';
import { CHECKSUM_ALGORITHM, computeJsonChecksum } from '../../shared/integrity/checksum';
import { formatCentsPlain, MAX_AMOUNT_CENTS } from '../../shared/money/money';
import type { ThemePreference } from '../../theme/theme-context';
import {
  BASE_CURRENCY_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
  FX_RATES_SETTING_KEY,
  buildEffectiveRates,
  parseApiRateCache,
  parseManualRateCache,
} from '../currency/rules';
import { filterExportableAppSettings } from '../settings/repository';
import {
  computeNetWorthSummary,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
} from '../accounts/rules';
import type { Account } from '../accounts/types';
import type { Category } from '../categories/types';
import type { QuickTemplate } from '../quick-record/types';
import type { AdjustmentKind, TransactionListItem, TransactionType } from '../transactions/types';
import {
  validateImportedAccounts,
  validateImportedCategories,
  validateImportedQuickTemplates,
} from './formatter-validate-entities';
import type {
  ExportedAccount,
  ExportedCategory,
  ExportedQuickTemplate,
  ExportedTransaction,
  LedgerExportPayload,
  ValidatedLedgerImport,
} from './types';

export const EXPORT_SCHEMA_VERSION = 9;

const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
  refund: '退款',
  repayment: '还款',
  adjustment: '调账',
};

const VALID_TX_TYPES: ReadonlySet<string> = new Set<TransactionType>([
  'expense',
  'income',
  'transfer',
  'refund',
  'repayment',
  'adjustment',
]);
const VALID_ADJUSTMENT_KINDS: ReadonlySet<string> = new Set<AdjustmentKind>([
  'settle',
  'interest',
  'opening',
]);
const VALID_THEME_PREFS: ReadonlySet<string> = new Set<ThemePreference>([
  'system',
  'light',
  'dark',
]);

function computeBackupCoreChecksum(core: {
  settings: LedgerExportPayload['settings'];
  accounts: readonly ExportedAccount[];
  categories: readonly ExportedCategory[];
  quickTemplates: readonly ExportedQuickTemplate[];
  transactions: readonly ExportedTransaction[];
}): string {
  return computeJsonChecksum(core);
}

/**
 * 构建完整可恢复的 JSON 账本与配置导出对象（含外观设置、账户、分类、快捷模板、交易明细与完整性校验指纹）。
 */
export function buildLedgerExportPayload(params: {
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly TransactionListItem[];
  quickTemplates?: readonly QuickTemplate[];
  themePreference?: ThemePreference;
  appSettings?: Record<string, string>;
  exportedAt?: string;
}): LedgerExportPayload {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  const themePreference: ThemePreference = params.themePreference ?? 'system';
  const rawAppSettings = filterExportableAppSettings(params.appSettings);
  const baseCurrency = normalizeCurrencyCode(
    rawAppSettings[BASE_CURRENCY_SETTING_KEY] ?? 'CNY'
  );
  const effectiveRates = buildEffectiveRates(
    baseCurrency,
    parseApiRateCache(rawAppSettings[FX_RATES_SETTING_KEY] ?? null, baseCurrency),
    parseManualRateCache(rawAppSettings[FX_MANUAL_RATES_SETTING_KEY] ?? null, baseCurrency)
  );
  const netWorth = computeNetWorthSummary(params.accounts, {
    baseCurrency,
    rates: effectiveRates,
  });

  const accounts: ExportedAccount[] = params.accounts.map((acc) => {
    const currency = normalizeCurrencyCode(acc.currency);
    return {
      id: acc.id,
      name: acc.name,
      kind: acc.kind,
      kindLabel: acc.kind === 'liability' ? '负债' : '资产',
      category: acc.category,
      categoryLabel: getAccountCategoryMeta(acc.category).label,
      templateType: acc.templateType,
      templateLabel: getAccountTemplateMeta(acc.templateType).label,
      currency,
      balanceCents: acc.balanceCents,
      balanceYuan: formatCentsPlain(acc.balanceCents, false, currency),
    includeInNetWorth: acc.includeInNetWorth,
    includeInTotalAssets: acc.includeInTotalAssets,
    isSelectable: acc.isSelectable,
    icon: acc.icon,
    color: acc.color,
    sortOrder: acc.sortOrder,
    isArchived: acc.isArchived,
    note: acc.note,
    cardNumber: acc.cardNumber,
    bankName: acc.bankName,
    bankBranch: acc.bankBranch,
    openedOn: acc.openedOn,
    statementDay: acc.statementDay,
    statementDayRule: acc.statementDayRule,
    repaymentDay: acc.repaymentDay,
    creditLimitCents: acc.creditLimitCents,
    counterparty: acc.counterparty,
    interestRateBp: acc.interestRateBp,
    interestStartDate: acc.interestStartDate,
    depositTermMonths: acc.depositTermMonths,
    depositStartDate: acc.depositStartDate,
      reminderDaysBefore: acc.reminderDaysBefore,
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt,
    };
  });
  const accountCurrencyById = new Map(accounts.map((acc) => [acc.id, acc.currency]));

  const categoryNameById = new Map(params.categories.map((cat) => [cat.id, cat.name]));
  const categories: ExportedCategory[] = params.categories.map((cat) => ({
    id: cat.id,
    name: cat.name,
    type: cat.type,
    typeLabel: cat.type === 'income' ? '收入' : '支出',
    icon: cat.icon,
    color: cat.color,
    parentId: cat.parentId,
    parentName: cat.parentId ? (categoryNameById.get(cat.parentId) ?? null) : null,
    sortOrder: cat.sortOrder,
    isSystem: cat.isSystem,
    isArchived: cat.isArchived,
    createdAt: cat.createdAt,
  }));

  const quickTemplates: ExportedQuickTemplate[] = (params.quickTemplates ?? []).map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    type: tpl.type,
    amountCents: tpl.amountCents,
    amountYuan: formatCentsPlain(
      tpl.amountCents,
      false,
      accountCurrencyById.get(tpl.accountId) ?? baseCurrency
    ),
    categoryId: tpl.categoryId,
    accountId: tpl.accountId,
    note: tpl.note,
    sortOrder: tpl.sortOrder,
    createdAt: tpl.createdAt,
    updatedAt: tpl.updatedAt,
  }));

  const transactions: ExportedTransaction[] = params.transactions.map((tx) => {
    const currency = normalizeCurrencyCode(tx.currency ?? tx.accountCurrency);
    return {
      id: tx.id,
      occurredOn: tx.occurredOn,
      type: tx.type,
      typeLabel: TRANSACTION_TYPE_LABELS[tx.type],
      amountCents: tx.amountCents,
      amountYuan: formatCentsPlain(tx.amountCents, false, currency),
      currency,
      exchangeRate: isValidExchangeRate(tx.exchangeRate ?? 1) ? (tx.exchangeRate ?? 1) : 1,
      baseAmountMinor:
        typeof tx.baseAmountMinor === 'number' && Number.isSafeInteger(tx.baseAmountMinor)
          ? tx.baseAmountMinor
          : tx.amountCents,
      toAmountMinor:
        typeof tx.toAmountMinor === 'number' && Number.isSafeInteger(tx.toAmountMinor)
          ? tx.toAmountMinor
          : null,
    categoryId: tx.categoryId,
    categoryName: tx.categoryName,
    parentCategoryName: tx.categoryParentName,
    accountId: tx.accountId,
    accountName: tx.accountName,
    toAccountId: tx.toAccountId,
    toAccountName: tx.toAccountName,
    refundOfId: tx.refundOfId,
    feeOfId: tx.feeOfId,
    cycleStatementDate: tx.cycleStatementDate,
    counterparty: tx.counterparty,
    adjustmentKind: tx.adjustmentKind,
    adjustmentDeltaCents: tx.adjustmentDeltaCents,
    balanceBeforeCents: tx.balanceBeforeCents,
    balanceAfterCents: tx.balanceAfterCents,
    refundedCents: tx.refundedCents,
    note: tx.note,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt,
    };
  });

  const settings = {
    themePreference,
    appSettings: rawAppSettings,
  };
  const checksum = computeBackupCoreChecksum({
    settings,
    accounts,
    categories,
    quickTemplates,
    transactions,
  });

  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    app: 'ZeroTally',
    kind: 'full-backup',
    currency: baseCurrency,
    exportedAt,
    integrity: {
      algorithm: CHECKSUM_ALGORITHM,
      checksum,
    },
    settings,
    summary: {
      netWorthCents: netWorth.netWorthCents,
      netWorthYuan: formatCentsPlain(netWorth.netWorthCents, false, baseCurrency),
      totalAssetsCents: netWorth.totalAssetsCents,
      totalAssetsYuan: formatCentsPlain(netWorth.totalAssetsCents, false, baseCurrency),
      totalLiabilitiesCents: netWorth.totalLiabilitiesCents,
      totalLiabilitiesYuan: formatCentsPlain(netWorth.totalLiabilitiesCents, false, baseCurrency),
      accountCount: accounts.length,
      categoryCount: categories.length,
      quickTemplateCount: quickTemplates.length,
      transactionCount: transactions.length,
    },
    accounts,
    categories,
    quickTemplates,
    transactions,
  };
}

/**
 * 序列化为带 2 空格缩进的标准 JSON 文本。
 */
export function serializeLedgerToJson(payload: LedgerExportPayload): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function buildExportFilename(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `ZeroTally-${y}-${m}-${d}.json`;
}

/**
 * 严格校验全量账本与配置 JSON（兼容 v1 ~ v8，校验字段类型、引用外键、银行卡规范与完整性校验指纹）。
 */
export function validateLedgerImportJson(rawText: string): ValidatedLedgerImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 解析失败，文件可能已损坏或格式无效');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份文件根节点必须为 JSON 对象');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.kind === 'categories') {
    throw new Error('检测到分类单独配置文件，请前往「分类管理」右上角导入');
  }
  if (obj.app !== 'ZeroTally' && obj.app !== 'keep-accounts') {
    throw new Error('仅支持导入 ZeroTally 导出的 JSON 备份文件');
  }

  const schemaVersion = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0;
  if (
    !Number.isInteger(schemaVersion) ||
    schemaVersion < 1 ||
    schemaVersion > EXPORT_SCHEMA_VERSION
  ) {
    throw new Error(`不支持的备份格式版本：v${schemaVersion}`);
  }

  if (!Array.isArray(obj.accounts) || !Array.isArray(obj.categories) || !Array.isArray(obj.transactions)) {
    throw new Error('备份文件缺少必需的 accounts / categories / transactions 数组');
  }

  const fallbackNow =
    typeof obj.exportedAt === 'string' && obj.exportedAt ? obj.exportedAt : new Date().toISOString();
  const rawSettings =
    obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : null;
  const appSettings = filterExportableAppSettings(rawSettings?.appSettings);
  const baseCurrency = normalizeCurrencyCode(appSettings[BASE_CURRENCY_SETTING_KEY] ?? 'CNY');

  // 1. 校验账户与 2. 校验分类
  const { accounts, accountIds, accountKindMap } = validateImportedAccounts(obj.accounts, fallbackNow);
  const { categories, categoryMap } = validateImportedCategories(obj.categories, fallbackNow);
  const accountCurrencyById = new Map(accounts.map((acc) => [acc.id, acc.currency]));

  // 3. 校验交易明细（含外键与退款总额上限）
  const txMap = new Map<string, ExportedTransaction>();
  const transactions: ExportedTransaction[] = [];
  for (let i = 0; i < obj.transactions.length; i += 1) {
    const raw = obj.transactions[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`交易第 ${i + 1} 项格式无效`);
    }
    const t = raw as Record<string, unknown>;
    const id = typeof t.id === 'string' ? t.id.trim() : '';
    if (!id) {
      throw new Error(`交易第 ${i + 1} 项缺少 id`);
    }
    if (txMap.has(id)) {
      throw new Error(`存在重复的交易 ID：${id}`);
    }
    const type = t.type;
    if (typeof type !== 'string' || !VALID_TX_TYPES.has(type)) {
      throw new Error(`交易 ${id} 的 type 无效`);
    }
    const amountCents = t.amountCents;
    if (
      typeof amountCents !== 'number' ||
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0 ||
      amountCents > MAX_AMOUNT_CENTS
    ) {
      throw new Error(`交易 ${id} 的金额无效`);
    }
    const occurredOn = typeof t.occurredOn === 'string' ? t.occurredOn : '';
    if (!isValidIsoDate(occurredOn)) {
      throw new Error(`交易 ${id} 的日期格式无效：${occurredOn}`);
    }
    const accountId = typeof t.accountId === 'string' ? t.accountId.trim() : '';
    if (!accountIds.has(accountId)) {
      throw new Error(`交易 ${id} 引用的账户不存在：${accountId}`);
    }
    const accountCurrency = accountCurrencyById.get(accountId) ?? 'CNY';
    if (t.currency !== undefined) {
      if (!isCurrencyCode(t.currency)) {
        throw new Error(`交易 ${id} 的币种无效`);
      }
      if (t.currency !== accountCurrency) {
        throw new Error(`交易 ${id} 的币种与账户不一致`);
      }
    }
    const currency: CurrencyCode = accountCurrency;
    let exchangeRate = 1;
    if (t.exchangeRate !== undefined) {
      if (typeof t.exchangeRate !== 'number' || !isValidExchangeRate(t.exchangeRate)) {
        throw new Error(`交易 ${id} 的汇率无效`);
      }
      exchangeRate = t.exchangeRate;
    }
    let baseAmountMinor: number;
    if (t.baseAmountMinor === undefined) {
      baseAmountMinor =
        currency === baseCurrency
          ? amountCents
          : convertMinorUnits(amountCents, currency, baseCurrency, exchangeRate);
      if (!Number.isSafeInteger(baseAmountMinor) || baseAmountMinor <= 0) {
        throw new Error(`交易 ${id} 的基准币金额无效`);
      }
    } else {
      if (
        typeof t.baseAmountMinor !== 'number' ||
        !Number.isSafeInteger(t.baseAmountMinor) ||
        t.baseAmountMinor <= 0
      ) {
        throw new Error(`交易 ${id} 的基准币金额无效`);
      }
      baseAmountMinor = t.baseAmountMinor;
    }
    let toAmountMinor: number | null = null;
    if (t.toAmountMinor !== undefined && t.toAmountMinor !== null) {
      if (
        typeof t.toAmountMinor !== 'number' ||
        !Number.isSafeInteger(t.toAmountMinor) ||
        t.toAmountMinor <= 0 ||
        t.toAmountMinor > MAX_AMOUNT_CENTS
      ) {
        throw new Error(`交易 ${id} 的转入金额无效`);
      }
      toAmountMinor = t.toAmountMinor;
    }

    const toAccountId =
      typeof t.toAccountId === 'string' && t.toAccountId.trim() ? t.toAccountId.trim() : null;
    const categoryId =
      typeof t.categoryId === 'string' && t.categoryId.trim() ? t.categoryId.trim() : null;
    const refundOfId =
      typeof t.refundOfId === 'string' && t.refundOfId.trim() ? t.refundOfId.trim() : null;

    const feeOfId = typeof t.feeOfId === 'string' && t.feeOfId.trim() ? t.feeOfId.trim() : null;
    const cycleStatementDate =
      typeof t.cycleStatementDate === 'string' && t.cycleStatementDate
        ? t.cycleStatementDate
        : null;
    const counterparty = typeof t.counterparty === 'string' ? t.counterparty.trim() : '';
    let adjustmentKind: AdjustmentKind | null = null;
    let adjustmentDeltaCents: number | null = null;
    let balanceBeforeCents: number | null = null;
    let balanceAfterCents: number | null = null;
    if (feeOfId !== null && type !== 'expense') {
      throw new Error(`交易 ${id} 不能携带手续费关联`);
    }
    if (cycleStatementDate !== null && (type !== 'repayment' || !isValidIsoDate(cycleStatementDate))) {
      throw new Error(`交易 ${id} 的还款账期无效`);
    }
    if (type !== 'adjustment') {
      if (
        (t.adjustmentKind !== undefined && t.adjustmentKind !== null) ||
        (t.adjustmentDeltaCents !== undefined && t.adjustmentDeltaCents !== null) ||
        (t.balanceBeforeCents !== undefined && t.balanceBeforeCents !== null) ||
        (t.balanceAfterCents !== undefined && t.balanceAfterCents !== null)
      ) {
        throw new Error(`非调账交易 ${id} 不能携带调账字段`);
      }
    }

    if (type === 'transfer') {
      if (!toAccountId || !accountIds.has(toAccountId) || toAccountId === accountId) {
        throw new Error(`转账交易 ${id} 的转入账户无效`);
      }
      if (categoryId !== null || refundOfId !== null) {
        throw new Error(`转账交易 ${id} 不能携带分类或退款关联`);
      }
    } else if (type === 'repayment') {
      if (accountKindMap.get(accountId) !== 'liability') {
        throw new Error(`还款交易 ${id} 的目标账户必须为负债账户`);
      }
      if (toAccountId !== null && (!accountIds.has(toAccountId) || toAccountId === accountId)) {
        throw new Error(`还款交易 ${id} 的付款来源账户无效`);
      }
      if (categoryId !== null || refundOfId !== null) {
        throw new Error(`还款交易 ${id} 不能携带分类或退款关联`);
      }
    } else if (type === 'refund') {
      const refundCategory = categoryId ? categoryMap.get(categoryId) : undefined;
      if (!categoryId || !refundCategory || refundCategory.type !== 'expense' || !refundOfId || refundOfId === id) {
        throw new Error(`退款交易 ${id} 缺少有效的原支出或支出分类引用`);
      }
      if (toAccountId !== null) {
        throw new Error(`退款交易 ${id} 不能携带转入账户`);
      }
    } else if (type === 'adjustment') {
      if (categoryId !== null || toAccountId !== null || refundOfId !== null) {
        throw new Error(`调账交易 ${id} 不能携带分类、对手账户或退款关联`);
      }
      if (typeof t.adjustmentKind !== 'string' || !VALID_ADJUSTMENT_KINDS.has(t.adjustmentKind)) {
        throw new Error(`调账交易 ${id} 的调账子类型无效`);
      }
      if (
        typeof t.adjustmentDeltaCents !== 'number' ||
        !Number.isSafeInteger(t.adjustmentDeltaCents) ||
        t.adjustmentDeltaCents === 0 ||
        Math.abs(t.adjustmentDeltaCents) !== amountCents
      ) {
        throw new Error(`调账交易 ${id} 的变动差额无效`);
      }
      const hasBefore = t.balanceBeforeCents !== undefined && t.balanceBeforeCents !== null;
      const hasAfter = t.balanceAfterCents !== undefined && t.balanceAfterCents !== null;
      if (hasBefore !== hasAfter) {
        throw new Error(`调账交易 ${id} 的调账前后余额必须成对存在或同时为空`);
      }
      if (hasBefore && hasAfter) {
        if (
          typeof t.balanceBeforeCents !== 'number' ||
          !Number.isSafeInteger(t.balanceBeforeCents) ||
          typeof t.balanceAfterCents !== 'number' ||
          !Number.isSafeInteger(t.balanceAfterCents) ||
          t.balanceAfterCents - t.balanceBeforeCents !== t.adjustmentDeltaCents
        ) {
          throw new Error(`调账交易 ${id} 的调账前后余额与差额不一致`);
        }
        balanceBeforeCents = t.balanceBeforeCents;
        balanceAfterCents = t.balanceAfterCents;
      }
      adjustmentKind = t.adjustmentKind as AdjustmentKind;
      adjustmentDeltaCents = t.adjustmentDeltaCents;
    } else {
      const cat = categoryId ? categoryMap.get(categoryId) : undefined;
      if (!cat || cat.type !== type) {
        throw new Error(`收支交易 ${id} 引用的分类不存在或类型不匹配`);
      }
      if (toAccountId !== null || refundOfId !== null) {
        throw new Error(`收支交易 ${id} 包含非法关联字段`);
      }
    }

    if (type === 'transfer' || (type === 'repayment' && toAccountId !== null)) {
      const targetCurrency = accountCurrencyById.get(toAccountId!) ?? 'CNY';
      if (currency === targetCurrency) {
        if (toAmountMinor !== null && toAmountMinor !== amountCents) {
          throw new Error(`同币种交易 ${id} 的对端金额必须与源金额一致`);
        }
      } else if (toAmountMinor === null) {
        throw new Error(`跨币种交易 ${id} 缺少对端金额`);
      }
    } else if (toAmountMinor !== null) {
      throw new Error(`交易 ${id} 不能携带对端金额`);
    }

    const item: ExportedTransaction = {
      id,
      occurredOn,
      type: type as TransactionType,
      typeLabel: TRANSACTION_TYPE_LABELS[type as TransactionType],
      amountCents,
      amountYuan: formatCentsPlain(amountCents, false, currency),
      currency,
      exchangeRate,
      baseAmountMinor,
      toAmountMinor,
      categoryId,
      categoryName: typeof t.categoryName === 'string' ? t.categoryName : null,
      parentCategoryName: typeof t.parentCategoryName === 'string' ? t.parentCategoryName : null,
      accountId,
      accountName: typeof t.accountName === 'string' ? t.accountName : '',
      toAccountId,
      toAccountName: typeof t.toAccountName === 'string' ? t.toAccountName : null,
      refundOfId,
      feeOfId,
      cycleStatementDate,
      counterparty,
      adjustmentKind,
      adjustmentDeltaCents,
      balanceBeforeCents,
      balanceAfterCents,
      refundedCents: typeof t.refundedCents === 'number' ? t.refundedCents : 0,
      note: typeof t.note === 'string' ? t.note : '',
      createdAt: typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : fallbackNow,
      updatedAt: typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : fallbackNow,
    };
    txMap.set(id, item);
    transactions.push(item);
  }

  // 校验退款外键指向有效支出（与 v1.2.0 保持一致，不限制超额退款）
  for (const tx of transactions) {
    if (tx.type === 'refund') {
      const orig = tx.refundOfId ? txMap.get(tx.refundOfId) : undefined;
      if (!orig || orig.type !== 'expense') {
        throw new Error(`退款交易 ${tx.id} 指向的原支出记录不存在`);
      }
      if (orig.currency !== tx.currency) {
        throw new Error(`退款交易 ${tx.id} 的入账币种必须与原支出一致`);
      }
    }
  }

  // 手续费关联：v7 起按字段校验；旧备份按备注中的「还款#id」补建关联并清掉内部 ID
  for (const tx of transactions) {
    if (tx.feeOfId !== null && txMap.get(tx.feeOfId)?.type !== 'repayment') {
      throw new Error(`手续费交易 ${tx.id} 指向的还款记录不存在`);
    }
    const legacyFee = schemaVersion < 7 && tx.type === 'expense'
      ? /^还款手续费.*（还款#(.+)）$/.exec(tx.note)
      : null;
    if (legacyFee && txMap.get(legacyFee[1]!)?.type === 'repayment') {
      tx.feeOfId = legacyFee[1]!;
      tx.note = '还款手续费';
    }
  }

  // 4. 校验快捷模板（v3 新增，旧版缺失时自动视为空数组）
  const quickTemplates = validateImportedQuickTemplates(
    obj.quickTemplates,
    categoryMap,
    accountIds,
    fallbackNow,
  );

  // 5. 解析外观与可备份应用配置
  let themePreference: ThemePreference = 'system';
  if (rawSettings) {
    const pref = rawSettings.themePreference;
    if (typeof pref === 'string' && VALID_THEME_PREFS.has(pref)) {
      themePreference = pref as ThemePreference;
    }
  }
  // 旧版备份可能携带已移除的全局图标风格字段（iconStylePreference），按未知字段宽容忽略
  const normalizedSettings = { themePreference, appSettings };

  // 6. 校验完整性指纹（若存在指纹且与核心数据计算不一致，发出警示但允许确认后导入）
  const warnings: string[] = [];
  let checksumMatched = true;
  const integrity = obj.integrity;
  if (integrity && typeof integrity === 'object' && !Array.isArray(integrity)) {
    const expected = (integrity as Record<string, unknown>).checksum;
    if (typeof expected === 'string' && expected.length > 0) {
      const actual = computeJsonChecksum({
        settings: obj.settings,
        accounts: obj.accounts,
        categories: obj.categories,
        quickTemplates: obj.quickTemplates ?? [],
        transactions: obj.transactions,
      });
      if (actual !== expected) {
        checksumMatched = false;
        warnings.push('校验指纹已变更（文件可能经过外部手动编辑），数据结构与外键校验均已通过');
      }
    } else {
      checksumMatched = false;
      warnings.push('该备份未包含校验指纹（兼容旧版导出格式）');
    }
  } else {
    checksumMatched = false;
    warnings.push('该备份为旧版格式，未包含校验指纹，已按结构规则校验通过');
  }

  const effectiveRates = buildEffectiveRates(
    baseCurrency,
    parseApiRateCache(appSettings[FX_RATES_SETTING_KEY] ?? null, baseCurrency),
    parseManualRateCache(appSettings[FX_MANUAL_RATES_SETTING_KEY] ?? null, baseCurrency)
  );
  const netWorth = computeNetWorthSummary(accounts, {
    baseCurrency,
    rates: effectiveRates,
  });

  const normalizedPayload: LedgerExportPayload = {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    app: 'ZeroTally',
    kind: 'full-backup',
    currency: baseCurrency,
    exportedAt: fallbackNow,
    integrity: {
      algorithm: CHECKSUM_ALGORITHM,
      checksum: computeBackupCoreChecksum({
        settings: normalizedSettings,
        accounts,
        categories,
        quickTemplates,
        transactions,
      }),
    },
    settings: normalizedSettings,
    summary: {
      netWorthCents: netWorth.netWorthCents,
      netWorthYuan: formatCentsPlain(netWorth.netWorthCents, false, baseCurrency),
      totalAssetsCents: netWorth.totalAssetsCents,
      totalAssetsYuan: formatCentsPlain(netWorth.totalAssetsCents, false, baseCurrency),
      totalLiabilitiesCents: netWorth.totalLiabilitiesCents,
      totalLiabilitiesYuan: formatCentsPlain(netWorth.totalLiabilitiesCents, false, baseCurrency),
      accountCount: accounts.length,
      categoryCount: categories.length,
      quickTemplateCount: quickTemplates.length,
      transactionCount: transactions.length,
    },
    accounts,
    categories,
    quickTemplates,
    transactions,
  };

  return {
    payload: normalizedPayload,
    checksumMatched,
    warnings,
  };
}
