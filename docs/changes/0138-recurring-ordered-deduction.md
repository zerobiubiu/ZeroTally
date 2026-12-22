# 0138 - v2.30.0 周期账单三种扣款模式（仅单账户 / 按顺序 / 每次手动）

- **状态**：已执行
- **生效版本**：v2.30.0（Android versionCode 114）
- **影响范围**：`src/features/recurring/{types,index,deduct-order-rules,deduct-order-rules.test,use-recurring-posting,service.test}.ts`、`service/{store,plans,posting}.ts`、`forecast/service.ts`、`components/{RecurringDeductOrderSection,RecurringManualAccountPickerSheet,RecurringEditorFields,RecurringEditorSheet,RecurringPlanCard,RecurringQuickStrip}.tsx`、`app/recurring.tsx`、同步 `src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`；不涉及 SQLite Schema（v12）或备份格式（v9）（随 `appSettings.recurring_plans_v1` 自动导出恢复）
- **前置文档**：[0046-recurring-bills-salary-mortgage-and-credit-cycle.md](0046-recurring-bills-salary-mortgage-and-credit-cycle.md)

## 背景

用户希望为周期账单增加更灵活的扣款账户配置：不同项目可独立配置为「仅单账户」「按顺序」（选多个同币种账户并排序，余额不足时自动切换下一账户，手动记账与启动自动记账遵循同一顺序）或「每次手动」（不预设账户，每次扣款时手动再选账户）。经与用户确认三项核心规则：

1. **整笔切换**：找到首个足够扣整笔金额的账户全额扣款，不拆分多笔流水。
2. **全部不足跳过不入账**：提示「所有扣款账户余额不足，请充值后再入账」，自动记账不写周期幂等键以便充值后下次启动入账。
3. **信用账户可用性**：设了信用额度时按 `creditLimitCents + balanceCents` 可用额度判定，未设额度视为可用兜底。

## 方案

1. **类型与纯规则（`types.ts` / `deduct-order-rules.ts`）**：
   - `RecurringPlan` 新增可选 `deductMode?: 'single' | 'ordered' | 'manual'` 与 `deductAccountIds?: string[]`（缺省 `single` 100% 兼容旧计划）。
   - `getEffectiveDeductAccountIds` 在 `manual` 下返回 `[]`。
   - `resolveOrderedDebitAccount`：`single` 模式直接放行主账户；`ordered` 模式按顺位跳过已归档/不可选/跨币种/受限账户，命中首个足够账户并返回 `switched` 与 `switchedFromName`，全部不足抛错阻断；`manual` 模式要求传入合法 `overrideAccountId`，缺失时抛出「请选择本次扣款账户」。
2. **服务层编排（`service/{store,plans,posting}.ts` / `forecast/service.ts` / `use-recurring-posting.ts`）**：
   - `upsertRecurringPlan` 支持 `manual`（清空 `accountId` 与 `deductAccountIds`，强制 `autoPost = false`）与 `ordered`（校验所有候选账户有效且与首位同币种，强制同步 `accountId = deductAccountIds[0]`）。
   - `getRecurringPostingWarnings` 使用参数化 `IN (?, ...)` 覆盖全部候选账户（或 `manual` 本次所选账户）检测同月同类支出。
   - `postFixedExpensePlan` / `postMortgageInstallment` 接受 `overrideAccountId` 并统一调用 `resolveOrderedDebitAccount`，切换时在备注与 Toast 中明确标注；`processAutoDueRecurringPlans` 显式跳过 `manual` 计划；`forecast/service.ts` 在无预设账户时回退 `baseCurrency`；撤回快照绑定实际创建的 `transaction.id`，精准回滚被扣款的账户。
   - `useRecurringPosting` 在 `manual` 计划点击入账且未传入 `accountId` 时先打开选户弹窗，选定后再走警告校验与入账闭环。
- **编辑与展示 UI**：
   - `RecurringDeductOrderSection.tsx` 提供 `仅单账户 | 按顺序 | 每次手动` 三段切换：`ordered` 支持序号徽章、余额/可用额度/不限额提示、上移/下移/移除与添加同币种备选账户；`manual` 展示浅底说明条并在 `RecurringEditorFields.tsx` 中强制关闭且禁用自动入账开关。
   - 新增 `RecurringManualAccountPickerSheet.tsx`（复用 `BottomSheet` + `AccountListPickerView`），挂载于 `app/recurring.tsx`（同步覆盖 `manual` 房贷提前还款前先选账户）与首页 `RecurringQuickStrip.tsx`。
   - `RecurringPlanCard` 副标题展示「顺位：A → B（等 N 户）」或「扣款：每次手动选」（无预设账户时金额格式化回退 `baseCurrency` 并隐藏「自动入账」标签），首页 `RecurringQuickStrip` 标注「按序扣款」或「手动选户」。

## 实施（改动文件清单）

- 新增：
  - [src/features/recurring/deduct-order-rules.ts](../../src/features/recurring/deduct-order-rules.ts)
  - [src/features/recurring/deduct-order-rules.test.ts](../../src/features/recurring/deduct-order-rules.test.ts)
  - [src/features/recurring/components/RecurringDeductOrderSection.tsx](../../src/features/recurring/components/RecurringDeductOrderSection.tsx)
  - [src/features/recurring/components/RecurringManualAccountPickerSheet.tsx](../../src/features/recurring/components/RecurringManualAccountPickerSheet.tsx)
