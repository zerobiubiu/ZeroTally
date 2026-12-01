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
 *   （敏感键名按单词自动遮罩，文本中的卡号、URL 凭据与 Bearer 令牌另行遮罩；布尔标记如 hasPin 保留）；
 * - 落盘前必先完成历史水合，清理策略就绪前不裁剪，保证慢启动、迁移失败时历史日志不被覆盖。
 */
import {
  DEFAULT_DIAGNOSTIC_CLEANUP_POLICY,
  normalizeDiagnosticConfig,
  type DiagnosticCleanupPolicy,
  type DiagnosticConfig,
  type DiagnosticEntry,
  type DiagnosticExportSnapshot,
  type DiagnosticLevel,
  type DiagnosticModule,
} from './types';

export const MAX_DIAGNOSTIC_ENTRIES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxEntries;
export const DEFAULT_DIAGNOSTIC_MAX_BYTES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxBytes;
const DIAGNOSTICS_FILENAME = 'zerotally-diagnostics.json';
const MAX_STRING_VALUE_LEN = 2000;
/** 单条日志必须完整可复现，以下上限只防失控数据，体积由三条自动清理策略兜底 */
const MAX_ARRAY_ITEMS = 2000;
const MAX_OBJECT_KEYS = 200;
const MAX_DEPTH = 8;
const SENSITIVE_WORDS = new Set([
  'password',
  'passwd',
  'pass',
  'token',
  'tokens',
  'secret',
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
  return words.some(
    (word, idx) =>
      SENSITIVE_WORDS.has(word) || (word === 'card' && words[idx + 1] === 'number')
  );
}

/** 遮罩自由文本中的 URL 凭据、Bearer / access_token 与完整卡号（卡号保留末 4 位） */
function maskSensitiveText(text: string): string {
  return text
    .replace(/(:\/\/)[^\s/@]+@/g, '$1***@')
    .replace(/(Bearer\s+)[^\s"']+/gi, '$1***')
    .replace(/((?:access|refresh|id)_token["']?\s*[=:]\s*["']?)[^\s&"']+/gi, '$1***')
    .replace(
      /(?<![\w.])(?:\d{4}[ -]){3,4}\d{1,4}(?![\w.])|(?<![\w.])\d{15,19}(?![\w.])/g,
      (digits) => `****${digits.replace(/\D/g, '').slice(-4)}`
    );
}

function clipText(text: string): string {
  const masked = maskSensitiveText(text);
  return masked.length > MAX_STRING_VALUE_LEN
    ? `${masked.slice(0, MAX_STRING_VALUE_LEN)}…(${masked.length} chars)`
    : masked;
}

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
let unlocked = false;
let enabled = true;
let cleanup: DiagnosticCleanupPolicy = { ...DEFAULT_DIAGNOSTIC_CLEANUP_POLICY };
let hydrated = false;
/** 清理策略是否已按用户配置就绪；就绪前一律不裁剪 */
let policyReady = false;
let hydratePromise: Promise<void> | null = null;
let fileSystemModule: FileSystemModuleLike | null = null;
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
      fileSystemModule = mod;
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

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return clipText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: clipText(value.message) };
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

const entryBytesCache = new WeakMap<DiagnosticEntry, number>();

function estimateEntryBytes(entry: DiagnosticEntry): number {
  let bytes = entryBytesCache.get(entry);
  if (bytes === undefined) {
    bytes = utf8ByteLength(JSON.stringify(entry)) + 1;
    entryBytesCache.set(entry, bytes);
  }
  return bytes;
}

/**
 * 依据当前清理策略裁剪日志：先按保留天数过滤过期条目，再按条数上限截断，
 * 最后从最旧一侧丢弃条目直至总字节数不超过容量上限。始终保留最新记录。
 */
function trimEntries(list: readonly DiagnosticEntry[]): DiagnosticEntry[] {
  let result = [...list];
  if (!policyReady) {
    return result;
  }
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

function writeEntriesToDisk(fsMod: FileSystemModuleLike): void {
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

async function persistNow(): Promise<void> {
  // 必须先并入磁盘历史再整体覆盖写，否则启动早期日志会冲掉全部历史
  await hydrateDiagnosticLogs();
  const fsMod = await loadFileSystemModule();
  if (fsMod && hydrated) {
    writeEntriesToDisk(fsMod);
  }
}

/** 崩溃前同步落盘：仅在历史已水合时执行，避免覆盖未读取的历史 */
export function flushDiagnosticLogsSync(): void {
  if (!fileSystemModule || !hydrated) {
    return;
  }
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  writeEntriesToDisk(fileSystemModule);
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

async function readHistoryFromDisk(): Promise<boolean> {
  const fsMod = await loadFileSystemModule();
  if (!fsMod) {
    return true;
  }
  try {
    const file = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
    if (!file.exists) {
      return true;
    }
    const rawText = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // 损坏或旧格式日志文件忽略，允许后续写入覆盖恢复
      return true;
    }
    if (!Array.isArray(parsed)) {
      return true;
    }
    const diskEntries = parsed.filter(
      (item): item is DiagnosticEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as DiagnosticEntry).id === 'string' &&
        typeof (item as DiagnosticEntry).ts === 'string' &&
        typeof (item as DiagnosticEntry).level === 'string' &&
        typeof (item as DiagnosticEntry).module === 'string' &&
        typeof (item as DiagnosticEntry).event === 'string' &&
        typeof (item as DiagnosticEntry).message === 'string'
    );
    const seen = new Set(diskEntries.map((e) => e.id));
    const merged = [...diskEntries, ...entries.filter((e) => !seen.has(e.id))];
    const trimmed = trimEntries(merged);
    entries = trimmed;
    notifyListeners();
    // 启动裁剪掉历史过期/超限日志后主动调度落盘瘦身
    if (trimmed.length < diskEntries.length) {
      schedulePersist();
    }
    return true;
  } catch {
    // 瞬时文件 I/O 错误不标记 hydrated=true，避免随后写入冲掉历史日志
    return false;
  }
}

/**
 * 从本地文档目录恢复历史诊断日志（与启动早期内存日志去重合并）；并发调用共享同一次读取。
 */
export function hydrateDiagnosticLogs(): Promise<void> {
  if (hydrated) {
    return Promise.resolve();
  }
  hydratePromise ??= readHistoryFromDisk()
    .then((ok) => {
      if (ok) {
        hydrated = true;
      } else {
        hydratePromise = null;
      }
    })
    .catch(() => {
      hydratePromise = null;
    });
  return hydratePromise;
}

export function setDiagnosticRuntimeOptions(options: Partial<DiagnosticConfig>): void {
  if (typeof options.unlocked === 'boolean') {
    unlocked = options.unlocked;
  }
  if (typeof options.enabled === 'boolean') {
    enabled = options.enabled;
  }
  const next = normalizeDiagnosticConfig({
    unlocked,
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
  policyReady = true;
  const prevLen = entries.length;
  entries = trimEntries(entries);
  notifyListeners();
  // 即使采集已关闭，清理策略收紧后仍需调度落盘瘦身磁盘旧日志
  if (entries.length < prevLen) {
    schedulePersist();
  }
}

export function getDiagnosticRuntimeOptions(): DiagnosticConfig {
  return {
    unlocked,
    enabled,
    ...cleanup,
  };
}

export function logDiagnostic(
  level: DiagnosticLevel,
  module: DiagnosticModule,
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
    message: clipText(message),
    ...(data ? { data: sanitizeDiagnosticData(data) } : {}),
  };

  entries.push(entry);
  entries = trimEntries(entries);
  notifyListeners();
  schedulePersist();
}

export function logDebug(
  module: DiagnosticModule,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('debug', module, event, message, data);
}

export function logInfo(
  module: DiagnosticModule,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('info', module, event, message, data);
}

export function logWarn(
  module: DiagnosticModule,
  event: string,
  message: string,
  data?: Record<string, unknown>
): void {
  logDiagnostic('warn', module, event, message, data);
}

export function logError(
  module: DiagnosticModule,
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
 * - 失败时 context 中的 after 改记为 attempted，避免把已回滚的状态误读为落库结果。
 */
export type TraceStep = (name: string, detail?: Record<string, unknown>) => void;

export async function traceWriteOperation<T>(options: {
  module: DiagnosticModule;
  event: string;
  message: string;
  /** 成功终态级别：破坏性/不可逆操作（删除、归档、导入覆盖）用 warn，常规写操作用 info */
  level?: DiagnosticLevel;
  /** 终态附加上下文（读取 run 内捕获的 before / after 快照），失败时同样附带已捕获部分 */
  context?: () => Record<string, unknown>;
  /** 作为更大事件的一步执行：不单独发日志，完整状态并入外层步骤链（失败由外层统一记录） */
  mergeInto?: TraceStep;
  run: (step: TraceStep) => Promise<T>;
}): Promise<T> {
  const { module, event, message, level = 'info', context, mergeInto, run } = options;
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
  const step: TraceStep = (name, detail) => {
    reachedStep = name;
    steps.push({ step: name, ok: true, ...(detail ?? {}) });
  };
  try {
    const result = await run(step);
    if (mergeInto) {
      mergeInto(message, { event: `${module}:${event}`, ...readContext(), steps });
      return result;
    }
    logDiagnostic(level, module, event, message, {
      ...readContext(),
      steps,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (err) {
    if (mergeInto) {
      mergeInto(`${message}（未完成）`, { event: `${module}:${event}`, failedStep: reachedStep, steps });
      throw err;
    }
    steps.push({
      step: reachedStep,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
    const { after, ...failedContext } = readContext();
    logError(module, `${event}_failed`, `${message}失败`, {
      ...failedContext,
      ...(after !== undefined ? { attempted: after } : {}),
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
  await hydrateDiagnosticLogs();
  const before = getDiagnosticStats();
  entries = [];
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  notifyListeners();
  const fsMod = await loadFileSystemModule();
  if (fsMod) {
    try {
      const file = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
      if (file.exists) {
        file.delete();
      }
    } catch {
      // 忽略删除异常
    }
  }
  logWarn('diagnostics', 'logs_cleared', '清空诊断日志', { before });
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
  policyReady = false;
  hydratePromise = null;
  seqCounter = 0;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  listeners.clear();
}
