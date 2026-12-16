import { createContext, useContext } from 'react';
import type { LedgerPeriodMode, TransactionPressMenuState } from '../transactions';

export type MainTabRouteName = 'index' | 'assets';

export interface MainDrawerContextValue {
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  /** 明细页当前周期模式（由全局固定顶栏与明细页共享） */
  ledgerPeriodMode: LedgerPeriodMode;
  setLedgerPeriodMode: (mode: LedgerPeriodMode) => void;
  /** 将明细页长按滑选浮层提升到 Tabs 顶层（底栏之上），避免被底栏遮挡裁切 */
  setTabPressMenu: (menu: TransactionPressMenuState | null) => void;
  /** 资产页长按拖拽排序期间禁用外层 Tab 横滑手势 */
  setAccountDragging: (dragging: boolean) => void;
  /** 注册当前页「再次点按已选中 Tab 平滑回顶」处理器（返回 true 表示实际执行了回顶） */
  registerTabScrollTopHandler: (
    routeName: MainTabRouteName,
    handler: () => boolean,
  ) => () => void;
  /** 触发指定主 Tab 页回顶（若已在顶部则返回 false） */
  triggerTabScrollTop: (routeName: MainTabRouteName) => boolean;
}

const DEFAULT_VALUE: MainDrawerContextValue = {
  isDrawerOpen: false,
  openDrawer: () => {},
  closeDrawer: () => {},
  ledgerPeriodMode: 'month',
  setLedgerPeriodMode: () => {},
  setTabPressMenu: () => {},
  setAccountDragging: () => {},
  registerTabScrollTopHandler: () => () => {},
  triggerTabScrollTop: () => false,
};

export const MainDrawerContext = createContext<MainDrawerContextValue>(DEFAULT_VALUE);

export function useMainDrawer(): MainDrawerContextValue {
  return useContext(MainDrawerContext);
}
