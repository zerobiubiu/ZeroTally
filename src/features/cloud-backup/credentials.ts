import {
  LEGACY_GOOGLE_DRIVE_ENDPOINT_ID,
  LEGACY_WEBDAV_ENDPOINT_ID,
} from './config-repository';
import type { CloudCredentialStore, GoogleDriveTokenSet } from './types';

/**
 * 解析持久化在安全存储中的 Google OAuth 令牌 JSON；格式损坏时返回 null。
 */
export function parseStoredGoogleTokens(raw: string | null): GoogleDriveTokenSet | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.refreshToken === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      Number.isFinite(parsed.expiresAt)
    ) {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresAt: parsed.expiresAt,
        scope: typeof parsed.scope === 'string' ? parsed.scope : '',
        tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : 'Bearer',
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 纯内存凭据存储，供 Node Vitest 单元测试注入使用（支持多备份点按 ID 隔离，并兼容旧单槽位初始值）。
 */
export function createMemoryCredentialStore(initial?: {
  webdavPassword?: string | null;
  googleDriveTokens?: GoogleDriveTokenSet | null;
  webdavPasswordsById?: Record<string, string>;
  googleDriveTokensById?: Record<string, GoogleDriveTokenSet>;
}): CloudCredentialStore {
  const webdavPasswords = new Map<string, string>();
  const googleTokens = new Map<string, GoogleDriveTokenSet>();

  if (initial?.webdavPassword) {
    webdavPasswords.set(LEGACY_WEBDAV_ENDPOINT_ID, initial.webdavPassword);
  }
  if (initial?.googleDriveTokens) {
    googleTokens.set(LEGACY_GOOGLE_DRIVE_ENDPOINT_ID, { ...initial.googleDriveTokens });
  }
  if (initial?.webdavPasswordsById) {
    for (const [id, pwd] of Object.entries(initial.webdavPasswordsById)) {
      webdavPasswords.set(id, pwd);
    }
  }
  if (initial?.googleDriveTokensById) {
    for (const [id, tokens] of Object.entries(initial.googleDriveTokensById)) {
      googleTokens.set(id, { ...tokens });
    }
  }

  return {
    async getWebDavPassword(endpointId: string) {
      return webdavPasswords.get(endpointId) ?? null;
    },
    async setWebDavPassword(endpointId: string, password: string) {
      webdavPasswords.set(endpointId, password);
    },
    async deleteWebDavPassword(endpointId: string) {
      webdavPasswords.delete(endpointId);
    },
    async getGoogleDriveTokens(endpointId: string) {
      const stored = googleTokens.get(endpointId);
      return stored ? { ...stored } : null;
    },
    async setGoogleDriveTokens(endpointId: string, tokens: GoogleDriveTokenSet) {
      googleTokens.set(endpointId, { ...tokens });
    },
    async deleteGoogleDriveTokens(endpointId: string) {
      googleTokens.delete(endpointId);
    },
  };
}
