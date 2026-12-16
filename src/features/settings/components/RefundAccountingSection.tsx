import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SettingLinkRow } from '../../../shared/ui/SettingRow';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useToast } from '../../../shared/ui/ToastProvider';
import { useTheme } from '../../../theme/theme-context';
import {
  getRefundAccountingMode,
  setRefundAccountingMode,
  type RefundAccountingMode,
} from '../repository';

const REFUND_OPTIONS: readonly { value: RefundAccountingMode; label: string }[] = [
  { value: 'income', label: '计入收入' },
  { value: 'offset', label: '冲减原支出' },
];

/** 高级设置 › 退款处理。导入和回滚也会改变统计方式，读取期间不允许覆盖。 */
export function RefundAccountingSection(): React.JSX.Element {
  const { db, revision, notifyChange } = useDatabase();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [snapshot, setSnapshot] = useState<{ revision: number; mode: RefundAccountingMode | null }>();
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState<RefundAccountingMode | null>(null);
  const writing = useRef(false);

  useEffect(() => {
    let active = true;
    void getRefundAccountingMode(db)
      .catch(() => null)
      .then((mode) => {
        if (active) setSnapshot({ revision, mode });
      });
    return () => {
      active = false;
    };
  }, [db, revision, retry]);

  const mode = snapshot?.mode;
  const busy = pending !== null || snapshot?.revision !== revision;
  const handleChange = async (next: RefundAccountingMode) => {
    // 长按滑动可能在禁用状态渲染前连续触发切档。
    if (!mode || next === mode || busy || writing.current) return;
    writing.current = true;
    setPending(next);
    try {
      await setRefundAccountingMode(db, next);
      setSnapshot({ revision, mode: next });
      notifyChange();
    } catch {
      showToast({ message: '退款处理方式未保存，请重试', tone: 'warning' });
    } finally {
      writing.current = false;
      setPending(null);
    }
  };

  return (
    <View>
      <SectionHeader title="退款处理" right={pending ? '保存中…' : undefined} />
      <SurfaceCard padding="lg" style={{ gap: theme.spacing.sm }}>
        {mode ? (
          <SlidingSegmentedControl
            options={REFUND_OPTIONS}
            value={pending ?? mode}
            onChange={(next) => void handleChange(next)}
            disabled={busy}
            fullWidth
            height={56}
            trackTone="surface"
          />
        ) : busy ? (
          <Skeleton height={56} radius={theme.radius.full} />
        ) : (
          <SettingLinkRow
            title="无法读取退款设置"
            valueText="重试"
            showChevron={false}
            onPress={() => {
              setSnapshot(undefined);
              setRetry((prev) => prev + 1);
            }}
          />
        )}
        <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
          计入收入：按退款到账日记收入，原支出不变。{'\n'}
          冲减原支出：从原支出当天扣除累计退款，到账日不计收入。
        </Text>
        <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
          切换后会重算历史收支，原始流水和账户余额不变。
        </Text>
      </SurfaceCard>
    </View>
  );
}
