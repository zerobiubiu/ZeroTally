/**
 * 分类编辑弹窗第一步：主表单页面（预览、模板、名称、外观、归属与提交栏）
 */
import React from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../types';
import { CategoryEditorAppearanceCard } from './CategoryEditorAppearanceCard';
import { CategoryEditorPlacementCard } from './CategoryEditorPlacementCard';
import {
  categoryEditorStyles as styles,
  MAX_NAME_LENGTH,
  type CategoryTemplate,
} from './CategoryEditorStyles';

export interface CategoryEditorFormPageProps {
  dialogTitle: string;
  dialogSubtitle: string;
  typeLabel: string;
  isEditing: boolean;
  isChild: boolean;
  usageCount: number | null;
  name: string;
  nameFocused: boolean;
  icon: string;
  effectiveColor: string;
  isCustomColor: boolean;
  customColorOpen: boolean;
  customColorDraft: string;
  customColorError: string | null;
  currentGroupLabel: string;
  recentIcons: readonly string[];
  quickTemplates: readonly CategoryTemplate[];
  moreTemplates: readonly CategoryTemplate[];
  moreTemplatesOpen: boolean;
  templateKey: string | null;
  parentCategory: Category | null;
  resolvedParent: Category | null;
  selectableParents: readonly Category[];
  selectedParentId: string | null;
  parentPickerOpen: boolean;
  isDemotingRootWithChildren: boolean;
  editingChildCount: number;
  displayError: string | null;
  saving: boolean;
  onCancel: () => void;
  onPressSave: () => void;
  onChangeName: (text: string) => void;
  onNameFocusChange: (focused: boolean) => void;
  onToggleMoreTemplates: () => void;
  onApplyTemplate: (template: CategoryTemplate) => void;
  onSelectPresetColor: (hex: string) => void;
  onOpenCustomColor: () => void;
  onChangeCustomColorDraft: (text: string) => void;
  onApplyCustomColor: () => void;
  onOpenIconPicker: () => void;
  onSelectRecentIcon: (recentIcon: string) => void;
  onSelectRootLevel: () => void;
  onSelectChildLevel: () => void;
  onToggleParentPicker: () => void;
  onSelectParentId: (parentId: string) => void;
}

