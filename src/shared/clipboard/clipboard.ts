import { Clipboard } from 'react-native';

/**
 * 剪贴板统一封装：
 * 收敛全仓对 React Native 内置 Clipboard 的调用至单一出口，
 * 避免散落耦合并在后续迁移至 expo-clipboard 时实现单点替换。
 */
export function copyTextToClipboard(text: string): void {
  Clipboard.setString(text);
}
