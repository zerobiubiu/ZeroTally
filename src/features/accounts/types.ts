/**
 * 资产与负债账户领域类型定义
 */
import type { CurrencyCode } from '../../shared/currency/currency';
import { ALL_ACCOUNT_CATALOG_ICONS } from '../../shared/ui/icon-catalog';

export type AccountKind = 'asset' | 'liability';

/**
 * 信用账户出账日当天消费的账期归属规则：
 * - next：出账日当天消费计入下一期（默认，向下兼容）
 * - current：出账日当天消费计入本期
 */
export type StatementDayRule = 'next' | 'current';

/**
 * 账户模板类型（创建后锁定，不可更改）：
 * credit=信用 / funds=资金 / investment=投资理财 / stored=储值 / debt=欠款 / lent=借出
 */
export type AccountTemplateType =
  | 'credit'
  | 'funds'
  | 'investment'
  | 'stored'
  | 'debt'
  | 'lent';

/** 资产页四大展示分组（debt 归信用组，lent 归投资理财组） */
export type AccountGroupKey = 'credit' | 'funds' | 'investment' | 'stored';

export type AccountCategory =
  | 'cash'
  | 'bank'
  | 'digital'
  | 'investment'
  | 'credit'
  | 'loan'
  | 'stored'
  | 'lent'
  | 'other';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  /** 模板类型（创建后锁定） */
  templateType: AccountTemplateType;
  /** 模板下细分子类型（创建后锁定，与 templateType 匹配） */
  category: AccountCategory;
  /** 账户资产结算货币（账户内余额、限额与流水原币均以该币种最小单位计；缺省兼容 CNY） */
  currency?: CurrencyCode;
  /**
   * 账户净余额（单位：分）
   * 资产账户通常 >= 0；负债账户欠款以负数表示（如欠 500 元为 -50000）
   */
  balanceCents: number;
  includeInNetWorth: boolean;
  includeInTotalAssets: boolean;
  /** 是否可作为记账 / 转账 / 退款的可选账户 */
  isSelectable: boolean;
  icon: string;
  color: string;
  note: string;
  /** 账户信息（所有模板可填，未填为 ''） */
  cardNumber: string;
  bankName: string;
  bankBranch: string;
  /** 开户日期（YYYY-MM-DD），未填为 '' */
  openedOn: string;
  /** 出账日（1-31，仅 credit 模板），未设为 null；短月按当月最后一天钳制 */
  statementDay: number | null;
  /** 出账日当天消费归属规则（仅 credit 模板生效，默认 'next' 计入下一期） */
  statementDayRule: StatementDayRule;
  /** 每月还款日 / 收款日（1-31，credit / debt / lent 模板），未设为 null */
  repaymentDay: number | null;
  /** 信用额度（分，仅 credit 模板），未设为 null */
  creditLimitCents: number | null;
  /** 对方 / 归属人（人名或机构名），未填为 null；同名可挂多个账户合并计算 */
  counterparty: string | null;
  /** 年利率（基点整数，1bp=0.01%；0=无息），debt / lent / investment 模板，未设为 null */
  interestRateBp: number | null;
  /** 起息日（YYYY-MM-DD，debt / lent 按日单利用），未设为 null */
  interestStartDate: string | null;
  /** 固定存款存期（整数月，仅 investment 模板），未设为 null */
  depositTermMonths: number | null;
  /** 固定存款起存日（YYYY-MM-DD，仅 investment 模板），未设为 null */
  depositStartDate: string | null;
  /** 到期提醒提前天数（0=不提醒，1-7；credit / debt / lent 模板），未设为 null */
  reminderDaysBefore: number | null;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAccountInput {
  name: string;
  /** 模板类型；缺省按子类型映射推导（兼容旧调用） */
  templateType?: AccountTemplateType;
  category: AccountCategory;
  /** 账户初始净余额（账户结算货币最小单位；负债欠款应传入负数） */
  initialBalanceCents: number;
  /** 账户结算货币；新建缺省使用当前账本基准货币 */
  currency?: CurrencyCode;
  includeInNetWorth?: boolean;
  includeInTotalAssets?: boolean;
  isSelectable?: boolean;
  icon: string;
  color: string;
  note?: string;
  cardNumber?: string;
  bankName?: string;
  bankBranch?: string;
  openedOn?: string;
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

/** 编辑输入：模板类型与子类型创建后锁定，不在编辑范围内 */
export interface UpdateAccountInput {
  name: string;
  /** 账户结算货币；缺省保持原值（仅无流水且余额为 0 时允许变更） */
  currency?: CurrencyCode;
  includeInNetWorth: boolean;
  includeInTotalAssets: boolean;
  isSelectable: boolean;
  icon: string;
  color: string;
  note: string;
  cardNumber: string;
  bankName: string;
  bankBranch: string;
  openedOn: string;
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

export interface NetWorthSummary {
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  netWorthCents: number;
  includedCount: number;
  excludedCount: number;
}

export interface AccountCategoryMeta {
  value: AccountCategory;
  label: string;
  defaultKind: AccountKind;
  defaultIcon: string;
  defaultColor: string;
}

export const ACCOUNT_CATEGORY_METAS: readonly AccountCategoryMeta[] = [
  {
    value: 'cash',
    label: '现金',
    defaultKind: 'asset',
    defaultIcon: 'cash-outline',
    defaultColor: '#059669',
  },
  {
    value: 'bank',
    label: '储蓄卡',
    defaultKind: 'asset',
    defaultIcon: 'card-outline',
    defaultColor: '#0284C7',
  },
  {
    value: 'digital',
    label: '网络支付',
    defaultKind: 'asset',
    defaultIcon: 'wallet-outline',
    defaultColor: '#0F766E',
  },
  {
    value: 'investment',
    label: '理财投资',
    defaultKind: 'asset',
    defaultIcon: 'trending-up-outline',
    defaultColor: '#D97706',
  },
  {
    value: 'credit',
    label: '信用卡 / 信用付',
    defaultKind: 'liability',
    defaultIcon: 'card-outline',
    defaultColor: '#E11D48',
  },
  {
    value: 'loan',
    label: '欠款',
    defaultKind: 'liability',
    defaultIcon: 'receipt-outline',
    defaultColor: '#C25A00',
  },
  {
    value: 'stored',
    label: '储值卡',
    defaultKind: 'asset',
    defaultIcon: 'gift-outline',
    defaultColor: '#7C3AED',
  },
  {
    value: 'lent',
    label: '借出',
    defaultKind: 'asset',
    defaultIcon: 'hand-left-outline',
    defaultColor: '#0284C7',
  },
  {
    value: 'other',
    label: '其他账户',
    defaultKind: 'asset',
    defaultIcon: 'layers-outline',
    defaultColor: '#5C6479',
  },
] as const;

export interface AccountTemplateMeta {
  value: AccountTemplateType;
  label: string;
  kind: AccountKind;
  /** 展示分组（资产页四组） */
  groupKey: AccountGroupKey;
  /** 模板下可选子类型（首个为新建默认） */
  categories: readonly AccountCategory[];
}

/** 模板类型权威定义：新建选择顺序即此数组顺序 */
export const ACCOUNT_TEMPLATE_METAS: readonly AccountTemplateMeta[] = [
  {
    value: 'credit',
    label: '信用账户',
    kind: 'liability',
    groupKey: 'credit',
    categories: ['credit'],
  },
  {
    value: 'funds',
    label: '资金账户',
    kind: 'asset',
    groupKey: 'funds',
    categories: ['cash', 'bank', 'digital', 'other'],
  },
  {
    value: 'investment',
    label: '投资理财',
    kind: 'asset',
    groupKey: 'investment',
    categories: ['investment'],
  },
  {
    value: 'stored',
    label: '储值账户',
    kind: 'asset',
    groupKey: 'stored',
    categories: ['stored'],
  },
  {
    value: 'debt',
    label: '欠款',
    kind: 'liability',
    groupKey: 'credit',
    categories: ['loan'],
  },
  {
    value: 'lent',
    label: '借出',
    kind: 'asset',
    groupKey: 'investment',
    categories: ['lent'],
  },
] as const;

export interface AccountGroupMeta {
  value: AccountGroupKey;
  label: string;
}

/** 资产页四分组权威顺序（信用在上） */
export const ACCOUNT_GROUP_METAS: readonly AccountGroupMeta[] = [
  { value: 'credit', label: '信用账户' },
  { value: 'funds', label: '资金账户' },
  { value: 'investment', label: '投资理财' },
  { value: 'stored', label: '储值账户' },
] as const;

export const ACCOUNT_COLOR_OPTIONS: readonly string[] = [
  '#0F766E',
  '#059669',
  '#0284C7',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#494E62',
] as const;

export const ACCOUNT_ICON_OPTIONS: readonly string[] = ALL_ACCOUNT_CATALOG_ICONS;
