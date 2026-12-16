/**
 * 分类编辑弹窗外观配置卡：预设配色、自定义 HEX、图标入口与最近使用图标
 */
import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { getIconDisplayLabel } from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import { CUSTOM_CATEGORY_COLORS } from '../presets';
import type { Category } from '../types';
import { categoryEditorStyles as styles } from './CategoryEditorStyles';

export interface CategoryEditorAppearanceCardProps {
  isChild: boolean;
  resolvedParent: Category | null;
  effectiveColor: string;
  isCustomColor: boolean;
  customColorOpen: boolean;
  customColorDraft: string;
  customColorError: string | null;
  icon: string;
  currentGroupLabel: string;
  recentIcons: readonly string[];
  onSelectPresetColor: (hex: string) => void;
  onOpenCustomColor: () => void;
  onChangeCustomColorDraft: (text: string) => void;
  onApplyCustomColor: () => void;
  onOpenIconPicker: () => void;
  onSelectRecentIcon: (recentIcon: string) => void;
}

export function CategoryEditorAppearanceCard({
  isChild,
  resolvedParent,
  effectiveColor,
  isCustomColor,
  customColorOpen,
  customColorDraft,
  customColorError,
  icon,
  currentGroupLabel,
  recentIcons,
  onSelectPresetColor,
  onOpenCustomColor,
  onChangeCustomColorDraft,
  onApplyCustomColor,
  onOpenIconPicker,
  onSelectRecentIcon,
}: CategoryEditorAppearanceCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.appearanceCard,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
        },
      ]}
    >
      {!isChild ? (
        <View style={styles.appearanceRow}>
          <Text style={[styles.appearanceLabel, { color: theme.colors.textMuted }]}>颜色</Text>
          <View style={{ flex: 1 }}>
            <View style={styles.colorRow}>
              {CUSTOM_CATEGORY_COLORS.map((hex) => {
                const selected = hex.toLowerCase() === effectiveColor.toLowerCase();
                return (
                  <Pressable
                    key={hex}
                    accessibilityRole="button"
                    accessibilityLabel={`颜色 ${hex}`}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      hapticSelection();
                      onSelectPresetColor(hex);
                    }}
                    style={[
                      styles.colorOuter,
                      {
                        borderColor: selected ? hex : 'transparent',
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.colorDot,
                        { backgroundColor: hex, borderRadius: theme.radius.full },
                      ]}
                    />
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.customColorRow}>
              <View
                style={[
                  styles.customSwatch,
                  {
                    backgroundColor: isCustomColor ? effectiveColor : 'transparent',
                    borderColor: isCustomColor ? effectiveColor : theme.colors.border,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                {!isCustomColor ? (
                  <AppIcon name="add" size={12} color={theme.colors.textMuted} />
                ) : null}
              </View>
              <Text
                numberOfLines={1}
                style={{ flex: 1, color: theme.colors.textMuted, fontSize: 12 }}
              >
                {isCustomColor ? effectiveColor.toUpperCase() : '自定义颜色'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="自定义颜色"
                onPress={onOpenCustomColor}
                hitSlop={6}
              >
                <Text style={{ color: theme.colors.action, fontSize: 12, fontWeight: theme.fontWeight.semibold }}>
                  编辑 ›
                </Text>
              </Pressable>
            </View>
            {customColorOpen ? (
              <View style={styles.customInputRow}>
                <TextInput
                  accessibilityLabel="自定义颜色十六进制值"
                  value={customColorDraft}
                  onChangeText={onChangeCustomColorDraft}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={7}
                  placeholder="#RRGGBB"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[
                    styles.customInput,
                    {
                      borderColor: customColorError ? theme.colors.expense : theme.colors.border,
                      color: theme.colors.text,
                      borderRadius: theme.radius.sm,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="应用自定义颜色"
                  onPress={onApplyCustomColor}
                  style={[
                    styles.customApply,
                    { backgroundColor: theme.colors.action, borderRadius: theme.radius.sm },
                  ]}
                >
                  <Text style={{ color: theme.colors.onAction, fontSize: 12, fontWeight: theme.fontWeight.semibold }}>
                    应用
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {customColorError ? (
              <Text style={{ color: theme.colors.expense, fontSize: 12, marginTop: 4 }}>
                {customColorError}
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.appearanceRow}>
          <Text style={[styles.appearanceLabel, { color: theme.colors.textMuted }]}>颜色</Text>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={[
                styles.colorDot,
                { backgroundColor: effectiveColor, borderRadius: theme.radius.full },
              ]}
            />
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              跟随所属一级{resolvedParent ? `「${resolvedParent.name}」` : ''}
            </Text>
          </View>
        </View>
      )}

      <View style={[styles.appearanceDivider, { backgroundColor: theme.colors.divider }]} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="更换图标"
        onPress={onOpenIconPicker}
        style={({ pressed }) => [styles.iconRow, pressed && { opacity: theme.opacity.pressed }]}
      >
        <View
          style={[
            styles.iconTile,
            { backgroundColor: `${effectiveColor}1F`, borderRadius: theme.radius.md },
          ]}
        >
          <AppIcon name={icon} size={20} color={effectiveColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: theme.fontWeight.semibold }}>
            {getIconDisplayLabel(icon)}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {currentGroupLabel} · 线框
          </Text>
        </View>
        <Text style={{ color: theme.colors.action, fontSize: 12, fontWeight: theme.fontWeight.semibold }}>
          更换 ›
        </Text>
      </Pressable>

      {recentIcons.length > 0 ? (
        <>
          <View style={[styles.appearanceDivider, { backgroundColor: theme.colors.divider }]} />
          <View style={styles.appearanceRow}>
            <Text style={[styles.appearanceLabel, { color: theme.colors.textMuted }]}>最近</Text>
            <View style={styles.recentRow}>
              {recentIcons.slice(0, 5).map((recentIcon) => {
                const selected = recentIcon === icon;
                return (
                  <Pressable
                    key={recentIcon}
                    accessibilityRole="button"
                    accessibilityLabel={`最近图标 ${getIconDisplayLabel(recentIcon)}`}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      hapticSelection();
                      onSelectRecentIcon(recentIcon);
                    }}
                    style={[
                      styles.recentCell,
                      {
                        borderColor: selected ? effectiveColor : theme.colors.border,
                        backgroundColor: selected ? `${effectiveColor}1F` : theme.colors.surface,
                        borderRadius: theme.radius.md,
                      },
                    ]}
                  >
                    <AppIcon
                      name={recentIcon}
                      size={18}
                      color={selected ? effectiveColor : theme.colors.textSecondary}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}
