/**
 * 约束简报（Workflow B / C）：
 * - 全屏快捷卡片新增/编辑浮层：1:1 对齐完整「记一笔」（app/record.tsx）的视觉与交互结构（顶部支出/收入切换、中部 5 列二级分类选择器、底部横向直选账户与 4×4 自制计算键盘）
 * - 快捷记账专属差异：移除「转账」页签与日期按钮，将备注输入位改造为「快捷方式卡片名称」（最多 12 字，未填自动跟随所选分类名）
 * - 动效与手势：自底向上全屏滑入；顶部栏随时及分类区处于顶部（scrollOffsetY <= 2）时支持 1:1 跟手向下滑动收起；下滑收起、左上角返回、保存/删除及系统返回键均仅退回下方快捷记账面板，不关闭整个面板
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import type { Category } from '../../categories/types';
import type { CreateQuickTemplateInput } from '../types';
import {
  QuickTemplateComposerContent,
  type QuickTemplateComposerInitialValue,
} from './QuickTemplateComposerContent';

export type { QuickTemplateComposerInitialValue };

export interface QuickTemplateComposerProps {
  visible: boolean;
  sessionKey: number;
  initialValue: QuickTemplateComposerInitialValue | null;
  categories: readonly Category[];
  accounts: readonly Account[];
  /** 收起编辑页返回快捷记账面板（等同返回键，不关闭下方快捷面板） */
  onBack: () => void;
  onSave: (input: CreateQuickTemplateInput, editingId?: string) => Promise<void>;
  onDelete?: (editingId: string) => Promise<void>;
}

export function QuickTemplateComposer({
  visible,
  sessionKey,
  initialValue,
  categories,
  accounts,
  onBack,
  onSave,
  onDelete,
}: QuickTemplateComposerProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const { height: windowHeight } = useWindowDimensions();

  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) {
    setMounted(true);
  }

  const [sheetTranslateY] = useState(
    () => new Animated.Value(visible ? 0 : Math.max(windowHeight, 700))
  );
  const visibleRef = useRef(visible);
  const windowHeightRef = useRef(windowHeight);

  useEffect(() => {
    visibleRef.current = visible;
    windowHeightRef.current = windowHeight;
  }, [visible, windowHeight]);

  useEffect(() => {
    if (!mounted) {
      return;
    }
    if (visible) {
      sheetTranslateY.setValue(Math.max(windowHeightRef.current, 600));
      Animated.timing(sheetTranslateY, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Keyboard.dismiss();
      Animated.timing(sheetTranslateY, {
        toValue: Math.max(windowHeightRef.current, 600),
        duration: 190,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !visibleRef.current) {
          setMounted(false);
        }
      });
    }
  }, [mounted, sheetTranslateY, visible]);

  const springSheetBack = useCallback(() => {
    Animated.spring(sheetTranslateY, {
      toValue: 0,
      useNativeDriver: true,
      stiffness: 300,
      damping: 30,
      mass: 0.9,
    }).start();
  }, [sheetTranslateY]);

  if (!mounted) {
    return null;
  }

  const backdropOpacity = sheetTranslateY.interpolate({
    inputRange: [0, Math.max(240, windowHeight * 0.7)],
    outputRange: [0.36, 0],
    extrapolate: 'clamp',
  });

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.fullOverlay]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      {/* 下滑拖拽露出下方快捷记账面板时的柔和过渡暗幕 */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: backdropOpacity },
        ]}
      />

      <Animated.View
        style={[
          styles.fullPage,
          {
            backgroundColor: theme.colors.surface,
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        <QuickTemplateComposerContent
          key={sessionKey}
          initialValue={initialValue}
          categories={categories}
          accounts={accounts}
          onBack={onBack}
          onSave={onSave}
          onDelete={onDelete}
          sheetTranslateY={sheetTranslateY}
          onRequestDismiss={onBack}
          onSpringBack={springSheetBack}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fullOverlay: {
    zIndex: 130,
    elevation: 30,
  },
  fullPage: {
    flex: 1,
  },
});