export function CategoryEditorFormPage({
  dialogTitle,
  dialogSubtitle,
  typeLabel,
  isEditing,
  isChild,
  usageCount,
  name,
  nameFocused,
  icon,
  effectiveColor,
  isCustomColor,
  customColorOpen,
  customColorDraft,
  customColorError,
  currentGroupLabel,
  recentIcons,
  quickTemplates,
  moreTemplates,
  moreTemplatesOpen,
  templateKey,
  parentCategory,
  resolvedParent,
  selectableParents,
  selectedParentId,
  parentPickerOpen,
  isDemotingRootWithChildren,
  editingChildCount,
  displayError,
  saving,
  onCancel,
  onPressSave,
  onChangeName,
  onNameFocusChange,
  onToggleMoreTemplates,
  onApplyTemplate,
  onSelectPresetColor,
  onOpenCustomColor,
  onChangeCustomColorDraft,
  onApplyCustomColor,
  onOpenIconPicker,
  onSelectRecentIcon,
  onSelectRootLevel,
  onSelectChildLevel,
  onToggleParentPicker,
  onSelectParentId,
}: CategoryEditorFormPageProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      <View style={[styles.header, { paddingHorizontal: theme.spacing.lg }]}>
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {dialogTitle}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
            {dialogSubtitle}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          disabled={saving}
          onPress={() => {
            Keyboard.dismiss();
            onCancel();
          }}
          hitSlop={10}
          style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: theme.opacity.pressed }]}
        >
          <AppIcon name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: 12 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.previewCard,
            {
              backgroundColor: theme.colors.surfaceSunken,
              borderColor: theme.colors.divider,
              borderRadius: theme.radius.lg,
            },
          ]}
        >
          <View
            style={[
              styles.previewBadge,
              {
                backgroundColor: `${effectiveColor}1F`,
                borderColor: `${effectiveColor}66`,
                borderRadius: theme.radius.full,
              },
            ]}
          >
            <AppIcon name={icon} size={26} color={effectiveColor} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.colors.text, fontSize: 17, fontWeight: theme.fontWeight.semibold }}>
              {name.trim() || '未命名分类'}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 3 }}>
              {typeLabel} · {isChild ? '二级分类' : '一级分类'}
              {resolvedParent ? ` · ${resolvedParent.name}` : ''}
            </Text>
          </View>
          {isEditing && usageCount !== null && usageCount > 0 ? (
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                backgroundColor: theme.colors.actionSubtle,
                borderRadius: theme.radius.full,
                paddingHorizontal: 8,
                paddingVertical: 4,
                fontSize: 10,
                overflow: 'hidden',
              }}
            >
              使用中
            </Text>
          ) : null}
        </View>

        {isEditing && usageCount !== null && usageCount > 0 ? (
          <View
            style={[
              styles.notice,
              {
                backgroundColor: theme.colors.surfaceSunken,
                borderColor: theme.colors.divider,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            <AppIcon name="information-circle-outline" size={16} color={theme.colors.action} />
            <Text style={{ flex: 1, color: theme.colors.textMuted, fontSize: 11, lineHeight: 16 }}>
              已有 <Text style={{ color: theme.colors.textSecondary, fontWeight: theme.fontWeight.semibold }}>{usageCount} 笔</Text>
              账目使用此分类；修改图标和颜色会同步到这些记录。
            </Text>
          </View>
        ) : null}

        {!isEditing && !isChild ? (
          <>
            <Text style={[styles.sectionLabel, { color: theme.colors.textMuted }]}>从模板开始</Text>
            <View style={styles.templateRow}>
              {quickTemplates.map((template) => (
                <TemplateChip
                  key={template.key}
                  template={template}
                  selected={templateKey === template.key}
                  onPress={() => onApplyTemplate(template)}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="更多模板"
                onPress={() => {
                  hapticSelection();
                  onToggleMoreTemplates();
                }}
                style={[
                  styles.templateChip,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radius.md,
                  },
                ]}
              >
                <AppIcon name="ellipsis-horizontal" size={20} color={theme.colors.textMuted} />
                <Text style={{ color: theme.colors.textSecondary, fontSize: 10, marginTop: 3 }}>
                  {moreTemplatesOpen ? '收起' : '更多'}
                </Text>
              </Pressable>
            </View>
            {moreTemplatesOpen ? (
              <View style={[styles.templateRow, { marginTop: theme.spacing.xs }]}>
                {moreTemplates.map((template) => (
                  <TemplateChip
                    key={template.key}
                    template={template}
                    selected={templateKey === template.key}
                    onPress={() => onApplyTemplate(template)}
                  />
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        <View style={styles.nameLabelRow}>
          <Text style={[styles.sectionLabel, { color: theme.colors.textMuted, marginTop: 0 }]}>
            名称
          </Text>
          <Text style={{ color: theme.colors.placeholder, fontSize: 10 }}>
            {name.length}/{MAX_NAME_LENGTH}
          </Text>
        </View>
        <TextInput
          accessibilityLabel="分类名称"
          value={name}
          onChangeText={onChangeName}
          onFocus={() => onNameFocusChange(true)}
          onBlur={() => onNameFocusChange(false)}
          maxLength={MAX_NAME_LENGTH}
          placeholder="输入分类名称"
          placeholderTextColor={theme.colors.placeholder}
          returnKeyType="done"
          onSubmitEditing={onPressSave}
          style={[
            styles.nameInput,
            {
              backgroundColor: theme.colors.surface,
              borderColor: nameFocused ? theme.colors.action : theme.colors.border,
              color: theme.colors.text,
              borderRadius: theme.radius.md,
            },
          ]}
        />

        <Text style={[styles.sectionLabel, { color: theme.colors.textMuted }]}>外观</Text>
        <CategoryEditorAppearanceCard
          isChild={isChild}
          resolvedParent={resolvedParent}
          effectiveColor={effectiveColor}
          isCustomColor={isCustomColor}
          customColorOpen={customColorOpen}
          customColorDraft={customColorDraft}
          customColorError={customColorError}
          icon={icon}
          currentGroupLabel={currentGroupLabel}
          recentIcons={recentIcons}
          onSelectPresetColor={onSelectPresetColor}
          onOpenCustomColor={onOpenCustomColor}
          onChangeCustomColorDraft={onChangeCustomColorDraft}
          onApplyCustomColor={onApplyCustomColor}
          onOpenIconPicker={onOpenIconPicker}
          onSelectRecentIcon={onSelectRecentIcon}
        />

        <CategoryEditorPlacementCard
          isEditing={isEditing}
          isChild={isChild}
          parentCategory={parentCategory}
          resolvedParent={resolvedParent}
          selectableParents={selectableParents}
          selectedParentId={selectedParentId}
          parentPickerOpen={parentPickerOpen}
          isDemotingRootWithChildren={isDemotingRootWithChildren}
          editingChildCount={editingChildCount}
          onSelectRootLevel={onSelectRootLevel}
          onSelectChildLevel={onSelectChildLevel}
          onToggleParentPicker={onToggleParentPicker}
          onSelectParentId={onSelectParentId}
        />

        <Text style={[styles.sectionLabel, { color: theme.colors.textMuted }]}>
          {isEditing ? '记账页当前显示' : '保存后记账页显示'}
        </Text>
        <View
          style={[
            styles.recordPreview,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <View
            style={[
              styles.recordIcon,
              { backgroundColor: `${effectiveColor}1F`, borderRadius: theme.radius.md },
            ]}
          >
            <AppIcon name={icon} size={20} color={effectiveColor} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: theme.fontWeight.semibold }}>
              {name.trim() || '分类名称'}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 10, marginTop: 2 }}>
              {typeLabel} · {isChild ? (resolvedParent?.name ?? '二级分类') : '一级分类'}
            </Text>
          </View>
        </View>

        {displayError ? (
          <View
            style={[
              styles.errorBox,
              {
                backgroundColor: theme.colors.expenseSubtle,
                borderLeftColor: theme.colors.expense,
                borderRadius: theme.radius.sm,
              },
            ]}
          >
            <AppIcon
              name="alert-circle-outline"
              size={15}
              color={theme.colors.expenseTextOnSubtle}
            />
            <Text
              style={{
                color: theme.colors.expenseTextOnSubtle,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: theme.spacing.xs,
                flex: 1,
              }}
            >
              {displayError}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { borderTopColor: theme.colors.divider, paddingHorizontal: theme.spacing.lg },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="取消"
          disabled={saving}
          onPress={() => {
            Keyboard.dismiss();
            onCancel();
          }}
          style={({ pressed }) => [
            styles.footerBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
              opacity: saving ? theme.opacity.disabled : 1,
            },
            pressed && !saving && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}>
            取消
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="保存分类"
          disabled={saving}
          onPress={onPressSave}
          style={({ pressed }) => [
            styles.footerBtn,
            {
              backgroundColor: theme.colors.action,
              borderColor: theme.colors.action,
              borderRadius: theme.radius.md,
              opacity: saving ? theme.opacity.disabled : 1,
            },
            pressed && !saving && { opacity: theme.opacity.pressed },
          ]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={theme.colors.onAction} />
          ) : (
            <Text style={{ color: theme.colors.onAction, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}>
              保存
            </Text>
          )}
        </Pressable>
      </View>
    </>
  );
}

function TemplateChip({
  template,
  selected,
  onPress,
}: {
  template: CategoryTemplate;
  selected: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`模板 ${template.label}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.templateChip,
        {
          backgroundColor: selected ? `${template.color}1F` : theme.colors.surface,
          borderColor: selected ? template.color : theme.colors.border,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <AppIcon name={toCategoryLineIcon(template.icon)} size={20} color={template.color} />
      <Text
        numberOfLines={1}
        style={{
          color: selected ? theme.colors.text : theme.colors.textSecondary,
          fontSize: 10,
          fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
          marginTop: 3,
        }}
      >
        {template.label}
      </Text>
    </Pressable>
  );
}
