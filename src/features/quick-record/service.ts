import type { SqlExecutor } from '../../db/types';
import { getTodayIsoDate } from '../../shared/date/date';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import { findAccountById } from '../accounts/repository';
import { findCategoryById } from '../categories/repository';
import { checkAccountTransactionRestriction } from '../transactions/rules';
import { createTransaction } from '../transactions/service';
import type { Transaction } from '../transactions/types';
import {
  deleteQuickTemplateRow,
  findActiveQuickTemplateButtons,
  findAllQuickTemplates,
  findQuickTemplateById,
  findQuickTemplateOrder,
  findRecommendedQuickCandidates,
  findStarterQuickTemplateContext,
  getNextQuickTemplateSortOrder,
  insertQuickTemplateRow,
  updateQuickTemplateRow,
  updateQuickTemplateSortOrder,
} from './repository';
import {
  buildStarterRecommendedQuickButtons,
  rankRecommendedQuickButtons,
  resolveRecommendationWindow,
  STARTER_QUICK_TEMPLATE_SPECS,
} from './recommendation-rules';
import type {
  CreateQuickTemplateInput,
  QuickRecordButtonItem,
  QuickTemplate,
  UpdateQuickTemplateInput,
} from './types';

function normalizeQuickTemplateInput(input: CreateQuickTemplateInput): CreateQuickTemplateInput {
  const name = input.name.trim();
  if (!name) {
    throw new Error('请输入快捷项名称');
  }
  if (name.length > 12) {
    throw new Error('快捷项名称不能超过 12 个字符');
  }
  if (
    !Number.isSafeInteger(input.amountCents) ||
    input.amountCents <= 0 ||
    input.amountCents > MAX_AMOUNT_CENTS
  ) {
    throw new Error('请输入大于 0 且在有效范围内的金额');
  }
  const note = (input.note ?? '').trim();
  if (note.length > 60) {
    throw new Error('默认备注不能超过 60 个字符');
  }
  return {
    ...input,
    name,
    note,
  };
}

async function verifyTemplateReferences(
  db: SqlExecutor,
  input: CreateQuickTemplateInput
): Promise<void> {
  const [category, account] = await Promise.all([
    findCategoryById(db, input.categoryId),
    findAccountById(db, input.accountId),
  ]);
  if (!category || category.isArchived) {
    throw new Error('所选分类不可用');
  }
  if (category.type !== input.type) {
    throw new Error('所选分类与收支类型不匹配');
  }
  if (!account || account.isArchived || !account.isSelectable) {
    throw new Error('所选账户不可用');
  }
  const restriction = checkAccountTransactionRestriction({
    templateType: account.templateType,
    accountName: account.name,
    txType: input.type,
    role: 'account',
  });
  if (restriction) {
    throw new Error(restriction);
  }
}

export async function listAllQuickTemplates(db: SqlExecutor): Promise<QuickTemplate[]> {
  return findAllQuickTemplates(db);
}

/**
 * 加载快捷记账面板按钮列表：自定义模板与常用推荐同时返回。
 * - custom：全部活跃自定义模板（面板主体网格）；
 * - recommendations：优先返回近 30 天常用收支推荐（含今日，近 7 天权重 3 / 8–14 天权重 2 / 15–30 天权重 1，至少出现 2 次），
 *   在纯规则中按加权得分稳定排名后剔除与活跃模板同签名（type+分类+账户+金额）的已覆盖项并截取上限；
 *   当一条常用推荐都没有时，回退为冷启动推荐模板（预设日常分类 + 首个可用支出账户，同样经模板覆盖过滤）；
 *   每次打开面板或账本 revision 变化时由调用方重新拉取，无后台定时器。
 */
export async function listQuickRecordButtons(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<{ custom: QuickRecordButtonItem[]; recommendations: QuickRecordButtonItem[] }> {
  const window = resolveRecommendationWindow(todayIso);
  const [custom, candidates] = await Promise.all([
    findActiveQuickTemplateButtons(db),
    findRecommendedQuickCandidates(db, window),
  ]);
  const recommendations = rankRecommendedQuickButtons(candidates, custom);
  if (recommendations.length > 0) {
    return { custom, recommendations };
  }
  const starterContext = await findStarterQuickTemplateContext(
    db,
    STARTER_QUICK_TEMPLATE_SPECS.map((spec) => spec.categoryId)
  );
  return {
    custom,
    recommendations: buildStarterRecommendedQuickButtons(starterContext, custom),
  };
}

/** 只允许提交当前可见卡片的完整排列，隐藏卡片在全量序列中原位保留。 */
export async function reorderQuickTemplates(
  db: SqlExecutor,
  orderedIds: readonly string[]
): Promise<void> {
  let before: string[] = [];
  await traceWriteOperation({
    module: 'quick-record',
    event: 'templates_reordered',
    message: '调整快捷卡片顺序',
    context: () => ({ before: { order: before }, after: { order: orderedIds } }),
    run: (step) =>
      db.withTransaction(async (tx) => {
        const slots = await findQuickTemplateOrder(tx);
        before = slots.filter((slot) => slot.active).map((slot) => slot.id);
        const ids = new Set(orderedIds);
        if (ids.size !== orderedIds.length) {
          throw new Error('排序列表中有重复的快捷卡片');
        }
        if (before.length !== orderedIds.length || before.some((id) => !ids.has(id))) {
          throw new Error('快捷卡片已变化，请取消后重新排序');
        }
        step('校验可用卡片', { count: before.length });

        // 复用原有序号（包括删除留下的间隔）；旧备份有并列序号时才按全量顺序重新编号。
        const hasTies = slots.some((slot, i) => i > 0 && slots[i - 1]!.sortOrder === slot.sortOrder);
        const now = new Date().toISOString();
        let next = 0;
        for (const [index, slot] of slots.entries()) {
          const id = slot.active ? orderedIds[next++]! : slot.id;
          const sortOrder = hasTies ? (index + 1) * 10 : slot.sortOrder;
          if (id !== slot.id || sortOrder !== slot.sortOrder) {
            await updateQuickTemplateSortOrder(tx, id, sortOrder, now);
          }
        }
        step('保存卡片顺序');
      }),
  });
}

/** 诊断快照：快捷模板前后状态（含备注与排序） */
function quickTemplateLogSnapshot(record: QuickTemplate): Record<string, unknown> {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    amountCents: record.amountCents,
    categoryId: record.categoryId,
    accountId: record.accountId,
    note: record.note,
    sortOrder: record.sortOrder,
  };
}

