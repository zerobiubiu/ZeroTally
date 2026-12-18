/**
 * 方案 A 共享卡片「各归各位」FLIP 渲染层：
 * - 共享卡（横滑视口交集 >=25%）沿 p_flip=clamp(p/0.78) 线性从实时起点飞入固定网格槽位，opacity 恒为 1、zIndex 10
 * - 非共享卡停留在各自固定槽位，按行错峰窗口延迟净空后轻柔上浮（+14dp→0、scale .96→1）并淡入
 * - 所有卡片绝对定位在 DockRect 坐标系中，由 ExpandDockShell 统一裁切
 */
import React, { useMemo } from 'react';
import { Animated, StyleSheet } from 'react-native';
import type { DockAccountItem } from './RecordAccountDockCard';
import { RecordAccountDockCard } from './RecordAccountDockCard';
import {
  DOCK_BLOOM_FLIP_END,
  DOCK_BLOOM_NON_SHARED_SCALE_FROM,
  DOCK_BLOOM_NON_SHARED_TRANSLATE_Y,
  dockRowRevealWindow,
  type DockBloomGeometry,
  type DockBloomSnapshot,
} from './record-account-expand-rules';

export interface RecordAccountDockFlipCardsProps {
  progress: Animated.Value;
  snapshot: DockBloomSnapshot | null;
  items: readonly DockAccountItem[];
  geometry: DockBloomGeometry;
  selectedAccountId: string;
  counterpartAccountId: string | null;
  counterpartBadge: string | null;
  onSelectItem: (id: string) => void;
}

export function RecordAccountDockFlipCards({
  progress,
  snapshot,
  items,
  geometry,
  selectedAccountId,
  counterpartAccountId,
  counterpartBadge,
  onSelectItem,
}: RecordAccountDockFlipCardsProps): React.JSX.Element | null {
  const itemById = useMemo(() => {
    const map = new Map<string, DockAccountItem>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  if (!snapshot) {
    return null;
  }

  return (
    <>
      {snapshot.cards.map((card) => {
        const item = itemById.get(card.id);
        if (!item) {
          return null;
        }
        if (card.isShared) {
          const left = progress.interpolate({
            inputRange: [0, DOCK_BLOOM_FLIP_END],
            outputRange: [card.startX, card.targetX],
            extrapolate: 'clamp',
          });
          const top = progress.interpolate({
            inputRange: [0, DOCK_BLOOM_FLIP_END],
            outputRange: [card.startY, card.targetY],
            extrapolate: 'clamp',
          });
          const width = progress.interpolate({
            inputRange: [0, DOCK_BLOOM_FLIP_END],
            outputRange: [card.startW, card.targetW],
            extrapolate: 'clamp',
          });
          const height = progress.interpolate({
            inputRange: [0, DOCK_BLOOM_FLIP_END],
            outputRange: [card.startH, card.targetH],
            extrapolate: 'clamp',
          });
          return (
            <Animated.View
              key={card.id}
              style={[
                styles.cardSlot,
                {
                  left,
                  top,
                  width,
                  height,
                  zIndex: 10,
                  opacity: 1,
                },
              ]}
            >
              <RecordAccountDockCard
                item={item}
                variant="grid"
                selected={card.id === selectedAccountId}
                counterpartAccountId={counterpartAccountId}
                counterpartBadge={counterpartBadge}
                cardWidth={geometry.cardWidth}
                onPress={() => onSelectItem(card.id)}
              />
            </Animated.View>
          );
        }

        const [start, end] = dockRowRevealWindow(card.rowIndex);
        const opacity = progress.interpolate({
          inputRange: [start, end],
          outputRange: [0, 1],
          extrapolate: 'clamp',
        });
        const translateY = progress.interpolate({
          inputRange: [start, end],
          outputRange: [DOCK_BLOOM_NON_SHARED_TRANSLATE_Y, 0],
          extrapolate: 'clamp',
        });
        const scale = progress.interpolate({
          inputRange: [start, end],
          outputRange: [DOCK_BLOOM_NON_SHARED_SCALE_FROM, 1],
          extrapolate: 'clamp',
        });
        return (
          <Animated.View
            key={card.id}
            style={[
              styles.cardSlot,
              {
                left: card.targetX,
                top: card.targetY,
                width: card.targetW,
                height: card.targetH,
                zIndex: 1,
                opacity,
                transform: [{ translateY }, { scale }],
              },
            ]}
          >
            <RecordAccountDockCard
              item={item}
              variant="grid"
              selected={card.id === selectedAccountId}
              counterpartAccountId={counterpartAccountId}
              counterpartBadge={counterpartBadge}
              cardWidth={geometry.cardWidth}
              onPress={() => onSelectItem(card.id)}
            />
          </Animated.View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  cardSlot: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
