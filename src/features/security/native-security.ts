import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import * as SecureStore from 'expo-secure-store';
import { pbkdf2Sha256Hex } from './pbkdf2';
import {
  constantTimeEqual,
  DEFAULT_PIN_ATTEMPT_STATE,
  formatPinStoragePayload,
  getPinLockoutRemainingSeconds,
  isValidPinFormat,
  parsePinAttemptState,
  parsePinStoragePayload,
  PIN_PBKDF2_ITERATIONS_V2,
  recordFailedPinAttempt,
} from './rules';
import type { BiometricCapability, PinAttemptState, PinVerifyResult } from './types';

const PIN_STORE_KEY = 'zerotally_app_lock_pin_v1';
const PIN_ATTEMPT_STORE_KEY = 'zerotally_app_lock_attempts_v1';
const LEGACY_PIN_HASH_ITERATIONS_V1 = 128;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function deriveLegacyV1PinHash(pin: string, saltHex: string): Promise<string> {
  let acc = `${saltHex}:${pin}:zerotally_pin_v1`;
  for (let i = 0; i < LEGACY_PIN_HASH_ITERATIONS_V1; i += 1) {
    acc = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${saltHex}:${acc}`);
  }
  return acc;
}

function deriveV2PinHash(pin: string, saltHex: string, iterations: number): string {
  return pbkdf2Sha256Hex(pin, `${saltHex}:zerotally_pin_v2`, iterations);
}

/** 读取持久化的 PIN 失败次数与冷却状态（存 SecureStore 防杀进程绕过） */
export async function readPinAttemptState(): Promise<PinAttemptState> {
  try {
    const raw = await SecureStore.getItemAsync(PIN_ATTEMPT_STORE_KEY);
    return parsePinAttemptState(raw);
  } catch {
    return { ...DEFAULT_PIN_ATTEMPT_STATE };
  }
}

async function writePinAttemptState(state: PinAttemptState): Promise<void> {
  try {
    if (state.failedCount === 0 && state.lockedUntilMs === null) {
      await SecureStore.deleteItemAsync(PIN_ATTEMPT_STORE_KEY);
    } else {
      await SecureStore.setItemAsync(PIN_ATTEMPT_STORE_KEY, JSON.stringify(state));
    }
  } catch {
    // 忽略存储受限环境错误
  }
}

export async function resetPinAttemptState(): Promise<void> {
  await writePinAttemptState(DEFAULT_PIN_ATTEMPT_STATE);
}

/** 探测设备生物识别硬件与录入状态 */
export async function detectBiometricCapability(): Promise<BiometricCapability> {
  try {
    const [hasHardware, isEnrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);

    let label = '生物识别';
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      label = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)
        ? '指纹 / 面容识别'
        : '面容识别';
    } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      label = '指纹识别';
    } else if (types.includes(LocalAuthentication.AuthenticationType.IRIS)) {
      label = '虹膜识别';
    }

    return { hasHardware, isEnrolled, label };
  } catch {
    return { hasHardware: false, isEnrolled: false, label: '生物识别' };
  }
}

/** 调用系统生物识别验证器解锁；未设置独立 PIN 时允许回退系统锁屏密码防锁死 */
export async function authenticateWithBiometrics(options: {
  promptMessage: string;
  allowDeviceFallback: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: options.promptMessage,
      cancelLabel: '取消',
      fallbackLabel: options.allowDeviceFallback ? '使用设备密码' : '使用应用密码',
      disableDeviceFallback: !options.allowDeviceFallback,
    });
    if (result.success) {
      return { success: true };
    }
    return {
      success: false,
      error: result.error === 'user_cancel' ? undefined : '验证未通过，请重试',
    };
  } catch {
    return { success: false, error: '无法调起系统验证器，请稍后重试' };
  }
}

/** 将 PBKDF2-HMAC-SHA256 加盐拉伸后的 PIN 哈希写入系统硬件安全存储（绝不落盘 SQLite） */
export async function saveStoredPin(pin: string): Promise<void> {
  if (!isValidPinFormat(pin)) {
    throw new Error('密码须为 4~6 位数字');
  }
  const saltBytes = await Crypto.getRandomBytesAsync(16);
  const saltHex = bytesToHex(saltBytes);
  const hashHex = deriveV2PinHash(pin, saltHex, PIN_PBKDF2_ITERATIONS_V2);
  await SecureStore.setItemAsync(
    PIN_STORE_KEY,
    formatPinStoragePayload(saltHex, hashHex, {
      version: 'v2',
      iterations: PIN_PBKDF2_ITERATIONS_V2,
    })
  );
  await resetPinAttemptState();
}

/**
 * 校验应用密码（带持久化防暴力破解退避，且验证旧 v1 成功后自动透明升级至 v2 PBKDF2）。
 */
export async function verifyStoredPinWithThrottle(pin: string): Promise<PinVerifyResult> {
  const nowMs = Date.now();
  const attemptState = await readPinAttemptState();
  const remainingSeconds = getPinLockoutRemainingSeconds(attemptState, nowMs);
  if (remainingSeconds > 0) {
    return {
      ok: false,
      failedCount: attemptState.failedCount,
      lockedUntilMs: attemptState.lockedUntilMs,
      remainingSeconds,
      message: `尝试次数过多，请 ${remainingSeconds} 秒后重试`,
    };
  }

  if (!isValidPinFormat(pin)) {
    return { ok: false, message: '请输入 4~6 位数字密码' };
  }

  const raw = await SecureStore.getItemAsync(PIN_STORE_KEY);
  const parsed = parsePinStoragePayload(raw);
  if (!parsed) {
    return { ok: false, message: '未找到有效的本地应用密码' };
  }

  const candidate =
    parsed.version === 'v2'
      ? deriveV2PinHash(pin, parsed.saltHex, parsed.iterations)
      : await deriveLegacyV1PinHash(pin, parsed.saltHex);

  if (constantTimeEqual(candidate, parsed.hashHex)) {
    await resetPinAttemptState();
    // 旧版 128 轮 SHA-256 哈希在验证成功后自动升级为高强度 PBKDF2 v2
    if (parsed.version === 'v1') {
      try {
        await saveStoredPin(pin);
      } catch {
        // 升级失败不阻塞本次解锁
      }
    }
    return { ok: true, failedCount: 0, lockedUntilMs: null, remainingSeconds: 0 };
  }

  const nextState = recordFailedPinAttempt(attemptState, nowMs);
  await writePinAttemptState(nextState);
  const nextRemaining = getPinLockoutRemainingSeconds(nextState, nowMs);
  return {
    ok: false,
    failedCount: nextState.failedCount,
    lockedUntilMs: nextState.lockedUntilMs,
    remainingSeconds: nextRemaining,
    message:
      nextRemaining > 0
        ? `密码连续输错 ${nextState.failedCount} 次，请 ${nextRemaining} 秒后重试`
        : '密码不正确，请重新输入',
  };
}

export async function verifyStoredPin(pin: string): Promise<boolean> {
  const res = await verifyStoredPinWithThrottle(pin);
  return res.ok;
}

export async function hasStoredPin(): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(PIN_STORE_KEY);
    return parsePinStoragePayload(raw) !== null;
  } catch {
    return false;
  }
}

export async function clearStoredPin(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(PIN_STORE_KEY);
  } catch {
    // 忽略不存在时的删除错误
  }
  await resetPinAttemptState();
}

/** 同步开启或关闭系统级防截屏与多任务快照保护（Android FLAG_SECURE） */
export async function applyScreenCaptureProtection(prevent: boolean): Promise<void> {
  try {
    if (prevent) {
      await ScreenCapture.preventScreenCaptureAsync('zerotally_privacy');
    } else {
      await ScreenCapture.allowScreenCaptureAsync('zerotally_privacy');
    }
  } catch {
    // 非原生或平台受限环境静默降级
  }
}
