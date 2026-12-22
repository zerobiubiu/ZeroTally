/**
 * 共享闪烁输入光标（原生 530ms 方波闪动，减少无效补间帧）：
 * - 供还款页与跨币种转账页的自定义计算键盘输入槽共用；
 * - 系统开启减弱动态效果时保持静态常亮。
 */
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';

export function InputCaret({ color }: { color: string }): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 0, useNativeDriver: true }),
        Animated.delay(530),
        Animated.timing(opacity, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(530),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reducedMotion]);

  return <Animated.View style={[styles.caret, { backgroundColor: color, opacity }]} />;
}

const styles = StyleSheet.create({
  caret: {
    width: 2,
    height: 17,
    borderRadius: 1,
  },
});
