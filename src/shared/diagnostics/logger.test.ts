import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DIAGNOSTIC_MAX_BYTES,
  MAX_DIAGNOSTIC_ENTRIES,
  __resetDiagnosticsForTests,
  buildDiagnosticsExportArtifact,
  clearDiagnosticLogs,
  formatDiagnosticsPlainText,
  getDiagnosticEntries,
  getDiagnosticStats,
  logDebug,
  logError,
  logInfo,
  logWarn,
  sanitizeDiagnosticData,
  setDiagnosticRuntimeOptions,
  traceWriteOperation,
} from './logger';
import { DIAGNOSTIC_MODULES } from './types';

const FULL_CONFIG = {
  unlocked: false,
  enabled: true,
  maxEntries: 800,
  retentionDays: 30,
  maxBytes: 2 * 1024 * 1024,
};

describe('shared/diagnostics 本地诊断日志引擎', () => {
  afterEach(() => {
    __resetDiagnosticsForTests();
  });

  it('默认全量记录 debug/info/warn/error（无详细模式概念）', () => {
    logDebug('db', 'hydrate_check', '水合调度检查');
    logInfo('categories', 'category_created', '新增分类', { id: 'cat_1' });
    logWarn('cloud-backup', 'backup_failed', '云备份失败待重试');
    logError('app', 'crash', '测试异常');

    expect(getDiagnosticEntries()).toHaveLength(4);
    expect(getDiagnosticStats()).toMatchObject({
      total: 4,
      errorCount: 1,
      warnCount: 1,
      infoCount: 1,
      debugCount: 1,
    });
    expect(getDiagnosticStats().bytes).toBeGreaterThan(0);
  });

  it('关闭日志记录后跳过常规事件但保留严重错误捕获', () => {
    setDiagnosticRuntimeOptions({ enabled: false });
    logDebug('ui', 'a', 'ignored');
    logInfo('ui', 'b', 'ignored');
    logWarn('ui', 'c', 'ignored');
    logError('app', 'fatal', '严重错误仍保留');

    expect(getDiagnosticEntries()).toHaveLength(1);
    expect(getDiagnosticEntries()[0]?.event).toBe('fatal');
  });

  it('严格脱敏敏感键名并限制环形缓冲区最大容量', () => {
    const sanitized = sanitizeDiagnosticData({
      categoryId: 'cat_exp_food',
      password: 'my-secret-password',
      accessToken: 'ya29.secret',
      cardNumber: '6225880112345678',
      pinHash: 'abc123',
      nested: { authorization: 'Bearer xyz', ok: true },
    });

    expect(sanitized).toEqual({
      categoryId: 'cat_exp_food',
      password: '[REDACTED]',
      accessToken: '[REDACTED]',
      cardNumber: '[REDACTED]',
      pinHash: '[REDACTED]',
      nested: { authorization: '[REDACTED]', ok: true },
    });

    for (let i = 0; i < MAX_DIAGNOSTIC_ENTRIES + 50; i += 1) {
      logInfo('test', 'loop', `entry ${i}`);
    }
    const list = getDiagnosticEntries();
    expect(list).toHaveLength(MAX_DIAGNOSTIC_ENTRIES);
    expect(list[0]?.message).toBe('entry 50');
    expect(list[list.length - 1]?.message).toBe(`entry ${MAX_DIAGNOSTIC_ENTRIES + 49}`);
  });

  it('按条目数上限裁剪并优先保留最新记录', () => {
    setDiagnosticRuntimeOptions({ maxEntries: 3, maxBytes: 0, retentionDays: 0 });
    for (let i = 0; i < 6; i += 1) {
      logInfo('test', 'trim', `entry ${i}`);
    }
    expect(getDiagnosticEntries().map((e) => e.message)).toEqual([
      'entry 3',
      'entry 4',
      'entry 5',
    ]);
  });

  it('按字节容量裁剪至上限以内', () => {
    setDiagnosticRuntimeOptions({ maxEntries: 0, maxBytes: 700, retentionDays: 0 });
    for (let i = 0; i < 30; i += 1) {
      logInfo('test', 'bytes', `entry-${i}-${'x'.repeat(40)}`);
    }
    expect(getDiagnosticStats().bytes).toBeLessThanOrEqual(700);
    expect(getDiagnosticEntries().length).toBeGreaterThan(0);
    expect(getDiagnosticEntries().at(-1)?.message).toContain('entry-29');
  });

  it('默认字节上限为 5 MiB，步骤链单独放宽到 50 项而普通数组仍 20 项截断', () => {
    expect(DEFAULT_DIAGNOSTIC_MAX_BYTES).toBe(5 * 1024 * 1024);

    const steps = Array.from({ length: 30 }, (_, i) => ({ step: `s${i}`, ok: true }));
    const sanitized = sanitizeDiagnosticData({
      steps,
      entries: Array.from({ length: 25 }, (_, i) => ({ id: `tx_${i}` })),
    }) as { steps: unknown[]; entries: unknown[] };
    expect(sanitized.steps).toHaveLength(30);
    expect(sanitized.entries).toHaveLength(21);
    expect(sanitized.entries.at(-1)).toBe('…(+5)');
  });

  it('模块枚举无重复且涵盖全部业务与运行模块', () => {
    expect(new Set(DIAGNOSTIC_MODULES).size).toBe(DIAGNOSTIC_MODULES.length);
    for (const mod of [
      'accounts',
      'transactions',
      'quick-record',
      'categories',
      'settings',
      'export',
      'cloud-backup',
      'diagnostics',
      'db',
      'app',
    ]) {
      expect(DIAGNOSTIC_MODULES).toContain(mod);
    }
  });

  it('traceWriteOperation 成功时聚合为一条终态日志（before/after + steps + durationMs）', async () => {
    let before: { balanceCents: number } | undefined;
    let after: { balanceCents: number } | undefined;
    const result = await traceWriteOperation({
      module: 'transactions',
      event: 'balance_settled',
      message: '平账账户余额',
      context: () => ({ before, after }),
      run: async (step) => {
        before = { balanceCents: 100 };
        step('读取账户快照', { accountId: 'acc_bank' });
        step('写入目标余额', { targetBalanceCents: 250 });
        after = { balanceCents: 250 };
        return 'ok';
      },
    });
    expect(result).toBe('ok');

    const list = getDiagnosticEntries();
    expect(list).toHaveLength(1);
    const entry = list[0]!;
    expect(entry.level).toBe('info');
    expect(entry.module).toBe('transactions');
    expect(entry.event).toBe('balance_settled');
    expect(entry.data?.before).toEqual({ balanceCents: 100 });
    expect(entry.data?.after).toEqual({ balanceCents: 250 });
    expect(entry.data?.steps).toEqual([
      { step: '读取账户快照', ok: true, accountId: 'acc_bank' },
      { step: '写入目标余额', ok: true, targetBalanceCents: 250 },
    ]);
    expect(typeof entry.data?.durationMs).toBe('number');
  });

  it('traceWriteOperation 失败时只发一条 error 终态并带失败步骤，异常原样抛出', async () => {
    await expect(
      traceWriteOperation({
        module: 'accounts',
        event: 'account_updated',
        message: '更新账户资料',
        context: () => ({ before: { name: '旧名' } }),
        run: async (step) => {
          step('校验引用');
          throw new Error('账户不存在');
        },
      })
    ).rejects.toThrow('账户不存在');

    const list = getDiagnosticEntries();
    expect(list).toHaveLength(1);
    const entry = list[0]!;
    expect(entry.level).toBe('error');
    expect(entry.event).toBe('account_updated_failed');
    expect(entry.data?.failedStep).toBe('校验引用');
    expect(entry.data?.before).toEqual({ name: '旧名' });
    expect(entry.data?.steps).toEqual([
      { step: '校验引用', ok: true },
      { step: '校验引用', ok: false, error: '账户不存在' },
    ]);
  });

  it('生成完整 JSON 诊断导出包与纯文本摘要并支持清空', async () => {
    logInfo('db', 'seed_skipped', '跳过分类种子', { count: 42 });

    const snapshot = {
      appVersion: '2.1.0',
      platform: 'android',
      osVersion: 35,
      schemaVersion: 6,
      config: { ...FULL_CONFIG, unlocked: true },
      categorySummary: {
        totalCount: 42,
        rootCount: 10,
        childCount: 32,
        archivedCount: 2,
        seededVersion: '2',
      },
    };

    const artifact = buildDiagnosticsExportArtifact(snapshot, new Date(2026, 10, 28, 19, 30, 5));
    expect(artifact.filename).toBe('ZeroTally-diagnostics-2026-11-28-193005.json');
    expect(artifact.entryCount).toBe(1);
    const parsed = JSON.parse(artifact.content) as {
      kind: string;
      categorySummary: { seededVersion: string };
      entries: { event: string }[];
    };
    expect(parsed.kind).toBe('diagnostics');
    expect(parsed.categorySummary.seededVersion).toBe('2');
    expect(parsed.entries[0]?.event).toBe('seed_skipped');

    const text = formatDiagnosticsPlainText(snapshot);
    expect(text).toContain('ZeroTally 诊断日志 (v2.1.0');
    expect(text).toContain('seededVersion=2');
    expect(text).toContain('[db:seed_skipped]');

    await clearDiagnosticLogs();
    expect(getDiagnosticEntries()).toHaveLength(0);
  });
});