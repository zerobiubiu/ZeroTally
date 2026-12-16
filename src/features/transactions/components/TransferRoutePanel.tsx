/**
 * 约束简报（Workflow B / C）：
 * - 上下双卡占满主区域布局：上方「转出账户」卡 + 居中悬浮圆形竖向互换按钮 + 下方「转入账户」卡，彻底移除易错位的内联 2 列账户网格
 * - 统一账户选择心智：点按上方或下方卡片切换当前聚焦槽位，底部直接复用 RecordKeypad 键盘上方的横向账户条一步点选（与支出/收入完全一致）
 * - 实时余额预览：输入有效转账金额后在双方卡片内同步预演转后余额/剩余欠款；聚焦 2px 边框动态补偿 1px 内边距防布局抖动
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isBrandIconName, isBrandLineIconName } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../../accounts/rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';

export type TransferSlot = 'source' | 'target';

export interface TransferRoutePanelProps {
  accounts: readonly Account[];
  sourceAccountId: string;
  targetAccountId: string;
  activeSlot: TransferSlot;
  onChangeActiveSlot: (slot: TransferSlot) => void;
  /** 当前输入的有效转账金额（分）；大于 0 时实时展示双方转后余额/欠款预览 */
  amountCents: number | null;
  onSwap: () => void;
}

