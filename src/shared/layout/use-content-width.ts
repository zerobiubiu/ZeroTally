import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { computeContentLayout, type ContentLayout } from './content-width-rules';

/** 读取当前窗口宽度对应的宽屏内容约束（>= 600dp 启用 680dp 居中内容区与 520dp 居中弹窗） */
export function useContentWidth(): ContentLayout {
  const { width } = useWindowDimensions();
  return useMemo(() => computeContentLayout(width), [width]);
}
