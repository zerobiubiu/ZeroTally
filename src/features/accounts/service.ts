import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import { getBaseCurrency, getCurrencySettings } from '../currency/service';
import { getAppSetting } from '../settings/repository';
import {
  findAccountById,
  findAllAccounts,
  getNextAccountSortOrder,
  insertAccountRow,
  reorderAccounts as reorderAccountRows,
  setAccountArchivedFlag,
  setAccountBalanceExact,
  setAccountStatementDayRuleRow,
  updateAccountRow,
} from './repository';
import {
  assertSpendableAccountRemains,
  computeNetWorthSummary,
  kindForCategory,
  normalizeAccountExtraInfo,
  normalizeCreateAccountInput,
  normalizeUpdateAccountInput,
  templateForCategory,
  validateAccountBalanceCents,
} from './rules';
import type {
  Account,
  CreateAccountInput,
  NetWorthSummary,
  StatementDayRule,
  UpdateAccountInput,
} from './types';

export interface AssetOverview {
  summary: NetWorthSummary;
  assetAccounts: Account[];
  liabilityAccounts: Account[];
  archivedAccounts: Account[];
}

export async function listAccounts(
  db: SqlExecutor,
  options?: { includeArchived?: boolean }
): Promise<Account[]> {
  return findAllAccounts(db, options?.includeArchived ?? false);
}

export async function getAccountById(db: SqlExecutor, id: string): Promise<Account | null> {
  return findAccountById(db, id);
}

export async function getAssetOverview(db: SqlExecutor): Promise<AssetOverview> {
  const [allAccounts, currencySettings] = await Promise.all([
    findAllAccounts(db, true),
    getCurrencySettings(db),
  ]);
  const summary = computeNetWorthSummary(allAccounts, {
    baseCurrency: currencySettings.baseCurrency,
    rates: currencySettings.effectiveRates,
  });

  const assetAccounts: Account[] = [];
  const liabilityAccounts: Account[] = [];
  const archivedAccounts: Account[] = [];

  for (const acc of allAccounts) {
    if (acc.isArchived) {
      archivedAccounts.push(acc);
    } else if (acc.kind === 'liability') {
      liabilityAccounts.push(acc);
    } else {
      assetAccounts.push(acc);
    }
  }

  return {
    summary,
    assetAccounts,
    liabilityAccounts,
    archivedAccounts,
  };
}

/**
 * 诊断快照：账户写操作前后状态（单事件聚合日志的 before / after）。
 * 完整卡号绝不入日志，以 hasCardInfo 布尔表达；其余金额、开关、日期与标识均可记录。
 */
export function accountLogSnapshot(account: Account): Record<string, unknown> {
  return {
    id: account.id,
    name: account.name,
    templateType: account.templateType,
    category: account.category,
    currency: account.currency ?? 'CNY',
    kind: account.kind,
    icon: account.icon,
    color: account.color,
    note: account.note,
    sortOrder: account.sortOrder,
    balanceCents: account.balanceCents,
    includeInTotalAssets: account.includeInTotalAssets,
    includeInNetWorth: account.includeInNetWorth,
    isSelectable: account.isSelectable,
    isArchived: account.isArchived,
    hasCardInfo: Boolean(account.cardNumber),
    cardTail: account.cardNumber.slice(-4),
    bankName: account.bankName,
    bankBranch: account.bankBranch,
    openedOn: account.openedOn,
    statementDay: account.statementDay,
    statementDayRule: account.statementDayRule,
    repaymentDay: account.repaymentDay,
    creditLimitCents: account.creditLimitCents,
    counterparty: account.counterparty,
    interestRateBp: account.interestRateBp,
    interestStartDate: account.interestStartDate,
    depositTermMonths: account.depositTermMonths,
    depositStartDate: account.depositStartDate,
    reminderDaysBefore: account.reminderDaysBefore,
  };
}

/**
 * 创建账户（直接落库初始余额，不额外生成期初余额流水）。
 */
