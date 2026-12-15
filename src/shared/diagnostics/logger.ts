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
  buildDiagnosticsExportArtifactFromEntries,
  buildDiagnosticsFilename,
  clipDiagnosticText,
  estimateDiagnosticEntryBytes,
  formatDiagnosticsPlainTextFromEntries,
  sanitizeDiagnosticData,
} from './sanitizer';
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

export { buildDiagnosticsFilename, sanitizeDiagnosticData };

export const MAX_DIAGNOSTIC_ENTRIES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxEntries;
export const DEFAULT_DIAGNOSTIC_MAX_BYTES = DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxBytes;
/** 不可关闭的硬上限熔断，防止配置「不限制」或异常高频写入引发磁盘/内存失控 */
export const HARD_MAX_DIAGNOSTIC_ENTRIES = 10_000;
export const HARD_MAX_DIAGNOSTIC_BYTES = 20 * 1024 * 1024;
const DIAGNOSTICS_FILENAME = 'zerotally-diagnostics.json';
const DIAGNOSTICS_TMP_FILENAME = 'zerotally-diagnostics.json.tmp';

type DiagnosticListener = () => void;

interface FileSystemFileLike {
  exists: boolean;
  create: (options?: { intermediates?: boolean; overwrite?: boolean }) => void;
  text: () => Promise<string>;
  write?: (content: string) => Promise<void>;
  writeSync: (content: string) => void;
  move?: (destination: FileSystemFileLike, options?: { overwrite?: boolean }) => Promise<void>;
  delete: () => void;
}

interface FileSystemModuleLike {
  File: new (...uris: unknown[]) => FileSystemFileLike;
  Paths: {
    document: unknown;
  };
}

let entries: DiagnosticEntry[] = [];
let unlocked = false;
let enabled = true;
let cleanup: DiagnosticCleanupPolicy = { ...DEFAULT_DIAGNOSTIC_CLEANUP_POLICY };
let hydrated = false;
/** 清理策略是否已按用户配置就绪；就绪前仅强制执行硬上限熔断 */
let policyReady = false;
let hydratePromise: Promise<void> | null = null;
let fileSystemModule: FileSystemModuleLike | null = null;
let seqCounter = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
/** 落盘与清空共享单一串行互斥队列，杜绝并发写盘复活已清空日志 */
let diskIoQueue: Promise<void> = Promise.resolve();
const listeners = new Set<DiagnosticListener>();

function enqueueDiskIo<T>(task: () => Promise<T>): Promise<T> {
  const run = diskIoQueue.then(task, task);
  diskIoQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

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

/**
 * 依据当前清理策略裁剪日志：先按保留天数过滤过期条目，再按条数上限截断，
 * 最后从最旧一侧丢弃条目直至总字节数不超过容量上限；始终强制执行不可关闭的硬上限熔断。
 */
function trimEntries(list: readonly DiagnosticEntry[]): DiagnosticEntry[] {
  let result = [...list];
  if (policyReady && cleanup.retentionDays > 0) {
    const cutoff = Date.now() - cleanup.retentionDays * 24 * 60 * 60 * 1000;
    result = result.filter((entry) => {
      const ts = Date.parse(entry.ts);
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }
  const effectiveMaxEntries =
    policyReady && cleanup.maxEntries > 0
      ? Math.min(cleanup.maxEntries, HARD_MAX_DIAGNOSTIC_ENTRIES)
      : HARD_MAX_DIAGNOSTIC_ENTRIES;
  if (result.length > effectiveMaxEntries) {
    result = result.slice(result.length - effectiveMaxEntries);
  }
  const effectiveMaxBytes =
    policyReady && cleanup.maxBytes > 0
      ? Math.min(cleanup.maxBytes, HARD_MAX_DIAGNOSTIC_BYTES)
      : HARD_MAX_DIAGNOSTIC_BYTES;
  let total = result.reduce((sum, entry) => sum + estimateDiagnosticEntryBytes(entry), 0);
  let start = 0;
  while (total > effectiveMaxBytes && start < result.length - 1) {
    total -= estimateDiagnosticEntryBytes(result[start]!);
    start += 1;
  }
  if (start > 0) {
    result = result.slice(start);
  }
  return result;
}

function writeEntriesToDiskSync(fsMod: FileSystemModuleLike): void {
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

async function writeEntriesToDiskAtomic(fsMod: FileSystemModuleLike): Promise<void> {
  try {
    entries = trimEntries(entries);
    const payload = JSON.stringify(entries);
    const targetFile = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_FILENAME);
    const tempFile = new fsMod.File(fsMod.Paths.document, DIAGNOSTICS_TMP_FILENAME);

    if (typeof tempFile.write === 'function' && typeof tempFile.move === 'function') {
      if (!tempFile.exists) {
        tempFile.create({ intermediates: true, overwrite: true });
      }
      await tempFile.write(payload);
      await tempFile.move(targetFile, { overwrite: true });
      return;
    }

    if (!targetFile.exists) {
      targetFile.create({ intermediates: true, overwrite: true });
    }
    if (typeof targetFile.write === 'function') {
      await targetFile.write(payload);
    } else {
      targetFile.writeSync(payload);
    }
  } catch {
    // 持久化失败静默降级为内存缓冲，绝不阻断正常业务
  }
}

async function persistNow(): Promise<void> {
  await enqueueDiskIo(async () => {
    // 必须先并入磁盘历史再整体覆盖写，否则启动早期日志会冲掉全部历史
    await hydrateDiagnosticLogs();
    const fsMod = await loadFileSystemModule();
    if (fsMod && hydrated) {
      await writeEntriesToDiskAtomic(fsMod);
    }
  });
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
  writeEntriesToDiskSync(fileSystemModule);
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
    message: clipDiagnosticText(message),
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
    bytes += estimateDiagnosticEntryBytes(e);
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
  await enqueueDiskIo(async () => {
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
      for (const filename of [DIAGNOSTICS_FILENAME, DIAGNOSTICS_TMP_FILENAME]) {
        try {
          const file = new fsMod.File(fsMod.Paths.document, filename);
          if (file.exists) {
            file.delete();
          }
        } catch {
          // 忽略删除异常
        }
      }
    }
    logWarn('diagnostics', 'logs_cleared', '清空诊断日志', { before });
  });
}

export function subscribeDiagnosticLogs(listener: DiagnosticListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 构建可供发送排查的结构化诊断日志 JSON 导出包（已自动脱敏凭据与卡号，含操作前后状态与金额变化）。
 */
export function buildDiagnosticsExportArtifact(
  snapshot: DiagnosticExportSnapshot,
  now: Date = new Date(),
): {
  filename: string;
  mimeType: string;
  content: string;
  entryCount: number;
} {
  return buildDiagnosticsExportArtifactFromEntries(
    getDiagnosticEntries(),
    getDiagnosticStats(),
    snapshot,
    now,
  );
}

/**
 * 构建轻量纯文本摘要，方便快速复制粘贴发送排查。
 */
export function formatDiagnosticsPlainText(
  snapshot: DiagnosticExportSnapshot,
  maxLines: number = 120,
): string {
  return formatDiagnosticsPlainTextFromEntries(
    entries.length,
    getDiagnosticEntries().slice(-maxLines),
    snapshot,
  );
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
  diskIoQueue = Promise.resolve();
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  listeners.clear();
}
