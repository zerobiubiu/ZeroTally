import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../../shared/money/money';
import { Button } from '../../../../shared/ui/Button';
import { SectionHeader } from '../../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../../theme/theme-context';
import { maskSensitiveAmount } from '../../../security/rules';
import { computeBalanceDeltas } from '../../../transactions';
import type { TransactionListItem } from '../../../transactions/types';
import type { Account } from '../../types';
import type { AccountReconciliationData } from '../service';

const TX_TYPE_LABELS: Record<TransactionListItem['type'], string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
  refund: '退款',
  repayment: '还款',
  adjustment: '调账',
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

function signedCentsText(cents: number, currency: CurrencyCode): string {
  return `${cents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(cents), currency)}`;
}

function accountDeltaCents(tx: TransactionListItem, accountId: string): number {
  try {
    return computeBalanceDeltas(tx)
      .filter((delta) => delta.accountId === accountId)
      .reduce((sum, delta) => sum + delta.deltaCents, 0);
  } catch {
    return 0;
  }
}

export interface ReconciliationRecordsSectionProps {
  account: Account;
  data: AccountReconciliationData;
  amountsHidden: boolean;
  onViewAccountTransactions: () => void;
  onOpenAccountDetail: () => void;
}

/** 最近一次对账摘要、上次对账后变化流水与对账历史。 */
export function ReconciliationRecordsSection({
  account,
  data,
  amountsHidden,
  onViewAccountTransactions,
  onOpenAccountDetail,
}: ReconciliationRecordsSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const currency = normalizeCurrencyCode(account.currency);
  const { latest, changedSinceLastCheck: changed, history } = data;

  return (
    <>
      {latest ? (
        <>
          <SectionHeader title="最近一次对账" />
          <SurfaceCard padding="md">
            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
              {formatLocalDateTime(latest.checkedAt)}
              {latest.note ? ` · ${latest.note}` : ''}
            </Text>
            <View style={[styles.metricsRow, { marginTop: 10 }]}>
              <View style={styles.flex}>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>账面余额</Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {maskSensitiveAmount(formatCentsToYuan(latest.bookBalanceCents, currency), amountsHidden)}
                </Text>
              </View>
              <View style={styles.flex}>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>实际余额</Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {maskSensitiveAmount(
                    formatCentsToYuan(latest.actualBalanceCents, currency),
                    amountsHidden
                  )}
                </Text>
              </View>
              <View style={styles.flex}>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>差额</Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: latest.deltaCents === 0 ? theme.colors.action : theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {latest.deltaCents === 0
                    ? '一致'
                    : maskSensitiveAmount(signedCentsText(latest.deltaCents, currency), amountsHidden)}
                </Text>
              </View>
            </View>

            <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 10 }}>
              {latest.deltaCents === 0
                ? '上次对账账面与实际一致，无需调整余额。'
                : '如需把账面余额调整为实际值，请前往账户详情点击「平账」；平账时可选择是否生成收支记录。'}
            </Text>
            <View style={[styles.actionRow, { marginTop: 10, gap: 8 }]}>
              <Button
                label="查看该账户流水"
                variant="secondary"
                size="sm"
                onPress={onViewAccountTransactions}
                style={styles.flex}
              />
              {latest.deltaCents !== 0 && !account.isArchived ? (
                <Button
                  label="前往平账"
                  size="sm"
                  onPress={onOpenAccountDetail}
                  style={styles.flex}
                />
              ) : null}
            </View>
          </SurfaceCard>
        </>
      ) : null}

      <SectionHeader
        title={latest ? `上次对账后的变化（${data.changedCount} 笔）` : '最近流水'}
      />
      <SurfaceCard>
        {changed.length === 0 ? (
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: 14,
              padding: 14,
              lineHeight: 19,
            }}
          >
            {latest
              ? latest.deltaCents === 0
                ? '上次对账后暂无新增或修改的流水。'
                : '上次对账后暂无新增或修改的流水；差额可能来自不生成流水的余额调整、期初余额或利息变化，可前往账户详情核对并平账。'
              : '该账户暂无可核对流水。'}
          </Text>
        ) : (
          changed.map((tx, idx) => {
            const delta = accountDeltaCents(tx, account.id);
            return (
              <View key={tx.id}>
                <View style={styles.txRow}>
                  <View style={styles.flex}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: 14,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {TX_TYPE_LABELS[tx.type]} ·{' '}
                      {tx.categoryName ?? (tx.counterparty || tx.note || '未分类')}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.textMuted,
                        fontSize: 12,
                        marginTop: 2,
                      }}
                    >
                      {tx.occurredOn} · 录入 {formatLocalDateTime(tx.createdAt)}
                      {tx.updatedAt !== tx.createdAt
                        ? ` · 修改 ${formatLocalDateTime(tx.updatedAt)}`
                        : ''}
                      {tx.note && tx.categoryName ? ` · ${tx.note}` : ''}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: delta >= 0 ? theme.colors.income : theme.colors.expense,
                        fontSize: 14,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskSensitiveAmount(signedCentsText(delta, currency), amountsHidden)}
                  </Text>
                </View>
                {idx < changed.length - 1 ? (
                  <View
                    style={[
                      styles.rowDivider,
                      {
                        backgroundColor: theme.colors.divider,
                        height: theme.borderWidth.hairline,
                      },
                    ]}
                  />
                ) : null}
              </View>
            );
          })
        )}
      </SurfaceCard>

      <SectionHeader title={`对账历史${history.length > 0 ? ` (${history.length})` : ''}`} />
      <SurfaceCard>
        {history.length === 0 ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: 14, padding: 14 }}>
            还没有对账记录。保存首次对账后，这里会保留每次核对的账面、实际与差额。
          </Text>
        ) : (
          history.slice(0, 30).map((record, idx) => (
            <View key={record.id}>
              <View style={styles.historyRow}>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: theme.fontWeight.semibold }}>
                    {formatLocalDateTime(record.checkedAt)}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                    ]}
                  >
                    账面{' '}
                    {maskSensitiveAmount(
                      formatCentsToYuan(record.bookBalanceCents, currency),
                      amountsHidden
                    )}{' '}
                    → 实际{' '}
                    {maskSensitiveAmount(
                      formatCentsToYuan(record.actualBalanceCents, currency),
                      amountsHidden
                    )}
                    {record.note ? ` · ${record.note}` : ''}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: record.deltaCents === 0 ? theme.colors.action : theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {record.deltaCents === 0
                    ? '一致'
                    : maskSensitiveAmount(signedCentsText(record.deltaCents, currency), amountsHidden)}
                </Text>
              </View>
              {idx < Math.min(history.length, 30) - 1 ? (
                <View
                  style={[
                    styles.rowDivider,
                    {
                      backgroundColor: theme.colors.divider,
                      height: theme.borderWidth.hairline,
                    },
                  ]}
                />
              ) : null}
            </View>
          ))
        )}
      </SurfaceCard>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  metricsRow: { flexDirection: 'row', gap: 10 },
  actionRow: { flexDirection: 'row' },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowDivider: { marginHorizontal: 14 },
  tabular: { fontVariant: ['tabular-nums'] },
});
