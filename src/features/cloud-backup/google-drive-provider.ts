import {
  authorizeGoogleDriveAccount,
  ensureValidGoogleAccessToken,
  fetchGoogleWithTimeout as fetchWithTimeout,
  GOOGLE_DEFAULT_TIMEOUT_MS as DEFAULT_TIMEOUT_MS,
  mapDriveApiError,
  parseGoogleJsonSafe as parseJsonSafe,
  revokeGoogleDriveToken,
} from './google-drive-oauth';
import {
  GOOGLE_DRIVE_FOLDER_NAME,
  isCloudSnapshotFilename,
  MAX_CLOUD_BACKUP_BYTES,
  parseTimestampFromSnapshotFilename,
  sortCloudSnapshotsDesc,
  utf8ByteLength,
} from './rules';
import type { CloudSnapshotItem } from './types';
import { readResponseTextWithLimit } from './webdav-provider';

export { authorizeGoogleDriveAccount, ensureValidGoogleAccessToken, revokeGoogleDriveToken };

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const TRANSFER_TIMEOUT_MS = 45_000;

function generateSafeMultipartBoundary(content: string): string {
  const randomHex = (): string => {
    const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
    if (cryptoObj?.getRandomValues) {
      const bytes = new Uint8Array(16);
      cryptoObj.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  };
  let boundary = `zt_b_${randomHex()}`;
  while (content.includes(boundary)) {
    boundary = `zt_b_${randomHex()}`;
  }
  return boundary;
}

const SAFE_DRIVE_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

function assertValidDriveId(id: string, label: string): string {
  const trimmed = id.trim();
  if (!SAFE_DRIVE_ID_RE.test(trimmed)) {
    throw new Error(`Google Drive ${label}格式无效`);
  }
  return trimmed;
}

/**
 * 查询或创建 Google Drive 根目录下的可见备份文件夹（默认 ZeroTally）；缓存 ID 失效时自动重建自愈。
 */
export async function ensureGoogleDriveFolder(
  accessToken: string,
  cachedFolderId: string | null,
  fetchFn: typeof fetch = fetch,
  folderName: string = GOOGLE_DRIVE_FOLDER_NAME
): Promise<string> {
  const safeFolderName = folderName.trim() || GOOGLE_DRIVE_FOLDER_NAME;
  if (cachedFolderId && SAFE_DRIVE_ID_RE.test(cachedFolderId)) {
    const checkRes = await fetchWithTimeout(
      fetchFn,
      `${DRIVE_FILES_API}/${encodeURIComponent(cachedFolderId)}?fields=id,name,trashed,mimeType`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      DEFAULT_TIMEOUT_MS
    );
    if (checkRes.ok) {
      const info = await parseJsonSafe(checkRes);
      if (
        info.id === cachedFolderId &&
        info.trashed !== true &&
        info.mimeType === 'application/vnd.google-apps.folder' &&
        (info.name === undefined || info.name === safeFolderName)
      ) {
        return cachedFolderId;
      }
    } else if (checkRes.status === 401) {
      throw mapDriveApiError(checkRes.status, await parseJsonSafe(checkRes), '检查目录');
    }
  }

  const escapedName = safeFolderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedName}' and 'root' in parents and trashed = false`;
  const listUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive&pageSize=1`;
  const listRes = await fetchWithTimeout(
    fetchFn,
    listUrl,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    DEFAULT_TIMEOUT_MS
  );
  const listJson = await parseJsonSafe(listRes);
  if (!listRes.ok) {
    throw mapDriveApiError(listRes.status, listJson, '查找备份目录');
  }

  const files = Array.isArray(listJson.files) ? listJson.files : [];
  const existing = files[0] as Record<string, unknown> | undefined;
  if (typeof existing?.id === 'string' && SAFE_DRIVE_ID_RE.test(existing.id)) {
    return existing.id;
  }

  const createRes = await fetchWithTimeout(
    fetchFn,
    `${DRIVE_FILES_API}?fields=id`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        name: safeFolderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['root'],
      }),
    },
    DEFAULT_TIMEOUT_MS
  );
  const createJson = await parseJsonSafe(createRes);
  if (!createRes.ok) {
    throw mapDriveApiError(createRes.status, createJson, '创建备份目录');
  }
  if (typeof createJson.id !== 'string' || !SAFE_DRIVE_ID_RE.test(createJson.id)) {
    throw new Error('Google Drive 创建备份目录响应缺少有效目录 ID');
  }
  return createJson.id;
}

/**
 * 在备份目录中按文件名查找已存在的文件 ID（自动备份单文件滚动用）。
 */
async function findGoogleDriveFileId(
  accessToken: string,
  folderId: string,
  filename: string,
  fetchFn: typeof fetch
): Promise<string | null> {
  const escaped = filename.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const query = `name = '${escaped}' and '${folderId}' in parents and trashed = false`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive&pageSize=1`;
  const res = await fetchWithTimeout(
    fetchFn,
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    DEFAULT_TIMEOUT_MS
  );
  const json = await parseJsonSafe(res);
  if (!res.ok) {
    throw mapDriveApiError(res.status, json, '查找同名备份');
  }
  const files = Array.isArray(json.files) ? json.files : [];
  const first = files[0] as Record<string, unknown> | undefined;
  return typeof first?.id === 'string' && SAFE_DRIVE_ID_RE.test(first.id) ? first.id : null;
}

