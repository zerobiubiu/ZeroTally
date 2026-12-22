import type { CurrencyCode } from '../../shared/currency/currency';
import type { ThemePreference } from '../../theme/theme-context';
import type {
  AccountCategory,
  AccountKind,
  AccountTemplateType,
  StatementDayRule,
} from '../accounts/types';
import type { CategoryType } from '../categories/types';
import type { QuickRecordType } from '../quick-record/types';
import type { AdjustmentKind, TransactionType } from '../transactions/types';

export interface ExportedAccount {
  id: string;
  name: string;
  kind: AccountKind;
  kindLabel: string;
  category: AccountCategory;
  categoryLabel: string;
  /** 账户模板类型（v6 起导出；旧备份缺失按 category 推导） */
  templateType: AccountTemplateType;
  templateLabel: string;
  /** 账户结算货币（v9 起导出；旧备份缺失按 CNY） */
  currency: CurrencyCode;
  balanceCents: number;
  balanceYuan: string;
  includeInNetWorth: boolean;
  includeInTotalAssets: boolean;
  isSelectable: boolean;
  icon: string;
  color: string;
  sortOrder: number;
  isArchived: boolean;
  note: string;
  cardNumber: string;
  bankName: string;
  bankBranch: string;
  openedOn: string;
  /** 出账日（1-31，仅 credit），未设为 null */
  statementDay: number | null;
  /** 出账日当天消费归属规则（'next' 计入下一期 / 'current' 计入本期；旧备份缺失默认 'next'） */
  statementDayRule: StatementDayRule;
  /** 每月还款日 / 收款日（1-31，credit / debt / lent），未设为 null */
  repaymentDay: number | null;
  /** 信用额度（分，仅 credit），未设为 null */
  creditLimitCents: number | null;
  /** 对方 / 归属人，未填为 null */
  counterparty: string | null;
  /** 年利率（基点），未设为 null */
  interestRateBp: number | null;
  /** 起息日（YYYY-MM-DD），未设为 null */
  interestStartDate: string | null;
  /** 固定存款存期（月），未设为 null */
  depositTermMonths: number | null;
  /** 固定存款起存日（YYYY-MM-DD），未设为 null */
  depositStartDate: string | null;
  /** 到期提醒提前天数（0-7），未设为 null */
  reminderDaysBefore: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedCategory {
  id: string;
  name: string;
  type: CategoryType;
  typeLabel: string;
  icon: string;
  color: string;
  /** 上级一级分类；一级分类为 null */
  parentId: string | null;
  parentName: string | null;
  sortOrder: number;
  isSystem: boolean;
  isArchived: boolean;
  createdAt: string;
}

export interface ExportedQuickTemplate {
  id: string;
  name: string;
  type: QuickRecordType;
  amountCents: number;
  amountYuan: string;
  categoryId: string;
  accountId: string;
  note: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedTransaction {
  id: string;
  occurredOn: string;
  type: TransactionType;
  typeLabel: string;
  amountCents: number;
  amountYuan: string;
  /** 交易原币（v9 起导出；旧备份缺失按来源账户币种或 CNY） */
  currency: CurrencyCode;
  /** 交易时汇率快照：1 原币 = X 基准币（v9 起导出；旧备份按 1） */
  exchangeRate: number;
  /** 折算基准币金额（最小单位，v9 起导出；旧备份按 amountCents） */
  baseAmountMinor: number;
  /** 跨币种转账/还款对端账户币种金额（最小单位，v9 起导出；同币种为 null） */
  toAmountMinor: number | null;
  categoryId: string | null;
  categoryName: string | null;
  /** 所选分类为二级时的一级分类名称 */
  parentCategoryName: string | null;
  accountId: string;
  accountName: string;
  toAccountId: string | null;
  toAccountName: string | null;
  /** 关联的原支出 ID（仅退款记录非空） */
  refundOfId: string | null;
  /** 手续费所属的还款 ID（v7 起导出），其余为 null */
  feeOfId: string | null;
  /** 还款所还账期的出账日（v7 起导出），未指定为 null */
  cycleStatementDate: string | null;
  /** 欠款 / 借出转账的对方（v7 起导出），未填为空串 */
  counterparty: string;
  /** 调账子类型（v8 起导出，仅 adjustment 非空）：settle / interest / opening */
  adjustmentKind: AdjustmentKind | null;
  /** 调账有符号变动额（分，v8 起导出，仅 adjustment 非空） */
  adjustmentDeltaCents: number | null;
  /** 调账前账户净余额（分，v8 起导出，仅 adjustment 可非空） */
  balanceBeforeCents: number | null;
  /** 调账后账户净余额（分，v8 起导出，仅 adjustment 可非空） */
  balanceAfterCents: number | null;
  /** 累计已退款金额（分） */
  refundedCents: number;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerExportPayload {
  schemaVersion: number;
  app: 'ZeroTally';
  kind: 'full-backup';
  currency: CurrencyCode;
  exportedAt: string;
  integrity: {
    algorithm: 'fnv1a-64-v1';
    checksum: string;
  };
  settings: {
    themePreference: ThemePreference;
    /**
     * 非敏感应用配置快照（白名单键值，含外观/诊断配置/预算/周期/报销/提醒/安全开关等）。
     * 绝不包含 PIN 哈希、云盘密码或 OAuth Token。
     */
    appSettings: Record<string, string>;
  };
  summary: {
    netWorthCents: number;
    netWorthYuan: string;
    totalAssetsCents: number;
    totalAssetsYuan: string;
    totalLiabilitiesCents: number;
    totalLiabilitiesYuan: string;
    accountCount: number;
    categoryCount: number;
    quickTemplateCount: number;
    transactionCount: number;
  };
  accounts: ExportedAccount[];
  categories: ExportedCategory[];
  quickTemplates: ExportedQuickTemplate[];
  transactions: ExportedTransaction[];
}

export interface GeneratedExportArtifact {
  filename: string;
  mimeType: 'application/json';
  content: string;
  /** 内容是否为 AES-256-GCM 加密信封；开启备份保护时为 true */
  encrypted: boolean;
  transactionCount: number;
  accountCount: number;
  categoryCount: number;
  quickTemplateCount: number;
}

export interface ValidatedLedgerImport {
  payload: LedgerExportPayload;
  checksumMatched: boolean;
  warnings: string[];
}