export async function createAccount(
  db: SqlExecutor,
  rawInput: CreateAccountInput
): Promise<Account> {
  let created: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_created',
    message: '创建账户',
    context: () => ({
      input: {
        name: rawInput.name,
        category: rawInput.category,
        templateType: rawInput.templateType ?? templateForCategory(rawInput.category),
        initialBalanceCents: rawInput.initialBalanceCents,
        icon: rawInput.icon,
        color: rawInput.color,
        hasCardInfo: Boolean(rawInput.cardNumber),
      },
      ...(created ? { after: accountLogSnapshot(created) } : {}),
    }),
    run: async (step) => {
      const baseCurrency = await getBaseCurrency(db);
      const input = normalizeCreateAccountInput(rawInput, baseCurrency);
      const templateType = input.templateType ?? templateForCategory(input.category);
      step('规整输入', { templateType, category: input.category });
      const now = new Date().toISOString();
      const sortOrder = await getNextAccountSortOrder(db);

      const account: Account = {
        id: createId('acc'),
        name: input.name,
        kind: kindForCategory(input.category),
        templateType,
        category: input.category,
        currency: input.currency ?? baseCurrency,
        balanceCents: input.initialBalanceCents,
        includeInNetWorth: input.includeInNetWorth ?? true,
        includeInTotalAssets: input.includeInTotalAssets ?? true,
        isSelectable: input.isSelectable ?? true,
        icon: input.icon,
        color: input.color,
        note: input.note ?? '',
        cardNumber: input.cardNumber ?? '',
        bankName: input.bankName ?? '',
        bankBranch: input.bankBranch ?? '',
        openedOn: input.openedOn ?? '',
        statementDay: input.statementDay ?? null,
        statementDayRule: input.statementDayRule ?? 'next',
        repaymentDay: input.repaymentDay ?? null,
        creditLimitCents: input.creditLimitCents ?? null,
        counterparty: input.counterparty ?? null,
        interestRateBp: input.interestRateBp ?? null,
        interestStartDate: input.interestStartDate ?? null,
        depositTermMonths: input.depositTermMonths ?? null,
        depositStartDate: input.depositStartDate ?? null,
        reminderDaysBefore: input.reminderDaysBefore ?? null,
        isArchived: false,
        sortOrder,
        createdAt: now,
        updatedAt: now,
      };

      await insertAccountRow(db, account);
      step('写入账户行', { accountId: account.id, balanceCents: account.balanceCents });
      created = account;
      return account;
    },
  });
}

export interface AccountCurrencyLockInfo {
  locked: boolean;
  /** 锁定原因；未锁定时为空字符串 */
  reason: string;
}

function recurringPlansReferenceAccount(raw: string | null, accountId: string): boolean {
  if (!raw) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return false;
    }
    return parsed.some(
      (plan) =>
        Boolean(plan) &&
        typeof plan === 'object' &&
        (plan as { accountId?: unknown }).accountId === accountId
    );
  } catch {
    // 损坏的周期配置不影响账户编辑与锁定判定
    return false;
  }
}

async function readAccountCurrencyLockInfo(
  executor: SqlExecutor,
  accountId: string,
  balanceCents: number
): Promise<AccountCurrencyLockInfo> {
  const usageRow = await executor.getFirst<{ count: number }>(
    `SELECT COUNT(*) AS count FROM transactions
     WHERE account_id = ? OR to_account_id = ?`,
    [accountId, accountId]
  );
  if (balanceCents !== 0 || (usageRow?.count ?? 0) > 0) {
    return { locked: true, reason: '已有余额或流水，不可更改' };
  }
  const templateRow = await executor.getFirst<{ count: number }>(
    'SELECT COUNT(*) AS count FROM quick_templates WHERE account_id = ?',
    [accountId]
  );
  if ((templateRow?.count ?? 0) > 0) {
    return { locked: true, reason: '已有快捷模板，不可更改' };
  }
  const recurringRaw = await getAppSetting(executor, 'recurring_plans_v1');
  if (recurringPlansReferenceAccount(recurringRaw, accountId)) {
    return { locked: true, reason: '已被周期计划引用，不可更改' };
  }
  return { locked: false, reason: '' };
}

