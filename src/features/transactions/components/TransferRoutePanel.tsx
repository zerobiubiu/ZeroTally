/**
 * 转账路由舒展无框双卡面板（B2-c 终稿设计）：
 * - 第一张卡片：无框纯白 SurfaceCard 收敛「转出 / 转入」两行（1px 缩进分隔线连通一体、右缘居中悬浮 ⇅ 互换圆钮消除横向裂隙），
 *   聚焦行以左侧 3dp 语义色指示条 + 柔和浅底标识，长中文账户名舒展不截断，右侧齐整展示当前余额与转后/还清结果；
 * - 第二张卡片：同币种展示独立「本次变动预览」白卡（实时显示双方增减与转后去向），跨币种按需切换为并排双输入卡与参考汇率栏；
 * - 底部完整复用原装 RecordKeypad（左备注右金额 + 单条横滑账户条支持上滑 Dock Bloom + 右侧今天 + 4×4 键盘）。
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../../accounts/rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { TransferCrossCurrencyCard } from './TransferCrossCurrencyCard';

export type TransferSlot = 'source' | 'target';

export interface TransferRoutePanelProps {
  accounts: readonly Account[];
  sourceAccountId: string;
  targetAccountId: string;
  activeSlot: TransferSlot;
  onChangeActiveSlot: (slot: TransferSlot) => void;
  /** 当前输入的有效转账金额（转出账户币种最小单位）；大于 0 时实时展示双方转后余额/欠款预览 */
  amountCents: number | null;
  /** 跨币种转账的转入金额（转入账户币种最小单位）；缺省按同额处理 */
  targetAmountCents?: number | null;
  /** 转出金额表达式（跨币种双输入框显示） */
  amountExpr?: string;
  /** 转入金额表达式（跨币种双输入框显示） */
  toAmountExpr?: string;
  /** 跨币种汇率提示（如「1 USD = 6.712 CNY」） */
  rateHint?: string | null;
  resolvedCrossRate?: number | null;
  onPressRate?: () => void;
  onClearAmounts?: () => void;
  onSwap: () => void;
}

