/**
 * 约束简报（Workflow B / C）：
 * - 方案 A：主表单聚焦「名称 / 外观 / 归属」，图标选择独立为第二层页面，避免 700+ 图标挤压键盘
 * - 新建态提供模板快捷项；编辑态显示使用中提示与就地层级切换
 * - 键盘避让沿用实测容器高度 + 上下固定区 + 中部弹性滚动区
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { logDebug } from '../../../shared/diagnostics/logger';
import { hapticLight, hapticSelection, hapticWarning } from '../../../shared/haptics/haptics';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { CATEGORY_ICON_GROUPS, findIconGroupKey } from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import { CUSTOM_CATEGORY_COLORS } from '../presets';
import type { Category, CategoryType } from '../types';
import { CategoryEditorFormPage } from './CategoryEditorFormPage';
import { CategoryEditorIconPage } from './CategoryEditorIconPage';
import {
  categoryEditorStyles as styles,
  EXPENSE_MORE_TEMPLATES,
  EXPENSE_QUICK_TEMPLATES,
  INCOME_MORE_TEMPLATES,
  INCOME_QUICK_TEMPLATES,
  MAX_NAME_LENGTH,
  type CategoryTemplate,
} from './CategoryEditorStyles';

export interface CategoryEditorDialogProps {
  visible: boolean;
  type: CategoryType;
  /** 非空时表示编辑已有分类；为空时表示新增 */
  editingCategory: Category | null;
  /** 初始所属一级分类；一级分类时为 null */
  parentCategory: Category | null;
  /** 同类型全部启用中的一级分类，供编辑态层级切换与换父级挑选 */
  availableRoots: readonly Category[];
  /** 若正在编辑一级分类，其当前下属子分类数量（转为二级时提示将一并归入目标一级下） */
  editingChildCount?: number;
  /** 编辑态：该分类树关联的历史账目数量，用于提示修改影响范围 */
  usageCount?: number | null;
  /** 最近使用过的分类图标（持久化于 app_settings） */
  recentIcons?: readonly string[];
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (values: {
    name: string;
    icon: string;
    color: string;
    parentId: string | null;
  }) => void;
}

