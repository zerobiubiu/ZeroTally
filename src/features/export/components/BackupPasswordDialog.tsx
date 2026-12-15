import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useTheme } from '../../../theme/theme-context';

interface BackupPasswordDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}

/** 加密备份恢复时的统一密码输入弹窗；只读取密码并交给调用方解密，不保存密码。 */
export function BackupPasswordDialog({
  visible,
  title,
  message,
  confirmLabel = '解锁备份',
  loading = false,
  error = null,
  onCancel,
  onSubmit,
}: BackupPasswordDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = () => {
    if (!password) {
      setLocalError('请输入备份密码');
      return;
    }
    setLocalError(null);
    onSubmit(password);
  };

  return (
    <ConfirmDialog
      visible={visible}
      title={title}
      message={message}
      icon="lock-closed-outline"
      tone="primary"
      confirmLabel={confirmLabel}
      loading={loading}
      error={error ?? localError}
      onCancel={() => {
        if (!loading) {
          onCancel();
        }
      }}
      onConfirm={handleSubmit}
    >
      <View style={{ gap: 6 }}>
        <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
          备份密码仅用于解锁此文件，不会保存
        </Text>
        <TextInput
          accessibilityLabel="备份密码"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setLocalError(null);
          }}
          secureTextEntry
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          editable={!loading}
          placeholder="输入备份密码"
          placeholderTextColor={theme.colors.placeholder}
          onSubmitEditing={handleSubmit}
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
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
  },
});