/**
 * 以 media 方式覆盖已有文件的正文内容（保留文件 ID 与名称，不新建文件）。
 */
async function updateGoogleDriveFileContent(params: {
  accessToken: string;
  fileId: string;
  filename: string;
  content: string;
  fetchFn: typeof fetch;
}): Promise<CloudSnapshotItem> {
  const safeFileId = assertValidDriveId(params.fileId, '文件 ID');
  const res = await fetchWithTimeout(
    params.fetchFn,
    `${DRIVE_UPLOAD_API}/${encodeURIComponent(safeFileId)}?uploadType=media&fields=id,name,size,modifiedTime`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: params.content,
    },
    TRANSFER_TIMEOUT_MS
  );
  const json = await parseJsonSafe(res);
  if (!res.ok) {
    throw mapDriveApiError(res.status, json, '覆盖备份');
  }
  const parsedSize =
    typeof json.size === 'string' || typeof json.size === 'number'
      ? Number(json.size)
      : utf8ByteLength(params.content);
  return {
    provider: 'google-drive',
    id: typeof json.id === 'string' ? json.id : safeFileId,
    filename: typeof json.name === 'string' ? json.name : params.filename,
    sizeBytes: Number.isFinite(parsedSize) && parsedSize >= 0 ? Math.floor(parsedSize) : null,
    modifiedAt:
      typeof json.modifiedTime === 'string'
        ? json.modifiedTime
        : parseTimestampFromSnapshotFilename(params.filename),
  };
}

/**
 * 通过 multipart/related 将 JSON 备份上传到 `ZeroTally/` 文件夹。
 */
