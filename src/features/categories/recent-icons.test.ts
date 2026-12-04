import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import type { SqlExecutor } from '../../db/types';
import {
  getRecentCategoryIcons,
  MAX_RECENT_CATEGORY_ICONS,
  RECENT_CATEGORY_ICONS_SETTING_KEY,
  rememberRecentCategoryIcon,
} from './recent-icons';

describe('分类最近图标持久化', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
  });

  afterEach(() => {
    close();
  });

  it('按使用顺序去重，最多保留 6 个', async () => {
    expect(await getRecentCategoryIcons(db)).toEqual([]);

    await rememberRecentCategoryIcon(db, 'mci:coffee-outline');
    await rememberRecentCategoryIcon(db, 'mci:carrot');
    await rememberRecentCategoryIcon(db, 'mci:coffee-outline');

    expect(await getRecentCategoryIcons(db)).toEqual(['mci:coffee-outline', 'mci:carrot']);

    for (let i = 0; i < 8; i += 1) {
      await rememberRecentCategoryIcon(db, `mci:icon-${i}`);
    }
    const recent = await getRecentCategoryIcons(db);
    expect(recent).toHaveLength(MAX_RECENT_CATEGORY_ICONS);
    expect(recent[0]).toBe('mci:icon-7');
  });

  it('损坏的配置值回退为空列表', async () => {
    await db.run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)`,
      [RECENT_CATEGORY_ICONS_SETTING_KEY, '{not-json', new Date().toISOString()]
    );
    expect(await getRecentCategoryIcons(db)).toEqual([]);
  });
});