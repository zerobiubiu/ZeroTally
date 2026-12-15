import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, resetDatabase, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../shared/diagnostics/logger';
import { findAllTransactions } from '../transactions/repository';
import { createTransaction } from '../transactions/service';
import { getCloudBackupConfig, LEGACY_WEBDAV_ENDPOINT_ID } from './config-repository';
import { createMemoryCredentialStore } from './credentials';
import {
  __resetAutoBackupStateForTests,
  backupToAllEnabledEndpoints,
  backupToCloudEndpoint,
  deleteCloudSnapshot,
  downloadAndValidateCloudSnapshot,
  getAutoBackupGeneration,
  getCloudBackupOverview,
  hasAutoBackupPending,
  listCloudSnapshots,
  markAutoBackupPending,
  removeCloudEndpoint,
  restoreCloudSnapshot,
  runAutoCloudBackupIfNeeded,
  saveWebDavEndpoint,
  setCloudEndpointEnabled,
  testWebDavEndpoint,
} from './service';

function createMockWebDavServer(expectedUser = 'demo@example.com', expectedPass = 'app-secret-123') {
  const files = new Map<string, { content: string; modifiedAt: string }>();
  const createdDirs = new Set<string>();
  const expectedAuth = `Basic ${Buffer.from(`${expectedUser}:${expectedPass}`, 'utf8').toString('base64')}`;

  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    if (headers.get('Authorization') !== expectedAuth) {
      return new Response('Unauthorized', { status: 401 });
    }

    const parsed = new URL(url);
    const pathname = parsed.pathname;

    if (method === 'PROPFIND') {
      const depth = headers.get('Depth') ?? '0';
      if (depth === '0') {
        return new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207 });
      }
      const entriesXml = [...files.entries()]
        .map(
          ([name, meta]) => `
          <d:response>
            <d:href>${pathname}${encodeURIComponent(name)}</d:href>
            <d:propstat>
              <d:prop>
                <d:getcontentlength>${Buffer.byteLength(meta.content, 'utf8')}</d:getcontentlength>
                <d:getlastmodified>${new Date(meta.modifiedAt).toUTCString()}</d:getlastmodified>
              </d:prop>
            </d:propstat>
          </d:response>`
        )
        .join('');
      return new Response(
        `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${entriesXml}</d:multistatus>`,
        { status: 207, headers: { 'Content-Type': 'application/xml' } }
      );
    }

    if (method === 'MKCOL') {
      const existed = createdDirs.has(pathname);
      createdDirs.add(pathname);
      return new Response('', { status: existed ? 405 : 201 });
    }

    if (method === 'PUT') {
      const filename = decodeURIComponent(pathname.split('/').pop() ?? '');
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      files.set(filename, {
        content: bodyText,
        modifiedAt: new Date().toISOString(),
      });
      return new Response('', { status: 201 });
    }

    if (method === 'GET') {
      const filename = decodeURIComponent(pathname.split('/').pop() ?? '');
      const file = files.get(filename);
      if (!file) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(file.content, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(file.content, 'utf8')),
        },
      });
    }

    if (method === 'DELETE') {
      const filename = decodeURIComponent(pathname.split('/').pop() ?? '');
      files.delete(filename);
      return new Response(null, { status: 204 });
    }

    return new Response('Method Not Allowed', { status: 405 });
  };

  return { fetchFn, files, createdDirs };
}

