import type { SqlExecutor } from '../../db/types';

export type CloudProviderId = 'webdav' | 'google-drive';

export type CloudSyncStatus = 'idle' | 'success' | 'error';

export interface WebDavEndpoint {
  id: string;
  provider: 'webdav';
  /** 备份点展示名称（如「坚果云」「家庭 NAS」） */
  name: string;
  enabled: boolean;
  /** 规范化后的 WebDAV 基础 URL（默认要求 HTTPS） */
  serverUrl: string;
  username: string;
  /** 远端相对目录路径，如 /ZeroTally */
  remoteDirectory: string;
  /** 仅局域网或自建内网服务按需开启 HTTP 明文连接 */
  allowInsecureHttp: boolean;
  lastBackupAt: string | null;
  lastStatus: CloudSyncStatus;
  lastError: string | null;
}

export interface GoogleDriveEndpoint {
  id: string;
  provider: 'google-drive';
  /** 备份点展示名称（如「Google Drive」「个人谷歌盘」） */
  name: string;
  enabled: boolean;
  /** 用户在应用内填写的 Android OAuth Client ID（留空时回退编译期预置值） */
  clientId: string;
  /** 已授权 Google 账号邮箱 */
  accountEmail: string | null;
  /** 已授权账号显示名 */
  accountName: string | null;
  /** Google Drive 根目录下的备份文件夹名称（默认 ZeroTally） */
  folderName: string;
  /** Google Drive 中目标文件夹的 fileId 缓存 */
  folderId: string | null;
  lastBackupAt: string | null;
  lastStatus: CloudSyncStatus;
  lastError: string | null;
}

export type CloudBackupEndpoint = WebDavEndpoint | GoogleDriveEndpoint;

/** 存入 SQLite app_settings 的非敏感云备份配置（严禁包含密码或 OAuth Token） */
export interface CloudBackupConfig {
  endpoints: CloudBackupEndpoint[];
}

/** 独立存入硬件加密 SecureStore 的 Google OAuth 令牌载荷 */
export interface GoogleDriveTokenSet {
  accessToken: string;
  refreshToken: string;
  /** 过期时间戳（毫秒） */
  expiresAt: number;
  scope: string;
  tokenType: string;
}

/**
 * 按备份点 ID 隔离的硬件加密凭据仓储：
 * 每个备份点独立保存自身 WebDAV 密码或 Google OAuth 令牌，兼容迁移旧版单槽位凭据键。
 */
export interface CloudCredentialStore {
  getWebDavPassword(endpointId: string): Promise<string | null>;
  setWebDavPassword(endpointId: string, password: string): Promise<void>;
  deleteWebDavPassword(endpointId: string): Promise<void>;
  getGoogleDriveTokens(endpointId: string): Promise<GoogleDriveTokenSet | null>;
  setGoogleDriveTokens(endpointId: string, tokens: GoogleDriveTokenSet): Promise<void>;
  deleteGoogleDriveTokens(endpointId: string): Promise<void>;
}

export interface CloudSnapshotItem {
  provider: CloudProviderId;
  /** 唯一标识：WebDAV 为远端文件名，Google Drive 为 fileId */
  id: string;
  filename: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
}

export interface CloudBackupRunResult {
  endpointId: string;
  endpointName: string;
  provider: CloudProviderId;
  ok: boolean;
  filename?: string;
  transactionCount?: number;
  error?: string;
}

export interface CloudBackupEndpointOverview {
  endpoint: CloudBackupEndpoint;
  hasCredentials: boolean;
  isConfigured: boolean;
  isReady: boolean;
}

export interface CloudBackupOverview {
  config: CloudBackupConfig;
  endpoints: CloudBackupEndpointOverview[];
  /** 编译期预置的 Google Android Client ID（可为空串） */
  presetGoogleClientId: string;
  /** 当前真正处于就绪可备份状态的备份点列表 */
  readyEndpoints: CloudBackupEndpoint[];
}

export interface SaveWebDavEndpointInput {
  /** 编辑已有备份点时传入；新建时省略 */
  id?: string;
  name?: string;
  serverUrl: string;
  username: string;
  /** 编辑模式下留空且本地已有密码时，沿用原密码 */
  password?: string;
  remoteDirectory: string;
  allowInsecureHttp: boolean;
  enabled?: boolean;
}

export interface ConnectGoogleDriveEndpointInput {
  /** 重新授权已有备份点时传入；新建时省略 */
  id?: string;
  name?: string;
  clientId?: string;
  folderName?: string;
}

export interface WebDavPreset {
  id: string;
  label: string;
  serverUrl: string;
  defaultDirectory: string;
  hint: string;
}

export interface GoogleOAuthPkcePair {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
}

export interface GoogleOAuthRuntime {
  createPkceAndState(): Promise<GoogleOAuthPkcePair>;
  openAuthSession(authUrl: string, redirectUri: string): Promise<
    | { type: 'success'; url: string }
    | { type: 'cancel' | 'dismiss' }
  >;
}

export interface CloudBackupDeps {
  db?: SqlExecutor;
  credentials?: CloudCredentialStore;
  fetchFn?: typeof fetch;
  googleOAuthRuntime?: GoogleOAuthRuntime;
  now?: () => Date;
  presetGoogleClientId?: string;
}
