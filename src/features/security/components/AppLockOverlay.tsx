/**
 * 应用锁定遮罩与解锁层：
 * - 通过原生顶层 <Modal> 渲染并拦截 Android 返回键，确保覆盖 transparentModal / modal / BottomSheet
 * - 支持生物识别自动拉起（需 hasHardware && isEnrolled）与 4~6 位数字密码（带防暴破冷却倒计时）
 * - 退格键永久固定在右下角不消失，4~5 位密码通过独立确认按钮提交、满 6 位自动提交
 */
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  hapticLight,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { useSecurity } from '../security-context';

const DIGITS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

export function AppLockOverlay(): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    config,
    biometric,
    isLocked,
    isBackgroundShieldVisible,
    pinLockedUntilMs,
    unlockWithBiometric,
    unlockWithPin,
  } = useSecurity();

  const [pinDraft, setPinDraft] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoPromptedRef = useRef(false);

  const canUseBiometric = config.biometricEnabled && biometric.hasHardware && biometric.isEnrolled;
  const shouldShow = isLocked || isBackgroundShieldVisible;
  const lockoutRemainingSeconds =
    pinLockedUntilMs && pinLockedUntilMs > nowMs
      ? Math.ceil((pinLockedUntilMs - nowMs) / 1000)
      : 0;
  const isPinThrottled = lockoutRemainingSeconds > 0;

  // 锁定态拦截 Android 硬件返回键，禁止穿透回退底层路由
  useEffect(() => {
    if (!shouldShow) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      sub.remove();
    };
  }, [shouldShow]);

  // 冷却倒计时逐秒刷新
  useEffect(() => {
    if (!pinLockedUntilMs || pinLockedUntilMs <= Date.now()) {
      return;
    }
    const timer = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= pinLockedUntilMs) {
        clearInterval(timer);
      }
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, [pinLockedUntilMs]);

  useEffect(() => {
    if (!isLocked) {
      autoPromptedRef.current = false;
      return;
    }
    if (canUseBiometric && !autoPromptedRef.current) {
      autoPromptedRef.current = true;
      void unlockWithBiometric().then((res) => {
        if (!res.success && res.error) {
          setErrorText(res.error);
        }
      });
    }
  }, [canUseBiometric, isLocked, unlockWithBiometric]);

  const handleBiometricPress = async () => {
    hapticLight();
    setErrorText(null);
    const res = await unlockWithBiometric();
    if (res.success) {
      hapticSuccess();
      setPinDraft('');
    } else if (res.error) {
      hapticWarning();
      setErrorText(res.error);
    }
  };

  const handleVerifyPin = async (candidate: string) => {
    if (checking || isPinThrottled || candidate.length < 4) {
      return;
    }
    setChecking(true);
    try {
      const res = await unlockWithPin(candidate);
      if (res.ok) {
        hapticSuccess();
        setPinDraft('');
        setErrorText(null);
      } else {
        hapticWarning();
        setPinDraft('');
        setNowMs(Date.now());
        setErrorText(res.message ?? '密码不正确，请重新输入');
      }
    } finally {
      setChecking(false);
    }
  };

  const handlePressDigit = (digit: string) => {
    if (checking || isPinThrottled || pinDraft.length >= 6) {
      return;
    }
    hapticSelection();
    setErrorText(null);
    const next = `${pinDraft}${digit}`;
    setPinDraft(next);
    // 满 6 位自动校验；4~5 位可点上方确认解锁按钮
    if (next.length === 6) {
      void handleVerifyPin(next);
    }
  };

  const handleBackspace = () => {
    if (checking || isPinThrottled || pinDraft.length === 0) {
      return;
    }
    hapticLight();
    setPinDraft((prev) => prev.slice(0, -1));
  };

  if (!shouldShow) {
    return null;
  }

  const statusMessage = isPinThrottled
    ? `尝试次数过多，请 ${lockoutRemainingSeconds} 秒后重试`
    : (errorText ?? (pinDraft.length >= 4 ? '可继续输入至 6 位或点下方确认解锁' : ' '));

  return (
    <Modal
      visible={shouldShow}
      transparent={false}
      statusBarTranslucent
      animationType="none"
      presentationStyle="overFullScreen"
      onRequestClose={() => {
        // 锁定态禁止系统返回关闭
      }}
    >
      {!isLocked && isBackgroundShieldVisible ? (
        <View
          style={[
            styles.overlay,
            styles.shieldCenter,
            { backgroundColor: theme.colors.surfaceGrouped },
          ]}
        >
          <View
            style={[
              styles.emblem,
              { backgroundColor: theme.colors.heroBg, borderRadius: 20 },
            ]}
          >
            <AppIcon name="shield-checkmark-outline" size={32} color={theme.colors.heroText} />
          </View>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.xl,
              fontWeight: theme.fontWeight.semibold,
              marginTop: 14,
            }}
          >
            ZeroTally
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.overlay,
            {
              backgroundColor: theme.colors.surfaceGrouped,
              paddingTop: Math.max(insets.top, 24) + 28,
              paddingBottom: Math.max(insets.bottom, 24) + 12,
            },
          ]}
        >
          <View style={styles.headerBlock}>
            <View
              style={[
                styles.emblem,
                { backgroundColor: theme.colors.heroBg, borderRadius: 20 },
              ]}
            >
              <AppIcon name="lock-closed-outline" size={28} color={theme.colors.heroText} />
            </View>
            <Text
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.xl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 14,
              }}
            >
              ZeroTally 已锁定
            </Text>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                marginTop: 6,
              }}
            >
              {config.hasPin
                ? canUseBiometric
                  ? '输入应用密码或验证生物识别解锁'
                  : '请输入应用密码解锁'
                : `请使用${biometric.label}解锁`}
            </Text>
          </View>

          {config.hasPin ? (
            <View style={styles.pinSection}>
              <View style={styles.dotsRow}>
                {Array.from({ length: 6 }, (_, idx) => {
                  const filled = idx < pinDraft.length;
                  return (
                    <View
                      key={idx}
                      style={[
                        styles.dot,
                        {
                          backgroundColor: filled
                            ? theme.colors.action
                            : theme.colors.chipInactive,
                        },
                      ]}
                    />
                  );
                })}
              </View>

              <Text
                style={{
                  color:
                    isPinThrottled || errorText ? theme.colors.expense : theme.colors.textMuted,
                  fontSize: 12,
                  minHeight: 18,
                  marginTop: 12,
                  textAlign: 'center',
                }}
              >
                {statusMessage}
              </Text>

              <View style={styles.confirmSlot}>
                {pinDraft.length >= 4 && !isPinThrottled ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="确认解锁"
                    disabled={checking}
                    onPress={() => void handleVerifyPin(pinDraft)}
                    style={({ pressed }) => [
                      styles.confirmBtn,
                      { backgroundColor: theme.colors.action, borderRadius: 12 },
                      (pressed || checking) && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="checkmark" size={18} color={theme.colors.onAction} />
                    <Text
                      style={{
                        color: theme.colors.onAction,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      确认解锁
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.keypad}>
                {DIGITS.map((row, rowIdx) => (
                  <View key={rowIdx} style={styles.keyRow}>
                    {row.map((digit) => (
                      <Pressable
                        key={digit}
                        accessibilityRole="button"
                        accessibilityLabel={digit}
                        disabled={checking || isPinThrottled}
                        onPress={() => handlePressDigit(digit)}
                        style={({ pressed }) => [
                          styles.keyBtn,
                          {
                            backgroundColor: theme.colors.surfaceRaised,
                            borderRadius: 14,
                          },
                          (checking || isPinThrottled) && { opacity: theme.opacity.disabled },
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tabular,
                            {
                              color: theme.colors.text,
                              fontSize: 22,
                              fontWeight: theme.fontWeight.semibold,
                            },
                          ]}
                        >
                          {digit}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ))}

                <View style={styles.keyRow}>
                  {canUseBiometric ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`使用${biometric.label}解锁`}
                      onPress={() => void handleBiometricPress()}
                      style={({ pressed }) => [
                        styles.keyBtn,
                        {
                          backgroundColor: theme.colors.actionSurface,
                          borderRadius: 14,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon name="finger-print-outline" size={24} color={theme.colors.action} />
                    </Pressable>
                  ) : (
                    <View style={styles.keyBtn} />
                  )}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="0"
                    disabled={checking || isPinThrottled}
                    onPress={() => handlePressDigit('0')}
                    style={({ pressed }) => [
                      styles.keyBtn,
                      { backgroundColor: theme.colors.surfaceRaised, borderRadius: 14 },
                      (checking || isPinThrottled) && { opacity: theme.opacity.disabled },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.text,
                          fontSize: 22,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      0
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="退格"
                    disabled={checking || isPinThrottled || pinDraft.length === 0}
                    onPress={handleBackspace}
                    style={({ pressed }) => [
                      styles.keyBtn,
                      { backgroundColor: theme.colors.chipInactive, borderRadius: 14 },
                      (checking || isPinThrottled || pinDraft.length === 0) && {
                        opacity: theme.opacity.disabled,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="backspace-outline" size={22} color={theme.colors.textSecondary} />
                  </Pressable>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.bioOnlySection}>
              {errorText ? (
                <Text style={{ color: theme.colors.expense, fontSize: 13, marginBottom: 16 }}>
                  {errorText}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`使用${biometric.label}解锁`}
                onPress={() => void handleBiometricPress()}
                style={({ pressed }) => [
                  styles.bioBigBtn,
                  {
                    backgroundColor: theme.colors.action,
                    borderRadius: 14,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="finger-print-outline" size={22} color={theme.colors.onAction} />
                <Text
                  style={{
                    color: theme.colors.onAction,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  使用{biometric.label}解锁
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  shieldCenter: {
    justifyContent: 'center',
  },
  headerBlock: {
    alignItems: 'center',
  },
  emblem: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinSection: {
    width: '100%',
    maxWidth: 320,
    alignItems: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 14,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 9999,
  },
  confirmSlot: {
    minHeight: 42,
    marginTop: 10,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtn: {
    height: 40,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  keypad: {
    width: '100%',
    gap: 10,
    marginTop: 12,
  },
  keyRow: {
    flexDirection: 'row',
    gap: 10,
  },
  keyBtn: {
    flex: 1,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioOnlySection: {
    width: '100%',
    maxWidth: 300,
    alignItems: 'center',
    marginBottom: 48,
  },
  bioBigBtn: {
    width: '100%',
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
