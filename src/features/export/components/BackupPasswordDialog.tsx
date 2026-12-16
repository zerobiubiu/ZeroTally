import React, { useState } from 'react';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { FormField } from '../../../shared/ui/FormField';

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
      onCancel={() => {
        if (!loading) {
          onCancel();
        }
      }}
      onConfirm={handleSubmit}
    >
      <FormField
        label="备份密码"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setLocalError(null);
        }}
        error={error ?? localError}
        hint="备份密码仅用于解锁此文件，不会保存"
        inputProps={{
          secureTextEntry: true,
          autoFocus: true,
          autoCapitalize: 'none',
          autoCorrect: false,
          editable: !loading,
          placeholder: '输入备份密码',
          onSubmitEditing: handleSubmit,
        }}
      />
    </ConfirmDialog>
  );
}