export function TransferRoutePanel({
  accounts,
  sourceAccountId,
  targetAccountId,
  activeSlot,
  onChangeActiveSlot,
  amountCents,
  targetAmountCents = null,
  amountExpr = '',
  toAmountExpr = '',
  rateHint = null,
  resolvedCrossRate = null,
  onPressRate,
  onClearAmounts,
  onSwap,
}: TransferRoutePanelProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  const sourceAccount = accounts.find((a) => a.id === sourceAccountId) ?? null;
  const targetAccount = accounts.find((a) => a.id === targetAccountId) ?? null;
  const validAmount = amountCents !== null && amountCents > 0 ? amountCents : 0;
  const validTargetAmount =
    targetAmountCents !== null && targetAmountCents > 0 ? targetAmountCents : 0;

  if (accounts.length < 2) {
    return (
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
    );
  }

  const sourceCurrency = normalizeCurrencyCode(sourceAccount?.currency);
  const targetCurrency = normalizeCurrencyCode(targetAccount?.currency ?? sourceCurrency);
  const isCrossCurrency =
    sourceAccount !== null && targetAccount !== null && sourceCurrency !== targetCurrency;

  const computeProjection = (slot: TransferSlot, account: Account | null) => {
    const isSource = slot === 'source';
    const slotAmount = isSource ? validAmount : validTargetAmount;
    const projectedNetCents =
      account && slotAmount > 0
        ? account.balanceCents + (isSource ? -slotAmount : slotAmount)
        : null;
    const projectedBal =
      account && projectedNetCents !== null
        ? describeAccountBalance({ ...account, balanceCents: projectedNetCents })
        : null;
    const willFullyClearDebt =
      !isSource &&
      account !== null &&
      account.kind === 'liability' &&
      account.balanceCents < 0 &&
      projectedNetCents === 0;
    const shortText = projectedBal
      ? projectedBal.caption === '暂无欠款'
        ? '转后无欠款'
        : `转后${
            projectedBal.caption === '当前余额'
              ? '余额'
              : projectedBal.caption === '待还欠款'
                ? '欠款'
                : projectedBal.caption
          } ${maskSensitiveAmount(projectedBal.amountText, amountsHidden)}`
      : '';
    const nextValueText = projectedBal
      ? willFullyClearDebt
        ? `${maskSensitiveAmount(projectedBal.amountText, amountsHidden)}（已还清）`
        : projectedBal.caption === '待还欠款'
          ? `待还 ${maskSensitiveAmount(projectedBal.amountText, amountsHidden)}`
          : projectedBal.caption === '暂无欠款'
            ? '无欠款'
            : maskSensitiveAmount(projectedBal.amountText, amountsHidden)
      : '';
    return { slotAmount, projectedBal, willFullyClearDebt, shortText, nextValueText };
  };

  const sourceProj = computeProjection('source', sourceAccount);
  const targetProj = computeProjection('target', targetAccount);

  const renderSlotRow = (slot: TransferSlot, account: Account | null) => {
    const isSource = slot === 'source';
    const isActive = activeSlot === slot;
    const isFullColor = account !== null && isFullColorBrandIconName(account.icon);
    const accentColor = isSource ? theme.colors.action : theme.colors.transfer;
    const activeBg = isSource ? theme.colors.actionSurface : theme.colors.transferSubtle;
    const currentBal = account ? describeAccountBalance(account) : null;
    const proj = isSource ? sourceProj : targetProj;

    const baseRole = isSource
      ? '转出'
      : account?.kind === 'liability'
        ? '转入 · 还款'
        : '转入';
    const roleHint = isActive ? `${baseRole} · 下方选择` : baseRole;
    const nowText = currentBal
      ? currentBal.isDebt && account?.kind === 'liability'
        ? `待还 ${maskSensitiveAmount(currentBal.amountText, amountsHidden)}`
        : maskSensitiveAmount(currentBal.amountText, amountsHidden)
      : '';

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${baseRole}，${account?.name ?? '未选择'}${
          isActive ? '，当前正在使用下方账户条选择' : '，点按切换'
        }`}
        accessibilityState={{ selected: isActive }}
        onPress={() => {
          Keyboard.dismiss();
          hapticSelection();
          onChangeActiveSlot(slot);
        }}
        style={({ pressed }) => [
          styles.slotRow,
          isActive && { backgroundColor: activeBg },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <View
          style={[
            styles.activeBar,
            { backgroundColor: isActive ? accentColor : 'transparent' },
          ]}
        />

        <View
          style={[
            styles.iconWrap,
            isFullColor
              ? null
              : {
                  backgroundColor: isActive
                    ? theme.colors.surfaceRaised
                    : account?.kind === 'liability'
                      ? theme.colors.warningSubtle
                      : theme.colors.chipInactive,
                  borderRadius: theme.radius.md,
                },
          ]}
        >
          <AppIcon
            name={account?.icon ?? 'wallet-outline'}
            size={isFullColor ? 36 : 20}
            color={
              isActive
                ? accentColor
                : account?.kind === 'liability'
                  ? theme.colors.warningTextOnSubtle
                  : theme.colors.textSecondary
            }
          />
        </View>

        <View style={styles.nameCol}>
          <Text
            numberOfLines={1}
            style={{
              color: isActive ? accentColor : theme.colors.textMuted,
              fontSize: theme.fontSize.caption,
              fontWeight: isActive ? theme.fontWeight.semibold : theme.fontWeight.regular,
            }}
          >
            {roleHint}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
              marginTop: 2,
            }}
          >
            {account?.name ?? '选择账户'}
          </Text>
        </View>

        {currentBal ? (
          <View style={styles.balanceCol}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
              style={[
                styles.tabular,
                {
                  color: currentBal.isDebt ? theme.colors.expense : theme.colors.text,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {nowText}
            </Text>

            <View style={styles.afterSlot}>
              {proj.willFullyClearDebt ? (
                <StatusBadge
                  label="还清"
                  tone="income"
                  icon="checkmark-circle"
                  size="sm"
                  style={styles.projectedBadge}
                />
              ) : proj.shortText ? (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: proj.projectedBal?.isDebt
                        ? theme.colors.expense
                        : theme.colors.textMuted,
                      fontSize: theme.fontSize.caption,
                    },
                  ]}
                >
                  {proj.shortText}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.section}>
      {/* 第一张无框舒展路由卡：两行紧贴连通一体，右缘悬浮 ⇅ 互换圆钮 */}
      <SurfaceCard style={styles.routeCard}>
        {renderSlotRow('source', sourceAccount)}
        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
        {renderSlotRow('target', targetAccount)}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="互换转出与转入账户"
          hitSlop={8}
          onPress={() => {
            Keyboard.dismiss();
            hapticLight();
            onSwap();
          }}
          style={({ pressed }) => [
            styles.swapAbs,
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderColor: theme.colors.border,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.full,
            },
            pressed && { transform: [{ scale: 0.92 }], opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="swap-vertical" size={16} color={theme.colors.transfer} />
        </Pressable>
      </SurfaceCard>

      {/* 第二张独立卡片：跨币种为并排双输入+参考汇率，同币种为本次变动预览 */}
      {isCrossCurrency ? (
        <TransferCrossCurrencyCard
          sourceCurrency={sourceCurrency}
          targetCurrency={targetCurrency}
          activeSlot={activeSlot}
          amountExpr={amountExpr}
          toAmountExpr={toAmountExpr}
          rateHint={rateHint}
          resolvedCrossRate={resolvedCrossRate}
          onChangeActiveSlot={onChangeActiveSlot}
          onPressRate={onPressRate}
          onClearAmounts={onClearAmounts}
        />
      ) : (
        <SurfaceCard style={styles.previewCard}>
          <View style={styles.previewHeader}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.caption,
              }}
            >
              {validAmount > 0
                ? '本次变动预览'
                : `${sourceAccount?.name ?? ''} → ${targetAccount?.name ?? ''}`}
            </Text>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.caption,
              }}
            >
              {validAmount > 0 ? '不计入收支' : '输入金额实时预览余额'}
            </Text>
          </View>

          {validAmount > 0 && sourceAccount && targetAccount ? (
            <View style={styles.deltaList}>
              <View style={styles.deltaLine}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.deltaName,
                    { color: theme.colors.textSecondary, fontSize: theme.fontSize.xs },
                  ]}
                >
                  {sourceAccount.name}
                </Text>
                <View style={styles.deltaRight}>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.expense,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {`−${maskSensitiveAmount(
                      formatCentsToYuan(sourceProj.slotAmount, sourceCurrency),
                      amountsHidden
                    )}`}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                    ]}
                  >
                    {`→ ${sourceProj.nextValueText}`}
                  </Text>
                </View>
              </View>

              <View style={styles.deltaLine}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.deltaName,
                    { color: theme.colors.textSecondary, fontSize: theme.fontSize.xs },
                  ]}
                >
                  {targetAccount.name}
                </Text>
                <View style={styles.deltaRight}>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.income,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {`+${maskSensitiveAmount(
                      formatCentsToYuan(targetProj.slotAmount, targetCurrency),
                      amountsHidden
                    )}`}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                    ]}
                  >
                    {`→ ${targetProj.nextValueText}`}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </SurfaceCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
  },
  routeCard: {
    position: 'relative',
  },
  slotRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 14,
    paddingRight: 58,
    paddingVertical: 14,
  },
  activeBar: {
    position: 'absolute',
    left: 0,
    top: 12,
    bottom: 12,
    width: 3,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameCol: {
    flex: 1,
    minWidth: 0,
  },
  balanceCol: {
    alignItems: 'flex-end',
    maxWidth: '46%',
  },
  afterSlot: {
    minHeight: 18,
    marginTop: 2,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  projectedBadge: {
    alignSelf: 'flex-end',
  },
  insetDivider: {
    height: 1,
    marginLeft: 60,
    marginRight: 58,
  },
  swapAbs: {
    position: 'absolute',
    right: 12,
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  deltaList: {
    gap: 6,
  },
  deltaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  deltaName: {
    flex: 1,
    minWidth: 0,
  },
  deltaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
