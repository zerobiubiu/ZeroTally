import type { SqlExecutor } from '../../db/types';
import { getAppSetting, setAppSetting } from '../settings/repository';

const RECENT_CATEGORY_ICONS_KEY = 'category_recent_icons_v1';
const MAX_RECENT_ICONS = 6;

/** 读取最近使用过的分类图标（新的在前，去重，最多 6 个） */
export async function getRecentCategoryIcons(db: SqlExecutor): Promise<string[]> {
  const raw = await getAppSetting(db, RECENT_CATEGORY_ICONS_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.length > 0)
      .slice(0, MAX_RECENT_ICONS);
  } catch {
    return [];
  }
}

/** 记录一次分类图标使用；保存分类后调用，失败不阻塞主流程 */
export async function rememberRecentCategoryIcon(db: SqlExecutor, icon: string): Promise<string[]> {
  const trimmed = icon.trim();
  if (!trimmed) {
    return getRecentCategoryIcons(db);
  }
  const previous = await getRecentCategoryIcons(db);
  const next = [trimmed, ...previous.filter((item) => item !== trimmed)].slice(0, MAX_RECENT_ICONS);
  await setAppSetting(db, RECENT_CATEGORY_ICONS_KEY, JSON.stringify(next), undefined, {
    silent: true,
  });
  return next;
}

export const RECENT_CATEGORY_ICONS_SETTING_KEY = RECENT_CATEGORY_ICONS_KEY;
export const MAX_RECENT_CATEGORY_ICONS = MAX_RECENT_ICONS;