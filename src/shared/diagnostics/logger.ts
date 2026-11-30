/**
 * 本地诊断日志环形缓冲区与安全导出引擎：
 * - 零外部网络请求，纯本地存储（默认保留最近 800 条 / 30 天 / 5 MiB，自动滚动淘汰）；
 * - 严格脱敏：自动遮罩 password / token / secret / pin / cardNumber 等敏感键名，绝不记录凭据与完整卡号；
 * - 在移动端持久化到 `Paths.document/zerotally-diagnostics.json`；在 Node 单测环境自动安全降级为内存缓冲。
 *
 * 约定：一个完整操作事件 = 一条日志，禁过度拆分——
 * - 用 `traceWriteOperation` 包装写操作：多步过程用 `step(name, detail)` 累积进内存步骤链，
 *   事务成功提交后（或失败 catch 里）只发一条终态日志（成功 `<event>` / 失败 `<event>_failed`），
 *   data 统一形状 `{ before, after, steps: [{ step, ok, ... }], durationMs }`；
 *   批量多笔同样聚合为一条事件（data.entries 摘要数组）；
 * - 单条信息量优先：余额、金额差值、开关、分类/账户标识、日期、步骤链与耗时都应记全，
 *   体积由三条自动清理策略兜底，不得为省体积削减单条信息量；
 * - 分级语义固定：error = 操作失败/异常/数据完整性问题（含事务回滚终态）；
 *   warn = 破坏性或不可逆操作成功（删除/清空/导入覆盖/归档）与降级事件（备份失败重试、权限缺失跳过）；
 *   info = 常规写操作成功终态（创建/编辑/平账/还款/转账/设置变更/备份成功）；
 *   debug = 纯过程/诊断线索（启动步骤、水合、调度检查）；
 * - 分类统一：module 只能取 types.ts 的 DIAGNOSTIC_MODULES 枚举值，事件名采用 `模块:事件`
 *   （如 `accounts:account_created`）；密码、PIN、令牌、云盘凭据与完整卡号一律禁止写入上下文
 *   （敏感键名由 SENSITIVE_KEY_RE 自动遮罩，卡号改用 hasCardInfo 等布尔表达）。
 */
import {
  DEFAULT_DIAGNOSTIC_CLEANUP_POLICY,
  normalizeDiagnosticConfig,
  type DiagnosticCleanupPolicy,
  type DiagnosticConfig,
  type DiagnosticEntry,
  type DiagnosticExportSnapshot,
  type DiagnosticLevel,
} from './types';

export const MAX_DIAGNOSTIC_ENTRIES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxEntries;
export const DEFAULT_DIAGNOSTIC_MAX_BYTES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxBytes;
const DIAGNOSTICS_FILENAME = 'zerotally-diagnostics.json';
const MAX_STRING_VALUE_LEN = 320;
const MAX_ARRAY_ITEMS = 20;
/** 步骤链单独放宽数组截断上限，保证一条事件的过程链完整可追溯 */
const MAX_STEPS_ITEMS = 50;
const SENSITIVE_KEY_RE =
  /pass(word)?|token|secret|pin|auth(orization)?|cookie|credential|card_?number|keystore/i;

type DiagnosticListener = () => void;

interface FileSystemModuleLike {
  File: new (...uris: unknown[]) => {
    exists: boolean;
    create: (options?: { intermediates?: boolean; overwrite?: boolean }) => void;
    text: () => Promise<string>;
    writeSync: (content: string) => void;
    delete: () => void;
  };
  Paths: {
    document: unknown;
  };
}

let entries: DiagnosticEntry[] = [];
let enabled = true;
let cleanup: DiagnosticCleanupPolicy = { ...DEFAULT_DIAGNOSTIC_CLEANUP_POLICY };
let hydrated = false;
let seqCounter = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<DiagnosticListener>();

function isNodeTestEnvironment(): boolean {
  return (
    typeof process !== 'undefined' &&
    Boolean(process.env?.VITEST || process.env?.NODE_ENV === 'test')
  );
}

