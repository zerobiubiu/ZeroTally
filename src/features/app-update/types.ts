/**
 * ZeroTally Android 应用内升级模块类型定义。
 */

export interface AppUpdateSettings {
  /** 启动时是否自动静默检查官方 GitHub Release（默认关闭，仅提醒不自动下载） */
  autoCheckOnLaunch: boolean;
  /** 用户主动忽略的版本号（不含前导 v） */
  ignoredVersion: string | null;
  /** 最近一次自动检查的时间戳（毫秒） */
  lastCheckedAtMs: number | null;
}

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
  supportedAbis: string[];
  signingCertSha256s: string[];
}

export interface AppUpdateReleaseInfo {
  /** 标准化版本号（如 "2.31.0"，不含前导 v） */
  version: string;
  /** GitHub Release Tag（如 "v2.31.0"） */
  tagName: string;
  /** 标题 */
  name: string;
  /** 发布时间（ISO 8601） */
  publishedAt: string;
  /** 更新日志（Markdown 原文截断摘要） */
  notes: string;
  /** 官方 Release 页面链接（强制 https://） */
  htmlUrl: string;
  /** 选中的 APK 资产名称 */
  apkName: string;
  /** 选中的 APK 下载链接（强制 https://） */
  apkUrl: string;
  /** 安装包字节数 */
  apkSizeBytes: number;
  /** Release API 内嵌 digest 提取的 SHA-256（小写 64 位十六进制；缺失时可回退拉取 .sha256） */
  sha256: string | null;
  /** 同 release 附带的 .sha256 校验文件链接（强制 https://） */
  sha256AssetUrl: string | null;
}

export type AppUpdateCheckResult =
  | { status: 'unsupported'; message: string }
  | { status: 'up_to_date'; currentVersion: string; latestVersion: string }
  | { status: 'update_available'; currentVersion: string; release: AppUpdateReleaseInfo }
  | { status: 'error'; message: string };

export interface AppUpdateDownloadProgress {
  phase: 'downloading' | 'verifying';
  receivedBytes: number;
  totalBytes: number;
}

export interface VerifiedApkResult {
  filePath: string;
  sha256: string;
  sizeBytes: number;
  packageName: string;
  versionName: string;
  versionCode: number;
}

export type InstallStatusEvent =
  | { status: 'pending_user_action'; message: string; detail?: string }
  | { status: 'success'; message: string; detail?: string }
  | { status: 'failed'; message: string; detail?: string };

export interface PostUpgradeSummary {
  previousVersionName: string;
  currentVersionName: string;
  releaseNotes: string;
  installedAtMs: number;
  inAppInitiated: boolean;
}
