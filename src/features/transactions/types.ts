/**
 * 支出、收入与转账交易领域类型定义
 */
import type { CurrencyCode } from '../../shared/currency/currency';

export type TransactionType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'refund'
  | 'repayment'
  | 'adjustment';

/** 余额调账子类型：平账 / 利息入账 / 建户期初余额 */
export type AdjustmentKind = 'settle' | 'interest' | 'opening';

export interface Transaction {
  id: string;
  type: TransactionType;
  /** 交易原币金额（恒为正整数最小货币单位）；adjustment 时等于 Math.abs(adjustmentDeltaCents) */
  amountCents: number;
  /** 交易原币（账户结算货币；缺省兼容 CNY） */
  currency?: CurrencyCode;
  /** 交易时汇率快照：1 原币 = exchangeRate 基准币（可手动修改；缺省 1） */
  exchangeRate?: number;
  /** 折算基准币金额（最小单位，绝对值；缺省等于 amountCents） */
  baseAmountMinor?: number;
  /** 转账/还款对端金额（对端账户币种最小单位；缺省等于 amountCents） */
  toAmountMinor?: number | null;
  /** 支出、收入或退款归属分类 ID（退款沿用原支出分类）；转账、还款与调账为 null */
  categoryId: string | null;
  /** 支出账户 / 收入账户 / 转账转出账户 / 退款入账账户 / 还款负债账户 / 调账目标账户 ID */
  accountId: string;
  /** 转账转入账户 ID 或还款资金来源资产账户 ID（无账户直接还款与调账为 null） */
  toAccountId: string | null;
  /** 关联的原支出交易 ID；仅 refund 类型非空 */
  refundOfId: string | null;
  /** 手续费支出所属的还款记录 ID；其余交易为 null */
  feeOfId: string | null;
  /** 还款所还账期的出账日（YYYY-MM-DD）；仅 repayment 可非空，null 表示不指定账期 */
  cycleStatementDate: string | null;
  /** 欠款 / 借出账户转账的对方；空串表示沿用账户默认对方 */
  counterparty: string;
  /** 调账子类型（仅 adjustment 非空）：settle 平账 / interest 利息入账 / opening 期初余额 */
  adjustmentKind: AdjustmentKind | null;
  /** 调账有符号余额变动量（分，仅 adjustment 非空且非 0；正数增余额/减欠款，负数减余额/增欠款） */
  adjustmentDeltaCents: number | null;
  /** 调账前账户净余额（分，仅 adjustment 可非空） */
  balanceBeforeCents: number | null;
  /** 调账后账户净余额（分，仅 adjustment 可非空） */
  balanceAfterCents: number | null;
  /** 交易日期（YYYY-MM-DD） */
  occurredOn: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}

/** 附带分类名称/图标、账户名称及已退汇总金额的流水展示视图 */
export interface TransactionListItem extends Transaction {
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
  /** 所选分类为二级时其一级分类信息；一级分类或转账为 null */
  categoryParentId: string | null;
  categoryParentName: string | null;
  categoryParentIcon: string | null;
  categoryParentColor: string | null;
  accountName: string;
  toAccountName: string | null;
  /** 源账户 / 对端账户结算货币（联表带出） */
  accountCurrency?: CurrencyCode;
  toAccountCurrency?: CurrencyCode | null;
  /** 退款折算基准币累计金额（最小单位） */
  refundedBaseMinor?: number;
  /** 该笔支出累计已退款金额（分）；非支出或未退款为 0 */
  refundedCents: number;
  /** 查询时是否将退款冲减原支出。只影响收支统计及展示，不更改交易金额。 */
  offsetRefunds?: boolean;
  /** 退款流水所回指的原支出日期（YYYY-MM-DD）；仅 refund 且原支出存在时非空 */
  refundOfOccurredOn?: string | null;
}

export interface CreateTransactionInput {
  type: Exclude<TransactionType, 'refund' | 'repayment' | 'adjustment'>;
  /** 源账户币种金额（最小单位） */
  amountCents: number;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  occurredOn: string;
  note?: string;
  /** 转账对方（仅涉及欠款 / 借出账户时有意义） */
  counterparty?: string;
  /** 手动汇率快照（1 源币 = X 基准币）；缺省按交易时有效汇率自动取值 */
  exchangeRate?: number;
  /** 跨币种转账的转入金额（目标账户币种最小单位）；缺省按交易时汇率自动换算 */
  toAmountMinor?: number;
}

export type UpdateTransactionInput = CreateTransactionInput;

export interface CreateRepaymentInput {
  /** 被还款的负债账户 ID */
  liabilityAccountId: string;
  /** 资金来源资产账户 ID；传 null 表示不使用转入，直接无账户支出还款 */
  sourceAccountId: string | null;
  /** 还款金额（被还负债账户币种最小单位，须 > 0 且在系统安全范围内） */
  amountCents: number;
  /** 手动汇率快照（1 负债账户币 = X 基准币）；缺省按交易时有效汇率自动取值 */
  exchangeRate?: number;
  /** 跨币种还款时付款来源账户扣款金额（来源账户币种最小单位）；缺省按交易时汇率自动换算 */
  toAmountMinor?: number;
  /** 还款日期（YYYY-MM-DD） */
  occurredOn: string;
  note?: string;
  /** 还款手续费（分，>= 0，缺省 0）；> 0 时须有付款来源账户，同事务生成一笔独立支出流水 */
  feeCents?: number;
  /** 所还账期的出账日；缺省 / null 表示不指定账期（按最早账期优先抵扣） */
  cycleStatementDate?: string | null;
}

