import { describe, expect, it } from 'vitest';
import { pbkdf2Sha256Hex } from './pbkdf2';
import {
  computePinLockoutDurationMs,
  constantTimeEqual,
  DEFAULT_PIN_ATTEMPT_STATE,
  DEFAULT_PRIVACY_SECURITY_CONFIG,
  formatPinStoragePayload,
  getPinLockoutRemainingSeconds,
  isValidPinFormat,
  maskSensitiveAmount,
  parsePinAttemptState,
  parsePinStoragePayload,
  parsePrivacySecurityConfig,
  PIN_PBKDF2_ITERATIONS_V2,
  recordFailedPinAttempt,
  shouldRelockAfterBackground,
} from './rules';

describe('security 隐私与安全中心纯规则', () => {
  it('默认全部关闭不打扰用户，坏 JSON 安全回退默认值', () => {
    expect(DEFAULT_PRIVACY_SECURITY_CONFIG.appLockEnabled).toBe(false);
    expect(DEFAULT_PRIVACY_SECURITY_CONFIG.biometricEnabled).toBe(false);
    expect(DEFAULT_PRIVACY_SECURITY_CONFIG.preventScreenCapture).toBe(false);
    expect(parsePrivacySecurityConfig(null)).toEqual(DEFAULT_PRIVACY_SECURITY_CONFIG);
    expect(parsePrivacySecurityConfig('{broken')).toEqual(DEFAULT_PRIVACY_SECURITY_CONFIG);

    const parsed = parsePrivacySecurityConfig(
      JSON.stringify({
        appLockEnabled: true,
        biometricEnabled: true,
        relockTimeoutSeconds: 60,
        preventScreenCapture: true,
        hideAmountsByDefault: true,
        showAmountPrivacyToggle: true,
        hasPin: true,
      })
    );
    expect(parsed).toEqual({
      appLockEnabled: true,
      biometricEnabled: true,
      relockTimeoutSeconds: 60,
      preventScreenCapture: true,
      hideAmountsByDefault: true,
      showAmountPrivacyToggle: true,
      hasPin: true,
    });
  });

  it('校验 4~6 位数字 PIN、常量时间比对与 v1/v2 加盐载荷解析', () => {
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('123456')).toBe(true);
    expect(isValidPinFormat('123')).toBe(false);
    expect(isValidPinFormat('1234567')).toBe(false);
    expect(isValidPinFormat('12ab')).toBe(false);

    expect(constantTimeEqual('abcdef', 'abcdef')).toBe(true);
    expect(constantTimeEqual('abcdef', 'abcdeg')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);

    const payloadV2 = formatPinStoragePayload('aabbcc', '112233');
    expect(parsePinStoragePayload(payloadV2)).toEqual({
      version: 'v2',
      iterations: PIN_PBKDF2_ITERATIONS_V2,
      saltHex: 'aabbcc',
      hashHex: '112233',
    });

    const payloadV1 = formatPinStoragePayload('aabbcc', '112233', { version: 'v1' });
    expect(parsePinStoragePayload(payloadV1)).toEqual({
      version: 'v1',
      iterations: 128,
      saltHex: 'aabbcc',
      hashHex: '112233',
    });
    expect(parsePinStoragePayload('v2:10:aabbcc:112233')).toBeNull();
    expect(parsePinStoragePayload('invalid')).toBeNull();
  });

  it('PBKDF2-HMAC-SHA256 满足标准测试向量', () => {
    // RFC 6070 / PBKDF2-HMAC-SHA256 标准向量: password="password", salt="salt", c=1, dkLen=32
    expect(pbkdf2Sha256Hex('password', 'salt', 1)).toBe(
      '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b'
    );
    // c=2
    expect(pbkdf2Sha256Hex('password', 'salt', 2)).toBe(
      'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43'
    );
  });

  it('防暴力破解阶梯冷却规则与持久化状态解析准确', () => {
    expect(computePinLockoutDurationMs(4)).toBe(0);
    expect(computePinLockoutDurationMs(5)).toBe(30_000);
    expect(computePinLockoutDurationMs(8)).toBe(120_000);
    expect(computePinLockoutDurationMs(10)).toBe(300_000);

    let state = DEFAULT_PIN_ATTEMPT_STATE;
    const baseMs = 1_000_000;
    for (let i = 0; i < 4; i += 1) {
      state = recordFailedPinAttempt(state, baseMs);
      expect(getPinLockoutRemainingSeconds(state, baseMs)).toBe(0);
    }
    state = recordFailedPinAttempt(state, baseMs);
    expect(state.failedCount).toBe(5);
    expect(getPinLockoutRemainingSeconds(state, baseMs)).toBe(30);
    expect(getPinLockoutRemainingSeconds(state, baseMs + 29_500)).toBe(1);
    expect(getPinLockoutRemainingSeconds(state, baseMs + 30_000)).toBe(0);

    expect(parsePinAttemptState(JSON.stringify(state))).toEqual(state);
    expect(parsePinAttemptState('{bad')).toEqual(DEFAULT_PIN_ATTEMPT_STATE);
  });

  it('按后台停留时长与锁定超时精确判定重新上锁', () => {
    expect(
      shouldRelockAfterBackground({
        appLockEnabled: false,
        backgroundedAtMs: 1000,
        resumedAtMs: 100_000,
        relockTimeoutSeconds: 0,
      })
    ).toBe(false);

    expect(
      shouldRelockAfterBackground({
        appLockEnabled: true,
        backgroundedAtMs: 1000,
        resumedAtMs: 1200,
        relockTimeoutSeconds: 0,
      })
    ).toBe(true);

    expect(
      shouldRelockAfterBackground({
        appLockEnabled: true,
        backgroundedAtMs: 10_000,
        resumedAtMs: 39_999,
        relockTimeoutSeconds: 30,
      })
    ).toBe(false);

    expect(
      shouldRelockAfterBackground({
        appLockEnabled: true,
        backgroundedAtMs: 10_000,
        resumedAtMs: 40_000,
        relockTimeoutSeconds: 30,
      })
    ).toBe(true);

    expect(maskSensitiveAmount('¥1,234.56', true)).toBe('****');
    expect(maskSensitiveAmount('¥1,234.56', false)).toBe('¥1,234.56');
  });
});
