import { TextDecoder as PolyTextDecoder } from '@kayahr/text-encoding/no-encodings';
// 仅按需注册 GBK/GB18030 解码表，避免打包全部编码；静态副作用导入保证 Metro 可用。
import '@kayahr/text-encoding/encodings/gbk';
import '@kayahr/text-encoding/encodings/gb18030';
import { MAX_STATEMENT_ROWS } from './types';

const MAX_CELL_LENGTH = 4_096;
const MAX_RAW_CSV_ROWS = MAX_STATEMENT_ROWS + 100;

/**
 * 解码 CSV 文本：优先严格 UTF-8，不合法时回退 GB18030/GBK（支付宝等导出常用 GBK）。
 * 含 NUL 字节判定为旧版二进制 .xls 或其他非文本文件。
 */
export function decodeStatementText(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) {
    throw new Error('账单文件为空');
  }
  const probeLength = Math.min(bytes.byteLength, 512);
  for (let i = 0; i < probeLength; i += 1) {
    if (bytes[i] === 0) {
      throw new Error('暂不支持旧版 .xls 等二进制表格，请在 Excel/WPS 中另存为 XLSX 或 CSV 后导入');
    }
  }
  const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  try {
    return stripBom(new PolyTextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    try {
      return stripBom(new PolyTextDecoder('gb18030').decode(bytes));
    } catch {
      throw new Error('无法识别账单文件文本编码，请导出为 UTF-8 或 GBK 编码的 CSV');
    }
  }
}

/** 在前 64KB 文本中统计引号外的逗号/制表符/分号数量，选出最可能的 CSV 分隔符。 */
export function detectCsvDelimiter(text: string): string {
  const sample = text.slice(0, 65_536);
  const counts: Record<string, number> = { ',': 0, '\t': 0, ';': 0 };
  let inQuotes = false;
  for (let i = 0; i < sample.length; i += 1) {
    const ch = sample[i]!;
    if (ch === '"') {
      if (inQuotes && sample[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === ',' || ch === '\t' || ch === ';')) {
      counts[ch] = (counts[ch] ?? 0) + 1;
    }
  }
  let best = ',';
  let bestCount = 0;
  for (const candidate of [',', '\t', ';']) {
    const count = counts[candidate] ?? 0;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  if (bestCount === 0) {
    throw new Error('未在账单文件中识别到 CSV 分隔符，请确认导出格式为 CSV 或 XLSX');
  }
  return best;
}

/**
 * RFC 4180 风格 CSV 解析：支持引号字段、转义双引号、字段内换行、CRLF/LF；跳过全空行。
 * 设置单元格长度与总行数上限，避免畸形文件导致内存暴涨。
 */
export function parseCsvRows(text: string, delimiter?: string): string[][] {
  const sep = delimiter ?? detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStart = true;
  const pushRow = (): void => {
    row.push(field);
    field = '';
    fieldStart = true;
    if (row.some((cell) => cell.trim().length > 0)) {
      if (rows.length >= MAX_RAW_CSV_ROWS) {
        throw new Error(`账单行数超过 ${MAX_STATEMENT_ROWS} 行上限，请拆分文件后导入`);
      }
      rows.push(row.map((cell) => cell.trim()));
    }
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && fieldStart) {
      inQuotes = true;
      fieldStart = false;
    } else if (ch === sep) {
      row.push(field);
      field = '';
      fieldStart = true;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      pushRow();
    } else {
      field += ch;
      fieldStart = false;
    }
    if (field.length > MAX_CELL_LENGTH) {
      throw new Error('账单单元格内容过长或格式损坏，已中止解析');
    }
  }
  if (inQuotes) {
    throw new Error('账单 CSV 引号未闭合，文件可能不完整');
  }
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }
  return rows;
}
