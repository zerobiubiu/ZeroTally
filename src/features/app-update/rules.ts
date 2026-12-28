/**
 * 应用内升级纯业务规则（无副作用、可单测）：
 * - 强制 HTTPS + 官方 GitHub 域名白名单校验（与原生层双重一致，杜绝明文降级）；
 * - 严格 SemVer 比较、SHA-256 文本解析、ABI 资产选择与冷却判定。
 */
import type { AppUpdateReleaseInfo, AppUpdateSettings } from './types';

export const GITHUB_OWNER = 'zerobiubiu';
export const GITHUB_REPO = 'ZeroTally';
export const LATEST_RELEASE_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const ALLOWED_UPDATE_HOSTS: Record<string, true> = {
  'api.github.com': true,
  'github.com': true,
  'objects.githubusercontent.com': true,
  'release-assets.githubusercontent.com': true,
};

const SEMVER_REGEX = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;
const SAFE_APK_NAME_REGEX = /^[A-Za-z0-9._-]+\.apk$/;

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export interface GitHubReleaseAssetRaw {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
  state?: unknown;
}

export interface GitHubReleaseRaw {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

/**
 * 应用层强制 HTTPS + 官方域名白名单校验（参照 normalizeWebDavServerUrl 策略）。
 */
export function assertStrictHttpsUpdateUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('更新地址为空');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('非法的更新地址');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('安全限制：仅允许 HTTPS 更新连接');
  }
  if (parsed.username || parsed.password) {
    throw new Error('安全限制：更新地址不允许包含凭据信息');
  }
  const host = parsed.hostname.toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_UPDATE_HOSTS, host)) {
    throw new Error(`安全限制：拒绝访问非官方更新域名（${host}）`);
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('安全限制：拒绝非 443 端口的更新连接');
  }
  return parsed.toString();
}

export function normalizeVersionLabel(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function parseSemver(raw: string): ParsedSemver | null {
  const match = raw.trim().match(SEMVER_REGEX);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    return null;
  }
  const prerelease = match[4] ? match[4].split('.').filter(Boolean) : [];
  return { major, minor, patch, prerelease };
}

/**
 * 标准 SemVer 比较：a > b 返回 1，a < b 返回 -1，相等返回 0；任一非法抛出错误。
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`无法解析语义化版本号：${!pa ? a : b}`);
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const idA = pa.prerelease[i];
    const idB = pb.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;

    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number(idA);
      const nB = Number(idB);
      return nA > nB ? 1 : -1;
    }
    if (numA) return -1;
    if (numB) return 1;
    return idA > idB ? 1 : -1;
  }
  return 0;
}

export function isNewerReleaseVersion(currentVersion: string, candidateTag: string): boolean {
  const current = parseSemver(currentVersion);
  const candidate = parseSemver(candidateTag);
  if (!current || !candidate) {
    return false;
  }
  return compareSemver(candidateTag, currentVersion) > 0;
}

/**
 * 解析 GitHub Release `assets[].digest`（`sha256:<hex>`）或 `.sha256` 校验文件内容（`<hex>  <filename>`）。
 */
export function parseSha256Text(raw: string, expectedFileName?: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // digest 字段格式：sha256:<64 hex>
  const digestMatch = trimmed.match(/^sha256:([0-9a-f]{64})$/i);
  if (digestMatch?.[1]) {
    return digestMatch[1].toLowerCase();
  }

  // 纯 64 位十六进制
  if (SHA256_HEX_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  // GNU sha256sum 行格式：<hex> [ *]<filename>
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    const row = line.trim();
    if (!row) continue;
    const match = row.match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
    if (!match?.[1] || !match[2]) continue;
    const hash = match[1].toLowerCase();
    const file = match[2].trim();
    if (!expectedFileName || file === expectedFileName || file.endsWith(`/${expectedFileName}`)) {
      return hash;
    }
  }
  return null;
}

export interface SelectedApkAsset {
  apkName: string;
  apkUrl: string;
  apkSizeBytes: number;
  sha256: string | null;
  sha256AssetUrl: string | null;
}

/**
 * 从 Release 资产列表中选择最匹配的 Android APK 及对应的校验信息：
 * - 若同时存在按 ABI 拆分的包与通用包，优先匹配设备支持的 ABI；
 * - 拒绝非 HTTPS 下载地址或包含异常路径字符的文件名。
 */
