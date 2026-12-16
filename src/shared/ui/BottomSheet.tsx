/**
 * 约束简报（Workflow B / C）：
 * - 全应用统一底部卡片弹窗基座：收口进出场动画、遮罩淡入淡出、顶部抓手、标准标题栏（title / subtitle / 关闭按钮）、软键盘避让、底部贴底 footer 与手势物理，调用方只需填充自定义内容
 * - 能力分级：
 *   1. expandable = true：支持全区跟手上滑展开至近全屏、点按抓手切换半屏⇄全屏、任意态跟手下滑回半屏或关闭，软键盘弹出自动舒展避免遮挡；
 *   2. expandable = false：仅支持跟手下滑收起，严格屏蔽上滑手势与上拉越界（maxOverdragUp = 0）。
 * - 滚动协同：开启 scrollable 后内置 ScrollView + useSimultaneousGestures 协同，彻底消除拖拽死区。
 */
import React, { useImperativeHandle } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useTheme } from '../../theme/theme-context';
import { hapticLight } from '../haptics/haptics';
import { AppIcon } from './AppIcon';
import {
  BOTTOM_SHEET_MAX_OVERDRAG_UP,
  useBottomSheetController,
} from './use-bottom-sheet-controller';

export interface BottomSheetHandle {
  /** 执行平滑收起动画后再触发 onClose（可选追加动画后回调，如跳转编辑或打开下层弹窗） */
  dismiss: (afterClose?: () => void) => void;
  /** 两段模式下在半屏与全屏展开态之间平滑切换 */
  toggleExpanded: () => void;
  /** 自定义滚动主体（customScrollBody=true）向基座同步当前竖向滚动偏移，供顶边无缝下拉关闭 */
  reportScrollOffset: (offsetY: number) => void;
}

export interface BottomSheetLayoutState {
  /** 两段模式下当前是否处于全屏展开态 */
  expanded: boolean;
  /** 软键盘当前是否弹出 */
  keyboardVisible: boolean;
  /** 两段模式下处于半屏态时，底部预留给固定 footer 位移的额外内边距 */
  collapsedScrollExtraPadding: number;
}

export interface BottomSheetProps {
  ref?: React.Ref<BottomSheetHandle>;
  visible: boolean;
  onClose: () => void;
  /** 可选：拦截 Android 硬件返回键，返回 true 表示已内部处理（如二级选择视图退回一级），阻止关闭整个弹窗 */
  onHardwareBack?: () => boolean;
  /** 遮罩无障碍关闭文案 */
  backdropLabel?: string;
  /** 标准顶部标题（传入后自动渲染统一标题栏与右侧关闭按钮，无需重复手写 header） */
  title?: string;
  /** 标准顶部副标题（配合 title 使用） */
  subtitle?: string;
  /** 标准标题栏是否展示右侧关闭按钮（默认 true） */
  showCloseButton?: boolean;
  /** 自定义顶部头部插槽（优先级高于 title/subtitle，适用于详情金额主视觉等复杂头部） */
  header?: React.ReactNode;
  /** 面板主体内容（两段模式下可传函数读取纯布局状态） */
  children: React.ReactNode | ((state: BottomSheetLayoutState) => React.ReactNode);
  /** 底部固定操作栏（两段模式下自动反向抵消位移，在半屏与全屏间始终贴紧屏底，下滑关闭时随面板同步滑出） */
  footer?: React.ReactNode;
  /** 是否允许上滑展开至近全屏；false 时仅支持下滑收起且严格禁止上滑拉动 */
  expandable?: boolean;
  /** 两段模式下半屏高度占屏高比例（默认 0.56） */
  collapsedRatio?: number;
  /** 非两段模式下最大高度样式（如 '85%' / '72%'） */
  maxHeight?: ViewStyle['maxHeight'];
  /** 内置垂直滚动区并自动与上下滑手势协同 */
  scrollable?: boolean;
  /** scrollable=true 时主体 ScrollView 的内容区样式 */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** scrollable=true 时主体 ScrollView 的键盘点击策略（默认 'handled'） */
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];
  /** scrollable=true 且非两段模式时滚动区最大高度（如 360） */
  scrollMaxHeight?: number;
  /** 调用方自行管理内部 FlatList / 分页滚动体时开启 */
  customScrollBody?: boolean;
  /** 仅当未使用 scrollable 且调用方自行渲染冲突竖向滚动区时才需开启 */
  dragHandleOnly?: boolean;
  /** 是否内置 KeyboardAvoidingView */
  avoidKeyboard?: boolean;
  /** 面板是否自带底部安全区内边距（若使用了自带安全区的 footer 可设为 false） */
  includeBottomInset?: boolean;
}