async function loadFileSystemModule(): Promise<FileSystemModuleLike | null> {
  if (isNodeTestEnvironment()) {
    return null;
  }
  try {
    const mod = (await import('expo-file-system')) as unknown as FileSystemModuleLike;
    if (mod && typeof mod.File === 'function' && mod.Paths && mod.Paths.document) {
      return mod;
    }
    return null;
  } catch {
    return null;
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // 避免订阅者异常影响主业务流程
    }
  }
}

function sanitizeValue(
  value: unknown,
  depth: number,
  arrayLimit: number = MAX_ARRAY_ITEMS
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING_VALUE_LEN
      ? `${value.slice(0, MAX_STRING_VALUE_LEN)}…(${value.length} chars)`
      : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeValue(value.message, depth + 1),
    };
  }
  if (depth >= 3) {
    return '[Truncated]';
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, arrayLimit).map((item) => sanitizeValue(item, depth + 1));
    if (value.length > arrayLimit) {
      sliced.push(`…(+${value.length - arrayLimit})`);
    }
    return sliced;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 25) {
        out._truncated = true;
        break;
      }
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(v, depth + 1, k === 'steps' ? MAX_STEPS_ITEMS : MAX_ARRAY_ITEMS);
      }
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
  data?: Record<string, unknown>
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

function estimateEntryBytes(entry: DiagnosticEntry): number {
  return utf8ByteLength(JSON.stringify(entry)) + 1;
}

/**
 * 依据当前清理策略裁剪日志：先按保留天数过滤过期条目，再按条数上限截断，
 * 最后从最旧一侧丢弃条目直至总字节数不超过容量上限。始终保留最新记录。
 */
function trimEntries(list: readonly DiagnosticEntry[]): DiagnosticEntry[] {
  let result = [...list];
  if (cleanup.retentionDays > 0) {
    const cutoff = Date.now() - cleanup.retentionDays * 24 * 60 * 60 * 1000;
    result = result.filter((entry) => {
      const ts = Date.parse(entry.ts);
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }
  if (cleanup.maxEntries > 0 && result.length > cleanup.maxEntries) {
    result = result.slice(result.length - cleanup.maxEntries);
  }
  if (cleanup.maxBytes > 0) {
    let total = result.reduce((sum, entry) => sum + estimateEntryBytes(entry), 0);
    let start = 0;
    while (total > cleanup.maxBytes && start < result.length - 1) {
      total -= estimateEntryBytes(result[start]!);
      start += 1;
    }
    if (start > 0) {
      result = result.slice(start);
    }
  }
  return result;
}

async function persistNow(): Promise<void> {
  const fsMod = await loadFileSystemModule();
  if (!fsMod) {
    return;
  }
  try {
    entries = trimEntries(entries);
    const file = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
    if (!file.exists) {
      file.create({ intermediates: true, overwrite: true });
    }
    file.writeSync(JSON.stringify(entries));
  } catch {
    // 持久化失败静默降级为内存缓冲，绝不阻断正常业务
  }
}

function schedulePersist(): void {
  if (isNodeTestEnvironment()) {
    return;
  }
  if (persistTimer !== null) {
    return;
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 600);
}

/**
 * 启动时从本地文档目录恢复历史诊断日志（与当前启动早期内存日志按时间合并去重）。
 */
export async function hydrateDiagnosticLogs(): Promise<void> {
  if (hydrated) {
    return;
  }
  hydrated = true;
  const fsMod = await loadFileSystemModule();
  if (!fsMod) {
    return;
  }
  try {
    const file = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
    if (!file.exists) {
      return;
    }
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return;
    }
    const validDiskEntries: DiagnosticEntry[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as DiagnosticEntry).id === 'string' &&
        typeof (item as DiagnosticEntry).ts === 'string' &&
        typeof (item as DiagnosticEntry).level === 'string' &&
        typeof (item as DiagnosticEntry).module === 'string' &&
        typeof (item as DiagnosticEntry).event === 'string' &&
        typeof (item as DiagnosticEntry).message === 'string'
      ) {
        validDiskEntries.push(item as DiagnosticEntry);
      }
    }
    const seen = new Set(validDiskEntries.map((e) => e.id));
    const merged = [...validDiskEntries];
    for (const mem of entries) {
      if (!seen.has(mem.id)) {
        merged.push(mem);
      }
    }
    entries = trimEntries(merged);
    notifyListeners();
  } catch {
    // 损坏或旧格式日志文件忽略，待下次写入自然覆盖
  }
}

