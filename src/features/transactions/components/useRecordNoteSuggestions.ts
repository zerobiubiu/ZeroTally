import { useEffect, useState } from 'react';
import type { SqlExecutor } from '../../../db/types';
import { getFrequentCategoryNotes } from '../service';

/** 记一笔备注胶囊：按当前分类加载近 30 天高频备注（转账/无分类返回空） */
export function useRecordNoteSuggestions(
  db: SqlExecutor,
  txType: string,
  categoryId: string | null,
  revision: number
): readonly string[] {
  const [loaded, setLoaded] = useState<{ categoryId: string; notes: readonly string[] }>({
    categoryId: '',
    notes: [],
  });

  useEffect(() => {
    let active = true;
    if (txType === 'transfer' || !categoryId) {
      return () => {
        active = false;
      };
    }
    void getFrequentCategoryNotes(db, categoryId, { limit: 4 })
      .then((notes) => {
        if (active) setLoaded({ categoryId, notes });
      })
      .catch(() => {
        if (active) setLoaded({ categoryId, notes: [] });
      });
    return () => {
      active = false;
    };
  }, [db, categoryId, revision, txType]);

  if (txType === 'transfer' || !categoryId || loaded.categoryId !== categoryId) {
    return [];
  }
  return loaded.notes;
}
