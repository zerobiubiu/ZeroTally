/**
 * 约束简报（Workflow B / C）：
 * - 方案 A：主表单聚焦「名称 / 外观 / 归属」，图标选择独立为第二层页面，避免 700+ 图标挤压键盘
 * - 新建态提供模板快捷项；编辑态显示使用中提示与就地层级切换
 * - 键盘避让沿用实测容器高度 + 上下固定区 + 中部弹性滚动区
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { logDebug } from '../../../shared/diagnostics/logger';
import { hapticLight, hapticSelection, hapticWarning } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import {
  isBrandIconName,
  toBrandIconVariant,
  toCategoryLineIcon,
} from '../../../shared/ui/brand-icons';
import {
  CATEGORY_ICON_GROUPS,
  findIconGroupKey,
  getIconDisplayLabel,
  searchIconsInGroups,
} from '../../../shared/ui/icon-catalog';
import { useTheme } from '../../../theme/theme-context';
import { CUSTOM_CATEGORY_COLORS } from '../presets';
import type { Category, CategoryType } from '../types';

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

const ICON_COLS = 5;
const MAX_NAME_LENGTH = 12;

interface CategoryTemplate {
  key: string;
  label: string;
  name: string;
  icon: string;
  color: string;
}

const EXPENSE_QUICK_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'food', label: '餐饮', name: '餐饮美食', icon: 'restaurant-outline', color: '#D97706' },
  { key: 'transport', label: '交通', name: '交通出行', icon: 'bus-outline', color: '#0284C7' },
  { key: 'shopping', label: '购物', name: '日用购物', icon: 'bag-handle-outline', color: '#DB2777' },
  { key: 'housing', label: '居家', name: '居家住房', icon: 'home-outline', color: '#0F766E' },
];

const EXPENSE_MORE_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'medical', label: '医疗', name: '医疗健康', icon: 'medkit-outline', color: '#E11D48' },
  { key: 'fun', label: '娱乐', name: '休闲娱乐', icon: 'game-controller-outline', color: '#7C3AED' },
  { key: 'study', label: '教育', name: '学习教育', icon: 'book-outline', color: '#059669' },
  { key: 'social', label: '人情', name: '人情往来', icon: 'gift-outline', color: '#D97706' },
  {
    key: 'other',
    label: '其他',
    name: '其他支出',
    icon: 'ellipsis-horizontal-circle-outline',
    color: '#5C6479',
  },
];

const INCOME_QUICK_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'salary', label: '工资', name: '职业薪酬', icon: 'briefcase-outline', color: '#059669' },
  { key: 'invest', label: '理财', name: '理财收益', icon: 'trending-up-outline', color: '#0F766E' },
  { key: 'redpacket', label: '红包', name: '红包礼金', icon: 'mail-open-outline', color: '#E11D48' },
  { key: 'refund', label: '报销', name: '退款报销', icon: 'return-down-back-outline', color: '#0284C7' },
];

const INCOME_MORE_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'parttime', label: '兼职', name: '兼职劳务', icon: 'laptop-outline', color: '#7C3AED' },
  { key: 'interest', label: '利息', name: '存款利息', icon: 'mci:piggy-bank-outline', color: '#0F766E' },
  { key: 'family', label: '家人', name: '家人给付', icon: 'mci:heart-multiple-outline', color: '#DB2777' },
  {
    key: 'other_income',
    label: '其他',
    name: '其他收入',
    icon: 'add-circle-outline',
    color: '#5C6479',
  },
];

function chunkItems<T>(items: readonly T[], cols: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }
  return rows;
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

  const activeGroup = useMemo(
    () => CATEGORY_ICON_GROUPS.find((g) => g.key === activeGroupKey) ?? CATEGORY_ICON_GROUPS[0]!,
    [activeGroupKey]
  );

  const isSearchingIcons = iconSearch.trim().length > 0;
  const visibleIcons = useMemo(
    () =>
      isSearchingIcons
        ? searchIconsInGroups(CATEGORY_ICON_GROUPS, iconSearch)
        : activeGroup.icons,
    [activeGroup.icons, iconSearch, isSearchingIcons]
  );
  const iconRows = useMemo(() => chunkItems(visibleIcons, ICON_COLS), [visibleIcons]);

  if (!visible) {
    return null;
  }

  const effectiveColor = isChild && resolvedParent ? resolvedParent.color : color;
  const displayError = error ?? localError;
  const isDemotingRootWithChildren =
    Boolean(editingCategory && editingCategory.parentId === null) &&
    isChild &&
    editingChildCount > 0;
  const currentIconLabel = getIconDisplayLabel(pendingIcon);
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

  const renderIconPicker = () => (
    <>
      <View style={[styles.header, { paddingHorizontal: theme.spacing.lg }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回分类编辑"
          onPress={() => setStep('form')}
          hitSlop={8}
          style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: theme.opacity.pressed }]}
        >
          <AppIcon name="chevron-back" size={22} color={theme.colors.textSecondary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            选择图标
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
            {typeLabel} · 当前：{currentIconLabel}
          </Text>
        </View>
        <View
          style={[
            styles.currentIconTile,
            { backgroundColor: `${effectiveColor}1F`, borderRadius: theme.radius.md },
          ]}
        >
          <AppIcon name={pendingIcon} size={20} color={effectiveColor} />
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

      <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xs }}>
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <AppIcon name="search-outline" size={15} color={theme.colors.textMuted} />
          <TextInput
            accessibilityLabel="搜索分类图标"
            value={iconSearch}
            onChangeText={setIconSearch}
            placeholder="搜索图标或品牌，如 咖啡 / 麦当劳 / 车"
            placeholderTextColor={theme.colors.placeholder}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.colors.text }]}
          />
          {iconSearch.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空图标搜索"
              onPress={() => setIconSearch('')}
              hitSlop={8}
            >
              <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
            </Pressable>
          ) : null}
        </View>

        {!isSearchingIcons ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="选择图标主题"
            onPress={() => {
              hapticSelection();
              setGroupPickerOpen((v) => !v);
            }}
            style={[
              styles.groupSelector,
              {
                backgroundColor: groupPickerOpen ? theme.colors.actionSubtle : theme.colors.surface,
                borderColor: groupPickerOpen ? theme.colors.action : theme.colors.border,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            <Text
              style={{
                flex: 1,
                color: groupPickerOpen
                  ? theme.colors.actionTextOnSubtle
                  : theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {activeGroup.label}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
              {activeGroup.icons.length} 个
            </Text>
            <AppIcon
              name={groupPickerOpen ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={theme.colors.textMuted}
            />
          </Pressable>
        ) : (
          <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: theme.spacing.sm }}>
            找到 {visibleIcons.length} 个匹配图标
          </Text>
        )}

        {groupPickerOpen && !isSearchingIcons ? (
          <View style={styles.groupGrid}>
            {CATEGORY_ICON_GROUPS.map((group) => {
              const selected = group.key === activeGroup.key;
              return (
                <Pressable
                  key={group.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    hapticSelection();
                    setActiveGroupKey(group.key);
                    setGroupPickerOpen(false);
                  }}
                  style={[
                    styles.groupChip,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSubtle
                        : theme.colors.surface,
                      borderColor: selected ? theme.colors.action : theme.colors.border,
                      borderRadius: theme.radius.full,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected
                        ? theme.colors.actionTextOnSubtle
                        : theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: selected
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
                    }}
                  >
                    {group.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: 12 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.iconGrid,
            { backgroundColor: theme.colors.surface, borderRadius: theme.radius.md },
          ]}
        >
          {iconRows.length === 0 ? (
            <View style={styles.emptyIcons}>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                未找到匹配图标，换个关键词试试
              </Text>
            </View>
          ) : (
            iconRows.map((row, rowIndex) => (
              <View key={rowIndex} style={styles.iconGridRow}>
                {row.map((baseIconName) => {
                  const isBrand = isBrandIconName(baseIconName);
                  const candidateName = isBrand
                    ? toBrandIconVariant(baseIconName, 'outline')
                    : baseIconName;
                  const selected = candidateName === pendingIcon;
                  const label = getIconDisplayLabel(baseIconName);

                  return (
                    <Pressable
                      key={baseIconName}
                      accessibilityRole="button"
                      accessibilityLabel={`图标 ${label}`}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        hapticSelection();
                        setPendingIcon(candidateName);
                      }}
                      style={({ pressed }) => [
                        isBrand ? styles.brandIconCell : styles.iconCell,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSubtle
                            : 'transparent',
                          borderColor: selected ? effectiveColor : 'transparent',
                          borderWidth: selected ? theme.borderWidth.focus : 0,
                          borderRadius: theme.radius.md,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon
                        name={candidateName}
                        size={isBrand ? 20 : 22}
                        color={selected ? effectiveColor : theme.colors.textSecondary}
                        styleOverride={isBrand ? 'outline' : undefined}
                      />
                      {isBrand ? (
                        <Text
                          numberOfLines={1}
                          style={{
                            color: selected ? theme.colors.text : theme.colors.textMuted,
                            fontSize: 9,
                            marginTop: 2,
                          }}
                        >
                          {label}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
                {row.length < ICON_COLS
                  ? Array.from({ length: ICON_COLS - row.length }).map((_, padIndex) => (
                      <View key={`pad_${padIndex}`} style={styles.iconCell} />
                    ))
                  : null}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          { borderTopColor: theme.colors.divider, paddingHorizontal: theme.spacing.lg },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回分类编辑"
          onPress={() => setStep('form')}
          style={({ pressed }) => [
            styles.footerBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}>
            取消
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`使用图标 ${currentIconLabel}`}
          onPress={confirmIcon}
          style={({ pressed }) => [
            styles.footerBtn,
            { backgroundColor: theme.colors.action, borderColor: theme.colors.action, borderRadius: theme.radius.md },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.onAction, fontSize: theme.fontSize.base, fontWeight: theme.fontWeight.semibold }}
          >
            使用「{currentIconLabel}」
          </Text>
        </Pressable>
      </View>
    </>
  );

  const renderForm = () => (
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
                  onPress={() => applyTemplate(template)}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="更多模板"
                onPress={() => {
                  hapticSelection();
                  setMoreTemplatesOpen((v) => !v);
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
                    onPress={() => applyTemplate(template)}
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
          onChangeText={(text) => {
            setName(text);
            setTemplateKey(null);
            clearError();
          }}
          onFocus={() => setNameFocused(true)}
          onBlur={() => setNameFocused(false)}
          maxLength={MAX_NAME_LENGTH}
          placeholder="输入分类名称"
          placeholderTextColor={theme.colors.placeholder}
          returnKeyType="done"
          onSubmitEditing={handlePressSave}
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
                        setColor(hex);
                        setTemplateKey(null);
                        setCustomColorOpen(false);
                        setCustomColorError(null);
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
                    style={{ flex: 1, color: theme.colors.textMuted, fontSize: 11 }}
                  >
                    {isCustomColor ? effectiveColor.toUpperCase() : '自定义颜色'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="自定义颜色"
                    onPress={openCustomColor}
                    hitSlop={6}
                  >
                    <Text style={{ color: theme.colors.action, fontSize: 11, fontWeight: theme.fontWeight.semibold }}>
                      编辑 ›
                    </Text>
                  </Pressable>
                </View>
                {customColorOpen ? (
                  <View style={styles.customInputRow}>
                    <TextInput
                      accessibilityLabel="自定义颜色十六进制值"
                      value={customColorDraft}
                      onChangeText={(text) => {
                        setCustomColorDraft(text);
                        if (customColorError) {
                          setCustomColorError(null);
                        }
                      }}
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
                      onPress={applyCustomColor}
                      style={[
                        styles.customApply,
                        { backgroundColor: theme.colors.action, borderRadius: theme.radius.sm },
                      ]}
                    >
                      <Text style={{ color: theme.colors.onAction, fontSize: 11, fontWeight: theme.fontWeight.semibold }}>
                        应用
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
                {customColorError ? (
                  <Text style={{ color: theme.colors.expense, fontSize: 10, marginTop: 4 }}>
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
                <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
                  跟随所属一级{resolvedParent ? `「${resolvedParent.name}」` : ''}
                </Text>
              </View>
            </View>
          )}

          <View style={[styles.appearanceDivider, { backgroundColor: theme.colors.divider }]} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="更换图标"
            onPress={openIconPicker}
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
              <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: theme.fontWeight.semibold }}>
                {getIconDisplayLabel(icon)}
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 10, marginTop: 2 }}>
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
                          setIcon(recentIcon);
                          setPendingIcon(recentIcon);
                          setTemplateKey(null);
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

        <View
          style={[
            styles.placementCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
          ]}
        >
          <View style={styles.placementLine}>
            <AppIcon name="swap-vertical-outline" size={16} color={theme.colors.textMuted} />
            <Text style={{ flex: 1, color: theme.colors.textSecondary, fontSize: 12 }}>归属</Text>
            {isEditing ? (
              <View
                style={[
                  styles.segmented,
                  { backgroundColor: theme.colors.surfaceGrouped, borderRadius: theme.radius.sm },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="一级分类"
                  onPress={handleSelectRootLevel}
                  style={[
                    styles.segment,
                    !isChild && {
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.radius.sm - 2,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: !isChild ? theme.colors.text : theme.colors.textMuted,
                      fontSize: 11,
                      fontWeight: !isChild ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    一级
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="二级分类"
                  onPress={handleSelectChildLevel}
                  style={[
                    styles.segment,
                    isChild && {
                      backgroundColor: theme.colors.surface,
                      borderRadius: theme.radius.sm - 2,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isChild ? theme.colors.text : theme.colors.textMuted,
                      fontSize: 11,
                      fontWeight: isChild ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    二级
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
                {parentCategory ? `${parentCategory.name} 下` : '一级分类'}
              </Text>
            )}
          </View>

          {isEditing && isChild ? (
            <>
              <View style={[styles.placementDivider, { backgroundColor: theme.colors.divider }]} />
              <View style={styles.placementLine}>
                <Text style={{ flex: 1, color: theme.colors.textMuted, fontSize: 11 }}>
                  所属一级
                </Text>
                <Text style={{ color: theme.colors.text, fontSize: 12, fontWeight: theme.fontWeight.semibold }}>
                  {resolvedParent?.name ?? '未选择'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="更换所属一级分类"
                  onPress={() => {
                    hapticSelection();
                    setParentPickerOpen((v) => !v);
                  }}
                  hitSlop={6}
                >
                  <Text style={{ color: theme.colors.action, fontSize: 11, fontWeight: theme.fontWeight.semibold }}>
                    更换 ›
                  </Text>
                </Pressable>
              </View>
              {parentPickerOpen ? (
                <View style={styles.parentGrid}>
                  {selectableParents.map((root) => {
                    const selected = root.id === selectedParentId;
                    return (
                      <Pressable
                        key={root.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          hapticSelection();
                          setSelectedParentId(root.id);
                          clearError();
                        }}
                        style={[
                          styles.parentChip,
                          {
                            backgroundColor: selected ? `${root.color}1F` : theme.colors.surface,
                            borderColor: selected ? root.color : theme.colors.border,
                            borderRadius: theme.radius.full,
                          },
                        ]}
                      >
                        <AppIcon
                          name={toCategoryLineIcon(root.icon)}
                          size={14}
                          color={selected ? root.color : theme.colors.textMuted}
                        />
                        <Text
                          numberOfLines={1}
                          style={{
                            color: selected ? theme.colors.text : theme.colors.textSecondary,
                            fontSize: theme.fontSize.xs,
                            fontWeight: selected
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                          }}
                        >
                          {root.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {isDemotingRootWithChildren && resolvedParent ? (
                <View
                  style={[
                    styles.infoTip,
                    {
                      backgroundColor: theme.colors.warningSubtle,
                      borderRadius: theme.radius.sm,
                    },
                  ]}
                >
                  <AppIcon
                    name="information-circle-outline"
                    size={14}
                    color={theme.colors.warningTextOnSubtle}
                  />
                  <Text
                    style={{
                      flex: 1,
                      color: theme.colors.warningTextOnSubtle,
                      fontSize: 11,
                      lineHeight: 16,
                    }}
                  >
                    转为二级后，其下 {editingChildCount} 个子分类将一并归入「{resolvedParent.name}」下
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}
        </View>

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
          onPress={handlePressSave}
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

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (saving) {
          return;
        }
        if (step === 'icon') {
          setStep('form');
          return;
        }
        Keyboard.dismiss();
        onCancel();
      }}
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
          onPress={() => {
            if (saving) {
              return;
            }
            if (step === 'icon') {
              setStep('form');
              return;
            }
            Keyboard.dismiss();
            onCancel();
          }}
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
          {step === 'icon' ? renderIconPicker() : renderForm()}
        </View>
      </View>
    </Modal>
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

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 16,
    paddingBottom: 8,
  },
  headerIconBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderWidth: 1,
  },
  previewBadge: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderWidth: 1,
    marginTop: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 14,
    marginBottom: 8,
  },
  templateRow: {
    flexDirection: 'row',
    gap: 8,
  },
  templateChip: {
    flex: 1,
    minHeight: 64,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  nameLabelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  nameInput: {
    height: 46,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 15,
    textAlignVertical: 'center',
  },
  appearanceCard: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  appearanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  appearanceLabel: {
    width: 32,
    fontSize: 11,
  },
  colorRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  colorOuter: {
    width: 28,
    height: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 20,
    height: 20,
  },
  customColorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  customSwatch: {
    width: 22,
    height: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  customInput: {
    flex: 1,
    height: 34,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 12,
  },
  customApply: {
    height: 34,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appearanceDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recentRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
  },
  recentCell: {
    width: 34,
    height: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  recordIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTile: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placementCard: {
    borderWidth: 1,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  placementLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 30,
  },
  placementDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
  },
  segment: {
    minWidth: 44,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  parentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  parentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  infoTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    marginTop: 8,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
    marginTop: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingBottom: 12,
  },
  footerBtn: {
    flex: 1,
    height: 46,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  currentIconTile: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    height: 40,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 13,
    textAlignVertical: 'center',
  },
  groupSelector: {
    height: 34,
    borderWidth: 1,
    marginTop: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  groupChip: {
    minHeight: 30,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  iconGrid: {
    padding: 8,
    gap: 4,
  },
  iconGridRow: {
    flexDirection: 'row',
    gap: 4,
  },
  iconCell: {
    flex: 1,
    height: 46,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandIconCell: {
    flex: 1,
    minHeight: 54,
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcons: {
    paddingVertical: 22,
    alignItems: 'center',
  },
});