/** 查询账户能否修改结算货币及锁定原因，供编辑表单展示与更新校验复用 */
export async function getAccountCurrencyLockInfo(
  db: SqlExecutor,
  accountId: string
): Promise<AccountCurrencyLockInfo> {
  const account = await findAccountById(db, accountId);
  if (!account) {
    return { locked: true, reason: '账户不存在' };
  }
  return readAccountCurrencyLockInfo(db, accountId, account.balanceCents);
}

export async function updateAccount(
  db: SqlExecutor,
  id: string,
  rawInput: UpdateAccountInput
): Promise<Account> {
  let before: Account | null = null;
  let after: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_updated',
    message: '更新账户资料',
    context: () => ({
      ...(before ? { before: accountLogSnapshot(before) } : {}),
      ...(after ? { after: accountLogSnapshot(after) } : {}),
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        before = existing;
        step('读取账户快照', { accountId: id });
        // 模板类型与子类型创建后锁定：编辑一律沿用原值
        const input = normalizeUpdateAccountInput(existing, rawInput);
        const nextCurrency = input.currency ?? existing.currency ?? 'CNY';
        if (nextCurrency !== (existing.currency ?? 'CNY')) {
          const lockInfo = await readAccountCurrencyLockInfo(tx, id, existing.balanceCents);
          if (lockInfo.locked) {
            throw new Error('账户已有余额、流水、快捷模板或周期计划，结算货币不可更改；请新建账户');
          }
        }

        // 关闭「交易可选」时须保证仍剩至少一个未归档且可选的账户，否则记一笔账户条为空
        if (existing.isSelectable && !input.isSelectable && !existing.isArchived) {
          const activeAccounts = await findAllAccounts(tx, false);
          step('校验可选账户保护', {
            remainingSpendable: assertSpendableAccountRemains(existing, activeAccounts),
          });
        }
        const now = new Date().toISOString();
        await updateAccountRow(tx, id, {
          ...input,
          currency: nextCurrency,
          // 模板专属可空字段显式归一（undefined → null），保证整列覆盖写入
          ...normalizeAccountExtraInfo(existing.templateType, input),
          kind: existing.kind,
          updatedAt: now,
        });
        step('写入账户行', { accountId: id });

        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('更新账户后读取失败');
        }
        after = updated;
        return updated;
      }),
  });
}

/**
 * 平账原语：直接将账户当前净余额修改为目标值并返回差额（不生成任何流水记录）。
 * @deprecated 请优先使用 `transactions/service.ts` 的 `settleAccountBalance` 统一事务编排（支持可选平账流水与利息入账顺延起息日）。
 */
export async function adjustAccountBalance(
  db: SqlExecutor,
  id: string,
  targetBalanceCents: number
): Promise<{ account: Account; deltaCents: number }> {
  let before: Account | null = null;
  let after: Account | null = null;
  let deltaCents = 0;
  return traceWriteOperation({
    module: 'accounts',
    event: 'balance_settled',
    message: '平账直接修改账户余额',
    context: () => ({
      ...(before ? { before: { id: before.id, balanceCents: before.balanceCents } } : {}),
      ...(after ? { after: { id: after.id, balanceCents: after.balanceCents } } : {}),
      deltaCents,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const validated = validateAccountBalanceCents(targetBalanceCents);
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        if (existing.isArchived) {
          throw new Error('已归档账户不可平账，请先恢复归档');
        }
        before = existing;
        step('读取账户快照', { accountId: id, balanceCents: existing.balanceCents });

        deltaCents = validated - existing.balanceCents;
        const now = new Date().toISOString();
        await setAccountBalanceExact(tx, id, validated, now);
        step('写入目标余额', { targetBalanceCents: validated, deltaCents });

        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('平账后读取账户失败');
        }
        after = updated;
        return { account: updated, deltaCents };
      }),
  });
}

