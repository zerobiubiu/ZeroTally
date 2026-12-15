import React from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { WEBDAV_PRESETS } from '../rules';

export interface WebDavConfigFieldsProps {
  name: string;
  namePlaceholder: string;
  serverUrl: string;
  username: string;
  password: string;
  showPassword: boolean;
  remoteDirectory: string;
  allowInsecureHttp: boolean;
  activePresetId: string;
  busy: boolean;
  isEditing: boolean;
  hasSavedPassword: boolean;
  feedback: { tone: 'success' | 'error'; message: string } | null;
  onChangeName: (value: string) => void;
  onSelectPreset: (presetId: string) => void;
  onChangeServerUrl: (value: string) => void;
  onChangeUsername: (value: string) => void;
  onChangePassword: (value: string) => void;
  onToggleShowPassword: () => void;
  onChangeRemoteDirectory: (value: string) => void;
  onChangeAllowInsecureHttp: (value: boolean) => void;
  onRequestRemove?: () => void;
}

export function WebDavConfigFields({
  name,
  namePlaceholder,
  serverUrl,
  username,
  password,
  showPassword,
  remoteDirectory,
  allowInsecureHttp,
  activePresetId,
  busy,
  isEditing,
  hasSavedPassword,
  feedback,
  onChangeName,
  onSelectPreset,
  onChangeServerUrl,
  onChangeUsername,
  onChangePassword,
  onToggleShowPassword,
  onChangeRemoteDirectory,
  onChangeAllowInsecureHttp,
  onRequestRemove,
}: WebDavConfigFieldsProps): React.JSX.Element {
  const { theme } = useTheme();
  const activePreset = WEBDAV_PRESETS.find((item) => item.id === activePresetId);

  const labelStyle = {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.xs,
    fontWeight: theme.fontWeight.semibold,
  } as const;

  const inputThemedStyle = [
    styles.input,
    {
      color: theme.colors.text,
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.borderStrong,
      borderRadius: theme.radius.md,
      fontSize: theme.fontSize.sm,
    },
  ];

  return (
    <>
      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>备份点名称</Text>
        <TextInput
          value={name}
          onChangeText={onChangeName}
          placeholder={namePlaceholder}
          placeholderTextColor={theme.colors.textMuted}
          maxLength={32}
          editable={!busy}
          style={inputThemedStyle}
        />
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>服务预设</Text>
        <View style={styles.presetRow}>
          {WEBDAV_PRESETS.map((preset) => {
            const selected = activePresetId === preset.id;
            return (
              <Pressable
                key={preset.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onSelectPreset(preset.id)}
                style={{
                  borderRadius: theme.radius.full,
                  borderWidth: theme.borderWidth.hairline,
                  borderColor: selected ? theme.colors.action : theme.colors.borderStrong,
                  backgroundColor: selected
                    ? theme.colors.actionSubtle
                    : theme.colors.surface,
                  paddingHorizontal: theme.spacing.md,
                  paddingVertical: theme.spacing.xs + 2,
                }}
              >
                <Text
                  style={{
                    color: selected
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {activePreset ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            {activePreset.hint}
          </Text>
        ) : null}
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>服务器地址</Text>
        <TextInput
          value={serverUrl}
          onChangeText={onChangeServerUrl}
          placeholder="https://dav.jianguoyun.com/dav/"
          placeholderTextColor={theme.colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          editable={!busy}
          style={inputThemedStyle}
        />
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>账号</Text>
        <TextInput
          value={username}
          onChangeText={onChangeUsername}
          placeholder="邮箱或 WebDAV 用户名"
          placeholderTextColor={theme.colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          style={inputThemedStyle}
        />
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>密码 / 应用专用密码</Text>
        <View
          style={[
            styles.passwordWrap,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.borderStrong,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <TextInput
            value={password}
            onChangeText={onChangePassword}
            placeholder={
              isEditing && hasSavedPassword
                ? '已加密保存，留空保持不变'
                : '请输入密码或应用密码'
            }
            placeholderTextColor={theme.colors.textMuted}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!busy}
            style={[
              styles.passwordInput,
              { color: theme.colors.text, fontSize: theme.fontSize.sm },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showPassword ? '隐藏密码' : '显示密码'}
            onPress={onToggleShowPassword}
            hitSlop={8}
            style={styles.eyeBtn}
          >
            <AppIcon
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color={theme.colors.textMuted}
            />
          </Pressable>
        </View>
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text style={labelStyle}>远端目录</Text>
        <TextInput
          value={remoteDirectory}
          onChangeText={onChangeRemoteDirectory}
          placeholder="/ZeroTally"
          placeholderTextColor={theme.colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          style={inputThemedStyle}
        />
      </View>

      <View
        style={[
          styles.switchRow,
          {
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
          },
        ]}
      >
        <View style={styles.switchBody}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            允许 HTTP 明文连接
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            仅限家庭 NAS 等局域网服务按需开启
          </Text>
        </View>
        <Switch
          value={allowInsecureHttp}
          onValueChange={(val) => {
            hapticLight();
            onChangeAllowInsecureHttp(val);
          }}
          disabled={busy}
          trackColor={{
            false: theme.colors.borderStrong,
            true: theme.colors.action,
          }}
          thumbColor={theme.colors.surfaceRaised}
        />
      </View>

      {allowInsecureHttp ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.warningSubtle,
              borderLeftColor: theme.colors.warning,
              borderRadius: theme.radius.sm,
            },
          ]}
        >
          <Text style={{ color: theme.colors.warningTextOnSubtle, fontSize: theme.fontSize.xs }}>
            HTTP 连接不加密传输密码与账本内容，仅允许局域网内网地址，切勿在公共 Wi-Fi 使用。
          </Text>
        </View>
      ) : null}

      {feedback ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor:
                feedback.tone === 'success'
                  ? theme.colors.incomeSubtle
                  : theme.colors.expenseSubtle,
              borderLeftColor:
                feedback.tone === 'success' ? theme.colors.income : theme.colors.expense,
              borderRadius: theme.radius.sm,
            },
          ]}
        >
          <Text
            style={{
              color:
                feedback.tone === 'success'
                  ? theme.colors.incomeTextOnSubtle
                  : theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
            }}
          >
            {feedback.message}
          </Text>
        </View>
      ) : null}

      {isEditing && onRequestRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="删除该 WebDAV 备份点并清除密码"
          disabled={busy}
          onPress={onRequestRemove}
          style={({ pressed }) => [
            styles.disconnectBtn,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="trash-outline" size={16} color={theme.colors.expense} />
          <Text
            style={{
              color: theme.colors.expense,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            删除备份点并清除加密密码
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  passwordWrap: {
    minHeight: 46,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 8,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 10,
  },
  eyeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  banner: {
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  disconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
});
