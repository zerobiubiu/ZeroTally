/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（顶部交易金额 30px/600 + 底部唯一实色主按钮「修改」）、次（分类与类型标识、结构化详情字段卡、关联退款/原支出跳转）、弱（拖拽指示条、记录时间与次级操作）；底部按钮排与左滑/长按菜单共用固定全序「修改 → 复制 → 删除 → 退款」，按类型过滤（复制排除退款/还款，退款仅支出）
 * - 交互形态：基于两段式 BottomSheet，默认半屏浮出，支持抓手/标题/金额上半区上拉（或点按抓手）展开至近全屏，下拉回半屏或直接关闭；底部操作栏在半屏与全屏间始终贴底稳定
 */
import React, { useEffect, useRef, useState } from 'react';
import { useDatabase } from '../../../db/database-context';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { useTheme } from '../../../theme/theme-context';
import { ExchangeRateSheet, useCurrency } from '../../currency';
import {
  getReimbursementDetailForExpense,
  markExpenseForReimbursement,
  unmarkExpenseReimbursement,
} from '../../reimbursement/service';
import type { ReimbursementRecord } from '../../reimbursement/types';
import { useSecurity } from '../../security/security-context';
import {
  getTransactionById,
  listRepaymentFeeRows,
  listTransactionRefunds,
  updateTransactionExchangeRate,
} from '../service';
import type { TransactionListItem } from '../types';
import { TransactionDetailFooter } from './TransactionDetailFooter';
import { TransactionDetailHeader } from './TransactionDetailHeader';
import { TransactionDetailMetaCard } from './TransactionDetailMetaCard';
import { TransactionDetailRelatedSection } from './TransactionDetailRelatedSection';

interface LinkedState {
  ownerId: string;
  refunds: TransactionListItem[];
  original: TransactionListItem | null;
  repaymentFeeCents: number;
}

interface TransactionDetailSheetProps {
  item: TransactionListItem | null;
  onClose: () => void;
  onSelectItem: (next: TransactionListItem) => void;
  onEdit: (item: TransactionListItem) => void;
  onRefund: (item: TransactionListItem) => void;
  onCopy: (item: TransactionListItem) => void;
  onDelete: (item: TransactionListItem) => void;
}