export function BottomSheet({
  ref,
  visible,
  onClose,
  onHardwareBack,
  backdropLabel = '关闭弹窗',
  title,
  subtitle,
  showCloseButton = true,
  header,
  children,
  footer,
  expandable = false,
  collapsedRatio = 0.56,
  maxHeight,
  scrollable = false,
  customScrollBody = false,
  contentContainerStyle,
  keyboardShouldPersistTaps = 'handled',
  scrollMaxHeight,
  dragHandleOnly = false,
  avoidKeyboard = false,
  includeBottomInset = true,
}: BottomSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const controller = useBottomSheetController({
    visible,
    onClose,
    expandable,
    collapsedRatio,
    scrollable,
    customScrollBody,
    dragHandleOnly,
    avoidKeyboard,
  });

  useImperativeHandle(
    ref,
    () => ({
      dismiss: controller.dismiss,
      toggleExpanded: controller.toggleExpanded,
      reportScrollOffset: controller.reportScrollOffset,
    }),
    [controller.dismiss, controller.reportScrollOffset, controller.toggleExpanded],
  );

  if (!controller.mounted) {
    return null;
  }

  const collapsedScrollExtraPadding =
    expandable && !controller.expanded ? controller.collapsedOffset : 0;
  const layoutState: BottomSheetLayoutState = {
    expanded: controller.expanded,
    keyboardVisible: controller.keyboardVisible,
    collapsedScrollExtraPadding,
  };

  const defaultHeader = title ? (
    <View
      style={[
        styles.defaultHeader,
        {
          paddingHorizontal: theme.spacing.lg,
          paddingBottom: theme.spacing.md,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: theme.borderWidth.hairline,
        },
      ]}
    >
      <View style={styles.defaultHeaderText}>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.base,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 2,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {showCloseButton ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={() => {
            hapticLight();
            controller.dismiss();
          }}
          hitSlop={10}
          style={({ pressed }) => [
            styles.defaultCloseBtn,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="close" size={20} color={theme.colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const renderedHeader = header ?? defaultHeader;
  const renderedChildren = typeof children === 'function' ? children(layoutState) : children;
  const renderedFooter = footer;

  const footerCounterTranslateY =
    expandable && controller.collapsedOffset > 0
      ? controller.translateY.interpolate({
          inputRange: [
            -BOTTOM_SHEET_MAX_OVERDRAG_UP,
            0,
            controller.collapsedOffset,
            controller.expandedHeight,
          ],
          outputRange: [0, 0, -controller.collapsedOffset, -controller.collapsedOffset],
          extrapolate: 'clamp',
        })
      : null;

  const handleBar = (
    <Pressable
      accessibilityRole={expandable ? 'button' : undefined}
      accessibilityLabel={
        expandable
          ? controller.expanded
            ? '收起至半屏，或向下滑动关闭'
            : '展开至全屏，或向下滑动关闭'
          : undefined
      }
      disabled={!expandable}
      onPress={expandable ? controller.toggleExpanded : undefined}
      style={styles.handleWrap}
    >
      <View
        style={[
          styles.handle,
          {
            backgroundColor: theme.colors.borderStrong,
            borderRadius: theme.radius.full,
          },
        ]}
      />
    </Pressable>
  );

  const topChrome = (
    <View>
      {handleBar}
      {renderedHeader}
    </View>
  );

  const useSeparateHeaderAndBodyGestures = scrollable || customScrollBody || dragHandleOnly;

  const singleSheetMaxHeight: ViewStyle['maxHeight'] | undefined =
    !expandable && avoidKeyboard && controller.keyboardVisible && controller.keyboardHeight > 0
      ? typeof maxHeight === 'number'
        ? Math.min(maxHeight, controller.keyboardSafeHeight)
        : controller.keyboardSafeHeight
      : maxHeight;

  const effectiveScrollMaxHeight =
    !expandable && avoidKeyboard && controller.keyboardVisible && controller.keyboardHeight > 0
      ? Math.max(
          120,
          Math.min(
            scrollMaxHeight ?? controller.keyboardSafeHeight,
            controller.keyboardSafeHeight - (renderedFooter ? 156 : 96),
          ),
        )
      : scrollMaxHeight;

  const bodyNode = scrollable ? (
    <GestureDetector gesture={controller.bodyScrollGesture}>
      <ScrollView
        style={[
          expandable ? styles.expandableBody : styles.autoBody,
          !expandable && effectiveScrollMaxHeight !== undefined
            ? { maxHeight: effectiveScrollMaxHeight }
            : null,
        ]}
        scrollEnabled={!expandable || controller.expanded || controller.keyboardVisible}
        bounces={false}
        overScrollMode="never"
        scrollEventThrottle={16}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        onScroll={(e) => {
          controller.reportScrollOffset(e.nativeEvent.contentOffset.y);
        }}
        contentContainerStyle={[
          contentContainerStyle,
          layoutState.collapsedScrollExtraPadding > 0
            ? { paddingBottom: layoutState.collapsedScrollExtraPadding + theme.spacing.lg }
            : null,
        ]}
      >
        {renderedChildren}
      </ScrollView>
    </GestureDetector>
  ) : customScrollBody ? (
    <GestureDetector gesture={controller.bodyScrollGesture}>
      <View style={expandable ? styles.expandableBody : styles.autoBody}>{renderedChildren}</View>
    </GestureDetector>
  ) : (
    <View style={expandable ? styles.expandableBody : styles.autoBody}>{renderedChildren}</View>
  );

  const sheetInner = (
    <Animated.View
      onLayout={(e) => controller.reportSheetLayoutHeight(e.nativeEvent.layout.height)}
      style={[
        styles.sheet,
        theme.elevation.floating,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.mode === 'dark' ? theme.borderWidth.hairline : 0,
          borderTopLeftRadius: theme.radius.lg,
          borderTopRightRadius: theme.radius.lg,
          paddingBottom:
            includeBottomInset && !renderedFooter
              ? Math.max(controller.insets.bottom, theme.spacing.lg)
              : 0,
          opacity: controller.reducedMotion ? controller.backdropAnim : 1,
          transform: controller.reducedMotion
            ? undefined
            : [{ translateY: controller.translateY }],
        },
        expandable
          ? { height: controller.renderedSheetHeight }
          : singleSheetMaxHeight !== undefined
            ? { maxHeight: singleSheetMaxHeight }
            : null,
      ]}
    >
      {expandable ? (
        <View
          pointerEvents="none"
          style={[
            styles.overdragFiller,
            { backgroundColor: theme.colors.surfaceRaised },
          ]}
        />
      ) : null}

      {useSeparateHeaderAndBodyGestures ? (
        <GestureDetector gesture={controller.headerPanGesture}>{topChrome}</GestureDetector>
      ) : (
        topChrome
      )}

      {bodyNode}

      {renderedFooter ? (
        footerCounterTranslateY ? (
          <Animated.View
            style={[
              styles.stickyFooter,
              {
                backgroundColor: theme.colors.surfaceRaised,
                transform: [{ translateY: footerCounterTranslateY }],
              },
            ]}
          >
            {renderedFooter}
          </Animated.View>
        ) : (
          <View style={{ backgroundColor: theme.colors.surfaceRaised }}>{renderedFooter}</View>
        )
      ) : null}
    </Animated.View>
  );

  const wrappedSheet = useSeparateHeaderAndBodyGestures ? (
    sheetInner
  ) : (
    <GestureDetector gesture={controller.headerPanGesture}>{sheetInner}</GestureDetector>
  );

  const content = (
    <View style={styles.root}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: controller.backdropAnim },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backdropLabel}
          onPress={() => controller.dismiss()}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {wrappedSheet}
    </View>
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (onHardwareBack?.()) {
          return;
        }
        controller.dismiss();
      }}
    >
      <GestureHandlerRootView style={styles.flex}>
        {avoidKeyboard ? (
          <KeyboardAvoidingView style={styles.flex} behavior="padding">
            {content}
          </KeyboardAvoidingView>
        ) : (
          content
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    overflow: 'visible',
  },
  overdragFiller: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -BOTTOM_SHEET_MAX_OVERDRAG_UP - 8,
    height: BOTTOM_SHEET_MAX_OVERDRAG_UP + 10,
  },
  handleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 8,
    minHeight: 24,
  },
  handle: {
    width: 38,
    height: 4,
  },
  defaultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  defaultHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  defaultCloseBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandableBody: {
    flex: 1,
    minHeight: 0,
  },
  autoBody: {
    flexShrink: 1,
  },
  stickyFooter: {
    zIndex: 4,
  },
});
