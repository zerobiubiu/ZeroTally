import {
  isCurrencyCode,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { formatCentsPlain, MAX_AMOUNT_CENTS } from '../../shared/money/money';
import {
  enforceSwitchHierarchy,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
  isSpendableTemplate,
  kindForTemplate,
  normalizeAccountCardInfo,
  normalizeAccountExtraInfo,
  templateForCategory,
} from '../accounts/rules';
import type {
  AccountCategory,
  AccountKind,
  AccountTemplateType,
} from '../accounts/types';
import type { CategoryType } from '../categories/types';
import type {
  ExportedAccount,
  ExportedCategory,
  ExportedQuickTemplate,
} from './types';

const VALID_ACCOUNT_KINDS: ReadonlySet<string> = new Set<AccountKind>(['asset', 'liability']);
const VALID_ACCOUNT_CATEGORIES: ReadonlySet<string> = new Set<AccountCategory>([
  'cash',
  'bank',
  'digital',
  'investment',
  'credit',
  'loan',
  'stored',
  'lent',
  'other',
]);
const VALID_ACCOUNT_TEMPLATES: ReadonlySet<string> = new Set<AccountTemplateType>([
  'credit',
  'funds',
  'investment',
  'stored',
  'debt',
  'lent',
]);
const VALID_CATEGORY_TYPES: ReadonlySet<string> = new Set<CategoryType>(['expense', 'income']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function validateImportedAccounts(
  rawAccounts: readonly unknown[],
  fallbackNow: string,
): {
  accounts: ExportedAccount[];
  accountIds: Set<string>;
  accountKindMap: Map<string, AccountKind>;
} {
  const accountIds = new Set<string>();
  const accountKindMap = new Map<string, AccountKind>();
  const accounts: ExportedAccount[] = [];
  for (let i = 0; i < rawAccounts.length; i += 1) {
    const raw = rawAccounts[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`账户第 ${i + 1} 项格式无效`);
    }
    const a = raw as Record<string, unknown>;
    const id = typeof a.id === 'string' ? a.id.trim() : '';
    const name = typeof a.name === 'string' ? a.name.trim() : '';
    if (!id || !name) {
      throw new Error(`账户第 ${i + 1} 项缺少有效 id 或 name`);
    }
    if (accountIds.has(id)) {
      throw new Error(`存在重复的账户 ID：${id}`);
    }
    accountIds.add(id);

    const category = a.category;
    if (typeof category !== 'string' || !VALID_ACCOUNT_CATEGORIES.has(category)) {
      throw new Error(`账户「${name}」的 category 无效`);
    }
    const typedCategory = category as AccountCategory;
    if (a.kind !== undefined && (typeof a.kind !== 'string' || !VALID_ACCOUNT_KINDS.has(a.kind))) {
      throw new Error(`账户「${name}」的 kind 无效`);
    }
    let templateType: AccountTemplateType = templateForCategory(typedCategory);
    if (a.templateType !== undefined) {
      if (typeof a.templateType !== 'string' || !VALID_ACCOUNT_TEMPLATES.has(a.templateType)) {
        throw new Error(`账户「${name}」的 templateType 无效`);
      }
      if (getAccountTemplateMeta(a.templateType as AccountTemplateType).categories.includes(typedCategory)) {
        templateType = a.templateType as AccountTemplateType;
      }
    }
    const resolvedKind: AccountKind = kindForTemplate(templateType);
    const balanceCents = a.balanceCents;
    if (typeof balanceCents !== 'number' || !Number.isSafeInteger(balanceCents)) {
      throw new Error(`账户「${name}」的余额必须为安全整数（分）`);
    }
    let currency: CurrencyCode = 'CNY';
    if (a.currency !== undefined) {
      if (!isCurrencyCode(a.currency)) {
        throw new Error(`账户「${name}」的 currency 无效`);
      }
      currency = normalizeCurrencyCode(a.currency);
    }

    const cardInfo = normalizeAccountCardInfo({
      cardNumber: typeof a.cardNumber === 'string' ? a.cardNumber : '',
      bankName: typeof a.bankName === 'string' ? a.bankName : '',
      bankBranch: typeof a.bankBranch === 'string' ? a.bankBranch : '',
      openedOn: typeof a.openedOn === 'string' ? a.openedOn : '',
    });
    if (
      a.statementDayRule !== undefined &&
      a.statementDayRule !== 'next' &&
      a.statementDayRule !== 'current'
    ) {
      throw new Error(`账户「${name}」的 statementDayRule 无效`);
    }
    const extraInfo = normalizeAccountExtraInfo(templateType, {
      statementDay: typeof a.statementDay === 'number' ? a.statementDay : null,
      statementDayRule:
        a.statementDayRule === 'current' || a.statementDayRule === 'next'
          ? a.statementDayRule
          : 'next',
      repaymentDay: typeof a.repaymentDay === 'number' ? a.repaymentDay : null,
      creditLimitCents: typeof a.creditLimitCents === 'number' ? a.creditLimitCents : null,
      counterparty: typeof a.counterparty === 'string' ? a.counterparty : null,
      interestRateBp: typeof a.interestRateBp === 'number' ? a.interestRateBp : null,
      interestStartDate: typeof a.interestStartDate === 'string' ? a.interestStartDate : null,
      depositTermMonths: typeof a.depositTermMonths === 'number' ? a.depositTermMonths : null,
      depositStartDate: typeof a.depositStartDate === 'string' ? a.depositStartDate : null,
      reminderDaysBefore: typeof a.reminderDaysBefore === 'number' ? a.reminderDaysBefore : null,
    });

    const color =
      typeof a.color === 'string' && HEX_COLOR_RE.test(a.color) ? a.color : '#017853';
    const icon = typeof a.icon === 'string' && a.icon.trim() ? a.icon.trim() : 'wallet-outline';
    const sortOrder =
      typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder)
        ? Math.round(a.sortOrder)
        : (i + 1) * 10;

    accountKindMap.set(id, resolvedKind);
    accounts.push({
      id,
      name,
      kind: resolvedKind,
      kindLabel: resolvedKind === 'liability' ? '负债' : '资产',
      category: typedCategory,
      categoryLabel: getAccountCategoryMeta(typedCategory).label,
      templateType,
      templateLabel: getAccountTemplateMeta(templateType).label,
      currency,
      balanceCents,
      balanceYuan: formatCentsPlain(balanceCents, false, currency),
      ...enforceSwitchHierarchy({
        includeInTotalAssets:
          typeof a.includeInTotalAssets === 'boolean'
            ? a.includeInTotalAssets
            : a.includeInNetWorth !== false,
        includeInNetWorth: a.includeInNetWorth !== false,
      }),
      isSelectable: a.isSelectable !== false,
      icon,
      color,
      sortOrder,
      isArchived: a.isArchived === true,
      note: typeof a.note === 'string' ? a.note : '',
      cardNumber: cardInfo.cardNumber,
      bankName: cardInfo.bankName,
      bankBranch: cardInfo.bankBranch,
      openedOn: cardInfo.openedOn,
      ...extraInfo,
      createdAt: typeof a.createdAt === 'string' && a.createdAt ? a.createdAt : fallbackNow,
      updatedAt: typeof a.updatedAt === 'string' && a.updatedAt ? a.updatedAt : fallbackNow,
    });
  }

  if (!accounts.some((a) => !a.isArchived)) {
    throw new Error('备份文件中至少需要包含 1 个可用（未归档）账户');
  }
  if (!accounts.some((a) => !a.isArchived && a.isSelectable)) {
    throw new Error('备份文件中至少需要包含 1 个未归档且交易可选的账户');
  }
  if (!accounts.some((a) => !a.isArchived && a.isSelectable && isSpendableTemplate(a.templateType))) {
    throw new Error('备份文件中至少需要包含 1 个未归档、可选且可记支出的账户');
  }

  return { accounts, accountIds, accountKindMap };
}

