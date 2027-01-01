/**
 * 快捷批量记账纯规则（无 UI / 无数据库依赖）：
 * - 行继承：新增行默认继承上一行的收支类型 / 分类 / 账户，金额与备注清空；首行用记忆账户与默认支出分类；
 * - 复制：完整副本插入被复制行下一行（含金额表达式与备注），localId 由外部工厂签发保证唯一；
 * - 合计与入账装配：金额一律按整数「分」求值（复用 amount-expression），空行跳过、非法行整批拒绝。
 */
import type { CurrencyCode } from '../../shared/currency/currency';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import {
  centsToAmountExpression,
  evaluateAmountExpression,
  hasPendingOperation,
} from './amount-expression';
import type { CreateTransactionInput } from './types';

export interface BatchDraftRow {
  localId: string;
  type: 'expense' | 'income';
  /** 金额表达式文本（与记一笔同款：数字、两位小数、+ / -） */
  amountExpr: string;
  categoryId: string;
  accountId: string;
  note: string;
  /** 可选的单行覆盖日期（YYYY-MM-DD）；未设置时跟随整批默认日期 */
  occurredOn?: string;
}

export interface BatchRowStats {
  validCount: number;
  expenseCents: number;
  incomeCents: number;
}

export interface BatchSummaryOptions {
  /** 每行金额所属币种（按账户结算货币）；缺省 CNY */
  rowCurrency?: (row: BatchDraftRow) => CurrencyCode;
  /** 合计展示折算到基准币（默认原值累加） */
  convertToBase?: (cents: number, currency: CurrencyCode) => number;
}

export interface BuildBatchInputsParams {
  rows: readonly BatchDraftRow[];
  occurredOn: string;
  /** 每行金额所属币种（按账户结算货币）；缺省 CNY */
  rowCurrency?: (row: BatchDraftRow) => CurrencyCode;
}

export type BuildBatchInputsResult =
  | { ok: true; inputs: CreateTransactionInput[] }
  | { ok: false; message: string; errorLocalId?: string };

/** 行金额求值为「该账户币种最小单位」；空表达式或结果非正返回 null（合计与校验共用同一口径） */
export function batchRowCents(
  row: BatchDraftRow,
  currency: CurrencyCode = 'CNY'
): number | null {
  const cents = evaluateAmountExpression(row.amountExpr, currency);
  return cents !== null && cents > 0 && cents <= MAX_AMOUNT_CENTS ? cents : null;
}

/** 完全空行（无金额、无备注）：入账装配时静默跳过 */
export function isBatchRowEmpty(row: BatchDraftRow): boolean {
  return !row.amountExpr.trim() && !row.note.trim();
}

/** 实时合计（基准币最小单位）：只统计金额有效（> 0 且不超单笔上限）的行 */
export function summarizeBatchRows(
  rows: readonly BatchDraftRow[],
  options?: BatchSummaryOptions
): BatchRowStats {
  const currencyOf = options?.rowCurrency ?? (() => 'CNY' as CurrencyCode);
  const convertToBase = options?.convertToBase ?? ((cents: number) => cents);
  let validCount = 0;
  let expenseCents = 0;
  let incomeCents = 0;
  for (const row of rows) {
    const currency = currencyOf(row);
    const cents = batchRowCents(row, currency);
    if (cents === null) {
      continue;
    }
    validCount += 1;
    const baseCents = convertToBase(cents, currency);
    if (row.type === 'expense') {
      expenseCents += baseCents;
    } else {
      incomeCents += baseCents;
    }
  }
  return { validCount, expenseCents, incomeCents };
}

/** 新增行：继承上一行类型 / 分类 / 账户（「复制上一行」快捷，同分类连续多笔只改金额）；无上一行用首行默认值 */
export function createInheritedRow(params: {
  newId: string;
  previous: BatchDraftRow | null;
  fallbackCategoryId: string;
  fallbackAccountId: string;
}): BatchDraftRow {
  const { newId, previous, fallbackCategoryId, fallbackAccountId } = params;
  return {
    localId: newId,
    type: previous?.type ?? 'expense',
    amountExpr: '',
    categoryId: previous?.categoryId || fallbackCategoryId,
    accountId: previous?.accountId || fallbackAccountId,
    note: '',
  };
}

/** 完整复制一行：保留类型 / 分类 / 账户 / 金额表达式 / 备注 / 独立日期，仅签发新 localId */
export function copyBatchRow(row: BatchDraftRow, newId: string): BatchDraftRow {
  return { ...row, localId: newId };
}

/** 把副本插入被复制行的下一行（不改动原行与其他行） */
export function insertRowAfter(
  rows: readonly BatchDraftRow[],
  afterLocalId: string,
  created: BatchDraftRow
): BatchDraftRow[] {
  const idx = rows.findIndex((r) => r.localId === afterLocalId);
  if (idx < 0) {
    return [...rows, created];
  }
  return [...rows.slice(0, idx + 1), created, ...rows.slice(idx + 1)];
}

/**
 * 装配批量入账输入（单一口径，供页面直接消费 createTransactionsBatch）：
 * - 空行跳过；金额缺失 / 非正 / 超上限、缺分类或账户的行按行号报错，整批不装配；
 * - 含加减运算的表达式先求值再写回为规整金额文本。
 */
export function buildBatchInputs({
  rows,
  occurredOn,
  rowCurrency,
}: BuildBatchInputsParams): BuildBatchInputsResult {
  const currencyOf = rowCurrency ?? (() => 'CNY' as CurrencyCode);
  const inputs: CreateTransactionInput[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (isBatchRowEmpty(row)) {
      continue;
    }
    const cents = batchRowCents(row, currencyOf(row));
    if (cents === null) {
      return {
        ok: false,
        message: `第 ${i + 1} 行金额无效，请输入大于 0 且不超过上限的金额`,
        errorLocalId: row.localId,
      };
    }
    if (!row.categoryId || !row.accountId) {
      return {
        ok: false,
        message: `第 ${i + 1} 行缺少分类或账户`,
        errorLocalId: row.localId,
      };
    }
    inputs.push({
      type: row.type,
      amountCents: cents,
      categoryId: row.categoryId,
      accountId: row.accountId,
      toAccountId: null,
      occurredOn: row.occurredOn ?? occurredOn,
      note: row.note.trim(),
    });
  }
  if (inputs.length === 0) {
    return { ok: false, message: '请至少填写一笔有效金额' };
  }
  return { ok: true, inputs };
}

/** 「下一笔」落行前的行内规整：待计算表达式先求值写回；返回 null 表示金额无效应停留当前行 */
export function settleRowAmountExpr(
  row: BatchDraftRow,
  currency: CurrencyCode = 'CNY'
): string | null {
  const cents = batchRowCents(row, currency);
  if (cents === null) {
    return null;
  }
  return hasPendingOperation(row.amountExpr)
    ? centsToAmountExpression(cents, currency)
    : row.amountExpr;
}

/** 分类展示标签：二级分类拼「一级 · 二级」，与记一笔抬头一致 */
export function resolveBatchCategoryLabel(
  categories: readonly { id: string; name: string; parentId: string | null }[],
  categoryId: string
): string {
  const selected = categories.find((c) => c.id === categoryId);
  if (!selected) {
    return '';
  }
  if (selected.parentId) {
    const parent = categories.find((c) => c.id === selected.parentId);
    return parent ? `${parent.name} · ${selected.name}` : selected.name;
  }
  return selected.name;
}