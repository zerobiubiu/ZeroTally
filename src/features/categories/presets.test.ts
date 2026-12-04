import { describe, expect, it } from 'vitest';
import { ALL_CATALOG_ICONS } from '../../shared/ui/icon-catalog';
import { PRESET_CATEGORIES } from './presets';

describe('默认分类预设', () => {
  it('包含 14 个支出 + 5 个收入一级、共 80 个二级，ID 唯一', () => {
    const roots = PRESET_CATEGORIES.filter((c) => c.parentId === null);
    const children = PRESET_CATEGORIES.filter((c) => c.parentId !== null);
    expect(roots.filter((c) => c.type === 'expense')).toHaveLength(14);
    expect(roots.filter((c) => c.type === 'income')).toHaveLength(5);
    expect(children).toHaveLength(80);
    expect(new Set(PRESET_CATEGORIES.map((c) => c.id)).size).toBe(PRESET_CATEGORIES.length);
  });

  it('全部图标在目录内，且二级分类继承一级颜色', () => {
    const icons = new Set(ALL_CATALOG_ICONS);
    const rootById = new Map(
      PRESET_CATEGORIES.filter((c) => c.parentId === null).map((c) => [c.id, c])
    );
    const badIcons: string[] = [];
    for (const category of PRESET_CATEGORIES) {
      if (!icons.has(category.icon)) {
        badIcons.push(`${category.name}:${category.icon}`);
      }
      expect(category.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      if (category.parentId) {
        expect(category.color).toBe(rootById.get(category.parentId)?.color);
        expect(category.type).toBe(rootById.get(category.parentId)?.type);
      }
    }
    expect(badIcons).toEqual([]);
  });
});