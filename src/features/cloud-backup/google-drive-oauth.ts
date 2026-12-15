import {
  buildGoogleOAuthAuthorizeUrl,
  GOOGLE_DRIVE_REDIRECT_URI,
  GOOGLE_DRIVE_SCOPE,
  GOOGLE_OAUTH_REVOKE_ENDPOINT,
  GOOGLE_OAUTH_TOKEN_ENDPOINT,
  normalizeGoogleClientId,
  parseGoogleOAuthRedirectUrl,
} from './rules';
import type {
  CloudCredentialStore,
  GoogleDriveTokenSet,
  GoogleOAuthRuntime,
} from './types';

const DRIVE_ABOUT_API = 'https://www.googleapis.com/drive/v3/about';
export const GOOGLE_DEFAULT_TIMEOUT_MS = 20_000;
const TOKEN_REFRESH_SKEW_MS = 120_000;

/** 按 endpointId 去重正在进行的 OAuth 刷新请求，消除并发刷新的令牌覆写竞态 */
const inFlightTokenRefreshes = new Map<string, Promise<string>>();

export async function fetchGoogleWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Google Drive 请求超时，请检查网络连接');
    }
    throw new Error(
      err instanceof Error && err.message
        ? `Google Drive 网络请求失败：${err.message}`
        : 'Google Drive 网络请求失败，请检查网络连接'
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function parseGoogleJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    const data = await res.json();
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      return data as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function mapDriveApiError(
  status: number,
  body: Record<string, unknown>,
  action: string
): Error {
  if (status === 401) {
    return new Error('Google Drive 授权已失效（401），请重新登录授权');
  }
  if (status === 403) {
    return new Error('Google Drive 权限不足或配额受限（403）');
  }
  if (status === 404) {
    return new Error('Google Drive 目标文件或目录不存在（404）');
  }
  const errObj =
    typeof body.error === 'object' && body.error !== null
      ? (body.error as Record<string, unknown>)
      : null;
  const detail =
    typeof errObj?.message === 'string'
      ? errObj.message
      : typeof body.error_description === 'string'
        ? body.error_description
        : '';
  return new Error(
    detail
      ? `Google Drive ${action}失败（HTTP ${status}）：${detail}`
      : `Google Drive ${action}失败（HTTP ${status}）`
  );
}

/**
 * 通过 OAuth 2.0 PKCE（S256）完成 Google Drive 授权，换取令牌并查询当前账号信息。
 */
export async function authorizeGoogleDriveAccount(params: {
  clientId: string;
  runtime: GoogleOAuthRuntime;
  fetchFn?: typeof fetch;
  now?: () => Date;
}): Promise<{
  clientId: string;
  tokens: GoogleDriveTokenSet;
  accountEmail: string | null;
  accountName: string | null;
}> {
  const fetchFn = params.fetchFn ?? fetch;
  const now = params.now ?? (() => new Date());
  const clientId = normalizeGoogleClientId(params.clientId);

  const { codeVerifier, codeChallenge, state } = await params.runtime.createPkceAndState();
  const authUrl = buildGoogleOAuthAuthorizeUrl({
    clientId,
    redirectUri: GOOGLE_DRIVE_REDIRECT_URI,
    codeChallenge,
    state,
  });

  const session = await params.runtime.openAuthSession(authUrl, GOOGLE_DRIVE_REDIRECT_URI);
  if (session.type !== 'success') {
    throw new Error('已取消 Google Drive 登录授权');
  }

  const { code } = parseGoogleOAuthRedirectUrl(session.url, state);

  const form = new URLSearchParams({
    client_id: clientId,
    code,
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: GOOGLE_DRIVE_REDIRECT_URI,
  });

  const tokenRes = await fetchGoogleWithTimeout(
    fetchFn,
    GOOGLE_OAUTH_TOKEN_ENDPOINT,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    },
    GOOGLE_DEFAULT_TIMEOUT_MS
  );
  const tokenJson = await parseGoogleJsonSafe(tokenRes);

  if (!tokenRes.ok) {
    throw mapDriveApiError(tokenRes.status, tokenJson, '换取访问令牌');
  }

  const accessToken = typeof tokenJson.access_token === 'string' ? tokenJson.access_token : '';
  const refreshToken = typeof tokenJson.refresh_token === 'string' ? tokenJson.refresh_token : '';
  const expiresIn =
    typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in)
      ? tokenJson.expires_in
      : 3600;
  const scope = typeof tokenJson.scope === 'string' ? tokenJson.scope : GOOGLE_DRIVE_SCOPE;
  const tokenType = typeof tokenJson.token_type === 'string' ? tokenJson.token_type : 'Bearer';

  if (!accessToken) {
    throw new Error('Google 授权响应缺少 access_token，请重试');
  }

  const tokens: GoogleDriveTokenSet = {
    accessToken,
    refreshToken,
    expiresAt: now().getTime() + expiresIn * 1000,
    scope,
    tokenType,
  };

  let accountEmail: string | null = null;
  let accountName: string | null = null;
  try {
    const aboutRes = await fetchGoogleWithTimeout(
      fetchFn,
      `${DRIVE_ABOUT_API}?fields=user(emailAddress,displayName)`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      GOOGLE_DEFAULT_TIMEOUT_MS
    );
    if (aboutRes.ok) {
      const aboutJson = await parseGoogleJsonSafe(aboutRes);
      const user =
        typeof aboutJson.user === 'object' && aboutJson.user !== null
          ? (aboutJson.user as Record<string, unknown>)
          : null;
      if (typeof user?.emailAddress === 'string' && user.emailAddress.trim()) {
        accountEmail = user.emailAddress.trim();
      }
      if (typeof user?.displayName === 'string' && user.displayName.trim()) {
        accountName = user.displayName.trim();
      }
    }
  } catch {
    // 忽略用户信息展示字段异常
  }

  return {
    clientId,
    tokens,
    accountEmail,
    accountName,
  };
}

