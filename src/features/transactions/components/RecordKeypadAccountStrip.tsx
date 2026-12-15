/**
 * 记账键盘横向直选账户与固定日期条：
 * - 支出/收入/转账/还款全场景统一横向直选账户卡片（支持边缘渐变遮罩与自动滚入视野）
 * - 支持首位特殊选项（如还款「无账户支出」）、转账对端角标与右侧固定日期选择卡
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { formatRelativeDateLabel } from '../../../shared/date/date';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { useSecurity } from '../../security/security-context';
import { isAccountSelectableForTxType } from '../rules';
import type { TransactionType } from '../types';
import {
  RecordKeypadAccountCard,
  RecordKeypadLeadingAccountCard,
  type AccountChipColors,
  type LeadingAccountOption,
} from './RecordKeypadAccountCard';

export type { LeadingAccountOption };

export type KeypadTransactionType = Exclude<TransactionType, 'refund' | 'adjustment'>;

export interface RecordKeypadAccountStripProps {
  txType: KeypadTransactionType;
  accounts: readonly Account[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  leadingAccountOption: LeadingAccountOption | null;
  accountHighlightTone: 'action' | 'transfer';
  counterpartAccountId: string | null;
  counterpartBadge: string | null;
  occurredOn: string;
  onPressDate: () => void;
  hideDateButton: boolean;
  noteFocused: boolean;
  onDismissSystemKeyboard: () => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 构建横向账户滚动区边缘柔和渐变遮罩（使用同底色 RGBA 缓动色标，避免 transparent 导致的浅色发灰）
 */
function buildEdgeFadeGradient(
  surfaceHex: string,
  direction: 'to right' | 'to left'
): ViewStyle['backgroundImage'] {
  return [
    {
      type: 'linear-gradient',
      direction,
      colorStops: [
        { color: hexToRgba(surfaceHex, 0), positions: ['0%'] },
        { color: hexToRgba(surfaceHex, 0.34), positions: ['36%'] },
        { color: hexToRgba(surfaceHex, 0.84), positions: ['74%'] },
        { color: surfaceHex, positions: ['100%'] },
      ],
    },
  ];
}

