/**
 * 周期性账单、弹性月薪、房贷（含提前还款）与信用卡账单/还款日领域类型定义
 */

export type RecurringPlanKind = 'fixed_expense' | 'salary' | 'mortgage' | 'credit_card';

/** 支出/房贷计划扣款方式：single=仅单账户，ordered=按顺位余额不足自动切换，manual=不设账户每次扣款手动选 */
export type RecurringDeductMode = 'single' | 'ordered' | 'manual';

export type RecurringPostingWarningCode = 'already_posted_period' | 'past_due' | 'same_month_expense';

/** 周期计划入账前的提醒项（非硬性阻断，需用户二次确认） */
export interface RecurringPostingWarning {
  code: RecurringPostingWarningCode;
  message: string;
}

/** 最近一次入账的可撤回快照：记录流水 ID 与入账前的计划状态，支持一键撤回 */
export interface RecurringPostingSnapshot {
  transactionId: string;
  kind: 'fixed_expense' | 'salary' | 'mortgage';
  periodKey: string;
  postedOn: string;
  amountCents: number;
  previousLastPostedPeriod: string | null;
  previousLastPostedDate: string | null;
  previousAmountCents: number;
  /** 房贷入账前的本息状态（撤回时原样恢复） */
  mortgageBefore?: MortgageDetails;
}

export type RecurringFrequency = 'monthly' | 'quarterly' | 'yearly' | 'weekly';

export type MortgageRepaymentMethod = 'equal_installment' | 'equal_principal';

export type MortgagePrepaymentMode = 'reduce_payment' | 'shorten_term';

/** 房贷利率调整记录：自指定自然月起按新年利率计息 */
export interface MortgageRateAdjustment {
  id: string;
  /** 生效月份（YYYY-MM），该月及以后到期的期次使用新利率 */
  effectiveFrom: string;
  /** 年利率（万分比 bps，如 3.85% = 385） */
  annualRateBps: number;
  note: string;
}

/** 房贷计划历史版本摘要：用于对照调整前后的下期月供与剩余总利息 */
export interface MortgagePlanVersion {
  id: string;
  /** 快照记录时间（ISO 时间戳） */
  capturedAt: string;
  /** 记录时所用利率的月份口径（YYYY-MM） */
  effectiveFrom: string;
  annualRateBps: number;
  remainingPrincipalCents: number;
  remainingMonths: number;
  nextPaymentCents: number;
  totalInterestCents: number;
  reason: string;
}

export interface MortgageDetails {
  /** 还款模式：equal_installment（等额本息）| equal_principal（等额本金） */
  method: MortgageRepaymentMethod;
  /** 原始贷款总额（分） */
  originalPrincipalCents: number;
  /** 当前剩余未还本金（分） */
  remainingPrincipalCents: number;
  /** 年利率（万分比 bps，如 3.45% = 345，杜绝浮点误差） */
  annualRateBps: number;
  /** 原始总期数（月） */
  totalMonths: number;
  /** 当前剩余期数（月） */
  remainingMonths: number;
  /** 上次还款/计息基准日期（YYYY-MM-DD，用于提前还款按日计算应结利息） */
  lastPaymentDate?: string;
  /** 未来/历史分段利率调整（按生效月份排序，最多 24 项） */
  rateAdjustments?: MortgageRateAdjustment[];
  /** 历史计划版本摘要（最多 12 条，最新在前） */
  planHistory?: MortgagePlanVersion[];
}

export interface CreditCardCycleDetails {
  /** 账单日（1~28） */
  statementDay: number;
  /** 还款日（1~28） */
  dueDay: number;
}