export interface UpdateRepaymentInput {
  /** 资金来源资产账户 ID；传 null 表示无账户直接还款 */
  sourceAccountId: string | null;
  amountCents: number;
  occurredOn: string;
  note?: string;
  /** 还款手续费（付款来源账户币种最小单位，>= 0，缺省 0）；编辑时同步更新关联手续费流水 */
  feeCents?: number;
  /** 所还账期的出账日；undefined 保持原值，null 清除 */
  cycleStatementDate?: string | null;
  /** 手动汇率快照（1 负债账户币 = X 基准币）；缺省保留原汇率或按当前汇率自动取值 */
  exchangeRate?: number;
  /** 跨币种还款时付款来源账户扣款金额（来源账户币种最小单位） */
  toAmountMinor?: number;
}

export interface CreateRefundInput {
  /** 被退款的原支出交易 ID */
  originalTransactionId: string;
  /** 本次退款金额（退款入账账户币种最小单位，须 > 0，不限制金额上限以兼容含运费/补偿金场景） */
  amountCents: number;
  /** 手动汇率快照（1 退款账户币 = X 基准币）；缺省按交易时有效汇率自动取值 */
  exchangeRate?: number;
  /** 退款退回的资金账户 ID */
  accountId: string;
  /** 退款日期（YYYY-MM-DD） */
  occurredOn: string;
  note?: string;
}

export interface UpdateRefundInput {
  amountCents: number;
  accountId: string;
  occurredOn: string;
  note?: string;
  /** 手动汇率快照（1 退款账户币 = X 基准币）；缺省保留原汇率或按当前汇率自动取值 */
  exchangeRate?: number;
}

export interface MonthlySummary {
  /** 统计支出（分）；冲减时归属原支出日期，超退可为负。 */
  expenseCents: number;
  incomeCents: number;
  balanceCents: number;
  transferCents: number;
  /** 当月退款总额（单位：分） */
  refundCents: number;
  transactionCount: number;
}

export interface DailyTransactionSection {
  occurredOn: string;
  /** 当日支出总额（单位：分） */
  expenseCents: number;
  /** 当日收入总额（分），仅计入收入模式包含当日退款。 */
  incomeCents: number;
  refundCents: number;
  items: TransactionListItem[];
}

export interface MonthlyLedger {
  monthKey: string;
  summary: MonthlySummary;
  sections: DailyTransactionSection[];
}

export type LedgerPeriodMode = 'month' | 'year' | 'all';

export interface PeriodLedger {
  mode: LedgerPeriodMode;
  periodKey: string;
  summary: MonthlySummary;
  sections: DailyTransactionSection[];
}

/** 按周期分页查询返回结构（汇总由 SQL 直接全量聚合，流水增量分页读取） */
export interface PeriodLedgerPage {
  mode: LedgerPeriodMode;
  periodKey: string;
  summary: MonthlySummary;
  items: TransactionListItem[];
  hasMore: boolean;
}

/** 单账户流水分页查询返回结构（彻底消除硬编码 1000 笔上限） */
export interface AccountTransactionsPage {
  items: TransactionListItem[];
  hasMore: boolean;
}

export interface BalanceDelta {
  accountId: string;
  deltaCents: number;
}

/**
 * 基于历史收支流水实时派生的「分类 → 最近使用活跃账户」记忆快照（仅统计未停用账户，排除转账与退款）
 */
export interface CategoryAccountMemory {
  /** 精确分类 ID（一级或二级）最近一次使用的活跃账户 ID */
  byCategoryId: Readonly<Record<string, string>>;
  /** 一级大类 ID（聚合该一级分类自身及其下属全部二级分类）最近一次使用的活跃账户 ID */
  byRootCategoryId: Readonly<Record<string, string>>;
  /** 收支类型（expense / income）全局最近一次使用的活跃账户 ID */
  byType: Partial<Readonly<Record<'expense' | 'income', string>>>;
}

/** 账单搜索与多维筛选条件（所有维度均为可选，组合时取逻辑与） */
export interface TransactionSearchFilter {
  /** 关键词：模糊匹配备注、分类名（含一级父分类）与关联账户名 */
  keyword?: string;
  /** 交易类型筛选列表；收入含计入收入的退款，退款可单独筛选。 */
  types?: readonly TransactionType[];
  /** 分类 ID（传入一级分类时自动包含其下属全部二级分类） */
  categoryId?: string | null;
  /** 账户 ID（匹配 account_id 或 to_account_id） */
  accountId?: string | null;
  /** 起始日期（YYYY-MM-DD，含当日） */
  startDate?: string | null;
  /** 截止日期（YYYY-MM-DD，含当日） */
  endDate?: string | null;
  /** 最小金额（分，含） */
  minAmountCents?: number | null;
  /** 最大金额（分，含） */
  maxAmountCents?: number | null;
  /** 分页大小（默认 40） */
  limit?: number;
  /** 分页偏移量（默认 0） */
  offset?: number;
}

/** 账单搜索分页结果与命中范围汇总 */
export interface TransactionSearchPage {
  items: TransactionListItem[];
  totalCount: number;
  /** 命中原单的原始支出合计，供冲减后对照。 */
  totalOriginalExpenseCents: number;
  /** 命中范围按退款处理偏好计算的支出和收入。 */
  totalExpenseCents: number;
  totalIncomeCents: number;
  /** 命中的退款流水原额，仅供核对，不再参与加减。 */
  totalRefundCents: number;
  hasMore: boolean;
}

/** 单账户账期区间只读聚合结果（信用账户账期展示用，净额 = 支出 − 退款） */
export interface AccountRangeSummary {
  expenseCents: number;
  refundCents: number;
  netExpenseCents: number;
}

/** 账户最早支出日期（账期枚举起点）；无支出为 null */
export type EarliestExpenseDate = string | null;