export function CategoryEditorDialog({
  visible,
  type,
  editingCategory,
  parentCategory,
  availableRoots,
  editingChildCount = 0,
  usageCount = null,
  recentIcons = [],
  saving,
  error,
  onCancel,
  onSave,
}: CategoryEditorDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const isEditing = Boolean(editingCategory);
  const typeLabel = type === 'income' ? '收入' : '支出';
  const defaultIcon = toCategoryLineIcon(
    editingCategory?.icon ?? parentCategory?.icon ?? (type === 'income' ? 'cash-outline' : 'restaurant-outline')
  );
  const defaultColor =
    editingCategory?.color ??
    parentCategory?.color ??
    (type === 'income' ? '#059669' : CUSTOM_CATEGORY_COLORS[0] ?? '#D97706');
  const initialParentId = editingCategory
    ? editingCategory.parentId
    : (parentCategory?.id ?? null);

  const sessionKey = visible
    ? `${editingCategory?.id ?? 'new'}|${parentCategory?.id ?? 'root'}|${type}`
    : 'closed';
  const [lastKey, setLastKey] = useState(sessionKey);
  const [step, setStep] = useState<'form' | 'icon'>('form');
  const [name, setName] = useState(editingCategory?.name ?? '');
  const [icon, setIcon] = useState(defaultIcon);
  const [color, setColor] = useState(defaultColor);
  const [selectedParentId, setSelectedParentId] = useState<string | null>(initialParentId);
  const [parentPickerOpen, setParentPickerOpen] = useState(false);
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [moreTemplatesOpen, setMoreTemplatesOpen] = useState(false);
  const [templateKey, setTemplateKey] = useState<string | null>(null);
  const [customColorOpen, setCustomColorOpen] = useState(false);
  const [customColorDraft, setCustomColorDraft] = useState('');
  const [customColorError, setCustomColorError] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);
  const [activeGroupKey, setActiveGroupKey] = useState(() =>
    findIconGroupKey(CATEGORY_ICON_GROUPS, defaultIcon)
  );
  const [pendingIcon, setPendingIcon] = useState(defaultIcon);
  const [iconSearch, setIconSearch] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const [containerHeight, setContainerHeight] = useState(windowHeight);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  if (sessionKey !== lastKey) {
    setLastKey(sessionKey);
    if (visible) {
      setStep('form');
      setName(editingCategory?.name ?? '');
      setIcon(defaultIcon);
      setColor(defaultColor);
      setSelectedParentId(initialParentId);
      setParentPickerOpen(false);
      setGroupPickerOpen(false);
      setMoreTemplatesOpen(false);
      setTemplateKey(null);
      setCustomColorOpen(false);
      setCustomColorDraft('');
      setCustomColorError(null);
      setNameFocused(false);
      setActiveGroupKey(findIconGroupKey(CATEGORY_ICON_GROUPS, defaultIcon));
      setPendingIcon(defaultIcon);
      setIconSearch('');
      setLocalError(null);
      setKeyboardHeight(0);
    }
  }

  useEffect(() => {
    if (!visible) {
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(h);
      logDebug('categories', 'category_editor_keyboard_show', '分类编辑弹窗键盘弹出', {
        keyboardHeight: h,
        windowHeight,
      });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      logDebug('categories', 'category_editor_keyboard_hide', '分类编辑弹窗键盘收起');
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible, windowHeight]);

  const selectableParents = useMemo(
    () => availableRoots.filter((r) => !r.isArchived && r.id !== editingCategory?.id),
    [availableRoots, editingCategory?.id]
  );

  const isOnlyActiveRoot =
    Boolean(editingCategory && editingCategory.parentId === null && !editingCategory.isArchived) &&
    availableRoots.filter((r) => !r.isArchived).length <= 1;
  const canBeChild = selectableParents.length > 0 && !isOnlyActiveRoot;

  const isChild = selectedParentId !== null;

  const resolvedParent = useMemo(() => {
    if (!selectedParentId) {
      return null;
    }
    return (
      selectableParents.find((r) => r.id === selectedParentId) ??
      (parentCategory?.id === selectedParentId ? parentCategory : null)
    );
  }, [parentCategory, selectableParents, selectedParentId]);

  if (!visible) {
    return null;
  }

  const effectiveColor = isChild && resolvedParent ? resolvedParent.color : color;
  const displayError = error ?? localError;
  const isDemotingRootWithChildren =
    Boolean(editingCategory && editingCategory.parentId === null) &&
    isChild &&
    editingChildCount > 0;
  const currentGroupLabel =
    CATEGORY_ICON_GROUPS.find((g) => g.key === findIconGroupKey(CATEGORY_ICON_GROUPS, icon))
      ?.label ?? '';

  const dialogTitle = isEditing ? '编辑分类' : `新建${typeLabel}分类`;
  const dialogSubtitle = isEditing
    ? `${typeLabel} · ${isChild ? '二级分类' : '一级分类'}${resolvedParent ? ` · ${resolvedParent.name}` : ''}`
    : `${typeLabel} · 图标与配色会实时预览`;
  const quickTemplates = type === 'income' ? INCOME_QUICK_TEMPLATES : EXPENSE_QUICK_TEMPLATES;
  const moreTemplates = type === 'income' ? INCOME_MORE_TEMPLATES : EXPENSE_MORE_TEMPLATES;

  const effectiveContainerHeight = containerHeight > 0 ? containerHeight : windowHeight;
  const osResizedDelta = Math.max(0, windowHeight - effectiveContainerHeight);
  const extraBottomForKeyboard = Math.max(0, keyboardHeight - osResizedDelta);
  const topSafe =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;
  const bottomPadding =
    extraBottomForKeyboard > 0
      ? extraBottomForKeyboard + 12
      : Math.max(insets.bottom, 16) + 12;
  const availableHeight = Math.max(320, effectiveContainerHeight - topSafe - bottomPadding - 16);
  const dialogMaxHeight = Math.min(availableHeight, 760);

  const clearError = () => {
    if (localError) {
      setLocalError(null);
    }
  };

  const isCustomColor = !CUSTOM_CATEGORY_COLORS.some(
    (preset) => preset.toLowerCase() === effectiveColor.toLowerCase()
  );

  const openCustomColor = () => {
    hapticSelection();
    setCustomColorDraft(effectiveColor);
    setCustomColorError(null);
    setCustomColorOpen(true);
  };

  const applyCustomColor = () => {
    const hex = customColorDraft.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
      setCustomColorError('请输入 #RRGGBB 格式的颜色');
      return;
    }
    hapticSelection();
    setColor(hex.toUpperCase());
    setTemplateKey(null);
    setCustomColorOpen(false);
    setCustomColorError(null);
  };

  const applyTemplate = (template: CategoryTemplate) => {
    hapticSelection();
    setCustomColorOpen(false);
    setCustomColorError(null);
    setTemplateKey(template.key);
    setName(template.name);
    setIcon(toCategoryLineIcon(template.icon));
    setColor(template.color);
    setPendingIcon(toCategoryLineIcon(template.icon));
    clearError();
  };

  const openIconPicker = () => {
    Keyboard.dismiss();
    hapticSelection();
    setPendingIcon(icon);
    setIconSearch('');
    setGroupPickerOpen(false);
    setActiveGroupKey(findIconGroupKey(CATEGORY_ICON_GROUPS, icon));
    setStep('icon');
  };

  const confirmIcon = () => {
    hapticSelection();
    setIcon(pendingIcon);
    setTemplateKey(null);
    setStep('form');
    clearError();
  };

  const handleSelectRootLevel = () => {
    if (!isEditing) {
      return;
    }
    hapticSelection();
    setSelectedParentId(null);
    setParentPickerOpen(false);
    clearError();
  };

  const handleSelectChildLevel = () => {
    if (!isEditing) {
      return;
    }
    if (isChild) {
      setParentPickerOpen(true);
      return;
    }
    if (!canBeChild) {
      hapticWarning();
      setLocalError(
        isOnlyActiveRoot
          ? `至少需要保留一个启用的${typeLabel}一级分类`
          : '暂无可选的上级一级分类'
      );
      return;
    }
    hapticSelection();
    const fallbackParent =
      (initialParentId && selectableParents.some((p) => p.id === initialParentId)
        ? initialParentId
        : selectableParents[0]?.id) ?? null;
    setSelectedParentId(fallbackParent);
    setParentPickerOpen(true);
    clearError();
  };

  const handlePressSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      hapticWarning();
      setLocalError('请输入分类名称');
      return;
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      hapticWarning();
      setLocalError(`分类名称不能超过 ${MAX_NAME_LENGTH} 个字符`);
      return;
    }
    if (isChild && !resolvedParent) {
      hapticWarning();
      setLocalError('请选择所属的一级分类');
      return;
    }
    Keyboard.dismiss();
    setLocalError(null);
    hapticLight();
    onSave({
      name: trimmed,
      icon,
      color: effectiveColor,
      parentId: isChild ? (resolvedParent?.id ?? null) : null,
    });
  };

  const handleRequestDismiss = () => {
    if (saving) {
      return;
    }
    if (step === 'icon') {
      setStep('form');
      return;
    }
    Keyboard.dismiss();
    onCancel();
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestDismiss}
    >
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0 && Math.abs(h - containerHeight) > 1) {
            setContainerHeight(h);
          }
        }}
        style={[
          styles.backdrop,
          {
            backgroundColor: theme.colors.scrim,
            paddingTop: topSafe + 8,
            paddingBottom: bottomPadding,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭分类编辑"
          onPress={handleRequestDismiss}
          style={StyleSheet.absoluteFill}
        />

        <View
          style={[
            styles.dialog,
            theme.elevation.floating,
            {
              maxHeight: dialogMaxHeight,
              backgroundColor: theme.colors.surfaceRaised,
              borderColor: theme.colors.border,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.lg,
            },
          ]}
        >
          {step === 'icon' ? (
            <CategoryEditorIconPage
              typeLabel={typeLabel}
              pendingIcon={pendingIcon}
              effectiveColor={effectiveColor}
              saving={saving}
              iconSearch={iconSearch}
              activeGroupKey={activeGroupKey}
              groupPickerOpen={groupPickerOpen}
              onBack={() => setStep('form')}
              onCancel={onCancel}
              onChangeSearch={setIconSearch}
              onToggleGroupPicker={() => setGroupPickerOpen((v) => !v)}
              onSelectGroup={(groupKey) => {
                setActiveGroupKey(groupKey);
                setGroupPickerOpen(false);
              }}
              onSelectPendingIcon={setPendingIcon}
              onConfirm={confirmIcon}
            />
          ) : (
            <CategoryEditorFormPage
              dialogTitle={dialogTitle}
              dialogSubtitle={dialogSubtitle}
              typeLabel={typeLabel}
              isEditing={isEditing}
              isChild={isChild}
              usageCount={usageCount}
              name={name}
              nameFocused={nameFocused}
              icon={icon}
              effectiveColor={effectiveColor}
              isCustomColor={isCustomColor}
              customColorOpen={customColorOpen}
              customColorDraft={customColorDraft}
              customColorError={customColorError}
              currentGroupLabel={currentGroupLabel}
              recentIcons={recentIcons}
              quickTemplates={quickTemplates}
              moreTemplates={moreTemplates}
              moreTemplatesOpen={moreTemplatesOpen}
              templateKey={templateKey}
              parentCategory={parentCategory}
              resolvedParent={resolvedParent}
              selectableParents={selectableParents}
              selectedParentId={selectedParentId}
              parentPickerOpen={parentPickerOpen}
              isDemotingRootWithChildren={isDemotingRootWithChildren}
              editingChildCount={editingChildCount}
              displayError={displayError}
              saving={saving}
              onCancel={onCancel}
              onPressSave={handlePressSave}
              onChangeName={(text) => {
                setName(text);
                setTemplateKey(null);
                clearError();
              }}
              onNameFocusChange={setNameFocused}
              onToggleMoreTemplates={() => setMoreTemplatesOpen((v) => !v)}
              onApplyTemplate={applyTemplate}
              onSelectPresetColor={(hex) => {
                setColor(hex);
                setTemplateKey(null);
                setCustomColorOpen(false);
                setCustomColorError(null);
              }}
              onOpenCustomColor={openCustomColor}
              onChangeCustomColorDraft={(text) => {
                setCustomColorDraft(text);
                if (customColorError) {
                  setCustomColorError(null);
                }
              }}
              onApplyCustomColor={applyCustomColor}
              onOpenIconPicker={openIconPicker}
              onSelectRecentIcon={(recentIcon) => {
                setIcon(recentIcon);
                setPendingIcon(recentIcon);
                setTemplateKey(null);
              }}
              onSelectRootLevel={handleSelectRootLevel}
              onSelectChildLevel={handleSelectChildLevel}
              onToggleParentPicker={() => setParentPickerOpen((v) => !v)}
              onSelectParentId={(parentId) => {
                setSelectedParentId(parentId);
                clearError();
              }}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}
