import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import {
  LEGACY_GOOGLE_DRIVE_ENDPOINT_ID,
  LEGACY_WEBDAV_ENDPOINT_ID,
} from './config-repository';
import { parseStoredGoogleTokens } from './credentials';
import { bytesToBase64Url, utf8ToBytes } from './rules';
import type {
  CloudCredentialStore,
  GoogleDriveTokenSet,
  GoogleOAuthPkcePair,
  GoogleOAuthRuntime,
} from './types';

/** 旧版单槽位安全存储键名（用于无缝承接老用户已保存凭据） */
const LEGACY_WEBDAV_PASSWORD_KEY = 'zerotally.cloud.webdav.password';
const LEGACY_GOOGLE_DRIVE_TOKENS_KEY = 'zerotally.cloud.gdrive.tokens';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function sanitizeEndpointKeySegment(endpointId: string): string {
  const cleaned = endpointId.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
  if (!cleaned) {
    throw new Error('备份点标识无效');
  }
  return cleaned;
}

function webDavPasswordKey(endpointId: string): string {
  return `zerotally.cloud.ep.${sanitizeEndpointKeySegment(endpointId)}.webdav.pwd`;
}

function googleTokensKey(endpointId: string): string {
  return `zerotally.cloud.ep.${sanitizeEndpointKeySegment(endpointId)}.gdrive.tokens`;
}

/**
 * 生产环境云凭据存储：基于 Android Keystore / iOS Keychain 按备份点 ID 独立加密保存 WebDAV 密码与 Google OAuth 令牌。
 * 绝不将任何敏感凭据写入 SQLite 或导出 JSON；对旧版迁移备份点自动回退读取旧键。
 */
export const expoSecureCredentialStore: CloudCredentialStore = {
  async getWebDavPassword(endpointId: string): Promise<string | null> {
    const value = await SecureStore.getItemAsync(webDavPasswordKey(endpointId), SECURE_STORE_OPTIONS);
    if (value !== null) {
      return value;
    }
    if (endpointId === LEGACY_WEBDAV_ENDPOINT_ID) {
      return SecureStore.getItemAsync(LEGACY_WEBDAV_PASSWORD_KEY, SECURE_STORE_OPTIONS);
    }
    return null;
  },

  async setWebDavPassword(endpointId: string, password: string): Promise<void> {
    await SecureStore.setItemAsync(webDavPasswordKey(endpointId), password, SECURE_STORE_OPTIONS);
    if (endpointId === LEGACY_WEBDAV_ENDPOINT_ID) {
      await SecureStore.deleteItemAsync(LEGACY_WEBDAV_PASSWORD_KEY, SECURE_STORE_OPTIONS).catch(
        () => undefined
      );
    }
  },

  async deleteWebDavPassword(endpointId: string): Promise<void> {
    await SecureStore.deleteItemAsync(webDavPasswordKey(endpointId), SECURE_STORE_OPTIONS);
    if (endpointId === LEGACY_WEBDAV_ENDPOINT_ID) {
      await SecureStore.deleteItemAsync(LEGACY_WEBDAV_PASSWORD_KEY, SECURE_STORE_OPTIONS).catch(
        () => undefined
      );
    }
  },

  async getGoogleDriveTokens(endpointId: string): Promise<GoogleDriveTokenSet | null> {
    const raw = await SecureStore.getItemAsync(googleTokensKey(endpointId), SECURE_STORE_OPTIONS);
    if (raw !== null) {
      return parseStoredGoogleTokens(raw);
    }
    if (endpointId === LEGACY_GOOGLE_DRIVE_ENDPOINT_ID) {
      const legacyRaw = await SecureStore.getItemAsync(
        LEGACY_GOOGLE_DRIVE_TOKENS_KEY,
        SECURE_STORE_OPTIONS
      );
      return parseStoredGoogleTokens(legacyRaw);
    }
    return null;
  },

  async setGoogleDriveTokens(endpointId: string, tokens: GoogleDriveTokenSet): Promise<void> {
    await SecureStore.setItemAsync(
      googleTokensKey(endpointId),
      JSON.stringify(tokens),
      SECURE_STORE_OPTIONS
    );
    if (endpointId === LEGACY_GOOGLE_DRIVE_ENDPOINT_ID) {
      await SecureStore.deleteItemAsync(LEGACY_GOOGLE_DRIVE_TOKENS_KEY, SECURE_STORE_OPTIONS).catch(
        () => undefined
      );
    }
  },

  async deleteGoogleDriveTokens(endpointId: string): Promise<void> {
    await SecureStore.deleteItemAsync(googleTokensKey(endpointId), SECURE_STORE_OPTIONS);
    if (endpointId === LEGACY_GOOGLE_DRIVE_ENDPOINT_ID) {
      await SecureStore.deleteItemAsync(LEGACY_GOOGLE_DRIVE_TOKENS_KEY, SECURE_STORE_OPTIONS).catch(
        () => undefined
      );
    }
  },
};

/**
 * 生产环境 Google OAuth 2.0 PKCE 与系统浏览器（Chrome Custom Tabs / ASWebAuthenticationSession）适配器。
 */
export const expoGoogleOAuthRuntime: GoogleOAuthRuntime = {
  async createPkceAndState(): Promise<GoogleOAuthPkcePair> {
    const verifierBytes = await Crypto.getRandomBytesAsync(32);
    const stateBytes = await Crypto.getRandomBytesAsync(24);
    const codeVerifier = bytesToBase64Url(verifierBytes);
    const state = bytesToBase64Url(stateBytes);

    const digestBuffer = await Crypto.digest(
      Crypto.CryptoDigestAlgorithm.SHA256,
      utf8ToBytes(codeVerifier)
    );
    const codeChallenge = bytesToBase64Url(new Uint8Array(digestBuffer));

    return {
      codeVerifier,
      codeChallenge,
      state,
    };
  },

  async openAuthSession(authUrl: string, redirectUri: string) {
    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri, {
      showTitle: true,
    });
    if (result.type === 'success') {
      return { type: 'success', url: result.url };
    }
    return {
      type: result.type === 'dismiss' ? 'dismiss' : 'cancel',
    };
  },
};