export function RecordKeypadAccountStrip({
  txType,
  accounts,
  selectedAccountId,
  onSelectAccount,
  leadingAccountOption,
  accountHighlightTone,
  counterpartAccountId,
  counterpartBadge,
  occurredOn,
  onPressDate,
  hideDateButton,
  noteFocused,
  onDismissSystemKeyboard,
}: RecordKeypadAccountStripProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const accountsScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const accountLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const scrollViewportWidthRef = useRef(0);
  const scrollContentWidthRef = useRef(0);
  const scrollOffsetXRef = useRef(0);
  const hasAutoAlignedRef = useRef(false);
  const [showLeftFade, setShowLeftFade] = useState(false);
  const [showRightFade, setShowRightFade] = useState(false);

  const leftEdgeFadeBg = useMemo(
    () => buildEdgeFadeGradient(theme.colors.surfaceRaised, 'to left'),
    [theme.colors.surfaceRaised]
  );
  const rightEdgeFadeBg = useMemo(
    () => buildEdgeFadeGradient(theme.colors.surfaceRaised, 'to right'),
    [theme.colors.surfaceRaised]
  );

  const syncEdgeFades = useCallback(() => {
    const viewport = scrollViewportWidthRef.current;
    const contentWidth = scrollContentWidthRef.current;
    const offset = scrollOffsetXRef.current;
    if (viewport <= 0 || contentWidth <= viewport + 2) {
      setShowLeftFade((prev) => (prev ? false : prev));
      setShowRightFade((prev) => (prev ? false : prev));
      return;
    }
    const nextLeft = offset > 4;
    const nextRight = contentWidth - viewport - offset > 4;
    setShowLeftFade((prev) => (prev === nextLeft ? prev : nextLeft));
    setShowRightFade((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const ensureSelectedAccountVisible = useCallback(
    (targetId: string, animated: boolean) => {
      const layout = accountLayoutsRef.current[targetId];
      const viewport = scrollViewportWidthRef.current;
      const contentWidth = scrollContentWidthRef.current;
      if (!targetId || !layout || viewport <= 0 || contentWidth <= 0) {
        return;
      }

      hasAutoAlignedRef.current = true;
      if (contentWidth <= viewport) {
        return;
      }

      const leftClearance = 28;
      const rightClearance = 42;
      const visibleLeft = scrollOffsetXRef.current + leftClearance;
      const visibleRight = scrollOffsetXRef.current + viewport - rightClearance;
      if (layout.x >= visibleLeft && layout.x + layout.width <= visibleRight) {
        return;
      }

      const maxOffset = Math.max(0, contentWidth - viewport);
      const targetOffset = Math.max(
        0,
        Math.min(maxOffset, layout.x - (viewport - layout.width) / 2)
      );
      accountsScrollRef.current?.scrollTo({ x: targetOffset, animated });
      if (!animated) {
        scrollOffsetXRef.current = targetOffset;
        syncEdgeFades();
      }
    },
    [syncEdgeFades]
  );

  useEffect(() => {
    if (selectedAccountId) {
      ensureSelectedAccountVisible(selectedAccountId, hasAutoAlignedRef.current);
    }
  }, [selectedAccountId, ensureSelectedAccountVisible]);

  const chipColors: AccountChipColors =
    accountHighlightTone === 'transfer'
      ? {
          border: theme.colors.transfer,
          bg: theme.colors.transferSubtle,
          text: theme.colors.transferTextOnSubtle,
        }
      : {
          border: theme.colors.action,
          bg: theme.colors.actionSubtle,
          text: theme.colors.actionTextOnSubtle,
        };

  const handleCardLayout = (id: string, x: number, width: number) => {
    accountLayoutsRef.current[id] = { x, width };
    if (id === selectedAccountId && !hasAutoAlignedRef.current) {
      ensureSelectedAccountVisible(selectedAccountId, false);
    }
  };

  const handlePickAccount = (id: string) => {
    onDismissSystemKeyboard();
    hapticSelection();
    onSelectAccount(id);
  };

  return (
    <View
      style={[
        styles.selectorStrip,
        {
          backgroundColor: theme.colors.surfaceRaised,
          paddingRight: hideDateButton ? 0 : theme.spacing.md,
          paddingBottom: theme.spacing.sm,
          paddingTop: theme.spacing.xs,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: noteFocused ? 0 : theme.borderWidth.hairline,
        },
      ]}
    >
      <View style={styles.accountsScrollWrap}>
        <ScrollView
          ref={accountsScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          scrollEventThrottle={16}
          onScroll={(e) => {
            scrollOffsetXRef.current = e.nativeEvent.contentOffset.x;
            syncEdgeFades();
          }}
          onLayout={(e) => {
            scrollViewportWidthRef.current = e.nativeEvent.layout.width;
            syncEdgeFades();
            if (!hasAutoAlignedRef.current && selectedAccountId) {
              ensureSelectedAccountVisible(selectedAccountId, false);
            }
          }}
          onContentSizeChange={(contentWidth) => {
            scrollContentWidthRef.current = contentWidth;
            syncEdgeFades();
            if (!hasAutoAlignedRef.current && selectedAccountId) {
              ensureSelectedAccountVisible(selectedAccountId, false);
            }
          }}
          style={styles.accountsScroll}
          contentContainerStyle={[
            styles.accountsRow,
            {
              paddingLeft: theme.spacing.md,
              paddingRight: theme.spacing.md,
              gap: theme.spacing.sm,
            },
          ]}
        >
          {leadingAccountOption ? (
            <RecordKeypadLeadingAccountCard
              key={leadingAccountOption.id}
              option={leadingAccountOption}
              selected={selectedAccountId === leadingAccountOption.id}
              chipColors={chipColors}
              onLayout={(e) =>
                handleCardLayout(
                  leadingAccountOption.id,
                  e.nativeEvent.layout.x,
                  e.nativeEvent.layout.width
                )
              }
              onPress={() => handlePickAccount(leadingAccountOption.id)}
            />
          ) : null}

          {accounts
            .filter(
              (acc) => isAccountSelectableForTxType(acc, txType) || acc.id === selectedAccountId
            )
            .map((acc) => (
              <RecordKeypadAccountCard
                key={acc.id}
                account={acc}
                selected={acc.id === selectedAccountId}
                isCounterpart={Boolean(counterpartAccountId && acc.id === counterpartAccountId)}
                counterpartBadge={counterpartBadge}
                amountsHidden={amountsHidden}
                chipColors={chipColors}
                onLayout={(e) =>
                  handleCardLayout(acc.id, e.nativeEvent.layout.x, e.nativeEvent.layout.width)
                }
                onPress={() => handlePickAccount(acc.id)}
              />
            ))}
        </ScrollView>

        {showLeftFade ? (
          <View
            pointerEvents="none"
            style={[styles.edgeFadeLeft, { backgroundImage: leftEdgeFadeBg }]}
          />
        ) : null}

        {showRightFade ? (
          <View
            pointerEvents="none"
            style={[styles.edgeFadeRight, { backgroundImage: rightEdgeFadeBg }]}
          />
        ) : null}
      </View>

      {!hideDateButton ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`选择日期，当前 ${formatRelativeDateLabel(occurredOn)}`}
          onPress={() => {
            onDismissSystemKeyboard();
            onPressDate();
          }}
          style={({ pressed }) => [
            styles.dateCard,
            {
              marginLeft: theme.spacing.xs,
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="calendar-outline" size={14} color={theme.colors.action} />
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginTop: 2,
            }}
          >
            {formatRelativeDateLabel(occurredOn)}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  selectorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateCard: {
    minHeight: 46,
    minWidth: 64,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountsScrollWrap: {
    flex: 1,
    minHeight: 46,
    justifyContent: 'center',
    position: 'relative',
  },
  accountsScroll: {
    width: '100%',
    flexGrow: 0,
  },
  edgeFadeLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 24,
  },
  edgeFadeRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 38,
  },
  accountsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