export function selectApkAsset(
  assets: readonly GitHubReleaseAssetRaw[],
  supportedAbis: readonly string[] = []
): SelectedApkAsset | null {
  const apkCandidates: {
    name: string;
    url: string;
    size: number;
    sha256: string | null;
  }[] = [];
  const shaAssets = new Map<string, string>();

  for (const raw of assets) {
    if (raw.state !== undefined && raw.state !== 'uploaded') continue;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const rawUrl = typeof raw.browser_download_url === 'string' ? raw.browser_download_url.trim() : '';
    if (!name || !rawUrl) continue;

    let safeUrl: string;
    try {
      safeUrl = assertStrictHttpsUpdateUrl(rawUrl);
    } catch {
      continue;
    }

    if (name.endsWith('.apk.sha256')) {
      shaAssets.set(name, safeUrl);
      continue;
    }

    if (SAFE_APK_NAME_REGEX.test(name)) {
      const size = typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size > 0 ? raw.size : 0;
      const sha256 = typeof raw.digest === 'string' ? parseSha256Text(raw.digest) : null;
      apkCandidates.push({ name, url: safeUrl, size, sha256 });
    }
  }

  const firstCandidate = apkCandidates[0];
  if (!firstCandidate) {
    return null;
  }

  let chosen = firstCandidate;
  if (apkCandidates.length > 1) {
    // 优先匹配设备首要 ABI（例如 arm64-v8a），其次回退到通用 android.apk
    const abiMatch = supportedAbis
      .map((abi) => abi.toLowerCase())
      .map((abi) => apkCandidates.find((c) => c.name.toLowerCase().includes(abi)))
      .find((item) => item !== undefined);
    const universalMatch = apkCandidates.find((c) => c.name.toLowerCase().endsWith('-android.apk'));
    chosen = abiMatch ?? universalMatch ?? chosen;
  }

  return {
    apkName: chosen.name,
    apkUrl: chosen.url,
    apkSizeBytes: chosen.size,
    sha256: chosen.sha256,
    sha256AssetUrl: shaAssets.get(`${chosen.name}.sha256`) ?? null,
  };
}

export function sanitizeReleaseNotesPreview(rawNotes: string, maxChars = 1200): string {
  const withoutInstallFooter = rawNotes
    .replace(/\n###\s*安装包说明[\s\S]*$/i, '')
    .trim();
  if (!withoutInstallFooter) {
    return '暂无更新说明。';
  }
  if (withoutInstallFooter.length <= maxChars) {
    return withoutInstallFooter;
  }
  return `${withoutInstallFooter.slice(0, maxChars).trimEnd()}\n…`;
}

/**
 * 解析 GitHub `/releases/latest` 响应并判断是否需要升级。
 */
export function parseLatestReleaseResponse(
  rawJson: string,
  currentVersion: string,
  supportedAbis: readonly string[] = []
):
  | { kind: 'up_to_date'; latestVersion: string }
  | { kind: 'update_available'; release: AppUpdateReleaseInfo }
  | { kind: 'error'; message: string } {
  let payload: GitHubReleaseRaw;
  try {
    payload = JSON.parse(rawJson) as GitHubReleaseRaw;
  } catch {
    return { kind: 'error', message: '无法解析更新服务器返回的数据' };
  }

  if (!payload || typeof payload !== 'object') {
    return { kind: 'error', message: '更新服务器返回格式异常' };
  }
  if (payload.draft === true || payload.prerelease === true) {
    return { kind: 'up_to_date', latestVersion: normalizeVersionLabel(currentVersion) };
  }

  const tagName = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
  if (!parseSemver(tagName)) {
    return { kind: 'error', message: '最新版本标签格式异常' };
  }

  const latestVersion = normalizeVersionLabel(tagName);
  if (!isNewerReleaseVersion(currentVersion, tagName)) {
    return { kind: 'up_to_date', latestVersion };
  }

  const assets = Array.isArray(payload.assets) ? (payload.assets as GitHubReleaseAssetRaw[]) : [];
  const selected = selectApkAsset(assets, supportedAbis);
  if (!selected) {
    return { kind: 'error', message: `发现新版本 v${latestVersion}，但尚未找到可下载的 Android APK 资产` };
  }

  let htmlUrl = RELEASES_PAGE_URL;
  if (typeof payload.html_url === 'string' && payload.html_url.trim()) {
    try {
      htmlUrl = assertStrictHttpsUpdateUrl(payload.html_url);
    } catch {
      htmlUrl = RELEASES_PAGE_URL;
    }
  }

  return {
    kind: 'update_available',
    release: {
      version: latestVersion,
      tagName,
      name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : `ZeroTally v${latestVersion}`,
      publishedAt: typeof payload.published_at === 'string' ? payload.published_at : '',
      notes: sanitizeReleaseNotesPreview(typeof payload.body === 'string' ? payload.body : ''),
      htmlUrl,
      apkName: selected.apkName,
      apkUrl: selected.apkUrl,
      apkSizeBytes: selected.apkSizeBytes,
      sha256: selected.sha256,
      sha256AssetUrl: selected.sha256AssetUrl,
    },
  };
}

export function shouldAutoCheckForUpdates(settings: AppUpdateSettings, nowMs: number = Date.now()): boolean {
  if (!settings.autoCheckOnLaunch) {
    return false;
  }
  if (settings.lastCheckedAtMs === null) {
    return true;
  }
  return nowMs - settings.lastCheckedAtMs >= AUTO_CHECK_INTERVAL_MS;
}

export function isVersionIgnored(settings: AppUpdateSettings, candidateVersion: string): boolean {
  if (!settings.ignoredVersion) {
    return false;
  }
  return normalizeVersionLabel(settings.ignoredVersion) === normalizeVersionLabel(candidateVersion);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '未知大小';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
