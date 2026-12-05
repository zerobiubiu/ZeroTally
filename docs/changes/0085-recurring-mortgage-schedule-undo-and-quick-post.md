# 0085 周期账单：房贷还款计划、月供撤回与入账前提醒

- **状态**：已执行
- **影响范围**：周期账单（固定支出 / 房贷）入账与撤回、房贷还款计划查看、主界面快捷入账
- **生效版本**：v2.13.0（Android `versionCode: 62`）
- **前置 / 关联文档**：
  - [docs/changes/0046-recurring-bills-salary-mortgage-and-credit-cycle.md](0046-recurring-bills-salary-mortgage-and-credit-cycle.md)（周期账单中心）
  - [docs/changes/0067-module-state-logging.md](0067-module-state-logging.md)（周期配置写入诊断日志）

## 背景

房贷等周期账单虽可自动或手动入账，但存在三类信任缺口：

1. 房贷只显示「下期月供」，无法核对完整剩余还款计划与总利息；
2. 误记一笔月供后只能去明细里删除流水，房贷剩余本金/期数不会恢复，计划状态永久跑偏；
3. 同一还款月重复入账、超过还款日、或创建计划前本月已通过其他方式还款时没有任何提醒，且每次入账都要进入设置里的周期账单页。

## 方案与实施

### 1. 完整还款计划

- `src/features/recurring/mortgage-rules.ts` 新增：
  - `nextMonthlyDueDate(fromIso, dayOfCycle)`：严格晚于基准日的下一个还款日（1~28 收敛，跨年用 UTC 计算）；
  - `buildMortgageSchedule(...)`：按当前剩余本金、利率、期数逐期拆解本息，输出 `MortgageScheduleItem[]`（上限 600 期）。
- 新增二级页 `app/mortgage-schedule.tsx`（路由 `/mortgage-schedule?planId=...`，在 `app/_layout.tsx` 注册）：
  - 顶部汇总剩余本金 / 剩余期数 / 剩余总还款 / 其中利息 / 预计还清日期；
  - `FlatList` 虚拟化展示每期应还日期、月供、本金、利息与剩余本金；
  - 无上次还款日时从「上个月的还款日」起算，本月尚未入账的一期（无论已到日或未到日）会出现在首期，既不含上月旧期也不漏本月逾期；已入账则从下期开始；
  - 标注「按当前状态静态推算，实际以银行账单为准」。
- 周期账单房贷卡片的明细行新增「还款计划 ›」入口。

### 2. 入账可撤回

- `RecurringPlan` 新增 `lastPosting` 快照（`RecurringPostingSnapshot`）：流水 ID、周期键、入账日期/金额、入账前的 `lastPostedPeriod` / `lastPostedDate` / `amountCents`，房贷另存 `mortgageBefore`。
- `postPlanAtomically` 在创建流水后写快照。
- 提前还款、编辑计划都会清空 `lastPosting`：两者都会改写本金/期数或金额，旧快照若保留，撤回会覆盖新状态。
- 新增 `undoLastRecurringPosting`：同一事务内删除入账流水（复用 `deleteTransaction` 回滚账户余额与关联退款）并恢复计划状态，异常时整体回滚；若流水已在明细中被手工删除，则跳过删除、只恢复计划状态。
- UI：
  - 本期入账后卡片出现「撤回本期入账」图标（固定支出 / 弹性月薪 / 房贷通用）；
  - 入账成功 Toast 附带「撤回」按钮；首页快捷条同样支持当场撤回。

### 3. 入账前提醒

- `src/features/recurring/rules.ts` 新增纯函数 `evaluateRecurringPostingWarnings`，三类提醒：
  - `already_posted_period`：同一周期已入账过 → 同月两次记录；
  - `past_due`：今天超过每月还款日 → 可能滞纳金或本月已通过其他方式还款；
  - `same_month_expense`：本月该账户（同分类时限定分类）已有支出 → 可能已通过其他方式还款，覆盖「创建计划时本月已还过」的情况。
- `getRecurringPostingWarnings` 负责查询本月流水（仅固定支出 / 房贷），结果交给 `RecurringPostingWarningDialog` 二次确认；提醒不硬阻断。
- `useRecurringPosting` 统一「查提醒 → 确认 → 入账 → 撤回」状态机，并用同步 `useRef` 锁防止连点造成同月两笔。

### 4. 主界面快捷条

- 新增 `RecurringQuickStrip`，挂在主界面总览卡下方：
  - 仅展示「已到日、未入账」的固定支出 / 房贷，一键入账（带同样的提醒与撤回）；
  - 无待入账计划时不占位；保留「全部计划」入口。

### 改动文件清单

