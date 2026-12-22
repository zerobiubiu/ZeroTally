import {
  getCurrencyDecimals,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { isValidIsoDate } from '../../shared/date/date';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import { decodeStatementText, parseCsvRows } from './csv';
import {
  MAX_STATEMENT_FILE_BYTES,
  MAX_STATEMENT_ROWS,
  type ParsedStatement,
  type ParsedStatementRow,
  type StatementDirection,
  type StatementSource,
} from './types';
import { parseXlsxRows } from './xlsx';

const MAX_HEADER_SCAN_ROWS = 80;
const MAX_PARSED_COUNTERPARTY_LENGTH = 40;
const MAX_PARSED_NOTE_LENGTH = 120;
const MAX_REFERENCE_LENGTH = 80;

interface SourceMapping {
  date: number[];
  direction: number | null;
  amount: number | null;
  incomeAmount: number | null;
  expenseAmount: number | null;
  counterparty: number | null;
  item: number | null;
  note: number | null;
  status: number | null;
  reference: number | null;
}

interface HeaderMatch {
  source: StatementSource;
  headerIndex: number;
  mapping: SourceMapping;
}

type RowParseResult = { ok: true; row: ParsedStatementRow } | { ok: false; reason: string };

/** 统一规范化表头：去掉空白/全角空格，全角括号转半角，便于匹配不同银行导出。 */
export function normalizeHeaderCell(raw: string): string {
  return raw
    .replace(/^\ufeff/, '')
    .trim()
    .replace(/[\s\u3000]+/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/：/g, ':');
}

function buildHeaderMap(row: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  row.forEach((cell, index) => {
    const normalized = normalizeHeaderCell(cell);
    if (normalized && !map.has(normalized)) map.set(normalized, index);
  });
  return map;
}

function findOne(map: Map<string, number>, aliases: readonly string[]): number | null {
  for (const alias of aliases) {
    const index = map.get(normalizeHeaderCell(alias));
    if (index !== undefined) return index;
  }
  return null;
}

function findAll(map: Map<string, number>, aliases: readonly string[]): number[] {
  const result: number[] = [];
  for (const alias of aliases) {
    const index = map.get(normalizeHeaderCell(alias));
    if (index !== undefined && !result.includes(index)) result.push(index);
  }
  return result;
}

function buildWechatMapping(map: Map<string, number>): SourceMapping {
  return {
    date: findAll(map, ['交易时间', '交易日期']),
    direction: findOne(map, ['收/支', '收支']),
    amount: findOne(map, ['金额(元)', '金额', '交易金额']),
    incomeAmount: null,
    expenseAmount: null,
    counterparty: findOne(map, ['交易对方', '对方名称']),
    item: findOne(map, ['商品', '商品说明', '交易类型']),
    note: findOne(map, ['备注']),
    status: findOne(map, ['当前状态', '交易状态']),
    reference: findOne(map, ['交易单号', '交易订单号', '交易号']),
  };
}

function buildAlipayMapping(map: Map<string, number>): SourceMapping {
  return {
    date: findAll(map, ['交易时间', '交易创建时间', '付款时间', '交易日期']),
    direction: findOne(map, ['收/支', '收支']),
    amount: findOne(map, ['金额', '金额(元)', '交易金额']),
    incomeAmount: null,
    expenseAmount: null,
    counterparty: findOne(map, ['交易对方', '对方名称']),
    item: findOne(map, ['商品说明', '商品名称', '交易分类']),
    note: findOne(map, ['备注']),
    status: findOne(map, ['交易状态', '资金状态']),
    reference: findOne(map, ['交易订单号', '交易号', '商家订单号']),
  };
}

function buildBankMapping(map: Map<string, number>): SourceMapping {
  return {
    date: findAll(map, ['交易日期', '交易时间', '记账日期', '日期', '入账日期', '交易发生日']),
    direction: findOne(map, ['收支', '收/支', '借贷标志', '交易方向', '收支方向', '借贷']),
    amount: findOne(map, ['交易金额', '金额', '发生额', '交易发生额']),
    incomeAmount: findOne(map, ['收入金额', '收入', '存入', '贷方发生额', '收入额']),
    expenseAmount: findOne(map, ['支出金额', '支出', '支取', '借方发生额', '支出额']),
    counterparty: findOne(map, [
      '交易对方',
      '对方户名',
      '对方名称',
      '交易对手',
      '对方账户名称',
      '收款方',
    ]),
    item: findOne(map, ['交易摘要', '摘要', '用途', '交易类型']),
    note: findOne(map, ['备注', '附言', '备注信息']),
    status: findOne(map, ['交易状态', '状态']),
    reference: findOne(map, ['交易流水号', '交易序号', '流水号', '凭证号']),
  };
}

function locateHeader(rows: readonly (readonly string[])[]): HeaderMatch {
  const limit = Math.min(rows.length, MAX_HEADER_SCAN_ROWS);
  const alipayMarkerKeys = [
    '交易订单号',
    '交易号',
    '交易分类',
    '收付款方式',
    '商品说明',
    '交易创建时间',
    '商家订单号',
  ].map(normalizeHeaderCell);
  for (let i = 0; i < limit; i += 1) {
    const row = rows[i]!;
    if (row.length < 2) continue;
    const map = buildHeaderMap(row);

    const wechat = buildWechatMapping(map);
    const hasWechatMarker =
      map.has('商户单号') || map.has('当前状态') || map.has('交易单号') || map.has('微信支付');
    if (
      wechat.date.length > 0 &&
      wechat.direction !== null &&
      wechat.amount !== null &&
      hasWechatMarker
    ) {
      return { source: 'wechat', headerIndex: i, mapping: wechat };
    }

    const alipay = buildAlipayMapping(map);
    const hasAlipayMarker = alipayMarkerKeys.some((key) => map.has(key));
    if (
      alipay.date.length > 0 &&
      alipay.direction !== null &&
      alipay.amount !== null &&
      hasAlipayMarker
    ) {
      return { source: 'alipay', headerIndex: i, mapping: alipay };
    }

    const bank = buildBankMapping(map);
    if (
      bank.date.length > 0 &&
      (bank.amount !== null || bank.incomeAmount !== null || bank.expenseAmount !== null)
    ) {
      return { source: 'bank', headerIndex: i, mapping: bank };
    }
  }
  throw new Error(
    '未识别到账单表头。支持微信支付账单（XLSX/CSV）、支付宝账单（CSV）和常见银行流水（CSV/XLSX），需包含交易日期与金额列'
  );
}

function cellAt(row: readonly string[], index: number | null): string {
  if (index === null || index < 0 || index >= row.length) return '';
  return (row[index] ?? '').trim();
}

/** 将常见账单日期（YYYY-MM-DD / YYYY/M/D / YYYY年M月D日 / YYYYMMDD / 带时间）规范为 YYYY-MM-DD。 */
export function normalizeStatementDate(raw: string): string | null {
  const text = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!text) return null;
  const match =
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:[日\sT]|$)/.exec(text) ??
    /^(\d{4})(\d{2})(\d{2})(?:\D|$)/.exec(text);
  if (!match) return null;
  const year = match[1]!;
  const month = match[2]!.padStart(2, '0');
  const day = match[3]!.padStart(2, '0');
  const iso = `${year}-${month}-${day}`;
  return isValidIsoDate(iso) ? iso : null;
}

