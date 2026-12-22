/**
 * 双向 Dock Bloom 单张账户卡适配层：
 * - 收起横滑条与展开 3 列网格共用同一渲染，60dp 高度 / 12dp 圆角零跳变
 * - 统一处理普通账户与首位特殊选项（还款「无账户支出」）的选中态、对端角标与固定尺寸
 */
import React from 'react';
import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import type { Account } from '../../accounts/types';
import { useSecurity } from '../../security/security-context';
import {
  RecordKeypadAccountCard,
  RecordKeypadLeadingAccountCard,
  type LeadingAccountOption,
} from './RecordKeypadAccountCard';
import { DOCK_BLOOM_CARD_HEIGHT } from './record-account-expand-rules';

export type DockAccountItem =
  | { kind: 'leading'; id: string; option: LeadingAccountOption }
  | { kind: 'account'; id: string; account: Account };

export interface RecordAccountDockCardProps {
  item: DockAccountItem;
  selected: boolean;
  counterpartAccountId: string | null;
  counterpartBadge: string | null;
  cardWidth: number;
  /** 收起态横滑条使用 #E5E8EE 细描边，展开网格使用更清晰的 #DCE1E8 描边 */
  variant?: 'strip' | 'grid';
  showSelectedCheck?: boolean;
  style?: StyleProp<ViewStyle>;
  onLayout?: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}

export function RecordAccountDockCard({
  item,
  selected,
  counterpartAccountId,
  counterpartBadge,
  cardWidth,
  variant = 'grid',
  showSelectedCheck = false,
  style,
  onLayout,
  onPress,
}: RecordAccountDockCardProps): React.JSX.Element {
  const { amountsHidden } = useSecurity();
  const cardStyle = [
    { width: cardWidth, height: DOCK_BLOOM_CARD_HEIGHT },
    style,
  ];

  if (item.kind === 'leading') {
    return (
      <RecordKeypadLeadingAccountCard
        option={item.option}
        selected={selected}
        variant={variant}
        showSelectedCheck={showSelectedCheck}
        style={cardStyle}
        onLayout={onLayout}
        onPress={onPress}
      />
    );
  }

  return (
    <RecordKeypadAccountCard
      account={item.account}
      selected={selected}
      isCounterpart={Boolean(counterpartAccountId && item.account.id === counterpartAccountId)}
      counterpartBadge={counterpartBadge}
      amountsHidden={amountsHidden}
      variant={variant}
      showSelectedCheck={showSelectedCheck}
      style={cardStyle}
      onLayout={onLayout}
      onPress={onPress}
    />
  );
}