- 修改：
  - [src/features/recurring/types.ts](../../src/features/recurring/types.ts)、[src/features/recurring/index.ts](../../src/features/recurring/index.ts)
  - [src/features/recurring/service/store.ts](../../src/features/recurring/service/store.ts)、[src/features/recurring/service/plans.ts](../../src/features/recurring/service/plans.ts)、[src/features/recurring/service/posting.ts](../../src/features/recurring/service/posting.ts)、[src/features/recurring/forecast/service.ts](../../src/features/recurring/forecast/service.ts)
  - [src/features/recurring/use-recurring-posting.ts](../../src/features/recurring/use-recurring-posting.ts)
  - [src/features/recurring/components/RecurringEditorFields.tsx](../../src/features/recurring/components/RecurringEditorFields.tsx)、[src/features/recurring/components/RecurringEditorSheet.tsx](../../src/features/recurring/components/RecurringEditorSheet.tsx)
  - [src/features/recurring/components/RecurringPlanCard.tsx](../../src/features/recurring/components/RecurringPlanCard.tsx)、[src/features/recurring/components/RecurringQuickStrip.tsx](../../src/features/recurring/components/RecurringQuickStrip.tsx)
  - [src/features/recurring/service.test.ts](../../src/features/recurring/service.test.ts)
  - [app/recurring.tsx](../../app/recurring.tsx)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [package.json](../../package.json)、[app.json](../../app.json)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)、[docs/architecture/overview.md](../architecture/overview.md)

## 执行验证记录

- **执行环境**：Windows / PowerShell + `bun` / Node.js / Android Build-Tools `37.0.0` / 隔离无头模拟器 `Agent_ATD_37`（`emulator-5584`）
- **验证命令与实际输出**：
  - `bun run verify`（exit 0）：
    - `node scripts/check-version.mjs`：`版本校验通过：v2.30.0（versionCode=114；README 已同步；SQLite Schema v12，备份格式 v9）`
    - `tsc --noEmit`：0 错误
    - `eslint .`：0 错误，4 警告（`app/record.tsx` 783 行、`app/reimbursements.tsx` 558 行、`src/features/recurring/components/RecurringEditorFields.tsx` 590 行、`src/features/recurring/components/RecurringEditorSheet.tsx` 566 行，均超 `max-lines` 550）
    - `vitest run`：`Test Files 90 passed (90)` / `Tests 473 passed (473)`（含新增 `deduct-order-rules.test.ts` 4 用例及 `service.test.ts` 顺序扣款与手动选户 SQLite 集成用例）
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`（exit 0，4m 41s）：
    - 产物：`android/app/build/outputs/apk/release/app-release.apk`（`67,190,334` 字节 / `64.08 MB`）
    - SHA-256：`448BEF71D8026D9DEE98ECF1306CD3255277B824B29EEF905E9B6C644A62515A`
    - `aapt2 dump badging`：`name='com.keepaccounts.app' versionCode='114' versionName='2.30.0' minSdkVersion:'24' targetSdkVersion:'36'`
    - `apksigner verify --verbose --print-certs`：`Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`
  - 隔离模拟器 `Agent_ATD_37` 端到端实测（`uiautomator dump` 取证，测后已 `adb -s emulator-5584 emu kill` 关闭）：
    - 准备账户 `CMB`（¥50.00）、`WX`（¥400.00），净资产 `¥450.00`。
    - 新建计划 `Rent`（¥200.00，每月 1 日，`按顺序`：`CMB → WX`）：候选列表正确排除已选 `CMB`；卡片显示 `每月 1 日 · 顺位：CMB → WX · 自动入账`；点 `立即入账` 弹出逾期确认后确认，Toast 显示 `已记账：Rent ¥200.00（CMB不足，已从 WX 扣款）`。
    - 新建计划 `Water`（¥30.00，每月 1 日，`每次手动`）：编辑态显示说明条且 `Switch` 为 `enabled='false' checked='false'`；保存后卡片显示 `每月 1 日 · 扣款：每次手动选`（无「自动入账」）；点 `立即入账` 弹出 `选择「Water」扣款账户`（显示实时余额 `WX ¥200.00 / 钱包 ¥0.00 / CMB ¥50.00`）；选择 `CMB` 并确认逾期弹窗后 Toast 显示 `已记账：Water ¥30.00`。
    - 资产页核对：`CMB ¥20.00`、`WX ¥200.00`、净资产 `¥220.00`；明细页核对：`22:48 · Water`（`-¥30.00`，`CMB`）、`22:47 · Rent · CMB余额不足改扣WX`（`-¥200.00`，`WX`）。
- **验证结论**：三种扣款模式（`single` / `ordered` / `manual`）规则、服务、编辑表单、入账选户弹窗、余额联动与备注回显均通过验证。
- **已知限制**：
  - 无头模拟器 `screencap` 返回纯黑图像，界面验证依赖 `uiautomator dump` 控件树、文本与坐标断言，建议真机目检三段分段控件及 `manual` 说明条视觉细节。
  - `RecurringEditorFields.tsx`（590 行）与 `RecurringEditorSheet.tsx`（566 行）超出 `max-lines` 550 警告线（0 错误，后续迭代可拆分纯校验逻辑）。
  - 房贷提前还款选户弹窗复用 `RecurringManualAccountPickerSheet`，未在本次模拟器用例中单独新建房贷计划回归，由类型检查与代码审阅覆盖。

## 后续验证建议

- 真机验证启用自动入账且配置多户顺位后，重启应用时的自动切换与明细备注回显。
- 后续若需把顺位配置扩展至房贷提前还款弹窗，可复用 `RecurringDeductOrderSection` 或 `resolveOrderedDebitAccount`。