/**
 * 获取有效的 Google Drive Access Token；临近过期时自动续期，同 endpointId 并发合并去重。
 */
export async function ensureValidGoogleAccessToken(params: {
  endpointId: string;
  clientId: string;
  credentials: CloudCredentialStore;
  fetchFn?: typeof fetch;
  now?: () => Date;
}): Promise<string> {
  const fetchFn = params.fetchFn ?? fetch;
  const now = params.now ?? (() => new Date());
  const clientId = normalizeGoogleClientId(params.clientId);

  const tokens = await params.credentials.getGoogleDriveTokens(params.endpointId);
  if (!tokens) {
    throw new Error('尚未登录授权 Google Drive');
  }

  if (tokens.expiresAt - TOKEN_REFRESH_SKEW_MS > now().getTime()) {
    return tokens.accessToken;
  }

  const existingRefresh = inFlightTokenRefreshes.get(params.endpointId);
  if (existingRefresh) {
    return existingRefresh;
  }

  const refreshTask = (async () => {
    const latestTokens = (await params.credentials.getGoogleDriveTokens(params.endpointId)) ?? tokens;
    if (latestTokens.expiresAt - TOKEN_REFRESH_SKEW_MS > now().getTime()) {
      return latestTokens.accessToken;
    }
    if (!latestTokens.refreshToken) {
      throw new Error('Google Drive 访问令牌已过期且无刷新令牌，请重新登录授权');
    }

    const form = new URLSearchParams({
      client_id: clientId,
      refresh_token: latestTokens.refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await fetchGoogleWithTimeout(
      fetchFn,
      GOOGLE_OAUTH_TOKEN_ENDPOINT,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      },
      GOOGLE_DEFAULT_TIMEOUT_MS
    );
    const body = await parseGoogleJsonSafe(res);

    if (!res.ok) {
      const errCode = typeof body.error === 'string' ? body.error : '';
      if (errCode === 'invalid_grant' || res.status === 400 || res.status === 401) {
        throw new Error('Google Drive 授权已失效，请重新登录授权');
      }
      throw mapDriveApiError(res.status, body, '刷新令牌');
    }

    const newAccessToken = typeof body.access_token === 'string' ? body.access_token : '';
    if (!newAccessToken) {
      throw new Error('Google Drive 刷新令牌响应异常，请重新登录授权');
    }

    const expiresIn =
      typeof body.expires_in === 'number' && Number.isFinite(body.expires_in)
        ? body.expires_in
        : 3600;
    const updatedTokens: GoogleDriveTokenSet = {
      accessToken: newAccessToken,
      refreshToken:
        typeof body.refresh_token === 'string' && body.refresh_token.length > 0
          ? body.refresh_token
          : latestTokens.refreshToken,
      expiresAt: now().getTime() + expiresIn * 1000,
      scope: typeof body.scope === 'string' ? body.scope : latestTokens.scope,
      tokenType: typeof body.token_type === 'string' ? body.token_type : latestTokens.tokenType,
    };

    await params.credentials.setGoogleDriveTokens(params.endpointId, updatedTokens);
    return updatedTokens.accessToken;
  })().finally(() => {
    inFlightTokenRefreshes.delete(params.endpointId);
  });

  inFlightTokenRefreshes.set(params.endpointId, refreshTask);
  return refreshTask;
}

/**
 * 尽力吊销 Google OAuth 令牌（网络异常时不阻塞本地登出清除）。
 */
export async function revokeGoogleDriveToken(
  token: string,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  if (!token) {
    return;
  }
  try {
    await fetchGoogleWithTimeout(
      fetchFn,
      GOOGLE_OAUTH_REVOKE_ENDPOINT,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ token }).toString(),
      },
      10_000
    );
  } catch {
    // 尽力吊销，忽略网络错误
  }
}