export async function uploadGoogleDriveSnapshot(params: {
  accessToken: string;
  folderId: string;
  filename: string;
  content: string;
  fetchFn?: typeof fetch;
  /** 覆盖同名文件（自动备份单文件滚动用），false 时始终新建 */
  replaceExisting?: boolean;
}): Promise<CloudSnapshotItem> {
  const fetchFn = params.fetchFn ?? fetch;
  if (!isCloudSnapshotFilename(params.filename)) {
    throw new Error('云快照文件名不合法');
  }
  if (utf8ByteLength(params.content) > MAX_CLOUD_BACKUP_BYTES) {
    throw new Error('云端备份文件体积超出安全上限（50 MB），未执行上传');
  }
  const safeFolderId = assertValidDriveId(params.folderId, '目录 ID');

  if (params.replaceExisting) {
    const existingId = await findGoogleDriveFileId(
      params.accessToken,
      safeFolderId,
      params.filename,
      fetchFn
    );
    if (existingId) {
      return await updateGoogleDriveFileContent({
        accessToken: params.accessToken,
        fileId: existingId,
        filename: params.filename,
        content: params.content,
        fetchFn,
      });
    }
  }

  const boundary = generateSafeMultipartBoundary(params.content);
  const metadataJson = JSON.stringify({
    name: params.filename,
    mimeType: 'application/json',
    parents: [safeFolderId],
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadataJson}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const res = await fetchWithTimeout(
    fetchFn,
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,size,modifiedTime`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    TRANSFER_TIMEOUT_MS
  );
  const json = await parseJsonSafe(res);
  if (!res.ok) {
    throw mapDriveApiError(res.status, json, '上传备份');
  }

  const fileId = typeof json.id === 'string' ? json.id : '';
  if (!fileId) {
    throw new Error('Google Drive 上传响应缺少文件 ID');
  }

  const parsedSize =
    typeof json.size === 'string' || typeof json.size === 'number'
      ? Number(json.size)
      : utf8ByteLength(params.content);
  const modifiedAt =
    typeof json.modifiedTime === 'string'
      ? json.modifiedTime
      : parseTimestampFromSnapshotFilename(params.filename);

  return {
    provider: 'google-drive',
    id: fileId,
    filename: typeof json.name === 'string' ? json.name : params.filename,
    sizeBytes: Number.isFinite(parsedSize) && parsedSize >= 0 ? Math.floor(parsedSize) : null,
    modifiedAt,
  };
}

/**
 * 列出 Google Drive `ZeroTally/` 文件夹中全部历史快照（按时间倒序）。
 */
export async function listGoogleDriveSnapshots(
  accessToken: string,
  folderId: string,
  fetchFn: typeof fetch = fetch
): Promise<CloudSnapshotItem[]> {
  const safeFolderId = assertValidDriveId(folderId, '目录 ID');
  const query = `'${safeFolderId}' in parents and trashed = false`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(query)}&fields=files(id,name,size,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=100`;

  const res = await fetchWithTimeout(
    fetchFn,
    url,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    DEFAULT_TIMEOUT_MS
  );
  const json = await parseJsonSafe(res);
  if (!res.ok) {
    throw mapDriveApiError(res.status, json, '读取快照列表');
  }

  const rawFiles = Array.isArray(json.files) ? json.files : [];
  const items: CloudSnapshotItem[] = [];
  for (const item of rawFiles) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id : '';
    const name = typeof row.name === 'string' ? row.name : '';
    if (!id || !isCloudSnapshotFilename(name)) {
      continue;
    }
    const rawSize =
      typeof row.size === 'string' || typeof row.size === 'number' ? Number(row.size) : NaN;
    const sizeBytes = Number.isFinite(rawSize) && rawSize >= 0 ? Math.floor(rawSize) : null;
    const modifiedAt =
      typeof row.modifiedTime === 'string'
        ? row.modifiedTime
        : parseTimestampFromSnapshotFilename(name);

    items.push({
      provider: 'google-drive',
      id,
      filename: name,
      sizeBytes,
      modifiedAt,
    });
  }

  return sortCloudSnapshotsDesc(items);
}

/**
 * 下载 Google Drive 指定历史快照的原始 JSON 文本。
 */
export async function downloadGoogleDriveSnapshot(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = fetch
): Promise<string> {
  const safeFileId = assertValidDriveId(fileId, '文件 ID');
  const res = await fetchWithTimeout(
    fetchFn,
    `${DRIVE_FILES_API}/${encodeURIComponent(safeFileId)}?alt=media`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    TRANSFER_TIMEOUT_MS
  );

  if (!res.ok) {
    throw mapDriveApiError(res.status, await parseJsonSafe(res), '下载备份');
  }

  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_CLOUD_BACKUP_BYTES) {
      throw new Error('云端备份文件体积超出安全上限（50 MB），已中止下载');
    }
  }

  return readResponseTextWithLimit(res, MAX_CLOUD_BACKUP_BYTES);
}

/**
 * 删除 Google Drive 指定历史快照（404 视为幂等成功）。
 */
export async function deleteGoogleDriveSnapshot(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const safeFileId = assertValidDriveId(fileId, '文件 ID');
  const res = await fetchWithTimeout(
    fetchFn,
    `${DRIVE_FILES_API}/${encodeURIComponent(safeFileId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    DEFAULT_TIMEOUT_MS
  );

  if (res.status === 200 || res.status === 204 || res.status === 404) {
    return;
  }

  throw mapDriveApiError(res.status, await parseJsonSafe(res), '删除快照');
}