export function TransferRoutePanel({
  accounts,
  sourceAccountId,
  targetAccountId,
  activeSlot,
  onChangeActiveSlot,
  amountCents,
  onSwap,
}: TransferRoutePanelProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  const sourceAccount = accounts.find((a) => a.id === sourceAccountId) ?? null;
  const targetAccount = accounts.find((a) => a.id === targetAccountId) ?? null;
  const validAmount = amountCents !== null && amountCents > 0 ? amountCents : 0;

  if (accounts.length < 2) {
    return (
      <View style={styles.emptyStage}>
        <View
          style={[
            styles.warnBanner,
            {
              backgroundColor: theme.colors.warningSubtle,
              borderLeftColor: theme.colors.warning,
              borderRadius: theme.radius.md,
              padding: theme.spacing.md,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={18}
            color={theme.colors.warningTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.warningTextOnSubtle,
              fontSize: theme.fontSize.sm,
              marginLeft: theme.spacing.sm,
              flex: 1,
            }}
          >
            至少需 2 个可用账户才能转账
          </Text>
        </View>
      </View>
    );
  }

  const renderSlotCard = (slot: TransferSlot, account: Account | null) => {
    const isSource = slot === 'source';
    const isActive = activeSlot === slot;
    const isFullColorBrand =
      account !== null && isBrandIconName(account.icon) && !isBrandLineIconName(account.icon);
    const accentColor = isSource ? theme.colors.action : theme.colors.transfer;
    const accentSubtle = isSource ? theme.colors.actionSubtle : theme.colors.transferSubtle;
    const accentText = isSource
      ? theme.colors.actionTextOnSubtle
      : theme.colors.transferTextOnSubtle;

    const currentBal = account ? describeAccountBalance(account) : null;
    const projectedBal =
      account && validAmount > 0
        ? describeAccountBalance({
            ...account,
            balanceCents: account.balanceCents + (isSource ? -validAmount : validAmount),
          })
        : null;

    const roleText = isSource
      ? '转出账户'
      : account?.kind === 'liability'
        ? '转入 · 还款'
        : '转入账户';

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${roleText}，${account?.name ?? '未选择'}`}
        accessibilityState={{ selected: isActive }}
        onPress={() => {
          Keyboard.dismiss();
          hapticSelection();
          onChangeActiveSlot(slot);
        }}
        style={({ pressed }) => [
          styles.slotCard,
          theme.elevation.card,
          {
            backgroundColor: isActive ? accentSubtle : theme.colors.surfaceRaised,
            borderColor: isActive ? accentColor : theme.colors.border,
            borderWidth: isActive ? theme.borderWidth.focus : theme.borderWidth.hairline,
            paddingHorizontal: isActive ? 15 : 16,
            paddingVertical: isActive ? 13 : 14,
            borderRadius: theme.radius.lg,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        {/* 顶行：角色标识 + 聚焦态提示 */}
        <View style={styles.slotHeader}>
          <View style={styles.slotRoleWrap}>
            <View style={[styles.roleDot, { backgroundColor: accentColor }]} />
            <Text
              numberOfLines={1}
              style={{
                color: isActive ? accentText : theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {roleText}
            </Text>
          </View>

          {isActive ? (
            <View
              style={[
                styles.activePill,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: theme.radius.full,
                },
              ]}
            >
              <Text
                style={{
                  color: accentText,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                下方选择
              </Text>
            </View>
          ) : (
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>点此切换</Text>
          )}
        </View>

        {/* 中行：大图标 + 账户名 + 右对齐当前余额 */}
        <View style={styles.slotMainRow}>
          <View
            style={[
              styles.slotIconWrap,
              // 全彩品牌图标满幅去壳；线框 / 普通图标保留语义色底壳
              isFullColorBrand
                ? null
                : {
                    backgroundColor: isActive
                      ? theme.colors.surfaceRaised
                      : account?.kind === 'liability'
                        ? theme.colors.warningSubtle
                        : accentSubtle,
                    borderRadius: theme.radius.md,
                  },
            ]}
          >
            <AppIcon
              name={account?.icon ?? 'wallet-outline'}
              size={isFullColorBrand ? 44 : 22}
              color={
                isActive
                  ? accentColor
                  : account?.kind === 'liability'
                    ? theme.colors.warningTextOnSubtle
                    : accentText
              }
            />
          </View>

          <View style={styles.slotNameCol}>
            <Text
              numberOfLines={1}
              style={{
                color: isActive ? accentText : theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {account?.name ?? '选择账户'}
            </Text>
            {currentBal ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    color: currentBal.isDebt
                      ? theme.colors.expense
                      : isActive
                        ? accentText
                        : theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                    marginTop: 2,
                  },
                ]}
              >
                {currentBal.caption} {maskSensitiveAmount(currentBal.amountText, amountsHidden)}
              </Text>
            ) : null}
          </View>
        </View>

        {/* 底行：输入有效金额时展示实时转后余额/欠款预览 */}
        {projectedBal ? (
          <View
            style={[
              styles.previewStrip,
              {
                backgroundColor: isActive
                  ? theme.colors.surfaceRaised
                  : theme.colors.surface,
                borderRadius: theme.radius.sm,
              },
            ]}
          >
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
              {isSource ? '转出后' : '转入后'}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.tabular,
                {
                  color: projectedBal.isDebt
                    ? theme.colors.expense
                    : isSource
                      ? theme.colors.textSecondary
                      : theme.colors.transferTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {projectedBal.caption} {maskSensitiveAmount(projectedBal.amountText, amountsHidden)}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.stage}>
      <View style={styles.cardsColumn}>
        {renderSlotCard('source', sourceAccount)}
        {renderSlotCard('target', targetAccount)}
      </View>

      {/* 居中悬浮圆形竖向互换按钮 */}
      <View pointerEvents="box-none" style={styles.swapAnchor}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="互换转出与转入账户"
          onPress={() => {
            Keyboard.dismiss();
            hapticLight();
            onSwap();
          }}
          hitSlop={10}
          style={({ pressed }) => [
            styles.swapCircle,
            theme.elevation.floating,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderColor: theme.colors.borderStrong,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.full,
            },
            pressed && { transform: [{ scale: 0.92 }], opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="swap-vertical" size={18} color={theme.colors.transfer} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyStage: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
  },
  stage: {
    flex: 1,
    position: 'relative',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  cardsColumn: {
    flex: 1,
    gap: 14,
  },
  slotCard: {
    flex: 1,
    minHeight: 108,
    justifyContent: 'space-between',
  },
  slotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  slotRoleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  activePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  slotMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 6,
  },
  slotIconWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotNameCol: {
    flex: 1,
    minWidth: 0,
  },
  previewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  swapAnchor: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapCircle: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
