import type { SqlExecutor } from '../../db/types';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import type { DiagnosticLevel } from '../../shared/diagnostics/types';
import { createId } from '../../shared/id/id';
import {
  countActiveRootCategories,
  countCategoryTreeTransactions,
  deleteCategoryTreeRows,
  findActiveSiblingByName,
  findCategories,
  findCategoryById,
  findChildCategories,
  getNextCategorySortOrder,
  insertCategoryRow,
  migrateCategoryTreeReferences,
  setCategoryTreeArchivedFlag,
  updateCategoryParentAndSortRow,
  updateCategoryRow,
  updateCategorySortOrders,
  updateChildrenColorRows,
} from './repository';
import {
  assertValidParentCategory,
  normalizeCreateCategoryInput,
  normalizeUpdateCategoryInput,
} from './rules';
import type {
  Category,
  CategoryType,
  CreateCategoryInput,
  UpdateCategoryInput,
} from './types';

/** 分类树快照：分类自身 + 全部子分类，供写操作前后状态对照 */
async function snapshotCategoryTree(
  db: SqlExecutor,
  id: string
): Promise<Record<string, unknown> | null> {
  const category = await findCategoryById(db, id);
  return category
    ? { category: { ...category }, children: await findChildCategories(db, id) }
    : null;
}

