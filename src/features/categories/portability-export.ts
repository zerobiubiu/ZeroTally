import type { SqlExecutor } from '../../db/types';
import { logInfo } from '../../shared/diagnostics/logger';
import { CHECKSUM_ALGORITHM, computeJsonChecksum } from '../../shared/integrity/checksum';
import { findCategories } from './repository';
import { buildCategoryTree } from './rules';
import type { Category, CategoryType } from './types';

export const CATEGORY_EXPORT_SCHEMA_VERSION = 1;

export interface ExportedCategoryChildItem {
  id?: string;
  name: string;
  icon: string;
  isArchived?: boolean;
}

export interface ExportedCategoryRootItem {
  id?: string;
  name: string;
  icon: string;
  color: string;
  isArchived?: boolean;
  children?: ExportedCategoryChildItem[];
}

export interface CategoriesExportPayload {
  app: 'ZeroTally';
  kind: 'categories';
  schemaVersion: number;
  exportedAt: string;
  integrity: {
    algorithm: typeof CHECKSUM_ALGORITHM;
    checksum: string;
  };
  expense: ExportedCategoryRootItem[];
  income: ExportedCategoryRootItem[];
}

export function buildCategoriesExportFilename(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `ZeroTally-categories-${y}-${m}-${d}.json`;
}

export function buildCategoriesExportPayload(
  categories: readonly Category[],
  exportedAt: string = new Date().toISOString()
): CategoriesExportPayload {
  const buildSide = (type: CategoryType): ExportedCategoryRootItem[] => {
    const filtered = categories.filter((c) => c.type === type);
    const tree = buildCategoryTree(filtered);
    const sortedTree = [...tree].sort((a, b) => {
      if (a.category.isArchived !== b.category.isArchived) {
        return a.category.isArchived ? 1 : -1;
      }
      return a.category.sortOrder - b.category.sortOrder;
    });

    return sortedTree.map((node) => {
      const sortedChildren = [...node.children].sort((a, b) => {
        if (a.isArchived !== b.isArchived) {
          return a.isArchived ? 1 : -1;
        }
        return a.sortOrder - b.sortOrder;
      });
      return {
        id: node.category.id,
        name: node.category.name,
        icon: node.category.icon,
        color: node.category.color,
        isArchived: node.category.isArchived,
        children: sortedChildren.map((child) => ({
          id: child.id,
          name: child.name,
          icon: child.icon,
          isArchived: child.isArchived,
        })),
      };
    });
  };

  const expense = buildSide('expense');
  const income = buildSide('income');
  const checksum = computeJsonChecksum({ expense, income });

  return {
    app: 'ZeroTally',
    kind: 'categories',
    schemaVersion: CATEGORY_EXPORT_SCHEMA_VERSION,
    exportedAt,
    integrity: {
      algorithm: CHECKSUM_ALGORITHM,
      checksum,
    },
    expense,
    income,
  };
}

export async function generateCategoriesExport(
  db: SqlExecutor,
  now: Date = new Date()
): Promise<{
  filename: string;
  mimeType: string;
  content: string;
  categoryCount: number;
}> {
  const categories = await findCategories(db, { includeArchived: true });
  const payload = buildCategoriesExportPayload(categories, now.toISOString());
  const filename = buildCategoriesExportFilename(now);
  logInfo('categories', 'categories_exported', '生成分类 JSON 导出', {
    filename,
    categoryCount: categories.length,
    expenseRootCount: payload.expense.length,
    incomeRootCount: payload.income.length,
  });
  return {
    filename,
    mimeType: 'application/json',
    content: `${JSON.stringify(payload, null, 2)}\n`,
    categoryCount: categories.length,
  };
}