describe('cloud-backup service（多备份点同步、默认自动滚动、无自动裁剪）', () => {
  let db: SqlExecutor;
  let closeDb: () => void;

  beforeEach(async () => {
    __resetAutoBackupStateForTests();
    const handle = createNodeTestDatabase();
    db = handle.db;
    closeDb = handle.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    closeDb();
  });

  it('WebDAV 完整闭环：新增备份点、保存加密凭据、手动备份绝不自动裁剪旧快照、清空恢复并删除备份点', async () => {
    const server = createMockWebDavServer();
    const credentials = createMemoryCredentialStore();

    // 预置 12 份历史快照，手动新增第 13 份不应自动裁剪任何旧快照（完全由用户管理）
    for (let day = 1; day <= 12; day += 1) {
      const dd = String(day).padStart(2, '0');
      const name = `ZeroTally-2026-11-${dd}T00-00-00Z.json`;
      server.files.set(name, {
        content: '{}',
        modifiedAt: `2026-11-${dd}T00:00:00.000Z`,
      });
    }

    await testWebDavEndpoint(
      {
        serverUrl: 'https://dav.jianguoyun.com/dav',
        username: 'demo@example.com',
        password: 'app-secret-123',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: server.fetchFn }
    );

    const { endpoint } = await saveWebDavEndpoint(
      db,
      {
        name: '坚果云主力盘',
        serverUrl: 'https://dav.jianguoyun.com/dav',
        username: 'demo@example.com',
        password: 'app-secret-123',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: server.fetchFn }
    );

    // 验证 SQLite app_settings 中不含明文密码
    const rawSetting = await db.getFirst<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      ['cloud_backup_config']
    );
    expect(rawSetting?.value).not.toContain('app-secret-123');
    expect(await credentials.getWebDavPassword(endpoint.id)).toBe('app-secret-123');

    await createTransaction(db, {
      type: 'expense',
      amountCents: 3650,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      categoryId: 'cat_exp_food',
      occurredOn: '2026-11-27',
      note: '云备份测试午餐',
    });

    const runResult = await backupToCloudEndpoint(db, endpoint.id, {
      credentials,
      fetchFn: server.fetchFn,
      now: () => new Date('2026-11-27T09:15:30.000Z'),
    });

    expect(runResult.ok).toBe(true);
    expect(runResult.filename).toBe('ZeroTally-2026-11-27T09-15-30Z.json');
    expect(server.files.size).toBe(13);
    expect(server.files.has('ZeroTally-2026-11-01T00-00-00Z.json')).toBe(true);

    const uploadedText = server.files.get('ZeroTally-2026-11-27T09-15-30Z.json')?.content ?? '';
    expect(uploadedText).not.toContain('app-secret-123');

    // 清空本地后从云端快照恢复
    await resetDatabase(db);
    expect(await findAllTransactions(db)).toHaveLength(0);

    const snapshots = await listCloudSnapshots(db, endpoint.id, {
      credentials,
      fetchFn: server.fetchFn,
    });
    expect(snapshots[0]?.filename).toBe('ZeroTally-2026-11-27T09-15-30Z.json');

    const validated = await downloadAndValidateCloudSnapshot(db, endpoint.id, snapshots[0]!, {
      credentials,
      fetchFn: server.fetchFn,
    });
    expect(validated.checksumMatched).toBe(true);
    expect(validated.payload.summary.transactionCount).toBe(1);

    const restored = await restoreCloudSnapshot(db, validated);
    expect(restored.transactionCount).toBe(1);
    const txsAfterRestore = await findAllTransactions(db);
    expect(txsAfterRestore[0]?.note).toBe('云备份测试午餐');

    // 用户手动删除单份快照 & 删除备份点
    await deleteCloudSnapshot(db, endpoint.id, snapshots[1]!, {
      credentials,
      fetchFn: server.fetchFn,
    });
    expect(server.files.size).toBe(12);

    await removeCloudEndpoint(db, endpoint.id, { credentials });
    expect(await credentials.getWebDavPassword(endpoint.id)).toBeNull();
    const overview = await getCloudBackupOverview(db, { credentials, presetGoogleClientId: '' });
    expect(overview.endpoints).toHaveLength(0);
    expect(overview.readyEndpoints).toEqual([]);
  });

  it('多备份点同步：可创建多个 WebDAV 备份点，手动与自动备份并发同步至全部已启用点且单点失败不阻塞其余点', async () => {
    const serverA = createMockWebDavServer('user-a', 'pass-a');
    const serverB = createMockWebDavServer('user-b', 'pass-b');
    const credentials = createMemoryCredentialStore();

    const routerFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://dav-a.example.com/')) {
        return serverA.fetchFn(input, init);
      }
      if (url.startsWith('https://dav-b.example.com/')) {
        return serverB.fetchFn(input, init);
      }
      return new Response('Not Found', { status: 404 });
    };

    const { endpoint: epA } = await saveWebDavEndpoint(
      db,
      {
        name: '坚果云',
        serverUrl: 'https://dav-a.example.com/dav/',
        username: 'user-a',
        password: 'pass-a',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: routerFetch }
    );
    const { endpoint: epB } = await saveWebDavEndpoint(
      db,
      {
        name: '家庭 NAS',
        serverUrl: 'https://dav-b.example.com/dav/',
        username: 'user-b',
        password: 'pass-b',
        remoteDirectory: '/Backup/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: routerFetch }
    );

    // 手动同步全部备份点
    const manualResults = await backupToAllEnabledEndpoints(db, {
      credentials,
      fetchFn: routerFetch,
      now: () => new Date('2026-11-28T08:00:00.000Z'),
    });
    expect(manualResults).toHaveLength(2);
    expect(manualResults.every((r) => r.ok)).toBe(true);
    expect(serverA.files.has('ZeroTally-2026-11-28T08-00-00Z.json')).toBe(true);
    expect(serverB.files.has('ZeroTally-2026-11-28T08-00-00Z.json')).toBe(true);

    // 默认自动备份（无需配置开关）同步单文件 ZeroTally-auto.json 到两个备份点
    await markAutoBackupPending(db);
    const autoOutcome = await runAutoCloudBackupIfNeeded(db, {
      credentials,
      fetchFn: routerFetch,
      now: () => new Date('2026-11-28T08:05:00.000Z'),
    });
    expect(autoOutcome.results).toHaveLength(2);
    expect(autoOutcome.results.every((r) => r.ok)).toBe(true);
    expect(autoOutcome.retryAfterMs).toBeNull();
    expect(await hasAutoBackupPending(db)).toBe(false);
    expect(serverA.files.has('ZeroTally-auto.json')).toBe(true);
    expect(serverB.files.has('ZeroTally-auto.json')).toBe(true);

    // 暂停 epB 后，仅同步 epA
    await setCloudEndpointEnabled(db, epB.id, false);
    const partialAuto = await runAutoCloudBackupIfNeeded(db, {
      credentials,
      fetchFn: routerFetch,
      now: () => new Date('2026-11-28T08:10:00.000Z'),
    });
    expect(partialAuto.results).toHaveLength(1);
    expect(partialAuto.results[0]?.endpointId).toBe(epA.id);

    // 恢复 epB 并模拟 epB 网络故障：epA 仍成功落库，epB 记录 error 且保留重试倒计时
    await setCloudEndpointEnabled(db, epB.id, true);
    const halfFailFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://dav-b.example.com/')) {
        return new Response('Unauthorized', { status: 401 });
      }
      return serverA.fetchFn(input, init);
    };
    await markAutoBackupPending(db);
    const mixedOutcome = await runAutoCloudBackupIfNeeded(db, {
      credentials,
      fetchFn: halfFailFetch,
      now: () => new Date('2026-11-28T08:15:00.000Z'),
    });
    expect(mixedOutcome.results.find((r) => r.endpointId === epA.id)?.ok).toBe(true);
    expect(mixedOutcome.results.find((r) => r.endpointId === epB.id)?.ok).toBe(false);
    expect(mixedOutcome.retryAfterMs).toBe(300_000);
    expect(await hasAutoBackupPending(db)).toBe(true);

    const overview = await getCloudBackupOverview(db, { credentials, presetGoogleClientId: '' });
    const epAState = overview.config.endpoints.find((e) => e.id === epA.id);
    const epBState = overview.config.endpoints.find((e) => e.id === epB.id);
    expect(epAState?.lastStatus).toBe('success');
    expect(epBState?.lastStatus).toBe('error');
    expect(epBState?.lastError).toContain('401');
  });

  it('自动备份概览等待期间的新变更：旧代际任务不得误删新待备份令牌', async () => {
    const server = createMockWebDavServer();
    const baseCredentials = createMemoryCredentialStore();
    await saveWebDavEndpoint(
      db,
      {
        name: '并发测试盘',
        serverUrl: 'https://dav.jianguoyun.com/dav',
        username: 'demo@example.com',
        password: 'app-secret-123',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials: baseCredentials, fetchFn: server.fetchFn }
    );

    await markAutoBackupPending(db);
    const staleGeneration = getAutoBackupGeneration();
    let mutated = false;
    const racingCredentials = {
      ...baseCredentials,
      async getWebDavPassword(endpointId: string) {
        const password = await baseCredentials.getWebDavPassword(endpointId);
        if (!mutated) {
          mutated = true;
          // 模拟概览读取凭据期间用户又产生新变更
          await markAutoBackupPending(db);
        }
        return password;
      },
    };

    const staleOutcome = await runAutoCloudBackupIfNeeded(db, {
      credentials: racingCredentials,
      fetchFn: server.fetchFn,
      generation: staleGeneration,
      now: () => new Date('2026-11-29T08:00:00.000Z'),
    });
    expect(staleOutcome).toEqual({ results: [], retryAfterMs: null });
    expect(server.files.size).toBe(0);
    expect(await hasAutoBackupPending(db)).toBe(true);

    const freshGeneration = getAutoBackupGeneration();
    expect(freshGeneration).toBeGreaterThan(staleGeneration);
    const freshOutcome = await runAutoCloudBackupIfNeeded(db, {
      credentials: racingCredentials,
      fetchFn: server.fetchFn,
      generation: freshGeneration,
      now: () => new Date('2026-11-29T08:00:10.000Z'),
    });
    expect(freshOutcome.results).toHaveLength(1);
    expect(freshOutcome.results[0]?.ok).toBe(true);
    expect(await hasAutoBackupPending(db)).toBe(false);
    expect(server.files.has('ZeroTally-auto.json')).toBe(true);
  });

  it('旧版单槽位配置无缝自动迁移为多备份点列表并承接旧凭据', async () => {
    const legacyConfig = {
      autoBackupEnabled: true,
      maxSnapshots: 10,
      webdav: {
        enabled: true,
        serverUrl: 'https://dav.jianguoyun.com/dav/',
        username: 'legacy@example.com',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
        lastBackupAt: '2026-11-20T00:00:00.000Z',
        lastStatus: 'success',
        lastError: null,
      },
      googleDrive: {
        enabled: false,
        clientId: '',
        accountEmail: null,
        accountName: null,
        folderId: null,
        lastBackupAt: null,
        lastStatus: 'idle',
        lastError: null,
      },
    };
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ['cloud_backup_config', JSON.stringify(legacyConfig), '2026-11-20T00:00:00.000Z']
    );

    const credentials = createMemoryCredentialStore({ webdavPassword: 'legacy-password' });
    const migrated = await getCloudBackupConfig(db);
    expect(migrated.endpoints).toHaveLength(1);
    expect(migrated.endpoints[0]?.id).toBe(LEGACY_WEBDAV_ENDPOINT_ID);
    expect(migrated.endpoints[0]?.name).toBe('坚果云');

    const overview = await getCloudBackupOverview(db, { credentials, presetGoogleClientId: '' });
    expect(overview.readyEndpoints).toHaveLength(1);
    expect(overview.readyEndpoints[0]?.id).toBe(LEGACY_WEBDAV_ENDPOINT_ID);
  });

  it('云备份成功/失败各聚合一条日志：含备份点前后状态与步骤链（无自动裁剪步骤），失败为 warn 降级事件', async () => {
    const server = createMockWebDavServer();
    const credentials = createMemoryCredentialStore();
    const { endpoint } = await saveWebDavEndpoint(
      db,
      {
        serverUrl: 'https://dav.jianguoyun.com/dav',
        username: 'demo@example.com',
        password: 'app-secret-123',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: server.fetchFn }
    );

    __resetDiagnosticsForTests();
    const ok = await backupToCloudEndpoint(db, endpoint.id, {
      credentials,
      fetchFn: server.fetchFn,
      now: () => new Date('2026-11-27T09:15:30.000Z'),
    });
    expect(ok.ok).toBe(true);
    const successEntries = getDiagnosticEntries().filter(
      (e) => e.event === 'backup_manual_success'
    );
    expect(successEntries).toHaveLength(1);
    expect(successEntries[0]!.level).toBe('info');
    expect(successEntries[0]!.data?.endpointId).toBe(endpoint.id);
    expect(successEntries[0]!.data?.provider).toBe('webdav');
    expect(successEntries[0]!.data?.before).toMatchObject({
      lastBackupAt: null,
      lastStatus: 'idle',
    });
    expect(successEntries[0]!.data?.after).toMatchObject({
      lastBackupAt: '2026-11-27T09:15:30.000Z',
      lastStatus: 'success',
    });
    expect(
      (successEntries[0]!.data?.steps as { step: string }[]).map((s) => s.step)
    ).toEqual(['生成全量账本导出', '上传快照', '落库备份状态']);

    __resetDiagnosticsForTests();
    const failingFetch: typeof fetch = async () => new Response('Unauthorized', { status: 401 });
    const failed = await backupToCloudEndpoint(db, endpoint.id, {
      credentials,
      fetchFn: failingFetch,
      now: () => new Date('2026-11-27T10:00:00.000Z'),
    });
    expect(failed.ok).toBe(false);
    const failedEntries = getDiagnosticEntries().filter((e) => e.event === 'backup_failed');
    expect(failedEntries).toHaveLength(1);
    expect(failedEntries[0]!.level).toBe('warn');
    expect(failedEntries[0]!.data?.after).toMatchObject({ lastStatus: 'error' });
    __resetDiagnosticsForTests();
  });
});
