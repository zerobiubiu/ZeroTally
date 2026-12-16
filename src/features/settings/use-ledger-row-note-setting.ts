import { useEffect, useState } from 'react';
import type { SqlExecutor } from '../../db/types';
import { getLedgerRowNoteSetting } from './repository';

/** 读取「明细行显示备注摘要」偏好（默认开启），随账本 revision 变化刷新 */
export function useLedgerRowNoteSetting(db: SqlExecutor, revision: number): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    void getLedgerRowNoteSetting(db)
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db, revision]);

  return enabled;
}