export function setDiagnosticRuntimeOptions(options: Partial<DiagnosticConfig>): void {
  if (typeof options.enabled === 'boolean') {
    enabled = options.enabled;
  }
  const next = normalizeDiagnosticConfig({
    enabled,
    maxEntries: options.maxEntries ?? cleanup.maxEntries,
    retentionDays: options.retentionDays ?? cleanup.retentionDays,
    maxBytes: options.maxBytes ?? cleanup.maxBytes,
  });
  cleanup = {
    maxEntries: next.maxEntries,
    retentionDays: next.retentionDays,
    maxBytes: next.maxBytes,
  };
  entries = trimEntries(entries);
  notifyListeners();
}

export function getDiagnosticRuntimeOptions(): DiagnosticConfig {
  return {
    unlocked: false,
    enabled,
    ...cleanup,
  };
}

export function logDiagnostic(
  level: DiagnosticLevel,
  module: string,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  if (!enabled && level !== 'error') {
    return;
  }

  seqCounter += 1;
  const now = new Date();
  const entry: DiagnosticEntry = {
    id: `${now.getTime().toString(36)}_${seqCounter.toString(36)}`,
    ts: now.toISOString(),
    level,
    module,
    event,
    message:
      message.length > MAX_STRING_VALUE_LEN
        ? `${message.slice(0, MAX_STRING_VALUE_LEN)}…`
        : message,
    ...(data ? { data: sanitizeDiagnosticData(data) } : {}),
  };

  entries.push(entry);
  entries = trimEntries(entries);
  notifyListeners();
  schedulePersist();
}

export function logDebug(
  module: string,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('debug', module, event, message, data);
}

export function logInfo(
  module: string,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('info', module, event, message, data);
}

export function logWarn(
  module: string,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('warn', module, event, message, data);
}

export function logError(
  module: string,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('error', module, event, message, data);
}

/**
 * 写操作诊断包装器：一个完整操作事件聚合为一条日志（过程链进 data.steps，不拆多条）。
 * - `run` 内通过 `step(name, detail)` 把关键步骤（名称 + 结果/关键 id）累积进内存步骤链；
 * - 事务成功提交后按 `level`（默认 info）记录一条 `<event>` 终态：
 *   `{ ...context(), steps, durationMs }`，context 提供 before / after 状态快照；
 * - 失败在 catch 里记录一条 `<event>_failed`（error 级），带已到达步骤、错误信息与已捕获的部分快照，
 *   并将异常原样抛出；
 * - steps 数组在脱敏裁剪时单独放宽到 50 项，其余数组仍按 20 项截断。
 */
