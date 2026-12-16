import React, { useState, type ComponentRef, type Ref } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme/theme-context';
import { AppIcon } from './AppIcon';

export interface FormFieldProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** 提供后在有值时显示清除按钮 */
  onClear?: () => void;
  error?: string | null;
  hint?: string;
  rightAccessory?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  inputProps?: Omit<TextInputProps, 'value' | 'onChangeText' | 'style'>;
}

/**
 * 统一表单字段：标签 + 输入容器（2px 聚焦态描边）+ 清除按钮 + 下方错误/说明（错误接入 liveRegion）。
 */
export function FormField({
  label,
  value,
  onChangeText,
  onClear,
  error = null,
  hint,
  rightAccessory,
  containerStyle,
  inputRef,
  inputProps,
}: FormFieldProps): React.JSX.Element {
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const hasError = Boolean(error);
  const borderColor = hasError
    ? theme.colors.expense
    : focused
      ? theme.colors.action
      : theme.colors.border;
  const borderWidth = focused || hasError ? theme.borderWidth.focus : theme.borderWidth.hairline;

  return (
    <View style={[styles.container, containerStyle]}>
      <Text
        style={{
          color: theme.colors.textSecondary,
          fontSize: theme.fontSize.xs,
          fontWeight: theme.fontWeight.semibold,
          marginBottom: 6,
        }}
      >
        {label}
      </Text>
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderColor,
            borderWidth,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
          },
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={inputProps?.accessibilityLabel ?? label}
          accessibilityState={{ disabled: inputProps?.editable === false }}
          value={value}
          onChangeText={onChangeText}
          onFocus={(event) => {
            setFocused(true);
            inputProps?.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            inputProps?.onBlur?.(event);
          }}
          placeholderTextColor={theme.colors.placeholder}
          {...inputProps}
          style={[
            styles.input,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
            },
          ]}
        />
        {onClear && value.length > 0 && inputProps?.editable !== false ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`清空${label}`}
            hitSlop={8}
            onPress={onClear}
            style={({ pressed }) => [
              styles.iconBtn,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="close-circle" size={18} color={theme.colors.placeholder} />
          </Pressable>
        ) : null}
        {rightAccessory ? <View style={styles.rightAccessory}>{rightAccessory}</View> : null}
      </View>

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: theme.colors.expense,
            fontSize: theme.fontSize.xs,
            lineHeight: 16,
            marginTop: 6,
          }}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            lineHeight: 16,
            marginTop: 6,
          }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  inputWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 32,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightAccessory: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