async function findTemplatesUnderCategory(
  db: SqlExecutor,
  id: string
): Promise<Record<string, unknown>[]> {
  return db.getAll<Record<string, unknown>>(
    `SELECT * FROM quick_templates
     WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
    [id, id]
  );
}

/** 分类写操作统一编排：单事务执行，聚合一条含前后分类树的日志，失败（含校验失败）同样留痕 */
async function traceCategoryChange<T>(
  db: SqlExecutor,
  options: {
    event: string;
    message: string;
    level?: DiagnosticLevel;
    input: Record<string, unknown>;
    /** 待追踪的分类 ID；新建场景由 run 返回后确定 */
    targetId: string | null;
    resolveId?: (result: T) => string;
    extra?: (result: T) => Record<string, unknown>;
    run: (tx: SqlExecutor, step: TraceStep) => Promise<T>;
  }
): Promise<T> {
  let before: Record<string, unknown> | null = null;
  let after: Record<string, unknown> | null = null;
  let extra: Record<string, unknown> = {};
  return traceWriteOperation({
    module: 'categories',
    event: options.event,
    message: options.message,
    level: options.level,
    context: () => ({ input: options.input, before, after, ...extra }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        before = options.targetId ? await snapshotCategoryTree(tx, options.targetId) : null;
        const result = await options.run(tx, step);
        const id = options.resolveId?.(result) ?? options.targetId;
        after = id ? await snapshotCategoryTree(tx, id) : null;
        extra = options.extra?.(result) ?? {};
        return result;
      }),
  });
}

export async function listCategories(
  db: SqlExecutor,
  options?: { type?: CategoryType; includeArchived?: boolean }
): Promise<Category[]> {
  return findCategories(db, options);
}

export async function getCategoryTreeTransactionCount(
  db: SqlExecutor,
  id: string
): Promise<number> {
  return countCategoryTreeTransactions(db, id);
}

export async function createCategory(
  db: SqlExecutor,
  rawInput: CreateCategoryInput
): Promise<Category> {
  return traceCategoryChange(db, {
    event: 'category_created',
    message: '新增分类',
    input: { ...rawInput },
    targetId: null,
    resolveId: (category) => category.id,
    run: async (tx, step) => {
      const category = await createCategoryInTransaction(tx, rawInput);
      step('校验并写入分类行', { categoryId: category.id, parentId: category.parentId });
      return category;
    },
  });
}

async function createCategoryInTransaction(
  db: SqlExecutor,
  rawInput: CreateCategoryInput
): Promise<Category> {
  const input = normalizeCreateCategoryInput(rawInput);
  const parentId = input.parentId ?? null;

  if (parentId !== null) {
    assertValidParentCategory(await findCategoryById(db, parentId), input.type);
  }

  const duplicate = await findActiveSiblingByName(db, input.type, parentId, input.name);
  if (duplicate) {
    throw new Error(`同级已存在分类「${input.name}」`);
  }

  const sortOrder = await getNextCategorySortOrder(db, input.type, parentId);
  const category: Category = {
    id: createId('cat'),
    name: input.name,
    type: input.type,
    icon: input.icon,
    color: input.color,
    parentId,
    isSystem: false,
    isArchived: false,
    sortOrder,
    createdAt: new Date().toISOString(),
  };

  await insertCategoryRow(db, category);
  return category;
}

/**
 * 更新分类名称、图标、颜色，并支持同事务内完成层级互转：
 * - 二级 → 一级（`parentId: null`）：校验一级不重名，自动分配一级队列末尾排序并保留独立颜色；
 * - 二级 → 另一一级（`parentId: newRootId`）：校验目标一级合法且不重名，自动继承目标一级颜色；
 * - 一级 → 二级（`parentId: targetRootId`）：保障同类型至少保留 1 个启用一级分类；若原一级下已有子分类，
 *   先校验无同名冲突，再在同一事务内将原一级及其全部子分类平滑归入目标一级下，严格遵守两级层级上限。
 */
export async function updateCategory(
  db: SqlExecutor,
  id: string,
  rawInput: UpdateCategoryInput
): Promise<Category> {
  return traceCategoryChange(db, {
    event: 'category_updated',
    message: '更新分类',
    input: { id, ...rawInput },
    targetId: id,
    run: async (tx, step) => {
      const input = normalizeUpdateCategoryInput(rawInput);
      const existing = await findCategoryById(tx, id);
      if (!existing) {
        throw new Error('分类不存在');
      }

      const nextParentId = input.parentId !== undefined ? input.parentId : existing.parentId;
      const levelChanged = nextParentId !== existing.parentId;

      if (!levelChanged) {
        const duplicate = await findActiveSiblingByName(
          tx,
          existing.type,
          existing.parentId,
          input.name
        );
        if (duplicate && duplicate.id !== id) {
          throw new Error(`同级已存在分类「${input.name}」`);
        }

        await updateCategoryRow(tx, id, {
          name: input.name,
          icon: input.icon,
          color: input.color,
        });
        if (existing.parentId === null && input.color !== existing.color) {
          await updateChildrenColorRows(tx, id, input.color);
        }
      } else if (nextParentId === null) {
        // 二级分类 → 一级分类
        const duplicate = await findActiveSiblingByName(tx, existing.type, null, input.name);
        if (duplicate && duplicate.id !== id) {
          throw new Error(`一级分类中已存在同名分类「${input.name}」`);
        }
        const nextSortOrder = await getNextCategorySortOrder(tx, existing.type, null);
        await updateCategoryRow(tx, id, {
          name: input.name,
          icon: input.icon,
          color: input.color,
          parentId: null,
          sortOrder: nextSortOrder,
        });
      } else {
        // 一级分类 → 二级分类，或二级分类更换所属一级
        if (nextParentId === existing.id) {
          throw new Error('不能将分类设为自己的子分类');
        }
        const targetParent = await findCategoryById(tx, nextParentId);
        assertValidParentCategory(targetParent, existing.type);
        const validTargetParent = targetParent!;

        if (existing.parentId === null && !existing.isArchived) {
          const activeRoots = await countActiveRootCategories(tx, existing.type);
          if (activeRoots <= 1) {
            throw new Error(
              `至少需要保留一个启用的${existing.type === 'expense' ? '支出' : '收入'}一级分类`
            );
          }
        }

        const duplicate = await findActiveSiblingByName(
          tx,
          existing.type,
          validTargetParent.id,
          input.name
        );
        if (duplicate && duplicate.id !== id) {
          throw new Error(`「${validTargetParent.name}」下已存在同名子分类「${input.name}」`);
        }

        const existingChildren =
          existing.parentId === null ? await findChildCategories(tx, existing.id) : [];

        if (existingChildren.length > 0) {
          const targetSiblings = await findChildCategories(tx, validTargetParent.id);
          const targetActiveNames = new Set(
            targetSiblings.filter((c) => !c.isArchived).map((c) => c.name)
          );
          for (const child of existingChildren) {
            if (child.isArchived) {
              continue;
            }
            if (child.name === input.name) {
              throw new Error(`其下子分类「${child.name}」与当前分类同名，请先重命名后再转换`);
            }
            if (targetActiveNames.has(child.name)) {
              throw new Error(
                `「${validTargetParent.name}」下已存在同名子分类「${child.name}」，请先重命名后再转换`
              );
            }
          }
        }

        let nextSortOrder = await getNextCategorySortOrder(tx, existing.type, validTargetParent.id);
        await updateCategoryRow(tx, id, {
          name: input.name,
          icon: input.icon,
          color: validTargetParent.color,
          parentId: validTargetParent.id,
          sortOrder: nextSortOrder,
        });

        for (const child of existingChildren) {
          nextSortOrder += 10;
          await updateCategoryParentAndSortRow(
            tx,
            child.id,
            validTargetParent.id,
            validTargetParent.color,
            nextSortOrder
          );
        }

      step('并入目标一级分类', {
        targetParentId: validTargetParent.id,
        flattenedChildren: existingChildren.map((child) => child.id),
      });
      }

      const updated = await findCategoryById(tx, id);
      if (!updated) {
        throw new Error('更新分类后读取失败');
      }
      return updated;
    },
  });
}

/**
 * 停用分类（一级分类连带停用其全部二级分类）：
 * - 停用后不再出现在记一笔可选列表中，历史账务记录完整保留；
 * - 每种类型（支出/收入）至少保留 1 个启用的一级分类。
 */
export async function archiveCategory(db: SqlExecutor, id: string): Promise<Category> {
  return traceCategoryChange(db, {
    event: 'category_archived',
    message: '停用分类',
    level: 'warn',
    input: { id },
    targetId: id,
    run: async (tx, step) => {
      const existing = await findCategoryById(tx, id);
      if (!existing) {
        throw new Error('分类不存在');
      }
      if (!existing.isArchived && existing.parentId === null) {
        const activeRoots = await countActiveRootCategories(tx, existing.type);
        if (activeRoots <= 1) {
          throw new Error(`至少需要保留一个启用的${existing.type === 'expense' ? '支出' : '收入'}分类`);
        }
      }
      step('校验保留一级分类保护', { categoryId: id, type: existing.type });
      await setCategoryTreeArchivedFlag(tx, id, true);
      step('写入分类停用标记', { categoryId: id });
      const updated = await findCategoryById(tx, id);
      if (!updated) {
        throw new Error('停用分类后读取失败');
      }
      return updated;
    },
  });
}

/**
 * 彻底删除分类（一级分类连带删除其全部二级分类），支持将历史账务原子迁移至指定的同类型可用分类：
 * - 每种类型至少保留 1 个启用的一级分类；
 * - 若该分类或其二级分类下存在历史账目，必须提供目标迁移分类 `migrateToCategoryId`（不能为自身或自身子分类、须同类型且已启用）；
 * - 在同一 SQLite 事务内先迁移关联账目与快捷模板，再物理删除原分类树。
 */
export async function deleteCategoryWithMigration(
  db: SqlExecutor,
  id: string,
  migrateToCategoryId?: string | null
): Promise<{ migratedCount: number }> {
  const now = new Date().toISOString();
  return traceCategoryChange(db, {
    event: 'category_deleted',
    message: '删除分类',
    level: 'warn',
    input: { id, migrateToCategoryId: migrateToCategoryId ?? null },
    targetId: id,
    extra: (result) => ({ ...result }),
    run: async (tx, step) => {
      const existing = await findCategoryById(tx, id);
      if (!existing) {
        throw new Error('分类不存在');
      }

      if (!existing.isArchived && existing.parentId === null) {
        const activeRoots = await countActiveRootCategories(tx, existing.type);
        if (activeRoots <= 1) {
          throw new Error(`至少需要保留一个启用的${existing.type === 'expense' ? '支出' : '收入'}分类`);
        }
      }

      const txCount = await countCategoryTreeTransactions(tx, id);
      let migratedCount = 0;

      if (txCount > 0) {
        if (!migrateToCategoryId) {
          throw new Error('该分类下存在历史账目，请选择要迁移的目标分类');
        }
        const target = await findCategoryById(tx, migrateToCategoryId);
        if (!target || target.isArchived) {
          throw new Error('所选迁移目标分类不存在或已停用');
        }
        if (target.type !== existing.type) {
          throw new Error('迁移目标分类必须与原分类同为支出或收入');
        }
        if (target.id === existing.id || target.parentId === existing.id) {
          throw new Error('不能迁移到待删除的分类或其子分类下');
        }
        migratedCount = await migrateCategoryTreeReferences(tx, id, target.id, now);
      } else if (migrateToCategoryId) {
        // 无账目但若快捷模板引用到该分类，也同步迁走避免外键冲突
        const target = await findCategoryById(tx, migrateToCategoryId);
        if (target && !target.isArchived && target.type === existing.type && target.id !== id && target.parentId !== id) {
          await migrateCategoryTreeReferences(tx, id, target.id, now);
        }
      } else {
        // 无历史账目时清理可能指向待删分类树的快捷模板，防止外键约束失败
        step('清理引用该分类的快捷模板', {
          templates: await findTemplatesUnderCategory(tx, id),
        });
        await tx.run(
          `DELETE FROM quick_templates
           WHERE category_id = ?
              OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
          [id, id]
        );
      }

      await deleteCategoryTreeRows(tx, id);
      return { migratedCount };
    },
  });
}

