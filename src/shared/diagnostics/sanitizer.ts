import type { DiagnosticEntry, DiagnosticExportSnapshot } from './types';

const MAX_STRING_VALUE_LEN = 2000;
/** 单条日志必须完整可复现，以下上限只防失控数据，体积由三条自动清理策略兜底 */
const MAX_ARRAY_ITEMS = 2000;
const MAX_OBJECT_KEYS = 200;
const MAX_DEPTH = 8;

const SENSITIVE_WORDS = new Set([
  'password',
  'passwd',
  'pass',
  'passphrase',
  'token',
  'tokens',
  'secret',
  'clientsecret',
  'apikey',
  'privatekey',
  'codeverifier',
  'pin',
  'auth',
  'authorization',
  'cookie',
  'credential',
  'credentials',
  'keystore',
  'cardnumber',
]);

/** 敏感键名按驼峰 / 下划线拆词精确匹配，避免 shopping、mapping 等含 pin 的普通字段被误遮 */
function isSensitiveKey(key: string): boolean {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return words.some((word, idx) => {
    if (SENSITIVE_WORDS.has(word)) {
      return true;
    }
    const next = words[idx + 1];
    return (
      (word === 'card' && next === 'number') ||
      (word === 'api' && next === 'key') ||
      (word === 'private' && next === 'key') ||
      (word === 'client' && next === 'secret') ||
      (word === 'code' && next === 'verifier') ||
      (word === 'pass' && next === 'phrase')
    );
  });
}

/** 遮罩自由文本中的 URL 凭据、Basic/Bearer 令牌、敏感查询参数与完整卡号（卡号保留末 4 位） */
export function maskSensitiveText(text: string): string {
  return text
    .replace(/(:\/\/)[^\s/@]+@/g, '$1***@')
    .replace(/(Bearer\s+)[^\s"']+/gi, '$1***')
    .replace(/(Basic\s+)[A-Za-z0-9+/=]+/gi, '$1***')
    .replace(
      /([?&](?:code_verifier|code|state|access_token|refresh_token|password)=)[^&#\s"']+/gi,
      '$1***',
    )
    .replace(/((?:access|refresh|id)_token["']?\s*[=:]\s*["']?)[^\s&"']+/gi, '$1***')
    .replace(
      /(?<![\w.])(?:\d{4}[ -]){3,4}\d{1,4}(?![\w.])|(?<![\w.])\d{15,19}(?![\w.])/g,
      (digits) => `****${digits.replace(/\D/g, '').slice(-4)}`,
    );
}

export function clipDiagnosticText(text: string): string {
  const masked = maskSensitiveText(text);
  return masked.length > MAX_STRING_VALUE_LEN
    ? `${masked.slice(0, MAX_STRING_VALUE_LEN)}…(${masked.length} chars)`
    : masked;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return clipDiagnosticText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: clipDiagnosticText(value.message) };
  }
  if (depth >= MAX_DEPTH) {
    return '[Truncated]';
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      sliced.push(`…(+${value.length - MAX_ARRAY_ITEMS})`);
    }
    return sliced;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= MAX_OBJECT_KEYS) {
        out._truncated = true;
        break;
      }
      // 布尔标记（如 hasPin）不含凭据本身，保留以便追踪开关变化；空值同样如实保留
      out[k] =
        isSensitiveKey(k) && typeof v !== 'boolean' && v !== null && v !== undefined && v !== ''
          ? '[REDACTED]'
          : sanitizeValue(v, depth + 1);
      count += 1;
    }
    return out;
  }
  return String(value);
}

/**
 * 脱敏并裁剪诊断附加上下文，确保绝不泄露凭据、卡号或超长字符串。
 */
export function sanitizeDiagnosticData(
  data?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!data) {
    return undefined;
  }
  const result = sanitizeValue(data, 0);
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const obj = result as Record<string, unknown>;
    return Object.keys(obj).length > 0 ? obj : undefined;
  }
  return undefined;
}

/**
 * 估算字符串 UTF-8 字节长度（Hermes/Node 通用，不依赖 TextEncoder）。
 */
function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

const entryBytesCache = new WeakMap<DiagnosticEntry, number>();

export function estimateDiagnosticEntryBytes(entry: DiagnosticEntry): number {
  let bytes = entryBytesCache.get(entry);
  if (bytes === undefined) {
    bytes = utf8ByteLength(JSON.stringify(entry)) + 1;
    entryBytesCache.set(entry, bytes);
  }
  return bytes;
}

export function buildDiagnosticsFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `ZeroTally-diagnostics-${datePart}-${timePart}.json`;
}

export function buildDiagnosticsExportArtifactFromEntries(
  currentEntries: readonly DiagnosticEntry[],
  stats: {
    total: number;
    errorCount: number;
    warnCount: number;
    infoCount: number;
    debugCount: number;
    bytes: number;
  },
  snapshot: DiagnosticExportSnapshot,
  now: Date = new Date(),
): {
  filename: string;
  mimeType: string;
  content: string;
  entryCount: number;
} {
  const payload = {
    app: 'ZeroTally',
    kind: 'diagnostics',
    schemaVersion: 1,
    exportedAt: now.toISOString(),
    environment: {
      appVersion: snapshot.appVersion,
      platform: snapshot.platform,
      osVersion: snapshot.osVersion ?? null,
      dbSchemaVersion: snapshot.schemaVersion,
    },
    config: snapshot.config,
    dbStats: snapshot.dbStats ?? null,
    categorySummary: snapshot.categorySummary ?? null,
    extra: snapshot.extra ? sanitizeDiagnosticData(snapshot.extra) : null,
    stats,
    entries: currentEntries,
  };

  return {
    filename: buildDiagnosticsFilename(now),
    mimeType: 'application/json',
    content: `${JSON.stringify(payload, null, 2)}\n`,
    entryCount: currentEntries.length,
  };
}

export function formatDiagnosticsPlainTextFromEntries(
  allEntriesCount: number,
  currentEntries: readonly DiagnosticEntry[],
  snapshot: DiagnosticExportSnapshot,
): string {
  const headerLines = [
    `ZeroTally 诊断日志 (v${snapshot.appVersion} | ${snapshot.platform}${snapshot.osVersion ? ` ${snapshot.osVersion}` : ''} | DB v${snapshot.schemaVersion})`,
    `导出时间: ${new Date().toISOString()} | 记录总数: ${allEntriesCount} (展示最近 ${currentEntries.length} 条)`,
  ];
  if (snapshot.categorySummary) {
    const c = snapshot.categorySummary;
    headerLines.push(
      `分类状态: 总计 ${c.totalCount} (一级 ${c.rootCount} / 二级 ${c.childCount} / 停用 ${c.archivedCount}) | seededVersion=${c.seededVersion ?? 'null'}`,
    );
  }
  headerLines.push('---');

  const bodyLines = currentEntries.map((item) => {
    const dataText = item.data ? ` ${JSON.stringify(item.data)}` : '';
    return `[${item.ts}] [${item.level.toUpperCase()}] [${item.module}:${item.event}] ${item.message}${dataText}`;
  });

  return [...headerLines, ...bodyLines].join('\n');
}