export async function traceWriteOperation<T>(options: {
  module: string;
  event: string;
  message: string;
  /** 成功终态级别：破坏性/不可逆操作（删除、归档、导入覆盖）用 warn，常规写操作用 info */
  level?: DiagnosticLevel;
  /** 终态附加上下文（读取 run 内捕获的 before / after 快照），失败时同样附带已捕获部分 */
  context?: () => Record<string, unknown>;
  run: (step: (name: string, detail?: Record<string, unknown>) => void) => Promise<T>;
}): Promise<T> {
  const { module, event, message, level = 'info', context, run } = options;
  const startedAt = Date.now();
  const steps: Record<string, unknown>[] = [];
  let reachedStep = 'start';
  const readContext = (): Record<string, unknown> => {
    if (!context) {
      return {};
    }
    try {
      return context();
    } catch {
      return {};
    }
  };
  const step = (name: string, detail?: Record<string, unknown>): void => {
    reachedStep = name;
    steps.push({ step: name, ok: true, ...(detail ?? {}) });
  };
  try {
    const result = await run(step);
    logDiagnostic(level, module, event, message, {
      ...readContext(),
      steps,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (err) {
    steps.push({
      step: reachedStep,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
    logError(module, `${event}_failed`, `${message}失败`, {
      ...readContext(),
      failedStep: reachedStep,
      steps,
      durationMs: Date.now() - startedAt,
    });
    throw err;
  }
}

export function getDiagnosticEntries(): readonly DiagnosticEntry[] {
  return [...entries];
}

export function getDiagnosticStats(): {
  total: number;
  errorCount: number;
  warnCount: number;
  infoCount: number;
  debugCount: number;
  bytes: number;
} {
  let errorCount = 0;
  let warnCount = 0;
  let infoCount = 0;
  let debugCount = 0;
  let bytes = 0;
  for (const e of entries) {
    bytes += estimateEntryBytes(e);
    if (e.level === 'error') errorCount += 1;
    else if (e.level === 'warn') warnCount += 1;
    else if (e.level === 'info') infoCount += 1;
    else debugCount += 1;
  }
  return {
    total: entries.length,
    errorCount,
    warnCount,
    infoCount,
    debugCount,
    bytes,
  };
}

export async function clearDiagnosticLogs(): Promise<void> {
  entries = [];
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  notifyListeners();
  const fsMod = await loadFileSystemModule();
  if (!fsMod) {
    return;
  }
  try {
    const file = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // 忽略删除异常
  }
}

export function subscribeDiagnosticLogs(listener: DiagnosticListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function buildDiagnosticsFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `ZeroTally-diagnostics-${datePart}-${timePart}.json`;
}

/**
 * 构建可供发送排查的结构化诊断日志 JSON 导出包（已自动脱敏凭据与卡号，含操作前后状态与金额变化）。
 */
export function buildDiagnosticsExportArtifact(
  snapshot: DiagnosticExportSnapshot,
  now: Date = new Date()
): {
  filename: string;
  mimeType: string;
  content: string;
  entryCount: number;
} {
  const currentEntries = getDiagnosticEntries();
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
    stats: getDiagnosticStats(),
    entries: currentEntries,
  };

  return {
    filename: buildDiagnosticsFilename(now),
    mimeType: 'application/json',
    content: `${JSON.stringify(payload, null, 2)}\n`,
    entryCount: currentEntries.length,
  };
}

/**
 * 构建轻量纯文本摘要，方便快速复制粘贴发送排查。
 */
export function formatDiagnosticsPlainText(
  snapshot: DiagnosticExportSnapshot,
  maxLines: number = 120
): string {
  const currentEntries = getDiagnosticEntries().slice(-maxLines);
  const headerLines = [
    `ZeroTally 诊断日志 (v${snapshot.appVersion} | ${snapshot.platform}${snapshot.osVersion ? ` ${snapshot.osVersion}` : ''} | DB v${snapshot.schemaVersion})`,
    `导出时间: ${new Date().toISOString()} | 记录总数: ${entries.length} (展示最近 ${currentEntries.length} 条)`,
  ];
  if (snapshot.categorySummary) {
    const c = snapshot.categorySummary;
    headerLines.push(
      `分类状态: 总计 ${c.totalCount} (一级 ${c.rootCount} / 二级 ${c.childCount} / 停用 ${c.archivedCount}) | seededVersion=${c.seededVersion ?? 'null'}`
    );
  }
  headerLines.push('---');

  const bodyLines = currentEntries.map((item) => {
    const dataText = item.data ? ` ${JSON.stringify(item.data)}` : '';
    return `[${item.ts}] [${item.level.toUpperCase()}] [${item.module}:${item.event}] ${item.message}${dataText}`;
  });

  return [...headerLines, ...bodyLines].join('\n');
}

/** 仅供单元测试重置内部状态 */
export function __resetDiagnosticsForTests(): void {
  entries = [];
  enabled = true;
  cleanup = { ...DEFAULT_DIAGNOSTIC_CLEANUP_POLICY };
  hydrated = false;
  seqCounter = 0;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  listeners.clear();
}