export function validateImportedCategories(
  rawCategories: readonly unknown[],
  fallbackNow: string,
): {
  categories: ExportedCategory[];
  categoryMap: Map<string, ExportedCategory>;
} {
  const categoryMap = new Map<string, ExportedCategory>();
  const categories: ExportedCategory[] = [];
  for (let i = 0; i < rawCategories.length; i += 1) {
    const raw = rawCategories[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`分类第 ${i + 1} 项格式无效`);
    }
    const c = raw as Record<string, unknown>;
    const id = typeof c.id === 'string' ? c.id.trim() : '';
    const name = typeof c.name === 'string' ? c.name.trim() : '';
    if (!id || !name) {
      throw new Error(`分类第 ${i + 1} 项缺少有效 id 或 name`);
    }
    if (categoryMap.has(id)) {
      throw new Error(`存在重复的分类 ID：${id}`);
    }
    const type = c.type;
    if (typeof type !== 'string' || !VALID_CATEGORY_TYPES.has(type)) {
      throw new Error(`分类「${name}」的 type 无效`);
    }
    const parentId = typeof c.parentId === 'string' && c.parentId.trim() ? c.parentId.trim() : null;
    const color =
      typeof c.color === 'string' && HEX_COLOR_RE.test(c.color)
        ? c.color
        : type === 'income'
          ? '#059669'
          : '#D97706';
    const icon = typeof c.icon === 'string' && c.icon.trim() ? c.icon.trim() : 'pricetag-outline';
    const sortOrder =
      typeof c.sortOrder === 'number' && Number.isFinite(c.sortOrder)
        ? Math.round(c.sortOrder)
        : (i + 1) * 10;

    const item: ExportedCategory = {
      id,
      name,
      type: type as CategoryType,
      typeLabel: type === 'income' ? '收入' : '支出',
      icon,
      color,
      parentId,
      parentName: typeof c.parentName === 'string' ? c.parentName : null,
      sortOrder,
      isSystem: c.isSystem === true,
      isArchived: c.isArchived === true,
      createdAt: typeof c.createdAt === 'string' && c.createdAt ? c.createdAt : fallbackNow,
    };
    categoryMap.set(id, item);
    categories.push(item);
  }

  for (const cat of categories) {
    if (cat.parentId !== null) {
      if (cat.parentId === cat.id) {
        throw new Error(`分类「${cat.name}」存在循环父级引用`);
      }
      const parent = categoryMap.get(cat.parentId);
      if (!parent) {
        throw new Error(`分类「${cat.name}」引用的上级分类不存在：${cat.parentId}`);
      }
      if (parent.parentId !== null) {
        throw new Error(`分类「${cat.name}」超过两级层级限制`);
      }
      if (parent.type !== cat.type) {
        throw new Error(`分类「${cat.name}」与上级分类类型不一致`);
      }
    }
  }

  if (
    !categories.some((c) => c.type === 'expense' && c.parentId === null && !c.isArchived) ||
    !categories.some((c) => c.type === 'income' && c.parentId === null && !c.isArchived)
  ) {
    throw new Error('备份文件中支出与收入各自至少需包含 1 个启用的一级分类');
  }

  return { categories, categoryMap };
}

