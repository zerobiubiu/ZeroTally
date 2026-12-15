/**
 * 外部账单导入页：
 * - 本地解析微信支付 / 支付宝 / 银行常见 XLSX、CSV 流水，不上传网络；
 * - 自动分类建议、疑似重复识别、逐笔收支方向/分类修正与勾选；
 * - 原子写入所选账户并记录撤销批次，可查看导入历史。
 */
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { StatementCategoryPicker } from '../src/features/statement-import/components/StatementCategoryPicker';
import { StatementImportAuxCards } from '../src/features/statement-import/components/StatementImportAuxCards';
import { StatementPreviewRow } from '../src/features/statement-import/components/StatementPreviewRow';
import { pickStatementFile } from '../src/features/statement-import/io';
import { parseStatementBytes } from '../src/features/statement-import/parse';
import {
  buildStatementDrafts,
  suggestStatementCategoryId,
} from '../src/features/statement-import/rules';
import {
  commitStatementImport,
  loadStatementImportContext,
  undoStatementBatch,
} from '../src/features/statement-import/service';
import type {
  ParsedStatement,
  StatementBatchRecord,
  StatementDraftRow,
} from '../src/features/statement-import/types';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { Button } from '../src/shared/ui/Button';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { OptionChip } from '../src/shared/ui/OptionChip';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