/**
 * 将账单金额文本解析为目标币种最小货币单位（支持符号、逗号、括号负数、前置正负号与最多四位小数四舍五入）。
 * 金额文本按「主单位」语义解析，小数位按目标币种精度取整（如 JPY/KRW 无小数）。
 */
export function parseStatementAmount(
  raw: string,
  currency: CurrencyCode = 'CNY'
): { sign: -1 | 0 | 1; cents: number } | null {
  let text = raw.trim().replace(/["'¥￥$,\s，]/g, '');
  if (!text) return null;
  let negativeByParens = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negativeByParens = true;
    text = text.slice(1, -1);
  }
  let sign: -1 | 1 = 1;
  if (text.startsWith('-') || text.startsWith('−')) {
    sign = -1;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  if (!/^\d+(?:\.\d{1,4})?$/.test(text)) return null;
  const decimals = getCurrencyDecimals(currency);
  const [wholePart = '0', fracPart = ''] = text.split('.');
  if (wholePart.length > 12) return null;
  const padLength = decimals + 1;
  const padded = (fracPart + '0'.repeat(padLength)).slice(0, padLength);
  const factor = 10 ** decimals;
  let cents =
    Number(wholePart) * factor + (decimals > 0 ? Number(padded.slice(0, decimals) || '0') : 0);
  if (Number(padded[decimals] ?? '0') >= 5) cents += 1;
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_AMOUNT_CENTS) return null;
  if (cents === 0) return { sign: 0, cents: 0 };
  if (negativeByParens) sign = -1;
  return { sign, cents };
}

function makeStatementRow(params: {
  sourceRow: number;
  occurredOn: string;
  type: StatementDirection;
  amountCents: number;
  counterparty: string;
  note: string;
  reference: string;
}): ParsedStatementRow {
  return {
    sourceRow: params.sourceRow,
    occurredOn: params.occurredOn,
    type: params.type,
    amountCents: params.amountCents,
    counterparty: params.counterparty.trim().slice(0, MAX_PARSED_COUNTERPARTY_LENGTH),
    note: params.note.trim().slice(0, MAX_PARSED_NOTE_LENGTH),
    reference: params.reference.trim().slice(0, MAX_REFERENCE_LENGTH),
  };
}

function joinNoteParts(parts: readonly string[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  }
  return out.join(' · ');
}

function pickStatementDate(row: readonly string[], mapping: SourceMapping): string | null {
  for (const column of mapping.date) {
    const raw = cellAt(row, column);
    if (!raw) continue;
    const parsed = normalizeStatementDate(raw);
    if (parsed) return parsed;
  }
  return null;
}

function parseWechatRow(
  row: readonly string[],
  mapping: SourceMapping,
  sourceRow: number,
  currency: CurrencyCode
): RowParseResult {
  const direction = cellAt(row, mapping.direction);
  if (direction !== '支出' && direction !== '收入') {
    return { ok: false, reason: '非收支交易' };
  }
  const status = cellAt(row, mapping.status);
  if (/退款|已退|撤销|撤回|关闭|失败|已取消/.test(status)) {
    return { ok: false, reason: '退款/关闭/撤销交易' };
  }
  const occurredOn = pickStatementDate(row, mapping);
  if (!occurredOn) return { ok: false, reason: '日期缺失或无效' };
  const amount = parseStatementAmount(cellAt(row, mapping.amount), currency);
  if (!amount || amount.cents <= 0) return { ok: false, reason: '金额缺失或无效' };
  const rawNote = joinNoteParts([cellAt(row, mapping.item), cellAt(row, mapping.note)]);
  return {
    ok: true,
    row: makeStatementRow({
      sourceRow,
      occurredOn,
      type: direction === '支出' ? 'expense' : 'income',
      amountCents: amount.cents,
      counterparty: cellAt(row, mapping.counterparty),
      note: rawNote,
      reference: cellAt(row, mapping.reference),
    }),
  };
}

function parseAlipayRow(
  row: readonly string[],
  mapping: SourceMapping,
  sourceRow: number,
  currency: CurrencyCode
): RowParseResult {
  const direction = cellAt(row, mapping.direction);
  if (direction !== '支出' && direction !== '收入') {
    return { ok: false, reason: '不计收支或非收支交易' };
  }
  const status = cellAt(row, mapping.status);
  if (/退款|关闭|失败|取消|撤销|等待付款|未付款|待付款/.test(status)) {
    return { ok: false, reason: '退款/关闭/失败交易' };
  }
  const occurredOn = pickStatementDate(row, mapping);
  if (!occurredOn) return { ok: false, reason: '日期缺失或无效' };
  const amount = parseStatementAmount(cellAt(row, mapping.amount), currency);
  if (!amount || amount.cents <= 0) return { ok: false, reason: '金额缺失或无效' };
  const rawNote = joinNoteParts([cellAt(row, mapping.item), cellAt(row, mapping.note)]);
  return {
    ok: true,
    row: makeStatementRow({
      sourceRow,
      occurredOn,
      type: direction === '支出' ? 'expense' : 'income',
      amountCents: amount.cents,
      counterparty: cellAt(row, mapping.counterparty),
      note: rawNote,
      reference: cellAt(row, mapping.reference),
    }),
  };
}

const BANK_INCOME_DIRECTION = /^(收入|贷|贷方|转入|存入|收|进账)/;
const BANK_EXPENSE_DIRECTION = /^(支出|借|借方|转出|取出|支|出账)/;

function parseBankRow(
  row: readonly string[],
  mapping: SourceMapping,
  sourceRow: number,
  currency: CurrencyCode
): RowParseResult {
  const status = cellAt(row, mapping.status);
  if (/退款|失败|错误|拒绝|冲正|撤销|待处理|关闭/.test(status)) {
    return { ok: false, reason: '退款/失败/撤销交易' };
  }
  const occurredOn = pickStatementDate(row, mapping);
  if (!occurredOn) return { ok: false, reason: '日期缺失或无效' };

  let type: StatementDirection | null = null;
  let cents = 0;
  const incomeText = cellAt(row, mapping.incomeAmount);
  const expenseText = cellAt(row, mapping.expenseAmount);
  if (incomeText || expenseText) {
    const incomeParsed = incomeText ? parseStatementAmount(incomeText, currency) : null;
    const expenseParsed = expenseText ? parseStatementAmount(expenseText, currency) : null;
    if (incomeParsed && incomeParsed.cents > 0) {
      type = 'income';
      cents = incomeParsed.cents;
    } else if (expenseParsed && expenseParsed.cents > 0) {
      type = 'expense';
      cents = expenseParsed.cents;
    } else {
      return { ok: false, reason: '收支金额为空或无效' };
    }
  } else {
    const amount = parseStatementAmount(cellAt(row, mapping.amount), currency);
    if (!amount || amount.cents <= 0) return { ok: false, reason: '金额缺失或无效' };
    cents = amount.cents;
    const directionRaw = cellAt(row, mapping.direction).replace(/\s+/g, '');
    if (directionRaw) {
      if (BANK_INCOME_DIRECTION.test(directionRaw)) type = 'income';
      else if (BANK_EXPENSE_DIRECTION.test(directionRaw)) type = 'expense';
    }
    if (!type) {
      type = amount.sign < 0 ? 'expense' : amount.sign > 0 ? 'income' : null;
    }
    if (!type) return { ok: false, reason: '无法判断收支方向' };
  }

  const rawNote = joinNoteParts([cellAt(row, mapping.item), cellAt(row, mapping.note)]);
  return {
    ok: true,
    row: makeStatementRow({
      sourceRow,
      occurredOn,
      type,
      amountCents: cents,
      counterparty: cellAt(row, mapping.counterparty),
      note: rawNote,
      reference: cellAt(row, mapping.reference),
    }),
  };
}

/**
 * 解析账单文件字节（微信支付 / 支付宝 / 银行常见 XLSX、CSV）。
 * 自动识别路径为同步计算，页面在 UI 线程外先让出渲染后再调用。
 */
export function parseStatementBytes(
  bytes: Uint8Array,
  filename: string,
  currency: CurrencyCode = 'CNY'
): ParsedStatement {
  if (bytes.byteLength === 0) throw new Error('账单文件为空');
  if (bytes.byteLength > MAX_STATEMENT_FILE_BYTES) {
    throw new Error('账单文件超过 20 MiB 上限，请拆分文件后导入');
  }
  const lowerName = filename.toLowerCase();
  const isZip =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  if (lowerName.endsWith('.xlsx') && !isZip) {
    throw new Error('文件不是有效的 XLSX 工作簿，可能下载不完整或实际为旧版 .xls');
  }

  let rows: string[][];
  let sheetName: string | null = null;
  if (isZip) {
    const workbook = parseXlsxRows(bytes);
    rows = workbook.rows;
    sheetName = workbook.sheetName;
  } else {
    rows = parseCsvRows(decodeStatementText(bytes));
  }
  if (rows.length === 0) throw new Error('账单文件中没有可读取的数据');

  const match = locateHeader(rows);
  const dataRowCount = Math.max(0, rows.length - match.headerIndex - 1);
  if (dataRowCount > MAX_STATEMENT_ROWS) {
    throw new Error(`账单数据超过 ${MAX_STATEMENT_ROWS} 行上限，请拆分文件后导入`);
  }

  const parsedRows: ParsedStatementRow[] = [];
  const skipped = new Map<string, number>();
  for (let i = match.headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.every((cell) => cell.trim().length === 0)) continue;
    const result =
      match.source === 'wechat'
        ? parseWechatRow(row, match.mapping, i + 1, currency)
        : match.source === 'alipay'
          ? parseAlipayRow(row, match.mapping, i + 1, currency)
          : parseBankRow(row, match.mapping, i + 1, currency);
    if (!result.ok) {
      skipped.set(result.reason, (skipped.get(result.reason) ?? 0) + 1);
      continue;
    }
    if (parsedRows.length >= MAX_STATEMENT_ROWS) {
      throw new Error(`可导入流水超过 ${MAX_STATEMENT_ROWS} 行上限，请拆分文件后导入`);
    }
    parsedRows.push(result.row);
  }

  const skippedReasons = Array.from(skipped.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
  const skippedCount = skippedReasons.reduce((sum, item) => sum + item.count, 0);
  if (parsedRows.length === 0) {
    const detail =
      skippedReasons.length > 0
        ? `（跳过 ${skippedCount} 行：${skippedReasons
            .slice(0, 3)
            .map((item) => `${item.reason} ${item.count}`)
            .join('，')}）`
        : '';
    throw new Error(`未找到可导入的有效收支流水${detail}`);
  }

  const warnings: string[] = [];
  if (match.source === 'bank') {
    warnings.push(
      '银行流水按正数收入、负数支出及收入列/支出列解析；信用卡账单方向相反时可在预览中点按每笔「支出/收入」标签切换。'
    );
  }
  if (skippedCount > 0) {
    warnings.push('退款、关闭、失败或非收支交易已跳过，不会自动生成退款流水，可在账本中手动登记退款。');
  }

  return {
    source: match.source,
    filename,
    sheetName,
    rows: parsedRows,
    skippedCount,
    skippedReasons,
    warnings,
  };
}

export type { ParsedStatementRow, ParsedStatement };