export interface RecurringPlan {
  id: string;
  name: string;
  kind: RecurringPlanKind;
  /** 周期频率（月薪 / 房贷 / 信用卡固定为 monthly） */
  frequency: RecurringFrequency;
  /** 每月/每季/每年触发日（1~28，或周几 1~7 当 frequency=weekly） */
  dayOfCycle: number;
  /** 季度/年度触发月份锚点（yearly 为 1~12，quarterly 为季内第 1~3 月；缺省时按 createdAt 推导或回退 1） */
  monthOfCycle?: number | null;
  /** 基准金额（分）：固定支出金额 / 基准月薪；房贷自动按剩余本息计算；信用卡读取账户实时欠款 */
  amountCents: number;
  /** 关联账户 ID（支出首位扣款户 / 月薪入账户 / 房贷首位扣款户 / 信用卡负债账户） */
  accountId: string;
  /** 扣款方式（仅 fixed_expense / mortgage 生效；缺省 single 兼容旧计划） */
  deductMode?: RecurringDeductMode;
  /** 按顺位排列的候选取款账户 ID（仅 deductMode='ordered' 生效，首位与 accountId 同步） */
  deductAccountIds?: string[];
  /** 关联分类 ID（信用卡模式可为 null） */
  categoryId: string | null;
  /** 是否开启到期自动入账（弹性月薪与信用卡默认关闭，由用户确认或一键触发） */
  autoPost: boolean;
  /** 是否启用本计划 */
  enabled: boolean;
  /** 最近一次已入账的周期键（如 YYYY-MM / YYYY-Q1 / YYYY / YYYY-Wxx），用于严格幂等防重 */
  lastPostedPeriod: string | null;
  /** 最近一次入账日期（YYYY-MM-DD） */
  lastPostedDate: string | null;
  note: string;
  mortgage?: MortgageDetails;
  creditCard?: CreditCardCycleDetails;
  /** 最近一次入账快照，用于撤回误操作；无则不可撤回 */
  lastPosting?: RecurringPostingSnapshot;
  /** 固定支出中的订阅标记：仅用于“现金流与订阅”页筛选，不改变周期入账规则 */
  isSubscription?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 房贷还款计划中的单期明细 */
export interface MortgageScheduleItem {
  /** 自当前起的第几期（1 起） */
  period: number;
  /** 应还日期（YYYY-MM-DD） */
  dueOn: string;
  paymentCents: number;
  principalCents: number;
  interestCents: number;
  /** 还完本期后的剩余本金（分） */
  remainingPrincipalCents: number;
}

export interface MortgageInstallmentPreview {
  /** 本期月供总额（分） */
  paymentCents: number;
  /** 其中偿还本金（分） */
  principalCents: number;
  /** 其中偿还利息（分） */
  interestCents: number;
  /** 还完本期后的剩余本金（分） */
  remainingPrincipalAfterCents: number;
}

export interface MortgagePrepaymentSimulation {
  /** 本次提前归还本金（分） */
  prepayPrincipalCents: number;
  /** 自上次还款日至提前还款日按日计息的应结利息（分） */
  accruedInterestCents: number;
  /** 本次提前还款总需支付（提前还本 + 结清当期占用利息，分） */
  totalCashOutCents: number;
  /** 计息天数 */
  interestDays: number;
  /** 提前还款后的新剩余本金（分） */
  newRemainingPrincipalCents: number;
  /** 提前还款后的新剩余期数（月） */
  newRemainingMonths: number;
  /** 提前还款前原本下月月供（分） */
  previousNextPaymentCents: number;
  /** 提前还款后首月（次月）新月供总额（分） */
  newFirstMonthPaymentCents: number;
  /** 提前还款后首月（次月）本金部分（分） */
  newFirstMonthPrincipalCents: number;
  /** 提前还款后首月（次月）利息部分（分） */
  newFirstMonthInterestCents: number;
  /** 提前还款累计节省总利息估算（分） */
  interestSavedCents: number;
  /** 是否已全额结清房贷 */
  paidOff: boolean;
}

export interface SalaryAdjustmentInput {
  /** 实际到账日期（YYYY-MM-DD，支持提前或延时发放） */
  occurredOn: string;
  /** 当月扣款金额（分，如迟到/请假/个税补扣，>= 0） */
  deductionCents: number;
  /** 当月额外补贴/绩效（分，>= 0） */
  bonusCents: number;
  /** 覆盖备注 */
  extraNote?: string;
}
