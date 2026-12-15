import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useDatabaseContext } from '../../db/database-context';
import { logInfo, logWarn, traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import { getAppSetting, setAppSetting } from '../settings/repository';
import {
  applyScreenCaptureProtection,
  authenticateWithBiometrics,
  clearStoredPin,
  detectBiometricCapability,
  hasStoredPin,
  readPinAttemptState,
  resetPinAttemptState,
  saveStoredPin,
  verifyStoredPinWithThrottle,
} from './native-security';
import {
  DEFAULT_PRIVACY_SECURITY_CONFIG,
  parsePrivacySecurityConfig,
  PRIVACY_SECURITY_SETTING_KEY,
  shouldRelockAfterBackground,
} from './rules';
import type { BiometricCapability, PinVerifyResult, PrivacySecurityConfig } from './types';

interface SecurityContextValue {
  config: PrivacySecurityConfig;
  ready: boolean;
  biometric: BiometricCapability;
  isLocked: boolean;
  isBackgroundShieldVisible: boolean;
  amountsHidden: boolean;
  pinLockedUntilMs: number | null;
  toggleAmountsHidden: () => void;
  updateConfig: (patch: Partial<PrivacySecurityConfig>) => Promise<void>;
  unlockWithBiometric: () => Promise<{ success: boolean; error?: string }>;
  unlockWithPin: (pin: string) => Promise<PinVerifyResult>;
  verifyIdentityWithBiometric: (promptMessage?: string) => Promise<{ success: boolean; error?: string }>;
  verifyIdentityWithPin: (pin: string) => Promise<PinVerifyResult>;
  configurePin: (pin: string, options?: { enableAppLock?: boolean }) => Promise<void>;
  removePin: () => Promise<void>;
  lockNow: () => void;
}

const SecurityContext = createContext<SecurityContextValue | null>(null);

function isBiometricUsable(bio: BiometricCapability): boolean {
  return bio.hasHardware && bio.isEnrolled;
}

export function SecurityProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { db, isReady, revision, notifyChange } = useDatabaseContext();
  const [config, setConfig] = useState<PrivacySecurityConfig>(DEFAULT_PRIVACY_SECURITY_CONFIG);
  const [ready, setReady] = useState(false);
  const [biometric, setBiometric] = useState<BiometricCapability>({
    hasHardware: false,
    isEnrolled: false,
    label: '生物识别',
  });
  const [isLocked, setIsLocked] = useState(false);
  const [isBackgroundShieldVisible, setIsBackgroundShieldVisible] = useState(false);
  const [amountsHidden, setAmountsHidden] = useState(false);
  const [pinLockedUntilMs, setPinLockedUntilMs] = useState<number | null>(null);

  const configRef = useRef(config);
  const backgroundedAtRef = useRef<number | null>(null);
  const authenticatingRef = useRef(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  // 首次启动时加载隐私安全配置、核验 SecureStore PIN 状态与设备生物识别能力
  useEffect(() => {
    if (!isReady || !db || initializedRef.current) {
      return;
    }
    initializedRef.current = true;

    let active = true;
    void (async () => {
      const [rawConfig, pinExists, bio, attemptState] = await Promise.all([
        getAppSetting(db, PRIVACY_SECURITY_SETTING_KEY),
        hasStoredPin(),
        detectBiometricCapability(),
        readPinAttemptState(),
      ]);
      if (!active) {
        return;
      }
      const parsed = parsePrivacySecurityConfig(rawConfig);
      const bioUsable = isBiometricUsable(bio);
      const effective: PrivacySecurityConfig = {
        ...parsed,
        hasPin: pinExists,
        // 若既无 PIN 又无已录入的生物识别可用，安全降级关闭启动锁避免锁死
        appLockEnabled: parsed.appLockEnabled && (pinExists || (parsed.biometricEnabled && bioUsable)),
      };
      setBiometric(bio);
      setConfig(effective);
      configRef.current = effective;
      setAmountsHidden(effective.hideAmountsByDefault);
      setIsLocked(effective.appLockEnabled);
      setPinLockedUntilMs(
        attemptState.lockedUntilMs && attemptState.lockedUntilMs > Date.now()
          ? attemptState.lockedUntilMs
          : null
      );
      await applyScreenCaptureProtection(effective.preventScreenCapture);
      if (active) {
        setReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, isReady]);

  // 随本地配置变动同步（隐私锁已移出全量备份覆写白名单，仅反映本机真实变更）
  useEffect(() => {
    if (!db || !ready || revision === 0) {
      return;
    }
    let active = true;
    void (async () => {
      const [rawConfig, pinExists] = await Promise.all([
        getAppSetting(db, PRIVACY_SECURITY_SETTING_KEY),
        hasStoredPin(),
      ]);
      const parsed = parsePrivacySecurityConfig(rawConfig);
      const bioUsable = isBiometricUsable(biometric);
      const next: PrivacySecurityConfig = {
        ...parsed,
        hasPin: pinExists,
        appLockEnabled:
          parsed.appLockEnabled && (pinExists || (parsed.biometricEnabled && bioUsable)),
      };
      if (!active || JSON.stringify(next) === JSON.stringify(configRef.current)) {
        return;
      }
      const prevConfig = configRef.current;
      setConfig(next);
      configRef.current = next;
      if (next.hideAmountsByDefault !== prevConfig.hideAmountsByDefault) {
        setAmountsHidden(next.hideAmountsByDefault);
      }
      if (!next.appLockEnabled) {
        setIsLocked(false);
      }
      await applyScreenCaptureProtection(next.preventScreenCapture);
    })();
    return () => {
      active = false;
    };
  }, [db, ready, revision, biometric]);

  // 监听前后台切换：维护隐私遮罩与按超时策略自动重新锁定
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const current = configRef.current;
      if (nextState === 'background' || nextState === 'inactive') {
        if (current.preventScreenCapture) {
          setIsBackgroundShieldVisible(true);
        }
        // 系统生物识别弹窗拉起时会短暂触发 inactive，不计入后台超时
        if (nextState === 'background' && !authenticatingRef.current) {
          backgroundedAtRef.current = Date.now();
        }
      } else if (nextState === 'active') {
        setIsBackgroundShieldVisible(false);
        if (!authenticatingRef.current && backgroundedAtRef.current !== null) {
          const shouldLock = shouldRelockAfterBackground({
            appLockEnabled: current.appLockEnabled,
            backgroundedAtMs: backgroundedAtRef.current,
            resumedAtMs: Date.now(),
            relockTimeoutSeconds: current.relockTimeoutSeconds,
          });
          backgroundedAtRef.current = null;
          if (shouldLock) {
            logInfo('security', 'app_relocked', '后台超时自动锁定', {
              relockTimeoutSeconds: current.relockTimeoutSeconds,
            });
            setIsLocked(true);
          }
        }
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  const persistConfig = useCallback(
    async (next: PrivacySecurityConfig, options?: { mergeInto?: TraceStep }) => {
      setConfig(next);
      configRef.current = next;
      if (db) {
        await setAppSetting(db, PRIVACY_SECURITY_SETTING_KEY, JSON.stringify(next), undefined, {
          module: 'security',
          event: 'privacy_security_config_updated',
          mergeInto: options?.mergeInto,
        });
        notifyChange({ skipAutoBackup: true });
      }
      await applyScreenCaptureProtection(next.preventScreenCapture);
    },
    [db, notifyChange]
  );

  const updateConfig = useCallback(
    async (patch: Partial<PrivacySecurityConfig>) => {
      const next: PrivacySecurityConfig = { ...configRef.current, ...patch };
      await persistConfig(next);
      if (patch.hideAmountsByDefault !== undefined) {
        setAmountsHidden(patch.hideAmountsByDefault);
      }
      if (patch.appLockEnabled === false) {
        setIsLocked(false);
      }
    },
    [persistConfig]
  );

  const verifyIdentityWithBiometric = useCallback(async (promptMessage?: string) => {
    if (authenticatingRef.current) {
      return { success: false };
    }
    authenticatingRef.current = true;
    try {
      return await authenticateWithBiometrics({
        promptMessage: promptMessage ?? '验证身份以继续操作',
        allowDeviceFallback: !configRef.current.hasPin,
      });
    } finally {
      authenticatingRef.current = false;
    }
  }, []);

  const unlockWithBiometric = useCallback(async () => {
    const result = await verifyIdentityWithBiometric('验证身份以解锁 ZeroTally');
    if (result.success) {
      logInfo('security', 'unlocked', '生物识别解锁成功', { method: 'biometric' });
      backgroundedAtRef.current = null;
      await resetPinAttemptState();
      setPinLockedUntilMs(null);
      setIsLocked(false);
    } else {
      logWarn('security', 'unlock_failed', '生物识别解锁未通过', {
        method: 'biometric',
        reason: result.error ?? '用户取消',
      });
    }
    return result;
  }, [verifyIdentityWithBiometric]);

  const verifyIdentityWithPin = useCallback(async (pin: string): Promise<PinVerifyResult> => {
    const result = await verifyStoredPinWithThrottle(pin);
    setPinLockedUntilMs(
      result.lockedUntilMs && result.lockedUntilMs > Date.now() ? result.lockedUntilMs : null
    );
    return result;
  }, []);

  const unlockWithPin = useCallback(
    async (pin: string): Promise<PinVerifyResult> => {
      const result = await verifyIdentityWithPin(pin);
      if (result.ok) {
        logInfo('security', 'unlocked', '应用密码解锁成功', { method: 'app_password' });
        backgroundedAtRef.current = null;
        setIsLocked(false);
      } else {
        logWarn('security', 'unlock_failed', '应用密码解锁未通过', {
          method: 'app_password',
          failedCount: result.failedCount ?? 0,
          remainingSeconds: result.remainingSeconds ?? 0,
        });
      }
      return result;
    },
    [verifyIdentityWithPin]
  );

  const configurePin = useCallback(
    async (pin: string, options?: { enableAppLock?: boolean }) => {
      const before = configRef.current;
      const next: PrivacySecurityConfig = {
        ...before,
        hasPin: true,
        ...(options?.enableAppLock ? { appLockEnabled: true } : {}),
      };
      await traceWriteOperation({
        module: 'security',
        event: 'app_password_set',
        message: '设置应用密码',
        context: () => ({
          before: { hasPin: before.hasPin, appLockEnabled: before.appLockEnabled },
          after: { hasPin: next.hasPin, appLockEnabled: next.appLockEnabled },
        }),
        run: async (step) => {
          await saveStoredPin(pin);
          setPinLockedUntilMs(null);
          step('保存应用密码哈希到硬件加密存储');
          await persistConfig(next, { mergeInto: step });
        },
      });
    },
    [persistConfig]
  );

  const removePin = useCallback(async () => {
    const before = configRef.current;
    const stillCanUnlock = before.biometricEnabled && isBiometricUsable(biometric);
    const next: PrivacySecurityConfig = {
      ...before,
      hasPin: false,
      appLockEnabled: stillCanUnlock ? before.appLockEnabled : false,
    };
    await traceWriteOperation({
      module: 'security',
      event: 'app_password_removed',
      message: '移除应用密码',
      level: 'warn',
      context: () => ({
        before: { hasPin: before.hasPin, appLockEnabled: before.appLockEnabled },
        after: { hasPin: next.hasPin, appLockEnabled: next.appLockEnabled },
      }),
      run: async (step) => {
        await clearStoredPin();
        setPinLockedUntilMs(null);
        step('清除硬件加密存储中的应用密码');
        await persistConfig(next, { mergeInto: step });
      },
    });
    if (!next.appLockEnabled) {
      setIsLocked(false);
    }
  }, [biometric, persistConfig]);

  const toggleAmountsHidden = useCallback(() => {
    setAmountsHidden((prev) => !prev);
  }, []);

  const lockNow = useCallback(() => {
    if (configRef.current.appLockEnabled) {
      setIsLocked(true);
    }
  }, []);

  const value = useMemo<SecurityContextValue>(
    () => ({
      config,
      ready,
      biometric,
      isLocked,
      isBackgroundShieldVisible,
      amountsHidden,
      pinLockedUntilMs,
      toggleAmountsHidden,
      updateConfig,
      unlockWithBiometric,
      unlockWithPin,
      verifyIdentityWithBiometric,
      verifyIdentityWithPin,
      configurePin,
      removePin,
      lockNow,
    }),
    [
      config,
      ready,
      biometric,
      isLocked,
      isBackgroundShieldVisible,
      amountsHidden,
      pinLockedUntilMs,
      toggleAmountsHidden,
      updateConfig,
      unlockWithBiometric,
      unlockWithPin,
      verifyIdentityWithBiometric,
      verifyIdentityWithPin,
      configurePin,
      removePin,
      lockNow,
    ]
  );

  return <SecurityContext.Provider value={value}>{children}</SecurityContext.Provider>;
}

export function useSecurity(): SecurityContextValue {
  const ctx = useContext(SecurityContext);
  if (!ctx) {
    throw new Error('useSecurity 必须在 SecurityProvider 内调用');
  }
  return ctx;
}