- `src/features/recurring/types.ts`
- `src/features/recurring/mortgage-rules.ts`、`mortgage-rules.test.ts`
- `src/features/recurring/rules.ts`、`rules.test.ts`
- `src/features/recurring/service.ts`、`service.test.ts`
- `src/features/recurring/use-recurring-posting.ts`（新增）
- `src/features/recurring/components/RecurringPostingWarningDialog.tsx`（新增）
- `src/features/recurring/components/RecurringQuickStrip.tsx`（新增）
- `app/mortgage-schedule.tsx`（新增）、`app/recurring.tsx`、`app/(tabs)/index.tsx`、`app/_layout.tsx`
- `src/features/onboarding/rules.ts`（新增首页待入账快捷条、房贷还款计划与撤回两条技巧）
- `README.md`（周期账单与房贷中心能力行）
- `package.json`、`app.json`（2.13.0 / versionCode 62）
- `CHANGELOG.md`、`docs/README.md`、`docs/changes/README.md`、本文档

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js；Android 无头模拟器 `emulator-5554`（1080×2400）。
- **验证命令与实际输出**：
  1. `bun run verify`：`版本校验通过：v2.13.0`，`tsc --noEmit` 0 错误，`eslint .` 0 警告，`vitest run` 58 个测试文件 / 340 条用例全部通过；
  2. 定向测试 `bunx vitest run src/features/recurring`：3 个文件 / 14 条用例通过，覆盖：
     - 还款计划 240 期日期推进、末期本金归零、总利息与 `computeTotalRemainingInterestCents` 一致；
     - 无上次还款日时本月未入账的一期作为首期：还款日 1 → 2026-12-01（逾期），还款日 20 → 2026-12-20（未到），不计入上月旧期；已入账时从下期开始；
     - 撤回后剩余期数 239→240、剩余本金恢复、流水删除、账户余额复原、二次撤回报错；
     - 提前还款清除旧撤回快照，撤回被拒绝；
     - 提醒命中 `past_due` / `already_posted_period` / `same_month_expense` 且信用卡不提醒；
  3. `bunx expo prebuild --platform android --no-install && bun run build:apk`：首次 `BUILD SUCCESSFUL in 3m 50s`；还款计划口径修正后增量重建 `BUILD SUCCESSFUL in 38s`，最终产物 `66,249,634` 字节（63.18 MB），SHA-256 `ec237b74ace311c87a98962e84af9db3d1cdfd10efff93392c6a2e8b926afb99`；
  4. `aapt2 dump badging`：`versionCode='62' versionName='2.13.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`；
  5. 模拟器安装启动后走完整链路：
     - 新建房贷计划（80 万 / 3.50% / 360 期 / 每月 1 日）→ 卡片显示下期月供、剩余本金与「还款计划 ›」；
     - 打开「还款计划」：汇总剩余本金 / 剩余期数 / 剩余总还款 / 利息 / 预计还清日期，列表逐期显示日期、月供、本金、利息与剩余本金；
     - 记本期月供触发提醒「已超过每月 1 日的还款日 4 天…」，确认后入账，卡片剩余期数 360→359、Toast 出现「撤回」；
     - 同月再次点击触发「本周期已入账过一笔…」提醒；
     - 卡片撤回图标二次确认后，剩余期数/本金恢复为 360 期 / ¥800,000.00，Toast 提示已撤回，明细恢复为空；
     - 主界面「本期待入账」快捷条出现，点「记一笔」入账后消失并在 Toast 撤回后重新出现；`uiautomator dump` 核对文本与状态，明细支出从 ¥3,592.36 回到 ¥0.00；
     - 最终包重新安装后（`versionCode 62`）分别复核还款日 1 与 20：还款日 1 首期 2026-12-01（逾期），还款日 20 首期 2026-12-20、第 2 期 2027-01-20（不再出现上月旧期），表头提示文案正确；验证后删除计划，模拟器回到空队列。
- **验证结论**：静态检查、单测、服务层真实 SQLite、release APK 安装与模拟器端到端交互全部通过。
- **已知限制**：
  - 还款计划为静态推算，不感知未来利率调整与提前还款，以银行账单为准；
  - 无上次还款日时计划从本月尚未入账的一期起算（含逾期或未到还款日）；入账后从下期开始，因此入账前后首期可能不同；
  - 撤回仅针对最近一次入账；若入账后在明细中手工删除该流水，撤回只恢复计划状态并提示流水已不存在；
  - 编辑计划或提前还款会清除撤回快照，避免旧快照覆盖新的本金/期数；
  - 自动入账（`autoPost`）仍按原有幂等规则执行，不弹提醒。

## 后续验证建议

1. 真机/模拟器新建房贷计划，打开「还款计划」核对首期日期、本息与剩余本金；
2. 同一月连续点「记本期月供」两次，确认第二次弹出提醒、确认后仍可入账；
3. 入账后点 Toast「撤回」或卡片撤回图标，确认流水删除、账户余额与剩余期数恢复；
4. 在主界面检查待入账快捷条：到日未入账时出现、入账后消失、撤回后重新出现。