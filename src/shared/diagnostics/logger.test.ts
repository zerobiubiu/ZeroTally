import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DIAGNOSTIC_MAX_BYTES,
  HARD_MAX_DIAGNOSTIC_BYTES,
  HARD_MAX_DIAGNOSTIC_ENTRIES,
  MAX_DIAGNOSTIC_ENTRIES,
  __resetDiagnosticsForTests,
  buildDiagnosticsExportArtifact,
  clearDiagnosticLogs,
  formatDiagnosticsPlainText,
  getDiagnosticEntries,
  getDiagnosticRuntimeOptions,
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
    logDebug('app', 'a', 'ignored');
    logInfo('app', 'b', 'ignored');
    logWarn('app', 'c', 'ignored');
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

    setDiagnosticRuntimeOptions({});
    for (let i = 0; i < MAX_DIAGNOSTIC_ENTRIES + 50; i += 1) {
      logInfo('app', 'loop', `entry ${i}`);
    }
    const list = getDiagnosticEntries();
    expect(list).toHaveLength(MAX_DIAGNOSTIC_ENTRIES);
    expect(list[0]?.message).toBe('entry 50');
    expect(list[list.length - 1]?.message).toBe(`entry ${MAX_DIAGNOSTIC_ENTRIES + 49}`);
  });

  it('按条目数上限裁剪并优先保留最新记录', () => {
    setDiagnosticRuntimeOptions({ maxEntries: 3, maxBytes: 0, retentionDays: 0 });
    for (let i = 0; i < 6; i += 1) {
      logInfo('app', 'trim', `entry ${i}`);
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
      logInfo('app', 'bytes', `entry-${i}-${'x'.repeat(40)}`);
    }
    expect(getDiagnosticStats().bytes).toBeLessThanOrEqual(700);
    expect(getDiagnosticEntries().length).toBeGreaterThan(0);
    expect(getDiagnosticEntries().at(-1)?.message).toContain('entry-29');
  });

  it('单条日志完整保留批量明细与嵌套结构，不再按 20 项 / 3 层截断', () => {
    expect(DEFAULT_DIAGNOSTIC_MAX_BYTES).toBe(5 * 1024 * 1024);
    const entries = Array.from({ length: 300 }, (_, i) => ({ id: `tx_${i}`, amountCents: i }));
    const sanitized = sanitizeDiagnosticData({
      after: { plans: [{ id: 'p1', mortgage: { remainingPrincipalCents: 100 } }] },
      steps: [{ step: '应用余额增量', deltas: [{ accountId: 'a', deltaCents: -1 }] }],
      entries,
    });
    expect(sanitized).toEqual({
      after: { plans: [{ id: 'p1', mortgage: { remainingPrincipalCents: 100 } }] },
      steps: [{ step: '应用余额增量', deltas: [{ accountId: 'a', deltaCents: -1 }] }],
      entries,
    });
  });

  it('只遮罩真正的敏感键与文本中的凭据、卡号，不误伤普通字段', () => {
    expect(
      sanitizeDiagnosticData({
        hasPin: true,
        shopping: 3,
        mapping: 2,
        pinned: 1,
        note: '卡 6222020200112233445',
        spaced: '6222 0202 0011 2233 445',
        error: 'PUT https://user:pass@dav.example.com 401 Bearer abc.def',
        id: 'tx_mx3emz1s_0012345678901234567',
        at: 1764500000000,
      })
    ).toEqual({
      hasPin: true,
      shopping: 3,
      mapping: 2,
      pinned: 1,
      note: '卡 ****3445',
      spaced: '****3445',
      error: 'PUT https://***@dav.example.com 401 Bearer ***',
      id: 'tx_mx3emz1s_0012345678901234567',
      at: 1764500000000,
    });
  });

  it('失败终态把未落库的 after 记为 attempted', async () => {
    await expect(
      traceWriteOperation({
        module: 'accounts',
        event: 'account_updated',
        message: '更新账户资料',
        context: () => ({ before: { a: 1 }, after: { a: 2 } }),
        run: async () => {
          throw new Error('写入失败');
        },
      })
    ).rejects.toThrow('写入失败');
    expect(getDiagnosticEntries()[0]?.data).toMatchObject({ before: { a: 1 }, attempted: { a: 2 } });
    expect(getDiagnosticEntries()[0]?.data).not.toHaveProperty('after');
  });

  it('启动早期落盘先并入历史，慢启动或迁移失败不覆盖历史日志', async () => {
    vi.resetModules();
    const now = new Date().toISOString();
    const history = Array.from({ length: 1000 }, (_, i) => ({
      id: `old${i}`,
      ts: now,
      level: 'info',
      module: 'app',
      event: 'old',
      message: '历史',
    }));
    let disk = JSON.stringify(history);
    vi.doMock('expo-file-system', () => ({
      Paths: { document: '/' },
      File: class {
        exists = true;
        create(): void {}
        async text(): Promise<string> {
          return disk;
        }
        writeSync(content: string): void {
          disk = content;
        }
        delete(): void {}
      },
    }));
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const fresh = await import('./logger');
      fresh.logInfo('app', 'db_bootstrap_start', '启动');
      await vi.waitFor(() => expect(JSON.parse(disk)).toHaveLength(1001), { timeout: 3000 });
      fresh.setDiagnosticRuntimeOptions({ maxEntries: 2000 });
      expect(fresh.getDiagnosticEntries()).toHaveLength(1001);
      fresh.logError('app', 'fatal', '崩溃');
      fresh.flushDiagnosticLogsSync();
      expect(JSON.parse(disk).at(-1).event).toBe('fatal');
    } finally {
      vi.unstubAllEnvs();
      vi.doUnmock('expo-file-system');
    }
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
    expect(getDiagnosticEntries().map((e) => e.event)).toEqual(['logs_cleared']);
  });

  it('回归：setDiagnosticRuntimeOptions 缺省 unlocked 不覆盖原值，且关闭采集后收紧条数仍立即裁剪', () => {
    setDiagnosticRuntimeOptions({ unlocked: true, enabled: true, maxEntries: 50 });
    expect(getDiagnosticRuntimeOptions().unlocked).toBe(true);

    for (let i = 0; i < 6; i += 1) {
      logInfo('app', `evt_${i}`, `事件 ${i}`);
    }
    expect(getDiagnosticEntries()).toHaveLength(6);

    // 不传 unlocked 且关闭采集同时收紧 maxEntries=3
    setDiagnosticRuntimeOptions({ enabled: false, maxEntries: 3 });
    expect(getDiagnosticRuntimeOptions().unlocked).toBe(true);
    expect(getDiagnosticRuntimeOptions().enabled).toBe(false);
    expect(getDiagnosticEntries()).toHaveLength(3);
  });

  it('增强脱敏：Basic 凭据、URL 敏感查询参数与新增敏感键均被遮罩', () => {
    const sanitized = sanitizeDiagnosticData({
      apiKey: 'sk-123',
      api_key: 'sk-456',
      apikey: 'sk-789',
      passphrase: 'my phrase',
      privateKey: '-----BEGIN KEY-----',
      clientSecret: 'cs-secret',
      codeVerifier: 'pkce-verifier',
      code_verifier: 'pkce-verifier-2',
      key: 'theme_preference',
      authHeader: 'Basic dXNlcjpwYXNz==',
      detail: 'Authorization: Basic dXNlcjpwYXNz== failed',
      callback:
        'com.keepaccounts.app:/cloud-backup?code=abc123&state=st999&access_token=at1&refresh_token=rt1&password=pw1&code_verifier=cv1&keep=ok',
    });

    expect(sanitized).toEqual({
      apiKey: '[REDACTED]',
      api_key: '[REDACTED]',
      apikey: '[REDACTED]',
      passphrase: '[REDACTED]',
      privateKey: '[REDACTED]',
      clientSecret: '[REDACTED]',
      codeVerifier: '[REDACTED]',
      code_verifier: '[REDACTED]',
      key: 'theme_preference',
      authHeader: '[REDACTED]',
      detail: 'Authorization: Basic *** failed',
      callback:
        'com.keepaccounts.app:/cloud-backup?code=***&state=***&access_token=***&refresh_token=***&password=***&code_verifier=***&keep=ok',
    });
  });

  it('不可关闭的硬上限熔断：配置 maxEntries=0 / maxBytes=0 时仍受 10000 条与 20 MiB 限制', () => {
    expect(HARD_MAX_DIAGNOSTIC_ENTRIES).toBe(10_000);
    expect(HARD_MAX_DIAGNOSTIC_BYTES).toBe(20 * 1024 * 1024);
    setDiagnosticRuntimeOptions({ maxEntries: 0, maxBytes: 0, retentionDays: 0 });
    for (let i = 0; i < HARD_MAX_DIAGNOSTIC_ENTRIES + 25; i += 1) {
      logInfo('app', 'flood', `m${i}`);
    }
    const list = getDiagnosticEntries();
    expect(list).toHaveLength(HARD_MAX_DIAGNOSTIC_ENTRIES);
    expect(list[0]?.message).toBe('m25');
    expect(list.at(-1)?.message).toBe(`m${HARD_MAX_DIAGNOSTIC_ENTRIES + 24}`);
  });

  it('原子临时文件落盘与清空互斥：并发落盘不会覆盖或复活已清空的磁盘日志', async () => {
    vi.resetModules();
    const files = new Map<string, string>();
    const moveCalls: string[] = [];
    vi.doMock('expo-file-system', () => ({
      Paths: { document: '/doc' },
      File: class MockFile {
        private name: string;
        constructor(_dir: unknown, name: string) {
          this.name = name;
        }
        get exists(): boolean {
          return files.has(this.name);
        }
        create(): void {
          if (!files.has(this.name)) {
            files.set(this.name, '');
          }
        }
        async text(): Promise<string> {
          return files.get(this.name) ?? '[]';
        }
        async write(content: string): Promise<void> {
          await new Promise((r) => setTimeout(r, 15));
          files.set(this.name, content);
        }
        writeSync(content: string): void {
          files.set(this.name, content);
        }
        async move(dest: MockFile): Promise<void> {
          moveCalls.push(`${this.name}->${dest.name}`);
          files.set(dest.name, files.get(this.name) ?? '');
          files.delete(this.name);
        }
        delete(): void {
          files.delete(this.name);
        }
      },
    }));
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const fresh = await import('./logger');
      fresh.logInfo('app', 'before_clear', '旧日志');
      await vi.waitFor(() => expect(moveCalls.length).toBeGreaterThanOrEqual(1), { timeout: 3000 });
      expect(moveCalls[0]).toBe('zerotally-diagnostics.json.tmp->zerotally-diagnostics.json');

      fresh.logInfo('app', 'in_flight', '将要清空的日志');
      await fresh.clearDiagnosticLogs();
      await vi.waitFor(
        () => {
          const raw = files.get('zerotally-diagnostics.json');
          expect(raw).toBeTruthy();
          const parsed = JSON.parse(raw!) as { event: string }[];
          expect(parsed.map((e) => e.event)).toEqual(['logs_cleared']);
        },
        { timeout: 3000 }
      );
    } finally {
      vi.unstubAllEnvs();
      vi.doUnmock('expo-file-system');
    }
  });
});