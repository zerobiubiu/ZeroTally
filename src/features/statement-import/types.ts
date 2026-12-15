export const MAX_STATEMENT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_STATEMENT_ROWS = 20_000;

/** 外部账单导入（微信支付 / 支付宝 / 银行）领域类型 */
export type StatementSource = 'wechat' | 'alipay' | 'bank';
export type StatementDirection = 'expense' | 'income';

/** 从账单中解析出的一笔有效收支流水 */
export interface ParsedStatementRow {
  /** 源文件行号（1 起，便于定位核对） */
  sourceRow: number;
  occurredOn: string;
  type: StatementDirection;
  amountCents: number;
  counterparty: string;
  note: string;
  /** 源文件交易单号/流水号（仅用于文件内去重，不写入交易表） */
  reference: string;
}

export interface SkippedReasonCount {
  reason: string;
  count: number;
}

export interface ParsedStatement {
  source: StatementSource;
  filename: string;
  sheetName: string | null;
  rows: ParsedStatementRow[];
  skippedCount: number;
  skippedReasons: SkippedReasonCount[];
  warnings: string[];
}

/** 预览页的可编辑草稿行：分类、收支方向、勾选与疑似重复标记 */
export interface StatementDraftRow extends ParsedStatementRow {
  categoryId: string | null;
  selected: boolean;
  duplicate: boolean;
}

/** 已提交的导入批次，用于展示历史与安全撤销（存 app_settings.statement_batches_v1） */
export interface StatementBatchRecord {
  id: string;
  source: StatementSource;
  filename: string;
  accountId: string;
  importedAt: string;
  transactionIds: string[];
  fingerprints: string[];
  rowCount: number;
}

/** 提交导入时每笔流水的最终字段 */
export interface StatementCommitRow {
  occurredOn: string;
  type: StatementDirection;
  amountCents: number;
  counterparty: string;
  note: string;
  categoryId: string;
}
