/**
 * 约束简报（Workflow B）：
 * - 基于统一 BottomSheet（可上滑展开 + 内置滚动 + 软键盘避让 + 贴底操作栏）承载 WebDAV 备份点的新增与编辑
 * - 凭据安全：密码输入带显隐切换；已保存密码编辑态留空默认沿用原密码，避免回显明文；默认要求 HTTPS，HTTP 开关附带警示条
 * - Modal 互斥：点击「删除备份点」经 sheetRef.dismiss 收起后再交由父页弹出确认框，杜绝 Android 双层 Modal 叠加
 */
import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { inferWebDavEndpointName, WEBDAV_PRESETS } from '../rules';
import type { SaveWebDavEndpointInput, WebDavEndpoint } from '../types';
import { WebDavConfigFields } from './WebDavConfigFields';

export interface WebDavConfigSheetProps {
  visible: boolean;
  /** 编辑态传入已有备份点；新增态传 null */
  endpoint: WebDavEndpoint | null;
  hasSavedPassword: boolean;
  onClose: () => void;
  onTest: (input: SaveWebDavEndpointInput) => Promise<void>;
  onSave: (input: SaveWebDavEndpointInput) => Promise<void>;
  onRequestRemove?: () => void;
}

export function WebDavConfigSheet({
  visible,
  endpoint,
  hasSavedPassword,
  onClose,
  onTest,
  onSave,
  onRequestRemove,
}: WebDavConfigSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const sheetRef = useRef<BottomSheetHandle>(null);

  const [prevVisible, setPrevVisible] = useState(false);
  const [name, setName] = useState(endpoint?.name ?? '');
  const [serverUrl, setServerUrl] = useState(endpoint?.serverUrl ?? '');
  const [username, setUsername] = useState(endpoint?.username ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remoteDirectory, setRemoteDirectory] = useState(
    endpoint?.remoteDirectory || '/ZeroTally',
  );
  const [allowInsecureHttp, setAllowInsecureHttp] = useState(
    endpoint?.allowInsecureHttp ?? false,
  );
  const [activePresetId, setActivePresetId] = useState<string>('custom');

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  if (visible && !prevVisible) {
    setPrevVisible(true);
    setName(endpoint?.name ?? '');
    setServerUrl(endpoint?.serverUrl ?? '');
    setUsername(endpoint?.username ?? '');
    setPassword('');
    setShowPassword(false);
    setRemoteDirectory(endpoint?.remoteDirectory || '/ZeroTally');
    setAllowInsecureHttp(endpoint?.allowInsecureHttp ?? false);
    setFeedback(null);

    const url = endpoint?.serverUrl ?? '';
    if (url.includes('jianguoyun.com')) {
      setActivePresetId('jianguoyun');
    } else if (url.includes('/remote.php/dav')) {
      setActivePresetId('nextcloud');
    } else {
      setActivePresetId('custom');
    }
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const busy = testing || saving;
  const isEditing = endpoint !== null;

  const buildInput = (): SaveWebDavEndpointInput => ({
    id: endpoint?.id,
    name: name.trim() || undefined,
    serverUrl,
    username,
    password: password || undefined,
    remoteDirectory,
    allowInsecureHttp,
    enabled: endpoint?.enabled ?? true,
  });

  const handleSelectPreset = (presetId: string) => {
    hapticLight();
    setActivePresetId(presetId);
    setFeedback(null);
    const preset = WEBDAV_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    if (preset.serverUrl) {
      setServerUrl(preset.serverUrl);
    }
    if (!remoteDirectory.trim()) {
      setRemoteDirectory(preset.defaultDirectory);
    }
  };

  const handleTest = async () => {
    if (busy) {
      return;
    }
    setTesting(true);
    setFeedback(null);
    try {
      await onTest(buildInput());
      hapticSuccess();
      setFeedback({
        tone: 'success',
        message: '连接成功，账号与应用密码校验通过',
      });
    } catch (err) {
      hapticWarning();
      setFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : '连接测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (busy) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(buildInput());
      hapticSuccess();
      sheetRef.current?.dismiss();
    } catch (err) {
      hapticWarning();
      setFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : '保存备份点失败',
      });
    } finally {
      setSaving(false);
    }
  };

  const namePlaceholder = serverUrl.trim()
    ? `默认：${inferWebDavEndpointName(serverUrl)}`
    : '如 坚果云、家庭 NAS（留空自动命名）';

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      title={isEditing ? '编辑 WebDAV 备份点' : '添加 WebDAV 备份点'}
      subtitle="密码由系统硬件安全区加密存储"
      expandable
      scrollable
      avoidKeyboard
      collapsedRatio={0.76}
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.lg,
        paddingTop: theme.spacing.sm,
        paddingBottom: theme.spacing.lg,
        gap: theme.spacing.md,
      }}
      footer={
        <View
          style={[
            styles.footerBar,
            {
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.surfaceOverlay,
              paddingHorizontal: theme.spacing.lg,
              paddingTop: theme.spacing.md,
              paddingBottom: theme.spacing.md,
              gap: theme.spacing.sm,
            },
          ]}
        >
          <Button
            label="测试连接"
            variant="secondary"
            loading={testing}
            disabled={saving}
            onPress={() => void handleTest()}
            style={styles.footerBtn}
          />
          <Button
            label={isEditing ? '保存修改' : '添加备份点'}
            variant="primary"
            loading={saving}
            disabled={testing}
            onPress={() => void handleSave()}
            style={styles.footerBtn}
          />
        </View>
      }
    >
      <WebDavConfigFields
        name={name}
        namePlaceholder={namePlaceholder}
        serverUrl={serverUrl}
        username={username}
        password={password}
        showPassword={showPassword}
        remoteDirectory={remoteDirectory}
        allowInsecureHttp={allowInsecureHttp}
        activePresetId={activePresetId}
        busy={busy}
        isEditing={isEditing}
        hasSavedPassword={hasSavedPassword}
        feedback={feedback}
        onChangeName={(text) => {
          setName(text);
          setFeedback(null);
        }}
        onSelectPreset={handleSelectPreset}
        onChangeServerUrl={(text) => {
          setServerUrl(text);
          setFeedback(null);
        }}
        onChangeUsername={(text) => {
          setUsername(text);
          setFeedback(null);
        }}
        onChangePassword={(text) => {
          setPassword(text);
          setFeedback(null);
        }}
        onToggleShowPassword={() => setShowPassword((prev) => !prev)}
        onChangeRemoteDirectory={(text) => {
          setRemoteDirectory(text);
          setFeedback(null);
        }}
        onChangeAllowInsecureHttp={(val) => {
          setAllowInsecureHttp(val);
          setFeedback(null);
        }}
        onRequestRemove={
          onRequestRemove
            ? () => {
                hapticLight();
                sheetRef.current?.dismiss(onRequestRemove);
              }
            : undefined
        }
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  footerBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerBtn: {
    flex: 1,
  },
});
