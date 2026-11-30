# 0056 - 明细页单日汇总点按切换「收支 / 结余」显示

- **状态**：已执行
- **影响范围**：`app/(tabs)/index.tsx`（仅展示层）、CHANGELOG 与文档索引
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0031-ledger-daily-totals-and-all-mode-year.md](0031-ledger-daily-totals-and-all-mode-year.md)

## 1. 背景

明细页（「按月 / 按年 / 全部」三种周期模式）按日分组的日头小计自 0031 起固定显示「支 xx / 收 xx」（当日退款计入收）。用户希望在快速浏览时能直接看到某一天的净结余，而不必心算收支差额：点按日头小计区域即可切换为显示当日「结余」，再点按切回收支模式；默认收支模式，无需记录状态。

## 2. 方案

- **仅改展示层**：日头小计渲染位于 [app/(tabs)/index.tsx](../../app/(tabs)/index.tsx)（非共享组件；账户详情页为各自实现，按任务边界不改动）。`groupTransactionsByDay` 聚合、transactions service 与 SQL 完全不动。
- **切换状态**：页面组件本地 `useState<ReadonlySet<string>>`（键为 `section.occurredOn` 日期串），集合内的日期显示结余模式，其余显示收支模式；逐日独立、仅内存态，不写 SQLite、不持久化，重新进入页面回到默认收支模式。
- **结余口径**：当日结余 = `section.incomeCents − section.expenseCents`（单位分，收含当日退款，沿用 0031 口径），可为负。
- **展示样式**：结余文案「结余 +xx.xx / -xx.xx」，零结余显示「结余 0.00」，无辅助说明文字；金额复用 [money.ts](../../src/shared/money/money.ts) 的 `formatCentsPlain`（千分位 + 两位小数）与 `formatCentsToYuan`（无障碍标签），保持 `tabular-nums` 与 `theme.fontSize.xs`。正数用 `theme.colors.income`、负数用 `theme.colors.expense`、零用与原日小计一致的 `theme.colors.textMuted`；符号显式呈现，不单靠颜色传递语义。
- **交互与无障碍**：小计区域由 `View` 改为 react-native `Pressable`（`hitSlop={8}` 扩大热区），`accessibilityRole="button"`，`accessibilityLabel` 说明当前模式与点按可切换（收支模式：「当日收支小计，点按切换为结余显示」；结余模式：「当日结余 ¥xx.xx，点按切换为收支显示」）；点按触发 [haptics](../../src/shared/haptics/haptics.ts) 的 `hapticLight`。不引入新依赖。

## 3. 实施（改动文件清单）

- 修改文件：
  - [app/(tabs)/index.tsx](../../app/(tabs)/index.tsx)：新增 `balanceDays` 内存态与 `toggleDayBalance` 回调；日头小计改为 `Pressable` 双模式渲染；文件头部「约束简报」同步补充新交互一行。
  - [CHANGELOG.md](../../CHANGELOG.md)：`[2.2.0]` 节「新增与优化」补一条。
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)：索引各补一行 0056。
- 未改动：`src/features/transactions/rules.ts`、`service.ts`、SQL、`app/account-detail.tsx`、`app/search.tsx` 及任何主题/设置文件。

## 4. 执行验证记录

- **执行环境**：Windows 11（10.0.26300），Bun 1.4.5，Node.js v26.13.1
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：
  - `node scripts/check-version.mjs`：`版本校验通过：v2.2.0`
  - `tsc --noEmit`：0 错误
  - `eslint .`：0 错误 0 警告
  - `vitest run`：**Test Files 39 passed (39)，Tests 158 passed (158)**（1.08s）
- **验证结论**：通过。既有测试无日头文案/结构断言，无需更新；纯 UI 内存态不新增琐碎测试。
- **已知限制**：本次未构建 APK、未做真机验证；点按热区手感、结余语义色在明暗主题下的实际观感与 TalkBack 朗读效果需真机确认。

## 5. 后续验证建议

1. 真机在「按月 / 按年 / 全部」三种模式下点按任意日头小计：确认切换为「结余 ±xx.xx」且再点按切回「支 / 收」，逐日互不影响，伴随轻震动。
2. 构造纯退款日与收支持平日：确认结余分别为正数（绿色）、0.00（灰色）；纯支出日为负数（红色），金额与顶部总览口径可对账。
3. 切走再回到明细页（或杀进程重进）：确认所有日头回到默认收支模式，无状态残留。
4. 开启 TalkBack 聚焦日头小计：确认按角色「按钮」朗读且标签随当前模式更新。