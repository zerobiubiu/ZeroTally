import type { PinAttemptState, PrivacySecurityConfig, RelockTimeoutSeconds } from './types';

export const PRIVACY_SECURITY_SETTING_KEY = 'privacy_security_config_v1';

/** 当前推荐的 PIN PBKDF2-HMAC-SHA256 迭代次数（兼顾离线抗破解强度与移动端解锁响应） */
export const PIN_PBKDF2_ITERATIONS_V2 = 30_000;

const VALID_RELOCK_TIMEOUTS: readonly RelockTimeoutSeconds[] = [0, 30, 60, 300];

export const DEFAULT_PRIVACY_SECURITY_CONFIG: PrivacySecurityConfig = {
  appLockEnabled: false,
  biometricEnabled: false,
  relockTimeoutSeconds: 30,
  preventScreenCapture: false,
  hideAmountsByDefault: false,
  showAmountPrivacyToggle: false,
  hasPin: false,
};

export const DEFAULT_PIN_ATTEMPT_STATE: PinAttemptState = {
  failedCount: 0,
  lockedUntilMs: null,
};

/** 校验自定义应用锁数字密码格式（仅允许 4~6 位纯数字） */
export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

/** 常量时间字符串比对，降低 PIN 哈希校验侧信道风险 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** 安全反序列化持久化在 app_settings 中的隐私配置 */
export function parsePrivacySecurityConfig(raw: string | null): PrivacySecurityConfig {
  if (!raw) {
    return { ...DEFAULT_PRIVACY_SECURITY_CONFIG };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const rawTimeout = parsed.relockTimeoutSeconds;
    const relockTimeoutSeconds: RelockTimeoutSeconds = VALID_RELOCK_TIMEOUTS.includes(
      rawTimeout as RelockTimeoutSeconds
    )
      ? (rawTimeout as RelockTimeoutSeconds)
      : DEFAULT_PRIVACY_SECURITY_CONFIG.relockTimeoutSeconds;

    return {
      appLockEnabled: Boolean(parsed.appLockEnabled),
      biometricEnabled: Boolean(parsed.biometricEnabled),
      relockTimeoutSeconds,
      preventScreenCapture: Boolean(parsed.preventScreenCapture),
      hideAmountsByDefault: Boolean(parsed.hideAmountsByDefault),
      showAmountPrivacyToggle: Boolean(parsed.showAmountPrivacyToggle),
      hasPin: Boolean(parsed.hasPin),
    };
  } catch {
    return { ...DEFAULT_PRIVACY_SECURITY_CONFIG };
  }
}

/**
 * 判定从后台切回前台时是否需要重新锁定：
 * - 未开启应用锁或缺少后台时间戳时不锁；
 * - timeout = 0 时只要离开前台即重新上锁；
 * - 否则后台停留 >= timeout * 1000ms 时重新上锁。
 */
export function shouldRelockAfterBackground(params: {
  appLockEnabled: boolean;
  backgroundedAtMs: number | null;
  resumedAtMs: number;
  relockTimeoutSeconds: RelockTimeoutSeconds;
}): boolean {
  if (!params.appLockEnabled || params.backgroundedAtMs === null) {
    return false;
  }
  if (params.relockTimeoutSeconds === 0) {
    return true;
  }
  const elapsedMs = Math.max(0, params.resumedAtMs - params.backgroundedAtMs);
  return elapsedMs >= params.relockTimeoutSeconds * 1000;
}

export interface ParsedPinStoragePayload {
  version: 'v1' | 'v2';
  iterations: number;
  saltHex: string;
  hashHex: string;
}

/**
 * 构造 SecureStore 中存储的加盐 PIN 哈希载荷：
 * - 默认写入 v2（PBKDF2-HMAC-SHA256）：`v2:<iterations>:<saltHex>:<hashHex>`；
 * - 兼容显式构造 v1：`v1:<saltHex>:<hashHex>`。
 */
export function formatPinStoragePayload(
  saltHex: string,
  hashHex: string,
  options?: { version?: 'v1' | 'v2'; iterations?: number }
): string {
  const version = options?.version ?? 'v2';
  if (version === 'v1') {
    return `v1:${saltHex}:${hashHex}`;
  }
  const iterations = Math.max(1000, Math.floor(options?.iterations ?? PIN_PBKDF2_ITERATIONS_V2));
  return `v2:${iterations}:${saltHex}:${hashHex}`;
}

export function parsePinStoragePayload(raw: string | null): ParsedPinStoragePayload | null {
  if (!raw) {
    return null;
  }
  const parts = raw.split(':');
  if (parts.length === 3 && parts[0] === 'v1' && parts[1] && parts[2]) {
    return { version: 'v1', iterations: 128, saltHex: parts[1], hashHex: parts[2] };
  }
  if (parts.length === 4 && parts[0] === 'v2' && parts[1] && parts[2] && parts[3]) {
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 1000) {
      return null;
    }
    return { version: 'v2', iterations, saltHex: parts[2], hashHex: parts[3] };
  }
  return null;
}

/** 按连续失败次数计算防暴力破解冷却时长（毫秒）：5 次 30 秒，8 次 2 分钟，10 次及以上 5 分钟 */
export function computePinLockoutDurationMs(failedCount: number): number {
  if (failedCount >= 10) {
    return 5 * 60 * 1000;
  }
  if (failedCount >= 8) {
    return 2 * 60 * 1000;
  }
  if (failedCount >= 5) {
    return 30 * 1000;
  }
  return 0;
}

export function parsePinAttemptState(raw: string | null): PinAttemptState {
  if (!raw) {
    return { ...DEFAULT_PIN_ATTEMPT_STATE };
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const failedCount =
      typeof parsed.failedCount === 'number' && Number.isFinite(parsed.failedCount) && parsed.failedCount >= 0
        ? Math.floor(parsed.failedCount)
        : 0;
    const lockedUntilMs =
      typeof parsed.lockedUntilMs === 'number' && Number.isFinite(parsed.lockedUntilMs)
        ? Math.floor(parsed.lockedUntilMs)
        : null;
    return { failedCount, lockedUntilMs };
  } catch {
    return { ...DEFAULT_PIN_ATTEMPT_STATE };
  }
}

export function getPinLockoutRemainingSeconds(state: PinAttemptState, nowMs: number): number {
  if (state.lockedUntilMs === null || state.lockedUntilMs <= nowMs) {
    return 0;
  }
  return Math.ceil((state.lockedUntilMs - nowMs) / 1000);
}

export function recordFailedPinAttempt(state: PinAttemptState, nowMs: number): PinAttemptState {
  const failedCount = state.failedCount + 1;
  const durationMs = computePinLockoutDurationMs(failedCount);
  return {
    failedCount,
    lockedUntilMs: durationMs > 0 ? nowMs + durationMs : null,
  };
}

/** 隐私遮蔽格式化金额文本 */
export function maskSensitiveAmount(formatted: string, hidden: boolean): string {
  return hidden ? '****' : formatted;
}