export async function createQuickTemplate(
  db: SqlExecutor,
  rawInput: CreateQuickTemplateInput
): Promise<QuickTemplate> {
  let created: QuickTemplate | null = null;
  return traceWriteOperation({
    module: 'quick-record',
    event: 'template_created',
    message: '新增快捷记账模板',
    context: () => ({
      input: {
        name: rawInput.name,
        type: rawInput.type,
        amountCents: rawInput.amountCents,
        categoryId: rawInput.categoryId,
        accountId: rawInput.accountId,
        note: rawInput.note ?? '',
      },
      ...(created ? { after: quickTemplateLogSnapshot(created) } : {}),
    }),
    run: async (step) => {
      const input = normalizeQuickTemplateInput(rawInput);
      await verifyTemplateReferences(db, input);
      step('校验分类与账户引用', { categoryId: input.categoryId, accountId: input.accountId });

      const now = new Date().toISOString();
      const sortOrder = await getNextQuickTemplateSortOrder(db);
      const record: QuickTemplate = {
        id: createId('qtp'),
        name: input.name,
        type: input.type,
        amountCents: input.amountCents,
        categoryId: input.categoryId,
        accountId: input.accountId,
        note: input.note ?? '',
        sortOrder,
        createdAt: now,
        updatedAt: now,
      };
      await insertQuickTemplateRow(db, record);
      step('写入模板行', { templateId: record.id, amountCents: record.amountCents });
      created = record;
      return record;
    },
  });
}

export async function updateQuickTemplate(
  db: SqlExecutor,
  id: string,
  rawInput: UpdateQuickTemplateInput
): Promise<QuickTemplate> {
  let before: QuickTemplate | null = null;
  let after: QuickTemplate | null = null;
  return traceWriteOperation({
    module: 'quick-record',
    event: 'template_updated',
    message: '更新快捷记账模板',
    context: () => ({
      input: {
        id,
        name: rawInput.name,
        type: rawInput.type,
        amountCents: rawInput.amountCents,
        categoryId: rawInput.categoryId,
        accountId: rawInput.accountId,
        note: rawInput.note ?? '',
      },
      ...(before ? { before: quickTemplateLogSnapshot(before) } : {}),
      ...(after ? { after: quickTemplateLogSnapshot(after) } : {}),
    }),
    run: async (step) => {
      const existing = await findQuickTemplateById(db, id);
      if (!existing) {
        throw new Error('快捷项不存在');
      }
      before = existing;
      step('读取模板快照', { templateId: id });
      const input = normalizeQuickTemplateInput(rawInput);
      await verifyTemplateReferences(db, input);
      step('校验分类与账户引用', { categoryId: input.categoryId, accountId: input.accountId });

      const updated: QuickTemplate = {
        ...existing,
        name: input.name,
        type: input.type,
        amountCents: input.amountCents,
        categoryId: input.categoryId,
        accountId: input.accountId,
        note: input.note ?? '',
        updatedAt: new Date().toISOString(),
      };
      await updateQuickTemplateRow(db, updated);
      step('写入模板行', { templateId: updated.id, amountCents: updated.amountCents });
      after = updated;
      return updated;
    },
  });
}

export async function deleteQuickTemplate(db: SqlExecutor, id: string): Promise<void> {
  let before: QuickTemplate | null = null;
  await traceWriteOperation({
    module: 'quick-record',
    event: 'template_deleted',
    message: '删除快捷记账模板',
    level: 'warn',
    context: () => (before ? { before: quickTemplateLogSnapshot(before) } : {}),
    run: async (step) => {
      before = await findQuickTemplateById(db, id);
      step('读取模板快照', { templateId: id, existed: before !== null });
      await deleteQuickTemplateRow(db, id);
      step('删除模板行', { templateId: id });
    },
  });
}

/**
 * 一键快捷记账：直接根据按钮配置原子写入当日交易并联动余额。
 */
export async function executeQuickRecord(
  db: SqlExecutor,
  item: Pick<QuickRecordButtonItem, 'type' | 'amountCents' | 'categoryId' | 'accountId' | 'note'>,
  occurredOn: string = getTodayIsoDate()
): Promise<Transaction> {
  return createTransaction(db, {
    type: item.type,
    amountCents: item.amountCents,
    categoryId: item.categoryId,
    accountId: item.accountId,
    toAccountId: null,
    occurredOn,
    note: item.note,
  });
}
