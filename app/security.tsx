/**
 * 隐私与安全中心：
 * - 全部能力默认关闭、按需组合
 * - 关闭应用锁、修改密码或移除密码前强制执行当前身份二次验证（PIN 或生物识别）
 */
import { Stack } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  PinSetupSheet,
  VerifyCurrentPinSheet,
} from '../src/features/security/components/PinSecuritySheets';
import { useSecurity } from '../src/features/security/security-context';
import type { RelockTimeoutSeconds } from '../src/features/security/types';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { InlineNotice } from '../src/shared/ui/InlineNotice';
import { OptionChip } from '../src/shared/ui/OptionChip';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SettingLinkRow, SettingSwitchRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

const RELOCK_OPTIONS: readonly { value: RelockTimeoutSeconds; label: string }[] = [
  { value: 0, label: '立即' },
  { value: 30, label: '30 秒' },
  { value: 60, label: '1 分钟' },
  { value: 300, label: '5 分钟' },
];

export default function SecuritySettingsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    config,
    biometric,
    updateConfig,
    verifyIdentityWithBiometric,
    verifyIdentityWithPin,
    configurePin,
    removePin,
  } = useSecurity();

  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [enableLockAfterPin, setEnableLockAfterPin] = useState(false);
  const [verifySheetOpen, setVerifySheetOpen] = useState(false);
  const [verifyActionLabel, setVerifyActionLabel] = useState('继续操作');
  const pendingVerifiedActionRef = useRef<(() => void | Promise<void>) | null>(null);

  const [removePinConfirmOpen, setRemovePinConfirmOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const canUseBiometric = biometric.hasHardware && biometric.isEnrolled;
  const biometricAuthorized = config.biometricEnabled && canUseBiometric;

  const openPinSetup = (autoEnableLock: boolean) => {
    setEnableLockAfterPin(autoEnableLock);
    setPinSheetOpen(true);
  };

  /** 敏感安全变更前强制执行身份二次校验 */
  const runWithIdentityCheck = async (
    actionLabel: string,
    onAuthorized: () => void | Promise<void>
  ) => {
    if (config.hasPin) {
      pendingVerifiedActionRef.current = onAuthorized;
      setVerifyActionLabel(actionLabel);
      setVerifySheetOpen(true);
      return;
    }
    if (biometricAuthorized) {
      const res = await verifyIdentityWithBiometric(`验证身份以${actionLabel}`);
      if (res.success) {
        await onAuthorized();
      } else if (res.error) {
        hapticWarning();
        setStatusNotice(res.error);
      }
      return;
    }
    await onAuthorized();
  };

  const handleToggleAppLock = async (nextValue: boolean) => {
    setStatusNotice(null);
    hapticLight();
    if (!nextValue) {
      await runWithIdentityCheck('关闭应用启动锁', async () => {
        await updateConfig({ appLockEnabled: false });
        setStatusNotice('已关闭应用启动锁');
      });
      return;
    }

    if (config.hasPin) {
      await updateConfig({ appLockEnabled: true });
      hapticSuccess();
      return;
    }

    if (canUseBiometric) {
      const res = await verifyIdentityWithBiometric(`验证${biometric.label}以开启应用锁`);
      if (res.success) {
        await updateConfig({ appLockEnabled: true, biometricEnabled: true });
        hapticSuccess();
        setStatusNotice(`已开启应用启动锁（${biometric.label}解锁）`);
      } else if (res.error) {
        hapticWarning();
        setStatusNotice(res.error);
      }
      return;
    }

    openPinSetup(true);
  };

  const handleToggleBiometric = async (nextValue: boolean) => {
    setStatusNotice(null);
    hapticLight();
    if (!nextValue) {
      if (config.appLockEnabled && !config.hasPin) {
        hapticWarning();
        setStatusNotice('未设置独立数字密码时，无法关闭生物识别（可先设置密码或关闭启动锁）');
        return;
      }
      await updateConfig({ biometricEnabled: false });
      return;
    }

    if (!biometric.hasHardware) {
      hapticWarning();
      setStatusNotice('当前设备未检测到生物识别硬件');
      return;
    }
    if (!biometric.isEnrolled) {
      hapticWarning();
      setStatusNotice(`请先在系统设置中录入${biometric.label}`);
      return;
    }

    const res = await verifyIdentityWithBiometric(`验证${biometric.label}以开启解锁`);
    if (res.success) {
      await updateConfig({ biometricEnabled: true });
      hapticSuccess();
      setStatusNotice(`已开启${biometric.label}解锁`);
    } else if (res.error) {
      hapticWarning();
      setStatusNotice(res.error);
    }
  };

  const handleSavePin = async (pin: string) => {
    await configurePin(pin, { enableAppLock: enableLockAfterPin });
    setStatusNotice(enableLockAfterPin ? '已设置密码并开启应用启动锁' : '应用数字密码已保存');
  };

  const handleConfirmRemovePin = async () => {
    setRemovePinConfirmOpen(false);
    await runWithIdentityCheck('移除独立数字密码', async () => {
      await removePin();
      hapticLight();
      setStatusNotice('已移除独立数字密码');
    });
  };

  return (
    <SafeScreen
      edges={['left', 'right']}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen options={{ title: '隐私与安全' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
        }}
      >
        <SectionHeader title="应用启动锁" />
        <SurfaceCard>
          <SettingSwitchRow
            title="启用应用启动锁"
            subtitle="打开应用或切回前台超时后需验证身份"
            value={config.appLockEnabled}
            onValueChange={(v) => void handleToggleAppLock(v)}
            showDivider
          />

          <SettingSwitchRow
            title={`${biometric.label}解锁`}
            subtitle={
              canUseBiometric
                ? '允许调用系统生物验证器快速解锁'
                : biometric.hasHardware
                  ? '尚未在系统设置中录入指纹或面容'
                  : '当前设备暂不支持生物识别'
            }
            value={config.biometricEnabled}
            disabled={!canUseBiometric && !config.biometricEnabled}
            onValueChange={(v) => void handleToggleBiometric(v)}
            showDivider
          />

          <SettingLinkRow
            title={config.hasPin ? '修改数字密码（PIN）' : '设置独立数字密码（PIN）'}
            subtitle={
              config.hasPin
                ? '已加密保存至系统安全存储，可作兜底解锁'
                : '可选 4~6 位数字，不依赖系统生物识别'
            }
            accessibilityLabel={config.hasPin ? '修改独立数字密码' : '设置独立数字密码'}
            onPress={() => {
              hapticLight();
              if (config.hasPin) {
                void runWithIdentityCheck('修改数字密码', () => openPinSetup(false));
              } else {
                openPinSetup(false);
              }
            }}
            showDivider={config.hasPin || config.appLockEnabled}
          />

          {config.hasPin ? (
            <SettingLinkRow
              title="移除独立数字密码"
              destructive
              showChevron={false}
              onPress={() => {
                hapticLight();
                setRemovePinConfirmOpen(true);
              }}
              showDivider={config.appLockEnabled}
            />
          ) : null}

          {config.appLockEnabled ? (
            <View style={styles.timeoutBlock}>
              <Text style={[styles.timeoutLabel, { color: theme.colors.textMuted }]}>
                离开应用后重新上锁时间
              </Text>
              <View style={styles.timeoutRow}>
                {RELOCK_OPTIONS.map((opt) => (
                  <OptionChip
                    key={opt.value}
                    label={opt.label}
                    selected={config.relockTimeoutSeconds === opt.value}
                    flex
                    onPress={() => {
                      hapticLight();
                      void updateConfig({ relockTimeoutSeconds: opt.value });
                    }}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </SurfaceCard>

        <SectionHeader title="隐私显示保护" style={{ marginTop: 18 }} />
        <SurfaceCard>
          <SettingSwitchRow
            title="防截屏与后台遮罩"
            subtitle="切出后台自动遮挡财务界面并阻止系统截屏"
            value={config.preventScreenCapture}
            onValueChange={(v) => {
              hapticLight();
              void updateConfig({ preventScreenCapture: v });
            }}
            showDivider
          />

          <SettingSwitchRow
            title="启动默认隐藏金额"
            subtitle="净资产、总览收支、账户余额与桌面小组件默认脱敏展示"
            value={config.hideAmountsByDefault}
            onValueChange={(v) => {
              hapticLight();
              void updateConfig({
                hideAmountsByDefault: v,
                ...(v ? { showAmountPrivacyToggle: true } : {}),
              });
            }}
            showDivider
          />

          <SettingSwitchRow
            title="总览卡快捷隐藏开关"
            subtitle="在明细、资产与趋势页顶栏显示小眼睛图标一键切换"
            value={config.showAmountPrivacyToggle}
            onValueChange={(v) => {
              hapticLight();
              void updateConfig({ showAmountPrivacyToggle: v });
            }}
          />
        </SurfaceCard>

        {statusNotice ? (
          <InlineNotice
            text={statusNotice}
            tone="info"
            onDismiss={() => setStatusNotice(null)}
            style={{ marginTop: 14 }}
          />
        ) : null}
      </ScrollView>

      <PinSetupSheet
        visible={pinSheetOpen}
        hasPin={config.hasPin}
        onClose={() => setPinSheetOpen(false)}
        onSubmit={handleSavePin}
      />

      <VerifyCurrentPinSheet
        visible={verifySheetOpen}
        actionLabel={verifyActionLabel}
        biometricLabel={biometricAuthorized ? biometric.label : undefined}
        onClose={() => {
          setVerifySheetOpen(false);
          pendingVerifiedActionRef.current = null;
        }}
        onVerifyPin={verifyIdentityWithPin}
        onVerifyBiometric={
          biometricAuthorized
            ? () => verifyIdentityWithBiometric(`验证身份以${verifyActionLabel}`)
            : undefined
        }
        onVerified={() => {
          const action = pendingVerifiedActionRef.current;
          pendingVerifiedActionRef.current = null;
          if (action) {
            void action();
          }
        }}
      />

      <ConfirmDialog
        visible={removePinConfirmOpen}
        title="移除数字密码"
        message={
          biometricAuthorized
            ? '验证身份并移除后，仍可使用生物识别解锁应用。'
            : '验证身份并移除后，将同步关闭应用启动锁。'
        }
        icon="key-outline"
        tone="warning"
        confirmLabel="验证并移除"
        onCancel={() => setRemovePinConfirmOpen(false)}
        onConfirm={() => void handleConfirmRemovePin()}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  timeoutBlock: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  timeoutLabel: {
    fontSize: 12,
    marginBottom: 8,
  },
  timeoutRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
