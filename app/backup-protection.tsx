import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  changeBackupProtectionPassword,
  disableBackupProtection,
  enableBackupProtection,
  getBackupProtectionStatus,
  type BackupProtectionStatus,
} from '../src/features/export/protection';
import { hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { Button } from '../src/shared/ui/Button';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

type Mode = 'enable' | 'change' | 'disable';

export default function BackupProtectionScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();

  const [status, setStatus] = useState<BackupProtectionStatus | null>(null);
  const [mode, setMode] = useState<Mode>('enable');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false);

  const reload = useCallback(async () => {
    const next = await getBackupProtectionStatus(db);
    setStatus(next);
  }, [db]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await reload();
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '读取备份保护状态失败');
          setStatus({ enabled: false, hasDeviceKey: false });
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [reload]);

  const clearInputs = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleEnable = async () => {
    if (busy) return;
    if (newPassword !== confirmPassword) {
      setError('两次输入的备份密码不一致');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await enableBackupProtection(db, newPassword);
      hapticSuccess();
      clearInputs();
      setNotice('备份加密已开启。后续本地导出与云端备份都将使用独立密码加密。');
      await reload();
      notifyChange();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '开启备份加密失败');
    } finally {
      setBusy(false);
    }
  };

  const handleChange = async () => {
    if (busy) return;
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await changeBackupProtectionPassword(db, currentPassword, newPassword);
      hapticSuccess();
      clearInputs();
      setNotice('备份密码已修改。历史加密备份仍使用当时的密码解密。');
      await reload();
      notifyChange();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '修改备份密码失败');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await disableBackupProtection(db, currentPassword);
      hapticSuccess();
      setDisableConfirmOpen(false);
      clearInputs();
      setNotice('后续导出将使用明文 JSON；已加密的历史备份仍需原备份密码解锁。');
      await reload();
      notifyChange();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '关闭备份加密失败');
      setDisableConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const enabled = status?.enabled === true;

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '备份保护' }} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        {!status ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.action} />
          </View>
        ) : (
          <>
            <SectionHeader title={enabled ? '备份加密已开启' : '备份加密未开启'} />
            <SurfaceCard padding="md">
              <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '600' }}>
                {enabled
                  ? `独立备份密码 · AES-256-GCM${status.hasDeviceKey ? '' : '（设备密钥缺失）'}`
                  : '当前导出为可读 JSON'}
              </Text>
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: 12,
                  lineHeight: 18,
                  marginTop: 6,
                }}
              >
                {enabled
                  ? '账本先压缩再认证加密。本机自动云备份使用硬件隔离保存的派生密钥，不保存明文密码；在其他设备恢复时需要输入备份密码。'
                  : '开启后会为新导出的本地 JSON 和上传的云端备份加密；旧版明文备份仍可直接导入。'}
              </Text>
              <Text
                style={{
                  color: theme.colors.warningTextOnSubtle,
                  backgroundColor: theme.colors.warningSubtle,
                  fontSize: 12,
                  lineHeight: 18,
                  padding: 10,
                  borderRadius: 8,
                  marginTop: 10,
                }}
              >
                备份密码独立于应用锁 PIN。忘记密码且设备密钥丢失后，加密备份无法恢复，请自行留存密码。
              </Text>
            </SurfaceCard>

            {enabled ? (
              <SurfaceCard>
                <View style={styles.tabRow}>
                  {(
                    [
                      ['change', '修改密码'],
                      ['disable', '关闭加密'],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      label={label}
                      size="sm"
                      variant={mode === value ? 'primary' : 'secondary'}
                      onPress={() => {
                        setMode(value);
                        clearInputs();
                      }}
                      style={styles.flex}
                    />
                  ))}
                </View>
              </SurfaceCard>
            ) : null}

            <SurfaceCard padding="md">
              <View style={{ gap: 10 }}>
                {enabled ? (
                  <PasswordField
                    label="当前备份密码"
                    value={currentPassword}
                    onChange={(v) => {
                      setCurrentPassword(v);
                      setError(null);
                    }}
                  />
                ) : null}
                {!enabled || mode === 'change' ? (
                  <>
                    <PasswordField
                      label={enabled ? '新备份密码（至少 8 位）' : '备份密码（至少 8 位）'}
                      value={newPassword}
                      onChange={(v) => {
                        setNewPassword(v);
                        setError(null);
                      }}
                    />
                    <PasswordField
                      label="再次输入备份密码"
                      value={confirmPassword}
                      onChange={(v) => {
                        setConfirmPassword(v);
                        setError(null);
                      }}
                    />
                  </>
                ) : null}
                {mode === 'disable' && enabled ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12, lineHeight: 18 }}>
                    关闭后新导出的本地与云端备份将不再加密。已上传的历史加密文件保持加密，需要原密码解锁。
                  </Text>
                ) : null}
                {error ? (
                  <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{error}</Text>
                ) : null}
                {notice ? (
                  <Text style={{ color: theme.colors.action, fontSize: 12, lineHeight: 18 }}>
                    {notice}
                  </Text>
                ) : null}
                <Button
                  label={
                    !enabled ? '开启备份加密' : mode === 'change' ? '保存新密码' : '关闭备份加密'
                  }
                  variant={enabled && mode === 'disable' ? 'danger' : 'primary'}
                  loading={busy}
                  onPress={() => {
                    if (!enabled) void handleEnable();
                    else if (mode === 'change') void handleChange();
                    else if (!currentPassword) setError('请先输入当前备份密码');
                    else setDisableConfirmOpen(true);
                  }}
                />
              </View>
            </SurfaceCard>
          </>
        )}
      </ScrollView>

      <ConfirmDialog
        visible={disableConfirmOpen}
        title="关闭后续备份加密？"
        message="之后导出到本地或上传到云端的备份将以可读 JSON 保存；历史加密文件不会自动解密。"
        icon="lock-open-outline"
        tone="warning"
        confirmLabel="关闭备份加密"
        loading={busy}
        error={error}
        onCancel={() => {
          if (!busy) setDisableConfirmOpen(false);
        }}
        onConfirm={() => void handleDisable()}
      />
    </SafeScreen>
  );
}

function PasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="输入备份密码"
        placeholderTextColor={theme.colors.placeholder}
        style={[
          styles.input,
          {
            color: theme.colors.text,
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 36, alignItems: 'center' },
  tabRow: { flexDirection: 'row', gap: 8, padding: 12 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
  },
});