export default function StatementImportScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState('');

  const [existingFingerprints, setExistingFingerprints] = useState<string[]>([]);
  const [batches, setBatches] = useState<StatementBatchRecord[]>([]);
  const [contextReady, setContextReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [drafts, setDrafts] = useState<StatementDraftRow[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [categoryPickerIndex, setCategoryPickerIndex] = useState<number | null>(null);
  const [pendingUndo, setPendingUndo] = useState<StatementBatchRecord | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);

  const importableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          !account.isArchived &&
          account.isSelectable &&
          account.templateType !== 'debt' &&
          account.templateType !== 'lent' &&
          account.templateType !== 'investment'
      ),
    [accounts]
  );
  const accountNameById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts]
  );
  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories]
  );
  const selectedAccount = importableAccounts.find((account) => account.id === selectedAccountId) ?? null;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [loadedAccounts, loadedCategories] = await Promise.all([
          listAccounts(db, { includeArchived: true }),
          listCategories(db, { includeArchived: true }),
        ]);
        if (!active) return;
        setAccounts(loadedAccounts);
        setCategories(loadedCategories);
        setSelectedAccountId((current) => {
          const isValid = (id: string): boolean =>
            loadedAccounts.some(
              (account) =>
                account.id === id &&
                !account.isArchived &&
                account.isSelectable &&
                account.templateType !== 'debt' &&
                account.templateType !== 'lent' &&
                account.templateType !== 'investment'
            );
          if (current && isValid(current)) return current;
          return loadedAccounts.find((account) => isValid(account.id))?.id ?? '';
        });
        setLoadError(null);
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : '读取账户与分类失败');
      } finally {
        if (active) setCatalogReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!selectedAccountId) {
        if (active) {
          setExistingFingerprints([]);
          setBatches([]);
          setContextReady(true);
        }
        return;
      }
      try {
        const context = await loadStatementImportContext(db, selectedAccountId);
        if (!active) return;
        setExistingFingerprints(context.existingFingerprints);
        setBatches(context.batches);
        setLoadError(null);
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : '读取导入历史失败');
      } finally {
        if (active) setContextReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision, selectedAccountId]);

  const selectedCount = useMemo(
    () => drafts.filter((row) => row.selected).length,
    [drafts]
  );
  const duplicateCount = useMemo(
    () => drafts.filter((row) => row.duplicate).length,
    [drafts]
  );

  const handleSelectAccount = (accountId: string) => {
    if (parsed) return;
    hapticLight();
    setContextReady(false);
    setSelectedAccountId(accountId);
    setLoadError(null);
  };

  const handlePickFile = async () => {
    if (parsing || importing) return;
    if (!selectedAccountId) {
      setNotice({ title: '没有可用账户', message: '请先创建一个可用于记账的账户再导入账单。' });
      return;
    }
    if (!contextReady || !catalogReady) {
      setNotice({ title: '数据加载中', message: '账户与分类仍在加载，请稍候再试。' });
      return;
    }
    hapticLight();
    let file;
    try {
      file = await pickStatementFile();
    } catch (err) {
      hapticWarning();
      setNotice({
        title: '读取文件失败',
        message: err instanceof Error ? err.message : '无法读取所选账单文件',
      });
      return;
    }
    if (file.canceled || !file.bytes) return;
    setParsing(true);
    // 让解析中的加载状态先渲染一帧，避免同步解析期间界面无反馈
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    try {
      const result = parseStatementBytes(file.bytes, file.filename ?? '账单文件');
      const nextDrafts = buildStatementDrafts({
        rows: result.rows,
        accountId: selectedAccountId,
        existingFingerprints,
        categories,
      });
      setParsed(result);
      setDrafts(nextDrafts);
      setCategoryPickerIndex(null);
      hapticSuccess();
    } catch (err) {
      hapticWarning();
      setNotice({
        title: '账单解析失败',
        message: err instanceof Error ? err.message : '无法解析所选账单文件',
      });
    } finally {
      setParsing(false);
    }
  };

  const handleCancelPreview = () => {
    hapticLight();
    setParsed(null);
    setDrafts([]);
    setCategoryPickerIndex(null);
  };

  const handleToggleSelect = (index: number) => {
    setDrafts((prev) =>
      prev.map((row, i) => (i === index ? { ...row, selected: !row.selected } : row))
    );
  };

  const handleToggleType = (index: number) => {
    setDrafts((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const nextType = row.type === 'expense' ? 'income' : 'expense';
        const currentCategory = categories.find((cat) => cat.id === row.categoryId);
        const keptCategoryId =
          currentCategory &&
          currentCategory.type === nextType &&
          !currentCategory.isArchived
            ? currentCategory.id
            : null;
        const suggested = suggestStatementCategoryId(
          categories,
          nextType,
          row.counterparty,
          row.note
        );
        return {
          ...row,
          type: nextType,
          categoryId: keptCategoryId ?? suggested,
        };
      })
    );
  };

  const handleSelectCategory = (categoryId: string) => {
    if (categoryPickerIndex === null) return;
    setDrafts((prev) =>
      prev.map((row, i) => (i === categoryPickerIndex ? { ...row, categoryId } : row))
    );
    setCategoryPickerIndex(null);
  };

  const handleSelectAllNonDuplicate = () => {
    hapticLight();
    setDrafts((prev) => prev.map((row) => ({ ...row, selected: !row.duplicate })));
  };

  const handleClearSelection = () => {
    hapticLight();
    setDrafts((prev) => prev.map((row) => ({ ...row, selected: false })));
  };

  const handleImport = async () => {
    if (!parsed || importing) return;
    const selectedRows = drafts.filter((row) => row.selected);
    if (selectedRows.length === 0) {
      setNotice({ title: '未选择流水', message: '请至少勾选一笔要导入的流水。' });
      return;
    }
    if (selectedRows.some((row) => !row.categoryId)) {
      setNotice({
        title: '缺少分类',
        message: '有已勾选的流水尚未选择分类，请点每行右下角的分类标签选择后再导入。',
      });
      return;
    }
    setImporting(true);
    try {
      const result = await commitStatementImport(db, {
        source: parsed.source,
        filename: parsed.filename,
        accountId: selectedAccountId,
        rows: selectedRows.map((row) => ({
          occurredOn: row.occurredOn,
          type: row.type,
          amountCents: row.amountCents,
          counterparty: row.counterparty,
          note: row.note,
          categoryId: row.categoryId!,
        })),
        allowDuplicates: selectedRows.some((row) => row.duplicate),
      });
      hapticSuccess();
      setParsed(null);
      setDrafts([]);
      setCategoryPickerIndex(null);
      setNotice({
        title: `已导入 ${result.transactionCount} 笔流水`,
        message: `入账账户：${selectedAccount?.name ?? ''}。可在「导入历史」中撤销该批次。`,
      });
      notifyChange();
    } catch (err) {
      hapticWarning();
      setNotice({
        title: '导入失败',
        message: err instanceof Error ? err.message : '未能导入所选流水',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmUndo = async () => {
    if (!pendingUndo || undoing) return;
    setUndoing(true);
    try {
      const result = await undoStatementBatch(db, pendingUndo.id);
      hapticSuccess();
      setPendingUndo(null);
      const missingText =
        result.missingCount > 0 ? `；另有 ${result.missingCount} 笔此前已不在账本` : '';
      setNotice({
        title: '已撤销导入批次',
        message: `已删除 ${result.removedCount} 笔导入流水并恢复账户余额${missingText}。`,
      });
      notifyChange();
    } catch (err) {
      hapticWarning();
      setPendingUndo(null);
      setNotice({
        title: '撤销失败',
        message: err instanceof Error ? err.message : '无法撤销该导入批次',
      });
    } finally {
      setUndoing(false);
    }
  };

  const header = (
    <View style={{ gap: 14, marginBottom: 12 }}>
      {loadError ? (
        <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{loadError}</Text>
      ) : null}

      <SurfaceCard padding="md">
        <Text style={{ color: theme.colors.text, fontSize: 15, fontWeight: '600' }}>
          选择账单文件
        </Text>
        <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4, lineHeight: 18 }}>
          支持微信支付（XLSX/CSV）、支付宝（CSV）与常见银行流水（CSV/XLSX）。文件仅在本机解析，不上传网络。
        </Text>

        <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: 12 }}>
          入账账户
        </Text>
        {parsed ? (
          <Text style={{ color: theme.colors.text, fontSize: 13, marginTop: 6 }}>
            {selectedAccount?.name ?? '未选择账户'}（取消当前预览后可更换账户）
          </Text>
        ) : importableAccounts.length === 0 ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: 13, marginTop: 6 }}>
            暂无可用于记账的账户，请先创建账户。
          </Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {importableAccounts.map((account) => (
                <OptionChip
                  key={account.id}
                  label={account.name}
                  selected={selectedAccountId === account.id}
                  onPress={() => handleSelectAccount(account.id)}
                />
              ))}
            </View>
          </ScrollView>
        )}

        <Button
          label={parsing ? '正在本地解析账单…' : '选择账单文件（XLSX / CSV）'}
          loading={parsing}
          disabled={
            !catalogReady ||
            !contextReady ||
            !selectedAccountId ||
            parsing ||
            importing
          }
          onPress={() => void handlePickFile()}
          style={{ marginTop: 14 }}
        />
        {contextReady && selectedAccountId && !parsed ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 6 }}>
            已读取该账户历史流水用于查重；导入前不会改动账本
          </Text>
        ) : null}
      </SurfaceCard>

      <StatementImportAuxCards
        parsed={parsed}
        draftsCount={drafts.length}
        selectedCount={selectedCount}
        duplicateCount={duplicateCount}
        batches={batches}
        accountNameById={accountNameById}
        undoing={undoing}
        onSelectAllNonDuplicate={handleSelectAllNonDuplicate}
        onClearSelection={handleClearSelection}
        onCancelPreview={handleCancelPreview}
        onUndoRequest={(batch) => {
          hapticLight();
          setPendingUndo(batch);
        }}
      />
    </View>
  );

  const pickerRow = categoryPickerIndex !== null ? drafts[categoryPickerIndex] ?? null : null;

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '账单导入' }} />
      <FlatList
        data={drafts}
        keyExtractor={(row) => `${row.sourceRow}_${row.occurredOn}_${row.reference}`}
        renderItem={({ item: row, index }) => (
          <StatementPreviewRow
            row={row}
            categoryName={
              row.categoryId
                ? categoryNameById.get(row.categoryId) ?? '请选择分类'
                : '请选择分类'
            }
            onToggleSelect={() => handleToggleSelect(index)}
            onToggleType={() => handleToggleType(index)}
            onOpenCategory={() => {
              hapticLight();
              setCategoryPickerIndex(index);
            }}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        ListHeaderComponent={header}
        ListFooterComponent={
          drafts.length > 0 ? (
            <View style={{ marginTop: 12, gap: 8 }}>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12, textAlign: 'center' }}>
                将向「{selectedAccount?.name ?? '所选账户'}」导入已勾选的 {selectedCount} 笔流水
              </Text>
              <Button
                label={importing ? '正在写入账本…' : `导入已选的 ${selectedCount} 笔`}
                loading={importing}
                disabled={selectedCount === 0 || parsing}
                onPress={() => void handleImport()}
              />
            </View>
          ) : (
            <View style={{ height: 8 }} />
          )
        }
        style={styles.flex}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
        }}
      />

      <StatementCategoryPicker
        visible={pickerRow !== null}
        type={pickerRow?.type ?? 'expense'}
        categories={categories}
        selectedCategoryId={pickerRow?.categoryId ?? null}
        onClose={() => setCategoryPickerIndex(null)}
        onSelect={handleSelectCategory}
      />

      <ConfirmDialog
        visible={pendingUndo !== null}
        title="撤销这次账单导入？"
        message={
          pendingUndo
            ? `将删除「${pendingUndo.filename}」导入的 ${pendingUndo.rowCount} 笔流水并恢复相关账户余额。若其中已有账目被编辑、退款、报销或周期账单引用，将拒绝整体撤销。`
            : ''
        }
        icon="trash-outline"
        tone="destructive"
        confirmLabel="确认撤销"
        loading={undoing}
        onCancel={() => {
          if (!undoing) setPendingUndo(null);
        }}
        onConfirm={() => void handleConfirmUndo()}
      />

      <ConfirmDialog
        visible={notice !== null}
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        icon="alert-circle-outline"
        tone="primary"
        confirmLabel="知道了"
        hideCancel
        onCancel={() => setNotice(null)}
        onConfirm={() => setNotice(null)}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