/**
 * 删除或归档分类（保留既有兼容接口：已引用或系统预设改为停用，否则物理删除）。
 */
export async function removeOrArchiveCategory(
  db: SqlExecutor,
  id: string
): Promise<{ action: 'archived' | 'deleted' }> {
  return traceCategoryChange(db, {
    event: 'category_removed',
    message: '删除或停用分类',
    level: 'warn',
    input: { id },
    targetId: id,
    extra: (result) => ({ ...result }),
    run: async (tx, step) => {
      const existing = await findCategoryById(tx, id);
      if (!existing) {
        throw new Error('分类不存在');
      }

      if (!existing.isArchived && existing.parentId === null) {
        const activeRoots = await countActiveRootCategories(tx, existing.type);
        if (activeRoots <= 1) {
          throw new Error(`至少需要保留一个${existing.type === 'expense' ? '支出' : '收入'}分类`);
        }
      }

      const txCount = await countCategoryTreeTransactions(tx, id);
      if (existing.isSystem || txCount > 0) {
        step('校验保留一级分类保护', { categoryId: id, type: existing.type });
        await setCategoryTreeArchivedFlag(tx, id, true);
        step('写入分类停用标记', { categoryId: id });
        return { action: 'archived' as const };
      }

      step('清理引用该分类的快捷模板', {
        templates: await findTemplatesUnderCategory(tx, id),
      });
      await tx.run(
        `DELETE FROM quick_templates
         WHERE category_id = ?
            OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
        [id, id]
      );
      await deleteCategoryTreeRows(tx, id);
      return { action: 'deleted' as const };
    },
  });
}

/**
 * 恢复已停用分类：一级分类连带恢复其二级分类；二级分类要求上级已启用。
 */
export async function restoreCategory(db: SqlExecutor, id: string): Promise<Category> {
  return traceCategoryChange(db, {
    event: 'category_restored',
    message: '恢复已停用分类',
    input: { id },
    targetId: id,
    run: async (tx, step) => {
      const restored = await restoreCategoryInTransaction(tx, id);
      step('校验同名并恢复分类树', { categoryId: restored.id });
      return restored;
    },
  });
}

async function restoreCategoryInTransaction(db: SqlExecutor, id: string): Promise<Category> {
  const existing = await findCategoryById(db, id);
  if (!existing) {
    throw new Error('分类不存在');
  }
  if (existing.parentId !== null) {
    const parent = await findCategoryById(db, existing.parentId);
    if (parent?.isArchived) {
      throw new Error(`请先恢复上级分类「${parent.name}」`);
    }
  }
  const duplicate = await findActiveSiblingByName(
    db,
    existing.type,
    existing.parentId,
    existing.name
  );
  if (duplicate && duplicate.id !== id) {
    throw new Error(`已有启用的同名分类「${existing.name}」，请先重命名后再恢复`);
  }
  await setCategoryTreeArchivedFlag(db, id, false);
  const updated = await findCategoryById(db, id);
  if (!updated) {
    throw new Error('恢复分类后读取失败');
  }
  return updated;
}

/**
 * 同级分类拖拽排序持久化：仅校验并重排同一 type 与同一 parentId 下的分类，严禁跨级交叉。
 */
export async function reorderCategories(
  db: SqlExecutor,
  type: CategoryType,
  parentId: string | null,
  orderedIds: readonly string[]
): Promise<void> {
  if (orderedIds.length === 0) {
    return;
  }

  let beforeOrder: string[] = [];
  let afterOrder: string[] = [];
  await traceWriteOperation({
    module: 'categories',
    event: 'categories_reordered',
    message: '分类拖拽排序',
    context: () => ({
      input: { type, parentId, orderedIds },
      before: { order: beforeOrder },
      after: { order: afterOrder },
    }),
    run: async (step) => db.withTransaction(async (tx) => {
    const all = await findCategories(tx, { type, includeArchived: true });
    beforeOrder = all.filter((c) => c.parentId === parentId).map((c) => c.id);
    const siblingMap = new Map(
      all.filter((c) => c.parentId === parentId).map((c) => [c.id, c])
    );

    const validated: string[] = [];
    const seen = new Set<string>();
    for (const id of orderedIds) {
      if (siblingMap.has(id) && !seen.has(id)) {
        validated.push(id);
        seen.add(id);
      }
    }
    // 将未列入 orderedIds 的其余同级分类（例如停用项）按原顺序追加到末尾
    for (const cat of all) {
      if (cat.parentId === parentId && !seen.has(cat.id)) {
        validated.push(cat.id);
        seen.add(cat.id);
      }
    }

    await updateCategorySortOrders(tx, validated);
    afterOrder = validated;
    step('批量更新同级排序', { count: validated.length });
    }),
  });
}