export function TransactionDetailSheet({
  item,
  onClose,
  onSelectItem,
  onEdit,
  onRefund,
  onCopy,
  onDelete,
}: TransactionDetailSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const { db, revision, notifyChange } = useDatabase();
  const { baseCurrency } = useCurrency();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const [rateEditorOpen, setRateEditorOpen] = useState(false);

  // 缓存最近一次非空条目，确保收起滑落动画期间界面内容保持完整不突兀消失
  const [cachedItem, setCachedItem] = useState<TransactionListItem | null>(item);
  if (item && item !== cachedItem) {
    setCachedItem(item);
  }

  const [linked, setLinked] = useState<LinkedState>({
    ownerId: '',
    refunds: [],
    original: null,
    repaymentFeeCents: 0,
  });
  const [reimbState, setReimbState] = useState<{
    ownerId: string;
    enabled: boolean;
    record: ReimbursementRecord | null;
  }>({ ownerId: '', enabled: false, record: null });

  useEffect(() => {
    if (!item) {
      return;
    }
    let active = true;
    void (async () => {
      if (item.type === 'expense') {
        const [refunds, reimbDetail] = await Promise.all([
          listTransactionRefunds(db, item.id),
          getReimbursementDetailForExpense(db, item.id),
        ]);
        if (active) {
          setLinked({ ownerId: item.id, refunds, original: null, repaymentFeeCents: 0 });
          setReimbState({
            ownerId: item.id,
            enabled: reimbDetail.enabled,
            record: reimbDetail.record,
          });
        }
      } else if (item.type === 'refund' && item.refundOfId) {
        const original = await getTransactionById(db, item.refundOfId);
        if (active) {
          setLinked({ ownerId: item.id, refunds: [], original, repaymentFeeCents: 0 });
          setReimbState({ ownerId: item.id, enabled: false, record: null });
        }
      } else if (item.type === 'repayment') {
        const feeRows = await listRepaymentFeeRows(db, item.id);
        const repaymentFeeCents = feeRows.reduce((sum, row) => sum + row.amountCents, 0);
        if (active) {
          setLinked({ ownerId: item.id, refunds: [], original: null, repaymentFeeCents });
          setReimbState({ ownerId: item.id, enabled: false, record: null });
        }
      } else if (active) {
        setLinked({ ownerId: item.id, refunds: [], original: null, repaymentFeeCents: 0 });
        setReimbState({ ownerId: item.id, enabled: false, record: null });
      }
    })();
    return () => {
      active = false;
    };
  }, [db, item, revision]);

  const activeItem = item ?? cachedItem;
  if (!activeItem) {
    return null;
  }

  const refunds = linked.ownerId === activeItem.id ? linked.refunds : [];
  const originalTx = linked.ownerId === activeItem.id ? linked.original : null;
  const repaymentFeeCents = linked.ownerId === activeItem.id ? linked.repaymentFeeCents : 0;
  const reimbursementEnabled = reimbState.ownerId === activeItem.id && reimbState.enabled;
  const reimbursementRecord = reimbState.ownerId === activeItem.id ? reimbState.record : null;

  const handleSaveExchangeRate = async (rate: number) => {
    if (!activeItem) {
      return;
    }
    const updated = await updateTransactionExchangeRate(db, activeItem.id, rate);
    notifyChange();
    onSelectItem(updated);
    setRateEditorOpen(false);
  };

  const handleToggleReimbursement = () => {
    hapticLight();
    void (async () => {
      if (reimbursementRecord?.status === 'pending') {
        await unmarkExpenseReimbursement(db, activeItem.id);
        setReimbState((prev) => ({ ...prev, record: null }));
      } else {
        const expected = Math.max(1, activeItem.amountCents - activeItem.refundedCents);
        const saved = await markExpenseForReimbursement(db, {
          transactionId: activeItem.id,
          expectedCents: expected,
          note: activeItem.note,
        });
        setReimbState((prev) => ({ ...prev, record: saved }));
      }
      notifyChange();
    })();
  };

  return (
    <>
    <BottomSheet
      ref={sheetRef}
      visible={item !== null}
      onClose={onClose}
      backdropLabel="关闭账目详情"
      expandable
      collapsedRatio={0.56}
      scrollable
      includeBottomInset={false}
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.lg,
        paddingTop: theme.spacing.sm,
        paddingBottom: theme.spacing.lg,
      }}
      header={
        <TransactionDetailHeader
          item={activeItem}
          amountsHidden={amountsHidden}
          onPressClose={() => sheetRef.current?.dismiss()}
        />
      }
      footer={
        <TransactionDetailFooter
          item={activeItem}
          onEdit={() => sheetRef.current?.dismiss(() => onEdit(activeItem))}
          onCopy={() => sheetRef.current?.dismiss(() => onCopy(activeItem))}
          onDelete={() => sheetRef.current?.dismiss(() => onDelete(activeItem))}
          onRefund={() => sheetRef.current?.dismiss(() => onRefund(activeItem))}
        />
      }
    >
      {/* 结构化字段卡片 */}
      <TransactionDetailMetaCard
        item={activeItem}
        repaymentFeeCents={repaymentFeeCents}
        amountsHidden={amountsHidden}
        onPressRate={() => setRateEditorOpen(true)}
      />

      {/* 报销追踪入口、关联退款明细与原支出跳转 */}
      <TransactionDetailRelatedSection
        item={activeItem}
        amountsHidden={amountsHidden}
        reimbursementEnabled={reimbursementEnabled}
        reimbursementRecord={reimbursementRecord}
        onToggleReimbursement={handleToggleReimbursement}
        refunds={refunds}
        originalTx={originalTx}
        onSelectItem={onSelectItem}
      />
    </BottomSheet>
    {activeItem ? (
      <ExchangeRateSheet
        visible={rateEditorOpen}
        fromCurrency={normalizeCurrencyCode(activeItem.accountCurrency ?? activeItem.currency)}
        toCurrency={baseCurrency}
        initialRate={activeItem.exchangeRate ?? 1}
        title="修改交易汇率"
        description="仅重算该笔交易的基准币折算额，不改原币金额与账户余额"
        onClose={() => setRateEditorOpen(false)}
        onSave={handleSaveExchangeRate}
      />
    ) : null}
    </>
  );
}
