import { describe, expect, it } from 'vitest';
import {
  AUTO_CHECK_INTERVAL_MS,
  assertStrictHttpsUpdateUrl,
  compareSemver,
  formatBytes,
  isNewerReleaseVersion,
  isVersionIgnored,
  parseLatestReleaseResponse,
  parseSha256Text,
  sanitizeReleaseNotesPreview,
  selectApkAsset,
  shouldAutoCheckForUpdates,
} from './rules';

describe('app-update rules', () => {
  it('强制仅允许官方 GitHub 域名的 HTTPS 地址', () => {
    expect(assertStrictHttpsUpdateUrl('https://api.github.com/repos/zerobiubiu/ZeroTally/releases/latest')).toBe(
      'https://api.github.com/repos/zerobiubiu/ZeroTally/releases/latest'
    );
    expect(
      assertStrictHttpsUpdateUrl('https://release-assets.githubusercontent.com/a/ZeroTally.apk')
    ).toContain('https://release-assets.githubusercontent.com/');
    expect(assertStrictHttpsUpdateUrl('https://objects.githubusercontent.com/a/ZeroTally.apk')).toContain(
      'https://objects.githubusercontent.com/'
    );

    expect(() => assertStrictHttpsUpdateUrl('http://api.github.com/repos/a/b')).toThrow(/HTTPS/);
    expect(() => assertStrictHttpsUpdateUrl('https://evil.example.com/app.apk')).toThrow(/非官方/);
    expect(() => assertStrictHttpsUpdateUrl('https://user:pass@github.com/a/b')).toThrow(/凭据/);
    expect(() => assertStrictHttpsUpdateUrl('https://github.com:8443/a/b')).toThrow(/443/);
    expect(() => assertStrictHttpsUpdateUrl('')).toThrow(/为空/);
  });

  it('按 SemVer 规则准确比较版本与预发布号', () => {
    expect(compareSemver('2.31.0', '2.30.0')).toBe(1);
    expect(compareSemver('v2.30.0', '2.30.0')).toBe(0);
    expect(compareSemver('2.30.0', '3.0.0')).toBe(-1);
    expect(compareSemver('2.31.0-alpha.1', '2.31.0')).toBe(-1);
    expect(compareSemver('2.31.0-alpha.2', '2.31.0-alpha.1')).toBe(1);

    expect(isNewerReleaseVersion('2.30.0', 'v2.31.0')).toBe(true);
    expect(isNewerReleaseVersion('2.30.0', 'v2.30.0')).toBe(false);
    expect(isNewerReleaseVersion('2.30.0', 'v2.29.9')).toBe(false);
    expect(isNewerReleaseVersion('2.30.0', 'invalid')).toBe(false);
  });

  it('解析 digest 与 GNU sha256sum 校验文件', () => {
    const hex = 'e20d76d94f2082ed631453933aa6fed4db0bfe99101be0eb1dcbdccafb74d1bc';
    expect(parseSha256Text(`sha256:${hex.toUpperCase()}`)).toBe(hex);
    expect(parseSha256Text(`${hex}  ZeroTally-v2.31.0-android.apk`, 'ZeroTally-v2.31.0-android.apk')).toBe(hex);
    expect(parseSha256Text(`${hex} *ZeroTally-v2.31.0-android.apk`, 'ZeroTally-v2.31.0-android.apk')).toBe(hex);
    expect(parseSha256Text(`${hex}  other.apk`, 'ZeroTally-v2.31.0-android.apk')).toBeNull();
    expect(parseSha256Text('not-a-hash')).toBeNull();
  });

  it('选择最匹配且 HTTPS 合法的 APK 与 sidecar .sha256 资产', () => {
    const hex = 'e20d76d94f2082ed631453933aa6fed4db0bfe99101be0eb1dcbdccafb74d1bc';
    const selected = selectApkAsset(
      [
        {
          name: 'ZeroTally-v2.31.0-android.apk',
          browser_download_url: 'http://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/bad.apk',
          size: 100,
          state: 'uploaded',
        },
        {
          name: 'ZeroTally-v2.31.0-android.apk',
          browser_download_url:
            'https://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk',
          size: 67190334,
          digest: `sha256:${hex}`,
          state: 'uploaded',
        },
        {
          name: 'ZeroTally-v2.31.0-android.apk.sha256',
          browser_download_url:
            'https://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk.sha256',
          size: 96,
          state: 'uploaded',
        },
      ],
      ['arm64-v8a']
    );

    expect(selected).toEqual({
      apkName: 'ZeroTally-v2.31.0-android.apk',
      apkUrl:
        'https://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk',
      apkSizeBytes: 67190334,
      sha256: hex,
      sha256AssetUrl:
        'https://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk.sha256',
    });

    const abiSelected = selectApkAsset(
      [
        {
          name: 'ZeroTally-v2.31.0-android.apk',
          browser_download_url: 'https://github.com/a/b/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk',
          size: 67000000,
        },
        {
          name: 'ZeroTally-v2.31.0-arm64-v8a.apk',
          browser_download_url: 'https://github.com/a/b/releases/download/v2.31.0/ZeroTally-v2.31.0-arm64-v8a.apk',
          size: 32000000,
        },
      ],
      ['arm64-v8a', 'x86_64']
    );
    expect(abiSelected?.apkName).toBe('ZeroTally-v2.31.0-arm64-v8a.apk');
  });

  it('解析 GitHub latest release 响应并剥离安装包说明尾部', () => {
    const hex = 'e20d76d94f2082ed631453933aa6fed4db0bfe99101be0eb1dcbdccafb74d1bc';
    const raw = JSON.stringify({
      tag_name: 'v2.31.0',
      name: 'ZeroTally v2.31.0',
      body: '### 新增应用内更新\n- 支持官方校验\n\n### 安装包说明\n- 架构：arm64-v8a',
      html_url: 'https://github.com/zerobiubiu/ZeroTally/releases/tag/v2.31.0',
      published_at: '2026-12-28T10:00:00Z',
      draft: false,
      prerelease: false,
      assets: [
        {
          name: 'ZeroTally-v2.31.0-android.apk',
          browser_download_url:
            'https://github.com/zerobiubiu/ZeroTally/releases/download/v2.31.0/ZeroTally-v2.31.0-android.apk',
          size: 67190334,
          digest: `sha256:${hex}`,
        },
      ],
    });

    const parsed = parseLatestReleaseResponse(raw, '2.30.0', ['arm64-v8a']);
    expect(parsed.kind).toBe('update_available');
    if (parsed.kind === 'update_available') {
      expect(parsed.release.version).toBe('2.31.0');
      expect(parsed.release.notes).toBe('### 新增应用内更新\n- 支持官方校验');
      expect(parsed.release.sha256).toBe(hex);
    }

    const prerelease = parseLatestReleaseResponse(
      JSON.stringify({ tag_name: 'v2.32.0-beta.1', prerelease: true }),
      '2.30.0'
    );
    expect(prerelease.kind).toBe('up_to_date');
    expect(sanitizeReleaseNotesPreview('')).toBe('暂无更新说明。');
  });

  it('校验自动检查冷却与版本忽略判定', () => {
    const now = 10_000_000;
    expect(
      shouldAutoCheckForUpdates({ autoCheckOnLaunch: false, ignoredVersion: null, lastCheckedAtMs: null }, now)
    ).toBe(false);
    expect(
      shouldAutoCheckForUpdates({ autoCheckOnLaunch: true, ignoredVersion: null, lastCheckedAtMs: null }, now)
    ).toBe(true);
    expect(
      shouldAutoCheckForUpdates(
        { autoCheckOnLaunch: true, ignoredVersion: null, lastCheckedAtMs: now - AUTO_CHECK_INTERVAL_MS + 1 },
        now
      )
    ).toBe(false);
    expect(
      shouldAutoCheckForUpdates(
        { autoCheckOnLaunch: true, ignoredVersion: null, lastCheckedAtMs: now - AUTO_CHECK_INTERVAL_MS },
        now
      )
    ).toBe(true);
    expect(
      isVersionIgnored({ autoCheckOnLaunch: true, ignoredVersion: 'v2.31.0', lastCheckedAtMs: null }, '2.31.0')
    ).toBe(true);
    expect(formatBytes(67190334)).toBe('64.1 MB');
  });
});
