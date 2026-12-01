/**
 * 约束简报（Workflow B / C）：
 * - 新建态回归经典简洁表单：只聚焦名称、颜色（仅一级）与图标选择，绝不混入层级切换选项干扰新建流程
 * - 编辑态提供按需展开的层级切换按钮：一级分类可点「转为二级分类」再挑目标上级，二级分类可点「转为一级分类」或「更换上级」
 * - 键盘避让加固：沿用实测容器高度与键盘高度差值去重 + 上下固定区 + 中部弹性滚动区，杜绝 Android 透明 Modal 键盘错位
 * - 商业 App 矢量图标支持全彩 / 线框双模式切换与 340+ 图标中英文搜索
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
  saving,
  error,
  onCancel,
  onSave,
}: CategoryEditorDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const isEditing = Boolean(editingCategory);
  // 分类图标恒线框：存量全彩 brand: 数据在此归一为 brand-line:，保存与展示均使用线框变体
  const defaultIcon = toCategoryLineIcon(
    editingCategory?.icon ?? parentCategory?.icon ?? 'restaurant-outline'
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
  const [name, setName] = useState(editingCategory?.name ?? '');
  const [icon, setIcon] = useState(defaultIcon);
  const [color, setColor] = useState(defaultColor);
  const [selectedParentId, setSelectedParentId] = useState<string | null>(initialParentId);
  /** 编辑态点击「转为二级分类 / 更换所属一级」后展开的目标上级选择器 */
  const [parentPickerOpen, setParentPickerOpen] = useState(false);
  const [activeGroupKey, setActiveGroupKey] = useState(() =>
    findIconGroupKey(CATEGORY_ICON_GROUPS, defaultIcon)
  );
  const [iconSearch, setIconSearch] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  // 键盘与容器高度精确联动（零双倍垫高、零超限溢出）
  const [containerHeight, setContainerHeight] = useState(windowHeight);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  if (sessionKey !== lastKey) {
    setLastKey(sessionKey);
    if (visible) {
      setName(editingCategory?.name ?? '');
      setIcon(defaultIcon);
      setColor(defaultColor);
      setSelectedParentId(initialParentId);
      setParentPickerOpen(false);
      setActiveGroupKey(findIconGroupKey(CATEGORY_ICON_GROUPS, defaultIcon));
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

  // 可作为目标上级的启用一级分类（排除正在编辑的自身）
  const selectableParents = useMemo(
    () => availableRoots.filter((r) => !r.isArchived && r.id !== editingCategory?.id),
    [availableRoots, editingCategory?.id]
  );

  // 是否允许切换到二级分类：必须存在至少 1 个可选目标一级，且不能将最后一个启用的一级分类降级
  const isOnlyActiveRoot =
    Boolean(editingCategory && editingCategory.parentId === null && !editingCategory.isArchived) &&
    availableRoots.filter((r) => !r.isArchived).length <= 1;
  const canBeChild = selectableParents.length > 0 && !isOnlyActiveRoot;

  const isChild = selectedParentId !== null;
  const originallyChild = Boolean(editingCategory?.parentId);
  const levelChanged = isEditing && selectedParentId !== initialParentId;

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

  const dialogTitle = editingCategory
    ? `编辑「${editingCategory.name}」`
    : parentCategory
      ? `添加「${parentCategory.name}」子分类`
      : `新增${type === 'income' ? '收入' : '支出'}分类`;

  // 若 Android adjustResize 已收缩 Modal 根容器高度，则扣减差值避免双倍垫高；Edge-to-Edge 未收缩时补齐精确键盘高度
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
  const availableHeight = Math.max(260, effectiveContainerHeight - topSafe - bottomPadding - 16);
  const dialogMaxHeight = Math.min(availableHeight, 640);

  /** 编辑态点击层级切换主按钮：一级 ⇄ 二级 */
  const handleToggleEditLevel = () => {
    if (!editingCategory) {
      return;
    }
    if (isChild) {
      // 当前为二级（或已待转为二级） -> 转为一级（或撤销降级）
      hapticSelection();
      setSelectedParentId(null);
      setParentPickerOpen(false);
      if (localError) {
        setLocalError(null);
      }
      return;
    }

    // 当前为一级 -> 尝试转为二级
    if (!canBeChild) {
      hapticWarning();
      setLocalError(
        isOnlyActiveRoot
          ? `至少需要保留一个启用的${type === 'expense' ? '支出' : '收入'}一级分类`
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
    setParentPickerOpen(!originallyChild);
    if (localError) {
      setLocalError(null);
    }
  };

  const handlePressSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      hapticWarning();
      setLocalError('请输入分类名称');
      return;
    }
    if (trimmed.length > 12) {
      hapticWarning();
      setLocalError('分类名称不能超过 12 个字符');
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

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!saving) {
          Keyboard.dismiss();
          onCancel();
        }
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
          accessibilityLabel="取消编辑分类"
          onPress={() => {
            if (!saving) {
              Keyboard.dismiss();
              onCancel();
            }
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
              padding: theme.spacing.lg,
            },
          ]}
        >
          {/* 顶部固定区：标题栏 + 实时预览与名称输入（绝不被键盘挤压错位） */}
          <View style={styles.fixedSection}>
            <View style={styles.headerRow}>
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {dialogTitle}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭"
                disabled={saving}
                onPress={() => {
                  Keyboard.dismiss();
                  onCancel();
                }}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.closeBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="close" size={20} color={theme.colors.textMuted} />
              </Pressable>
            </View>

            <View style={[styles.nameRow, { marginTop: theme.spacing.md, gap: theme.spacing.sm }]}>
              <View
                style={[
                  styles.previewBadge,
                  {
                    backgroundColor: `${effectiveColor}1F`,
                    borderColor: effectiveColor,
                    borderWidth: theme.borderWidth.hairline,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <AppIcon name={toCategoryLineIcon(icon)} size={22} color={effectiveColor} />
              </View>
              <TextInput
                accessibilityLabel="分类名称"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (localError) {
                    setLocalError(null);
                  }
                }}
                maxLength={12}
                placeholder="输入分类名称（最多 12 字）"
                placeholderTextColor={theme.colors.textMuted}
                returnKeyType="done"
                onSubmitEditing={handlePressSave}
                style={[
                  styles.nameInput,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                    borderRadius: theme.radius.md,
                    fontSize: theme.fontSize.base,
                  },
                ]}
              />
            </View>
          </View>

          {/* 中部自适应滚动区：选色（仅一级） + 图标搜索与网格 */}
          <ScrollView
            style={styles.middleScroll}
            contentContainerStyle={{ paddingTop: theme.spacing.md, paddingBottom: theme.spacing.xs }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            bounces={false}
          >
            {/* 一级分类支持选色，二级分类自动继承所属一级颜色 */}
            {!isChild ? (
              <View style={{ marginBottom: theme.spacing.md }}>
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
                            {
                              backgroundColor: hex,
                              borderRadius: theme.radius.full,
                            },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* 图标检索栏 */}
            <View>
              <View
                style={[
                  styles.iconSearchWrap,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderWidth: theme.borderWidth.hairline,
                    borderRadius: theme.radius.md,
                  },
                ]}
              >
                <AppIcon name="search-outline" size={15} color={theme.colors.textMuted} />
                <TextInput
                  accessibilityLabel="搜索分类图标"
                  value={iconSearch}
                  onChangeText={setIconSearch}
                  placeholder="搜索图标或品牌（如 咖啡 / 车 / 美团）"
                  placeholderTextColor={theme.colors.placeholder}
                  returnKeyType="search"
                  style={[
                    styles.iconSearchInput,
                    { color: theme.colors.text, fontSize: theme.fontSize.xs },
                  ]}
                />
                {iconSearch.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="清空图标搜索"
                    onPress={() => setIconSearch('')}
                    hitSlop={8}
                  >
                    <AppIcon name="close-circle" size={15} color={theme.colors.placeholder} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {!isSearchingIcons ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  gap: theme.spacing.xs,
                  paddingTop: theme.spacing.sm,
                  paddingBottom: theme.spacing.xs,
                }}
              >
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
                      }}
                      style={[
                        styles.groupChip,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSubtle
                            : theme.colors.surface,
                          borderColor: selected ? theme.colors.action : theme.colors.border,
                          borderWidth: theme.borderWidth.hairline,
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
              </ScrollView>
            ) : null}

            {/* 5 列图标网格 */}
            <View
              style={[
                styles.iconGridWrap,
                {
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  marginTop: theme.spacing.xs,
                  padding: theme.spacing.sm,
                  gap: theme.spacing.xs,
                },
              ]}
            >
              {iconRows.length === 0 ? (
                <View style={styles.emptyIcons}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    未找到匹配图标，换个关键词试试
                  </Text>
                </View>
              ) : (
                iconRows.map((row, rIdx) => (
                  <View key={rIdx} style={[styles.iconRow, { gap: theme.spacing.xs }]}>
                    {row.map((baseIconName) => {
                      const isBrand = isBrandIconName(baseIconName);
                      // 品牌图标一律以线框变体呈现与保存（brand-line:<id>），普通图标库不变
                      const candidateName = isBrand
                        ? toBrandIconVariant(baseIconName, 'outline')
                        : baseIconName;
                      const selected = candidateName === icon;
                      const label = getIconDisplayLabel(baseIconName);

                      return (
                        <Pressable
                          key={baseIconName}
                          accessibilityRole="button"
                          accessibilityLabel={`图标 ${label}`}
                          accessibilityState={{ selected }}
                          onPress={() => {
                            Keyboard.dismiss();
                            hapticSelection();
                            setIcon(candidateName);
                          }}
                          style={({ pressed }) => [
                            isBrand ? styles.brandIconCell : styles.iconCell,
                            {
                              backgroundColor: selected
                                ? theme.colors.surfaceRaised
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
                                fontSize: 10,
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
                      ? Array.from({ length: ICON_COLS - row.length }).map((_, padIdx) => (
                          <View key={`pad_${padIdx}`} style={styles.iconCell} />
                        ))
                      : null}
                  </View>
                ))
              )}
            </View>
          </ScrollView>

          {/* 底部固定区：仅编辑态显示层级切换按钮（新建态完全不出现） + 错误提示 + 取消 / 保存 */}
          <View style={styles.fixedSection}>
            {isEditing ? (
              <View style={{ marginTop: theme.spacing.sm }}>
                <View style={[styles.editLevelActionRow, { gap: theme.spacing.xs }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={isChild ? '切换为一级分类' : '切换为二级分类'}
                    accessibilityState={{ disabled: !isChild && !canBeChild }}
                    onPress={handleToggleEditLevel}
                    style={({ pressed }) => [
                      styles.levelSwitchBtn,
                      {
                        flex: 1,
                        backgroundColor: levelChanged
                          ? theme.colors.actionSubtle
                          : theme.colors.surface,
                        borderColor: levelChanged ? theme.colors.action : theme.colors.border,
                        borderWidth: theme.borderWidth.hairline,
                        borderRadius: theme.radius.md,
                        opacity: !isChild && !canBeChild ? theme.opacity.disabled : 1,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon
                      name="swap-vertical-outline"
                      size={15}
                      color={
                        levelChanged ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary
                      }
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: levelChanged
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textSecondary,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {!isChild
                        ? originallyChild
                          ? '将转为一级分类（点此恢复）'
                          : '转为二级分类'
                        : originallyChild
                          ? '转为一级分类'
                          : `将归入「${resolvedParent?.name ?? ''}」（点此恢复）`}
                    </Text>
                  </Pressable>

                  {/* 处于二级态且存在可选上级时，支持点按展开/收起目标一级列表 */}
                  {isChild && selectableParents.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="选择所属一级分类"
                      onPress={() => {
                        hapticSelection();
                        setParentPickerOpen((v) => !v);
                      }}
                      style={({ pressed }) => [
                        styles.levelSwitchBtn,
                        {
                          backgroundColor: parentPickerOpen
                            ? theme.colors.actionSubtle
                            : theme.colors.surface,
                          borderColor: parentPickerOpen
                            ? theme.colors.action
                            : theme.colors.border,
                          borderWidth: theme.borderWidth.hairline,
                          borderRadius: theme.radius.md,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <Text
                        style={{
                          color: parentPickerOpen
                            ? theme.colors.actionTextOnSubtle
                            : theme.colors.textSecondary,
                          fontSize: theme.fontSize.xs,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        {originallyChild ? '更换上级' : '选上级'}
                      </Text>
                      <AppIcon
                        name={parentPickerOpen ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={
                          parentPickerOpen
                            ? theme.colors.actionTextOnSubtle
                            : theme.colors.textMuted
                        }
                      />
                    </Pressable>
                  ) : null}
                </View>

                {/* 点按切换按钮后才展开的目标一级分类挑选条 */}
                {isChild && parentPickerOpen && selectableParents.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{
                      gap: theme.spacing.xs,
                      paddingTop: theme.spacing.xs,
                      paddingBottom: 2,
                    }}
                  >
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
                            if (localError) {
                              setLocalError(null);
                            }
                          }}
                          style={[
                            styles.parentChip,
                            {
                              backgroundColor: selected
                                ? `${root.color}1F`
                                : theme.colors.surface,
                              borderColor: selected ? root.color : theme.colors.border,
                              borderWidth: theme.borderWidth.hairline,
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
                  </ScrollView>
                ) : null}

                {isDemotingRootWithChildren && resolvedParent ? (
                  <View
                    style={[
                      styles.infoTip,
                      {
                        backgroundColor: theme.colors.warningSubtle,
                        borderRadius: theme.radius.sm,
                        marginTop: theme.spacing.xs,
                        paddingHorizontal: theme.spacing.sm,
                        paddingVertical: 6,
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
              </View>
            ) : null}

            {displayError ? (
              <View
                style={[
                  styles.errorBox,
                  {
                    backgroundColor: theme.colors.expenseSubtle,
                    borderLeftColor: theme.colors.expense,
                    borderRadius: theme.radius.sm,
                    marginTop: theme.spacing.sm,
                    paddingHorizontal: theme.spacing.sm,
                    paddingVertical: theme.spacing.xs,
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

            <View style={[styles.actionsRow, { marginTop: theme.spacing.md, gap: theme.spacing.sm }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="取消"
                disabled={saving}
                onPress={() => {
                  Keyboard.dismiss();
                  onCancel();
                }}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderWidth: theme.borderWidth.hairline,
                    borderRadius: theme.radius.md,
                    opacity: saving ? theme.opacity.disabled : 1,
                  },
                  pressed && !saving && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.textSecondary,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  取消
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="保存分类"
                disabled={saving}
                onPress={handlePressSave}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.action,
                    borderRadius: theme.radius.md,
                    opacity: saving ? theme.opacity.disabled : 1,
                  },
                  pressed && !saving && { opacity: theme.opacity.pressed },
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={theme.colors.onAction} />
                ) : (
                  <Text
                    style={{
                      color: theme.colors.onAction,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    保存
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  dialog: {
    width: '100%',
    maxWidth: 388,
    overflow: 'hidden',
  },
  fixedSection: {
    flexShrink: 0,
  },
  middleScroll: {
    flexShrink: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewBadge: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 0,
    textAlignVertical: 'center',
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  colorOuter: {
    width: 32,
    height: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 22,
    height: 22,
  },
  iconSearchWrap: {
    flex: 1,
    height: 36,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconSearchInput: {
    flex: 1,
    paddingVertical: 0,
    textAlignVertical: 'center',
  },
  groupChip: {
    minHeight: 30,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGridWrap: {},
  emptyIcons: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  iconRow: {
    flexDirection: 'row',
  },
  iconCell: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandIconCell: {
    flex: 1,
    minHeight: 52,
    paddingVertical: 4,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editLevelActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  levelSwitchBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  parentChip: {
    minHeight: 30,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  infoTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
