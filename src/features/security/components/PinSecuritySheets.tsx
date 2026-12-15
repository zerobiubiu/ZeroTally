/**
 * 隐私与安全设置页复用弹窗：
 * 1. PinSetupSheet：新建或修改 4~6 位数字密码；
 * 2. VerifyCurrentPinSheet：修改安全设置前校验当前密码（支持复用防暴破限流与生物识别快捷验证）。
 */
import React, { useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { isValidPinFormat } from '../rules';
import type { PinVerifyResult } from '../types';

export interface PinSetupSheetProps {
  visible: boolean;
  hasPin: boolean;
  onClose: () => void;
  onSubmit: (pin: string) => Promise<void>;
}

export function PinSetupSheet({
  visible,
  hasPin,
  onClose,
  onSubmit,
}: PinSetupSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const [pinFirst, setPinFirst] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const resetAndClose = () => {
    setPinFirst('');
    setPinConfirm('');
    setErrorText(null);
    onClose();
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }
    setErrorText(null);
    if (!isValidPinFormat(pinFirst)) {
      hapticWarning();
      setErrorText('请输入 4~6 位纯数字密码');
      return;
    }
    if (pinFirst !== pinConfirm) {
      hapticWarning();
      setErrorText('两次输入的密码不一致');
      return;
    }
    Keyboard.dismiss();
    setSaving(true);
    try {
      await onSubmit(pinFirst);
      hapticSuccess();
      sheetRef.current?.dismiss();
    } catch (err) {
      hapticWarning();
      setErrorText(err instanceof Error ? err.message : '保存密码失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={resetAndClose}
      title={hasPin ? '修改数字密码' : '设置数字密码'}
      subtitle="4~6 位数字，经高强度加盐哈希后存入系统安全存储"
      backdropLabel="关闭密码设置"
      expandable={false}
      avoidKeyboard
      includeBottomInset={false}
      footer={
        <View
          style={[
            styles.sheetFooter,
            {
              borderTopColor: theme.colors.divider,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <Button
            label="取消"
            variant="secondary"
            onPress={() => sheetRef.current?.dismiss()}
            disabled={saving}
            style={styles.flex}
          />
          <Button
            label="保存密码"
            onPress={() => void handleSave()}
            loading={saving}
            style={styles.flex}
          />
        </View>
      }
    >
      <View style={styles.formBody}>
        <View>
          <Text style={[styles.pinLabel, { color: theme.colors.textMuted }]}>输入新密码</Text>
          <TextInput
            accessibilityLabel="输入数字密码"
            value={pinFirst}
            onChangeText={(t) => {
              setPinFirst(t.replace(/\D/g, '').slice(0, 6));
              setErrorText(null);
            }}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="输入 4~6 位数字"
            placeholderTextColor={theme.colors.placeholder}
            style={[
              styles.pinInput,
              styles.tabular,
              { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
            ]}
          />
        </View>
        <View>
          <Text style={[styles.pinLabel, { color: theme.colors.textMuted }]}>再次确认</Text>
          <TextInput
            accessibilityLabel="再次确认数字密码"
            value={pinConfirm}
            onChangeText={(t) => {
              setPinConfirm(t.replace(/\D/g, '').slice(0, 6));
              setErrorText(null);
            }}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="再次输入相同数字"
            placeholderTextColor={theme.colors.placeholder}
            style={[
              styles.pinInput,
              styles.tabular,
              { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
            ]}
          />
        </View>
        {errorText ? (
          <Text style={{ color: theme.colors.expense, fontSize: 12, fontWeight: '600' }}>
            {errorText}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

export interface VerifyCurrentPinSheetProps {
  visible: boolean;
  actionLabel: string;
  biometricLabel?: string;
  onClose: () => void;
  onVerifyPin: (pin: string) => Promise<PinVerifyResult>;
  onVerifyBiometric?: () => Promise<{ success: boolean; error?: string }>;
  onVerified: () => void;
}

export function VerifyCurrentPinSheet({
  visible,
  actionLabel,
  biometricLabel,
  onClose,
  onVerifyPin,
  onVerifyBiometric,
  onVerified,
}: VerifyCurrentPinSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const resetAndClose = () => {
    setPinDraft('');
    setErrorText(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (verifying) {
      return;
    }
    setErrorText(null);
    Keyboard.dismiss();
    setVerifying(true);
    try {
      const res = await onVerifyPin(pinDraft);
      if (res.ok) {
        hapticSuccess();
        sheetRef.current?.dismiss(() => onVerified());
      } else {
        hapticWarning();
        setPinDraft('');
        setErrorText(res.message ?? '当前密码不正确');
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleBiometric = async () => {
    if (!onVerifyBiometric || verifying) {
      return;
    }
    hapticLight();
    setErrorText(null);
    setVerifying(true);
    try {
      const res = await onVerifyBiometric();
      if (res.success) {
        hapticSuccess();
        sheetRef.current?.dismiss(() => onVerified());
      } else if (res.error) {
        hapticWarning();
        setErrorText(res.error);
      }
    } finally {
      setVerifying(false);
    }
  };

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={resetAndClose}
      title="验证当前身份"
      subtitle={`请先验证身份以${actionLabel}`}
      backdropLabel="取消身份验证"
      expandable={false}
      avoidKeyboard
      includeBottomInset={false}
      footer={
        <View
          style={[
            styles.sheetFooter,
            {
              borderTopColor: theme.colors.divider,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <Button
            label="取消"
            variant="secondary"
            onPress={() => sheetRef.current?.dismiss()}
            disabled={verifying}
            style={styles.flex}
          />
          <Button
            label="验证并继续"
            onPress={() => void handleConfirm()}
            loading={verifying}
            style={styles.flex}
          />
        </View>
      }
    >
      <View style={styles.formBody}>
        <View>
          <Text style={[styles.pinLabel, { color: theme.colors.textMuted }]}>当前数字密码</Text>
          <TextInput
            accessibilityLabel="输入当前数字密码"
            value={pinDraft}
            onChangeText={(t) => {
              setPinDraft(t.replace(/\D/g, '').slice(0, 6));
              setErrorText(null);
            }}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="输入当前 4~6 位数字密码"
            placeholderTextColor={theme.colors.placeholder}
            style={[
              styles.pinInput,
              styles.tabular,
              { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
            ]}
          />
        </View>
        {onVerifyBiometric && biometricLabel ? (
          <Button
            label={`改用${biometricLabel}验证`}
            variant="secondary"
            onPress={() => void handleBiometric()}
            disabled={verifying}
          />
        ) : null}
        {errorText ? (
          <Text style={{ color: theme.colors.expense, fontSize: 12, fontWeight: '600' }}>
            {errorText}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  formBody: {
    padding: 16,
    gap: 12,
  },
  pinLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  pinInput: {
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
    letterSpacing: 4,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
