import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { createMemoryCredentialStore } from './credentials';
import {
  __resetAutoBackupStateForTests,
  backupToCloudEndpoint,
  connectGoogleDriveEndpoint,
  downloadAndValidateCloudSnapshot,
  listCloudSnapshots,
  removeCloudEndpoint,
  saveWebDavEndpoint,
  testWebDavEndpoint,
} from './service';
import type { GoogleOAuthRuntime } from './types';

describe('cloud-backup Google Drive 与凭据隔离安全回归', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    __resetAutoBackupStateForTests();
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('Google Drive 完整闭环：PKCE 授权、自定义文件夹、Token 自动续期、拉取与删除吊销', async () => {
    const credentials = createMemoryCredentialStore();
    const clientId = '9876543210-zerotally.apps.googleusercontent.com';
    const driveFiles = new Map<
      string,
      { id: string; name: string; content: string; modifiedTime: string }
    >();
    let refreshCount = 0;
    let revokeCalled = false;
    let folderCreatedName: string | null = null;

    const runtime: GoogleOAuthRuntime = {
      async createPkceAndState() {
        return {
          codeVerifier: 'verifier_test_value_1234567890',
          codeChallenge: 'challenge_test_value_1234567890',
          state: 'csrf_state_token_abc',
        };
      },
      async openAuthSession(authUrl, redirectUri) {
        const parsed = new URL(authUrl);
        expect(parsed.searchParams.get('client_id')).toBe(clientId);
        return {
          type: 'success',
          url: `${redirectUri}?code=google_auth_code_99&state=csrf_state_token_abc`,
        };
      },
    };

    const fetchFn: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
        const form = new URLSearchParams(typeof init?.body === 'string' ? init.body : '');
        const grantType = form.get('grant_type');
        if (grantType === 'authorization_code') {
          return new Response(
            JSON.stringify({
              access_token: 'access_initial_token',
              refresh_token: 'refresh_token_1',
              expires_in: 60,
              token_type: 'Bearer',
              scope: 'https://www.googleapis.com/auth/drive.file',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (grantType === 'refresh_token') {
          refreshCount += 1;
          return new Response(
            JSON.stringify({
              access_token: 'access_refreshed_token',
              expires_in: 3600,
              token_type: 'Bearer',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }

      if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
        return new Response(
          JSON.stringify({
            user: { emailAddress: 'tally@gmail.com', displayName: 'ZeroTally User' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        revokeCalled = true;
        return new Response('', { status: 200 });
      }

      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader !== 'Bearer access_refreshed_token') {
        return new Response(JSON.stringify({ error: { message: 'Invalid token' } }), { status: 401 });
      }

      if (
        method === 'GET' &&
        url.startsWith('https://www.googleapis.com/drive/v3/files?q=') &&
        decodeURIComponent(url).includes('application/vnd.google-apps.folder')
      ) {
        return new Response(
          JSON.stringify({
            files: folderCreatedName ? [{ id: 'folder_zt_1', name: folderCreatedName }] : [],
          }),
          { status: 200 }
        );
      }

      if (method === 'POST' && url.startsWith('https://www.googleapis.com/drive/v3/files?fields=id')) {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
          name?: string;
        };
        folderCreatedName = body.name ?? null;
        return new Response(JSON.stringify({ id: 'folder_zt_1' }), { status: 200 });
      }

      if (method === 'GET' && url.startsWith('https://www.googleapis.com/drive/v3/files/folder_zt_1?')) {
        return new Response(
          JSON.stringify({
            id: 'folder_zt_1',
            name: folderCreatedName,
            trashed: false,
            mimeType: 'application/vnd.google-apps.folder',
          }),
          { status: 200 }
        );
      }

      if (method === 'POST' && url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        const nameMatch = /"name":"([^"]+)"/.exec(bodyText);
        const filename = nameMatch?.[1] ?? 'ZeroTally-unknown.json';
        const parts = bodyText.split('\r\n\r\n');
        const rawJsonPart = (parts[2] ?? '').split('\r\n--')[0] ?? '';
        const id = `file_${driveFiles.size + 1}`;
        driveFiles.set(id, {
          id,
          name: filename,
          content: rawJsonPart,
          modifiedTime: '2026-11-27T10:00:00.000Z',
        });
        return new Response(
          JSON.stringify({
            id,
            name: filename,
            size: String(Buffer.byteLength(rawJsonPart, 'utf8')),
            modifiedTime: '2026-11-27T10:00:00.000Z',
          }),
          { status: 200 }
        );
      }

      if (
        method === 'GET' &&
        url.startsWith('https://www.googleapis.com/drive/v3/files?q=') &&
        decodeURIComponent(url).includes("'folder_zt_1' in parents")
      ) {
        return new Response(
          JSON.stringify({
            files: [...driveFiles.values()].map((f) => ({
              id: f.id,
              name: f.name,
              size: String(Buffer.byteLength(f.content, 'utf8')),
              modifiedTime: f.modifiedTime,
            })),
          }),
          { status: 200 }
        );
      }

      if (method === 'GET' && url.includes('?alt=media')) {
        const id = url.split('/files/')[1]?.split('?')[0] ?? '';
        const item = driveFiles.get(id);
        return item
          ? new Response(item.content, { status: 200 })
          : new Response('Not Found', { status: 404 });
      }

      return new Response('Not Found', { status: 404 });
    };

    let currentTime = new Date('2026-11-27T10:00:00.000Z');
    const { endpoint } = await connectGoogleDriveEndpoint(
      db,
      { clientId, name: '谷歌主力盘', folderName: 'ZeroTally-Main' },
      { credentials, googleOAuthRuntime: runtime, fetchFn, now: () => currentTime }
    );
    expect(endpoint.enabled).toBe(true);
    expect(endpoint.accountEmail).toBe('tally@gmail.com');
    expect(endpoint.folderName).toBe('ZeroTally-Main');

    const rawSetting = await db.getFirst<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      ['cloud_backup_config']
    );
    expect(rawSetting?.value).not.toContain('access_initial_token');
    expect(rawSetting?.value).not.toContain('refresh_token_1');

    currentTime = new Date('2026-11-27T10:05:00.000Z');
    const backupRes = await backupToCloudEndpoint(db, endpoint.id, {
      credentials,
      fetchFn,
      now: () => currentTime,
      presetGoogleClientId: '',
    });
    expect(backupRes.ok).toBe(true);
    expect(refreshCount).toBe(1);
    expect(folderCreatedName).toBe('ZeroTally-Main');

    const snapshots = await listCloudSnapshots(db, endpoint.id, {
      credentials,
      fetchFn,
      now: () => currentTime,
      presetGoogleClientId: '',
    });
    expect(snapshots).toHaveLength(1);

    const validated = await downloadAndValidateCloudSnapshot(db, endpoint.id, snapshots[0]!, {
      credentials,
      fetchFn,
      now: () => currentTime,
      presetGoogleClientId: '',
    });
    expect(validated.checksumMatched).toBe(true);

    await removeCloudEndpoint(db, endpoint.id, { credentials, fetchFn });
    expect(revokeCalled).toBe(true);
    expect(await credentials.getGoogleDriveTokens(endpoint.id)).toBeNull();
  });

  it('编辑 WebDAV 更改 serverUrl 或 username 且留空密码时，禁止复用旧密码防凭据外泄', async () => {
    const credentials = createMemoryCredentialStore();
    const okFetch: typeof fetch = async () => new Response('', { status: 207 });

    const { endpoint } = await saveWebDavEndpoint(
      db,
      {
        name: '坚果云',
        serverUrl: 'https://dav.jianguoyun.com/dav',
        username: 'user@example.com',
        password: 'real-password',
        remoteDirectory: '/ZeroTally',
        allowInsecureHttp: false,
      },
      { credentials, fetchFn: okFetch }
    );

    // 仅改目录不改地址/账号：允许复用原密码
    await expect(
      testWebDavEndpoint(
        {
          id: endpoint.id,
          serverUrl: 'https://dav.jianguoyun.com/dav',
          username: 'user@example.com',
          remoteDirectory: '/ZeroTally2',
          allowInsecureHttp: false,
        },
        { db, credentials, fetchFn: okFetch }
      )
    ).resolves.toBeUndefined();

    // 修改 serverUrl 且留空密码：必须拒绝复用原密码
    await expect(
      testWebDavEndpoint(
        {
          id: endpoint.id,
          serverUrl: 'https://attacker.example.com/dav',
          username: 'user@example.com',
          remoteDirectory: '/ZeroTally',
          allowInsecureHttp: false,
        },
        { db, credentials, fetchFn: okFetch }
      )
    ).rejects.toThrow(/重新输入 WebDAV 密码/);
  });
});