export function validateImportedQuickTemplates(
  rawQuickTemplates: unknown,
  categoryMap: ReadonlyMap<string, ExportedCategory>,
  accountIds: ReadonlySet<string>,
  fallbackNow: string,
): ExportedQuickTemplate[] {
  const list = rawQuickTemplates ?? [];
  if (!Array.isArray(list)) {
    throw new Error('quickTemplates 字段必须为数组');
  }
  const quickTemplateIds = new Set<string>();
  const quickTemplates: ExportedQuickTemplate[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`快捷模板第 ${i + 1} 项格式无效`);
    }
    const q = raw as Record<string, unknown>;
    const id = typeof q.id === 'string' ? q.id.trim() : '';
    const name = typeof q.name === 'string' ? q.name.trim() : '';
    const type = q.type;
    const amountCents = q.amountCents;
    const categoryId = typeof q.categoryId === 'string' ? q.categoryId.trim() : '';
    const accountId = typeof q.accountId === 'string' ? q.accountId.trim() : '';
    if (!id || !name || quickTemplateIds.has(id)) {
      throw new Error(`快捷模板第 ${i + 1} 项缺少唯一 id 或名称`);
    }
    quickTemplateIds.add(id);
    if (type !== 'expense' && type !== 'income') {
      throw new Error(`快捷模板「${name}」的类型无效`);
    }
    if (
      typeof amountCents !== 'number' ||
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0 ||
      amountCents > MAX_AMOUNT_CENTS
    ) {
      throw new Error(`快捷模板「${name}」的金额无效`);
    }
    const cat = categoryMap.get(categoryId);
    if (!cat || cat.type !== type) {
      throw new Error(`快捷模板「${name}」引用的分类无效`);
    }
    if (!accountIds.has(accountId)) {
      throw new Error(`快捷模板「${name}」引用的账户不存在`);
    }

    quickTemplates.push({
      id,
      name,
      type,
      amountCents,
      amountYuan: formatCentsPlain(amountCents, false),
      categoryId,
      accountId,
      note: typeof q.note === 'string' ? q.note : '',
      sortOrder:
        typeof q.sortOrder === 'number' && Number.isFinite(q.sortOrder)
          ? Math.round(q.sortOrder)
          : (i + 1) * 10,
      createdAt: typeof q.createdAt === 'string' && q.createdAt ? q.createdAt : fallbackNow,
      updatedAt: typeof q.updatedAt === 'string' && q.updatedAt ? q.updatedAt : fallbackNow,
    });
  }

  return quickTemplates;
}