/** 批量重排账户顺序（拖拽排序落库，单事务原子写入；单事件聚合日志） */
export async function reorderAccounts(
  db: SqlExecutor,
  orderedIds: readonly string[]
): Promise<void> {
  if (orderedIds.length === 0) {
    return;
  }
  let beforeOrder: string[] = [];
  return traceWriteOperation({
    module: 'accounts',
    event: 'accounts_reordered',
    message: '批量重排账户顺序',
    context: () => ({
      count: orderedIds.length,
      before: { order: beforeOrder },
      after: { order: [...orderedIds] },
    }),
    run: async (step) => {
      const uniqueIds = new Set(orderedIds);
      if (uniqueIds.size !== orderedIds.length) {
        throw new Error('排序列表存在重复账户');
      }
      beforeOrder = (await findAllAccounts(db, true)).map((acc) => acc.id);
      const unknown = orderedIds.filter((id) => !beforeOrder.includes(id));
      if (unknown.length > 0) {
        throw new Error('排序列表包含不存在的账户');
      }
      step('校验排序列表', { count: orderedIds.length });
      await reorderAccountRows(db, orderedIds);
      step('批量写入排序');
    },
  });
}

export async function archiveAccount(db: SqlExecutor, id: string): Promise<Account> {
  let before: Account | null = null;
  let after: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_archived',
    message: '归档账户',
    level: 'warn',
    context: () => ({
      ...(before ? { before: accountLogSnapshot(before) } : {}),
      ...(after ? { after: accountLogSnapshot(after) } : {}),
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        before = existing;
        const activeAccounts = await findAllAccounts(tx, false);
        if (!existing.isArchived && activeAccounts.length <= 1) {
          throw new Error('至少需要保留一个可用账户');
        }
        assertSpendableAccountRemains(existing, activeAccounts);
        step('校验保留账户保护', { accountId: id, activeCount: activeAccounts.length });

        await setAccountArchivedFlag(tx, id, true, new Date().toISOString());
        step('写入归档标记', { accountId: id });
        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('归档账户后读取失败');
        }
        after = updated;
        return updated;
      }),
  });
}

export async function restoreAccount(db: SqlExecutor, id: string): Promise<Account> {
  let before: Account | null = null;
  let after: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_restored',
    message: '恢复已归档账户',
    level: 'info',
    context: () => ({
      ...(before ? { before: accountLogSnapshot(before) } : {}),
      ...(after ? { after: accountLogSnapshot(after) } : {}),
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        before = existing;
        step('读取账户快照', { accountId: id, isArchived: existing.isArchived });
        await setAccountArchivedFlag(tx, id, false, new Date().toISOString());
        step('写入恢复标记', { accountId: id });
        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('恢复账户后读取失败');
        }
        after = updated;
        return updated;
      }),
  });
}

/**
 * 单独更新信用账户「出账日当天消费归属」规则（供账期详情页一键切换并立即重算账期）。
 */
export async function updateAccountStatementDayRule(
  db: SqlExecutor,
  id: string,
  rule: StatementDayRule
): Promise<Account> {
  if (rule !== 'next' && rule !== 'current') {
    throw new Error('出账日消费归属规则无效');
  }
  let before: Account | null = null;
  let after: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_statement_rule_updated',
    message: '更新信用账户出账日归属规则',
    context: () => ({
      input: { accountId: id, statementDayRule: rule },
      ...(before ? { before: { statementDayRule: before.statementDayRule } } : {}),
      ...(after ? { after: { statementDayRule: after.statementDayRule } } : {}),
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        if (existing.templateType !== 'credit') {
          throw new Error('仅信用账户支持设置出账日消费归属规则');
        }
        before = existing;
        step('读取账户快照', { accountId: id, statementDayRule: existing.statementDayRule });
        await setAccountStatementDayRuleRow(tx, id, rule, new Date().toISOString());
        step('写入出账日归属规则', { statementDayRule: rule });
        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('更新出账日规则后读取账户失败');
        }
        after = updated;
        return updated;
      }),
  });
}
