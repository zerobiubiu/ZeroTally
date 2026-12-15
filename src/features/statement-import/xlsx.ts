import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { MAX_STATEMENT_ROWS } from './types';

const MAX_XML_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_TOTAL_UNCOMPRESSED = 60 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 500;
const EXCEL_EPOCH_SERIAL = 25_569;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: false,
});

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(nodeText).join('');
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('#text' in obj) return nodeText(obj['#text']);
    if ('t' in obj) return nodeText(obj.t);
    if ('r' in obj) return nodeText(obj.r);
  }
  return '';
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Excel 1900 日期序列号转 YYYY-MM-DD（仅接受合理现代日期范围）。 */
function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 25_569 || serial > 80_000) return null;
  const ms = Math.round((serial - EXCEL_EPOCH_SERIAL) * 86_400_000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** 解析 XLSX 第一个工作表为二维字符串数组，严格限制解压体积、条目数与行数。 */
export function parseXlsxRows(bytes: Uint8Array): { rows: string[][]; sheetName: string | null } {
  let entryCount = 0;
  let totalUncompressed = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new Error('表格文件内部条目数量超过安全上限');
        }
        totalUncompressed += file.originalSize;
        if (
          !Number.isFinite(file.originalSize) ||
          file.originalSize > MAX_XML_BYTES ||
          totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED
        ) {
          throw new Error('表格解压体积超过安全上限，请确认文件来源后重试');
        }
        return file.name.startsWith('xl/');
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('安全上限')) throw err;
    throw new Error('无法解压 XLSX 文件，文件可能损坏或不是有效的 Excel 工作簿');
  }

  const decodeXml = (data: Uint8Array | undefined): string =>
    data ? strFromU8(data) : '';

  const parseXmlDoc = (path: string): Record<string, unknown> | null => {
    const data = files[path];
    if (!data) return null;
    try {
      return xmlParser.parse(decodeXml(data)) as Record<string, unknown>;
    } catch {
      throw new Error('XLSX 内部 XML 结构损坏，无法解析');
    }
  };

  const sharedStrings: string[] = [];
  const sstDoc = parseXmlDoc('xl/sharedStrings.xml');
  if (sstDoc) {
    const sst = sstDoc.sst as Record<string, unknown> | undefined;
    for (const si of asArray(sst?.si as unknown)) {
      sharedStrings.push(nodeText(si));
    }
  }

  const styleDateFlags: boolean[] = [];
  const stylesDoc = parseXmlDoc('xl/styles.xml');
  if (stylesDoc) {
    const styles = stylesDoc as Record<string, Record<string, unknown>>;
    const customFormats = new Map<number, string>();
    for (const fmt of asArray(styles.numFmts?.numFmt as unknown)) {
      if (!fmt || typeof fmt !== 'object') continue;
      const item = fmt as Record<string, unknown>;
      const id = Number(item['@_numFmtId']);
      const code = typeof item['@_formatCode'] === 'string' ? item['@_formatCode'] : '';
      if (Number.isInteger(id) && code) customFormats.set(id, code);
    }
    const builtinDateIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
    for (const xf of asArray(styles.cellXfs?.xf as unknown)) {
      if (!xf || typeof xf !== 'object') {
        styleDateFlags.push(false);
        continue;
      }
      const id = Number((xf as Record<string, unknown>)['@_numFmtId'] ?? -1);
      const custom = customFormats.get(id);
      const isDate = builtinDateIds.has(id)
        ? true
        : typeof custom === 'string' &&
          /[ymdhs]/i.test(custom.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, ''));
      styleDateFlags.push(isDate);
    }
  }

  const workbookDoc = files['xl/workbook.xml'] ? parseXmlDoc('xl/workbook.xml') : null;
  const relsDoc = files['xl/_rels/workbook.xml.rels']
    ? parseXmlDoc('xl/_rels/workbook.xml.rels')
    : null;
  let sheetName: string | null = null;
  let sheetPath: string | null = null;
  if (workbookDoc) {
    const workbookObj = workbookDoc.workbook as Record<string, unknown> | undefined;
    const sheetsObj = workbookObj?.sheets as Record<string, unknown> | undefined;
    const sheets = asArray(sheetsObj?.sheet as unknown);
    const firstSheet = sheets[0];
    if (firstSheet && typeof firstSheet === 'object') {
      const sheetObj = firstSheet as Record<string, unknown>;
      if (typeof sheetObj['@_name'] === 'string') sheetName = sheetObj['@_name'];
      const rid = sheetObj['@_r:id'];
      if (typeof rid === 'string' && relsDoc) {
        const rels = asArray(
          (relsDoc.Relationships as Record<string, unknown> | undefined)?.Relationship as unknown
        );
        const rel = rels.find((item) => {
          return (
            item &&
            typeof item === 'object' &&
            (item as Record<string, unknown>)['@_Id'] === rid
          );
        }) as Record<string, unknown> | undefined;
        let target = typeof rel?.['@_Target'] === 'string' ? rel['@_Target'] : '';
        if (target) {
          target = target.replace(/^\/+/, '');
          if (!target.startsWith('xl/')) target = `xl/${target.replace(/^\.\//, '')}`;
          if (files[target]) sheetPath = target;
        }
      }
    }
  }
  if (!sheetPath) {
    const candidates = Object.keys(files)
      .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/i.test(name))
      .sort();
    sheetPath = candidates[0] ?? null;
    if (sheetPath && !sheetName) {
      sheetName = sheetPath.split('/').pop()?.replace(/\.xml$/i, '') ?? null;
    }
  }
  if (!sheetPath) {
    throw new Error('未在 XLSX 中找到工作表内容，仅支持带有标准工作表的 Excel 文件');
  }
  const sheetDoc = parseXmlDoc(sheetPath);
  const sheetData = (sheetDoc?.worksheet as Record<string, unknown> | undefined)?.sheetData as
    | Record<string, unknown>
    | undefined;
  const rawRows = asArray(sheetData?.row as unknown);
  if (rawRows.length > MAX_STATEMENT_ROWS + 100) {
    throw new Error(`表格行数超过 ${MAX_STATEMENT_ROWS} 行上限，请拆分文件后导入`);
  }

  const rows: string[][] = [];
  for (const rawRow of rawRows) {
    if (!rawRow || typeof rawRow !== 'object') continue;
    const cells = asArray((rawRow as Record<string, unknown>).c as unknown);
    const row: string[] = [];
    let nextCol = 0;
    for (const rawCell of cells) {
      if (!rawCell || typeof rawCell !== 'object') continue;
      const cell = rawCell as Record<string, unknown>;
      let col = nextCol;
      const ref = cell['@_r'];
      if (typeof ref === 'string') {
        const match = /^([A-Z]+)/i.exec(ref);
        if (match) {
          let computed = 0;
          for (const ch of match[1]!.toUpperCase()) {
            computed = computed * 26 + (ch.charCodeAt(0) - 64);
          }
          col = computed - 1;
        }
      }
      if (col < 0 || col > 200) continue;
      nextCol = col + 1;
      const type = typeof cell['@_t'] === 'string' ? cell['@_t'] : '';
      let value = '';
      if (type === 'inlineStr') {
        value = nodeText(cell.is);
      } else {
        const rawValue = nodeText(cell.v).trim();
        if (rawValue) {
          if (type === 's') {
            const index = Number(rawValue);
            value =
              Number.isInteger(index) && index >= 0 && index < sharedStrings.length
                ? sharedStrings[index]!
                : '';
          } else if (type === 'str' || type === 'e') {
            value = rawValue;
          } else if (type === 'b') {
            value = rawValue === '1' ? 'TRUE' : 'FALSE';
          } else {
            const styleIndex = cell['@_s'] !== undefined ? Number(cell['@_s']) : -1;
            const numeric = Number(rawValue);
            if (
              Number.isInteger(styleIndex) &&
              styleDateFlags[styleIndex] === true &&
              Number.isFinite(numeric)
            ) {
              value = excelSerialToIsoDate(numeric) ?? rawValue;
            } else {
              value = rawValue;
            }
          }
        }
      }
      while (row.length < col) row.push('');
      row[col] = value.trim();
    }
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return { rows, sheetName };
}
