# 0073 全局消除横向滑动选择、独立账户信息页与信用账期交互规则升级

- **状态**：已执行
- **影响范围**：数据库（Schema v10）、全量备份（Schema v8 兼容扩展）、账户详情与账户信息页、信用账期规则与账期详情页、平账/周期/退款/报销/表单/搜索/诊断/批量记账等全程序 10 处选择器、教程与项目文档
- **生效版本**：v2.4.0（Android `versionCode: 51`）
- **前置 / 关联文档**：
  - [docs/changes/0064-account-templates-billing-and-fees.md](0064-account-templates-billing-and-fees.md)（扩展信用账期出账日当天消费为逐卡可选「计入下一期 / 计入本期」，并将账户信息与「去还这一期」迁移至独立二级页）
  - [docs/changes/0072-unified-ledger-adjustments-and-credit-actions.md](0072-unified-ledger-adjustments-and-credit-actions.md)（延续 v2.4.0 未发布迭代：保留平账默认不勾选「生成平账记录」口径，并将平账分类升级为二级分类网格选择与收/支分类记忆）

## 背景

在前序 `v2.4.0`（0072）基础上，围绕高频交互顺手度与信息密度完成三项集中整改：

1. **全局消除非必要横向滑动选择模式**：平账勾选「生成平账记录」时旧版采用横向滚动胶囊选择分类，浏览效率低且容易误触；排查全程序后发现同类横向滑动选择共 10 处（平账分类、周期账单账户/分类、退款账户、报销核销账户、账户表单子类型、分类图标分组与上级分类、多维搜索类型与筛选标签、诊断日志策略与筛选、转账对方建议、批量记账快选模板）。除「记一笔」高频快速账户条及图表/图标分组同步顶栏外，全部改为二级页面/弹窗内二级视图选择或自动多行折行展示；同时平账分类采用记一笔同款二级分类网格并记住上次选择的收/支分类（勾选框仍默认不勾选）。
2. **账户详情大卡瘦身与独立「账户信息」二级页**：账户详情大卡原本将卡号、银行、开户行、额度、备注等信息逐行平铺，占用大量首屏空间；且大卡右侧存在大片空白。需要将账户详细信息收敛至独立二级页，并在大卡右上角放置不带按钮外壳、语义清晰的可点击文字箭头链接「账户信息 ›」。
3. **信用账户账期交互与规则优化**：保留账期卡在账户详情原有清晰位置，为账期区适配跟手左右滑动切换历期账单；点击账期卡跳转独立「账期详情」二级页，集中展示消费/退款/还款拆解与期内流水明细，并将「去还这一期」主按钮迁入账期详情页；同时支持逐卡配置「出账日当天消费」归属规则（`计入下一期` 默认 / `计入本期`）。

## 方案与实施

### 1. Schema v10、逐卡出账日规则与平账分类记忆

- **`src/db/schema.ts`**：升级 `CURRENT_SCHEMA_VERSION = 10`；新增幂等迁移检查 `PRAGMA table_info(accounts)` 后执行 `ALTER TABLE accounts ADD COLUMN statement_day_rule TEXT NOT NULL DEFAULT 'next' CHECK (statement_day_rule IN ('next', 'current'))`。
- **`src/features/accounts/types.ts`、`billing-cycle-rules.ts`、`repository.ts`、`rules.ts`、`service.ts`**：
  - 定义 `StatementDayRule = 'next' | 'current'`（默认 `'next'`）；扩展 `billingStatementDateForOccurrence`、`billingCycleForStatementDate`、`enumerateBillingCycles` 支持 `rule` 参数（`'current'` 区间 `[shiftIsoDate(prev, 1), statementDate]`，两种模式下统一以 `endDate < todayIso` 判定 `issued` 状态，保障含今日的当期恒为未出账），新增 `formatStatementDayRuleLabel` 与 `dueDateForBillingCycle`。
  - 新增 `updateAccountStatementDayRule(db, id, rule)` 服务并记录单事件诊断日志；`normalizeUpdateAccountInput` 省略 `statementDayRule` 时保持账户原值不意外覆盖；`formatAccountCardCopyText` 输出出账日时附带规则说明。
- **`src/features/settings/repository.ts`**：新增 `SETTLE_CATEGORY_MEMORY_KEY = 'settle_category_memory_v1'` 并纳入 `EXPORTABLE_SETTING_KEYS` 与 `LEDGER_REFERENCING_SETTING_KEYS`（随全量备份迁移、清空账本自动清理），提供 `getSettleCategoryMemory` / `saveSettleCategoryMemory` 分别持久化上次选中的平账收入分类与支出分类。
- **`src/features/export/{types,formatter,service}.ts`**：Schema v8 导出与校验补齐 `statementDayRule`（缺省自动回落 `'next'`，向下兼容 v1–v7 及旧版 v8 备份）。
- **`src/features/transactions/{repository,service}.ts`**：`getCreditCycles` 透传 `account.statementDayRule` 并补充 `expenseCents` / `refundCents` / `repaidCents` / `dueDate`；新增 `findAccountCycleSpendingItems`、`findAccountCycleRepayments` 与 `getCreditCycleDetail` 支撑账期详情页。

### 2. 全局消除 10 处横向滑动选择与可复用二级选择视图

- **`src/shared/ui/BottomSheet.tsx`**：新增可选 `onHardwareBack?: () => boolean`，使弹窗内二级视图按 Android 系统返回键优先退回一级页而非直接关闭整个弹窗，彻底规避双层 `<Modal>` 错层问题。
- **`src/features/categories/components/CategoryPickerView.tsx`（新增）**：封装记一笔同款 5 列一二级分类网格二级选择视图（复用 `CategoryHierarchyPicker`），点选叶子一级或任意二级立即确认返回，带子分类的一级展开抽屉后可一键确认；导出 `formatCategoryDisplayPath`。
- **`src/features/accounts/components/AccountListPickerView.tsx`（新增）**：封装垂直滚动列表式账户二级选择视图（图标、余额语义、选中勾标，零横向滚动）。
- **`src/features/accounts/components/SettleBalanceSheet.tsx`**：移除分类横向 `ScrollView`，改为点按「平账分类」行切入 `renderCategoryPicker` 插槽（由页面注入 `CategoryPickerView`，保持 `accounts` 与 `categories` 模块独立）；接入 `rememberedIncomeCategoryId` / `rememberedExpenseCategoryId` / `onRememberCategory` 按收/支分别记住分类，同时保持每次打开默认不勾选「生成平账记录」。
- **其余 9 处横向滑动选择器全量替换**：
  - 弹窗内二级视图（3 处）：`src/features/recurring/components/RecurringEditorSheet.tsx`（账户与分类）、`src/features/transactions/components/RefundSheet.tsx`（入账账户）、`app/reimbursements.tsx`（核销收款账户）。
  - 自动多行折行布局（6 处）：`app/account-form.tsx`（子类型网格 + 信用卡「出账日当天消费」分段开关）、`src/features/categories/components/CategoryEditorDialog.tsx`（图标分组与上级分类）、`app/search.tsx`（类型胶囊与筛选标签）、`app/diagnostics.tsx`（清理策略与级别/模块筛选）、`src/features/transactions/components/CounterpartyField.tsx`（对方快选胶囊）、`app/batch-record.tsx`（快选模板标签）。
  - 经全仓 `showsHorizontalScrollIndicator` 扫描确认，仅保留 4 处合理横向容器：记一笔快速账户条（`RecordKeypad.tsx`）、30 天/资产趋势柱状图（`account-dashboard.tsx`、`asset-trend.tsx`）与图标选择器分组同步顶栏（`AccountIconPickerSheet.tsx`）。

### 3. 账户详情精简、独立「账户信息」页与「账期详情」页

- **`app/_layout.tsx`**：注册 `account-info`（「账户信息」）与 `credit-cycle-detail`（「账期详情」）路由。
- **`app/account-info.tsx`（新增）**：集中展示账户身份卡（点名称可复制、余额遵循隐私脱敏）、完整账户详情行（对方、格式化卡号、银行、开户行、开户日期、脱敏额度、出账日与归属规则、还款日、到期提醒、利率、起息日、定存期/起存日与备注——点按任意行单独复制 + 顶部「复制全部」）、只读账务状态卡与标题栏右侧「编辑」直达入口。
- **`app/account-detail.tsx`**：
  - 移除大卡内联 `cardInfoRows` 与 `account.note`，在大卡右上角空白区新增无按钮外壳的轻量可点击文字箭头链接「账户信息 ›」直达 `/account-info`。
  - 保持信用账期卡原有清晰位置，接入 RNGH `usePanGesture`（`activeOffsetX: [-12, 12]`、`failOffsetY: [-14, 14]`）与阻尼跟手位移动画实现左右滑动切换账期；移除账期卡内「去还这一期」按钮；整卡可点直达 `/credit-cycle-detail` 并展示微妙「账期详情 ›」引导与实时规则提示。
  - 平账接入 `getSettleCategoryMemory` / `saveSettleCategoryMemory` 与 `CategoryPickerView`。
- **`app/credit-cycle-detail.tsx`（新增）**：提供支持左右滑动及 `< / >` 切换的账期总览卡（账期起止、还款日、剩余待还、消费净额及「消费总额 / 退款抵扣 / 已抵扣还款」三栏拆解）、承接迁入的主操作按钮「去还这一期」（带 `liabilityAccountId` 与 `statementDate` 跳转 `/repayment`）、逐卡即时切换的「出账日当天消费」（`计入下一期 / 计入本期`）分段控件，以及按日分组的期内消费/退款流水与归属该期的还款明细列表（完整接入长按/左滑/详情交互）。

### 改动文件清单

- **新增页面与组件**：
  - `app/account-info.tsx`
  - `app/credit-cycle-detail.tsx`
  - `src/features/categories/components/CategoryPickerView.tsx`
  - `src/features/accounts/components/AccountListPickerView.tsx`
- **数据层与领域规则**：
  - `src/db/schema.ts`
  - `src/features/accounts/{types,billing-cycle-rules,repository,rules,service}.ts`
  - `src/features/settings/repository.ts`
  - `src/features/transactions/{repository,service}.ts`
  - `src/features/export/{types,formatter,service}.ts`
- **界面与交互改造**：
  - `app/_layout.tsx`、`app/account-detail.tsx`、`app/account-form.tsx`、`app/reimbursements.tsx`、`app/search.tsx`、`app/diagnostics.tsx`、`app/batch-record.tsx`
  - `src/shared/ui/BottomSheet.tsx`
  - `src/features/accounts/components/SettleBalanceSheet.tsx`
  - `src/features/recurring/components/RecurringEditorSheet.tsx`
  - `src/features/transactions/components/{RefundSheet,CounterpartyField}.tsx`
  - `src/features/categories/components/CategoryEditorDialog.tsx`
- **单元测试**：
  - `src/db/schema.test.ts`
  - `src/features/accounts/{billing-cycle-rules,rules,service}.test.ts`
  - `src/features/settings/repository.test.ts`
  - `src/features/transactions/service.test.ts`
  - `src/features/export/{formatter,service}.test.ts`
  - `src/features/analytics/asset-trend-rules.test.ts`
- **教程与项目文档**：
  - `src/features/onboarding/rules.ts`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/changes/0073-global-picker-overhaul-account-info-and-credit-cycle.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（pwsh）、Bun 1.4.5、Node.js（`node:sqlite`）、Android SDK Build-Tools 37.0.0、Android Studio JBR、`signing.local.json`（Alias `zerotally-release`）
- **验证命令与实际输出**：
  1. `bun run verify`：
     - `check:version`：通过（`v2.4.0`）
     - `tsc --noEmit`：0 错误
     - `eslint .`：0 错误、0 警告
     - `vitest run`：**56 个测试文件、329 项单元测试全部通过**（耗时 `1.94s`）
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：
     - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`
     - 构建耗时：`3m 12s`（`BUILD SUCCESSFUL`，R8 压缩与资源瘦身已生效）
     - 文件大小：`65,893,206` 字节（`62.84 MB`）
     - SHA-256：`1FCE6F222981018EBA61ADE26748233E40972CE6D1743227C868A38E3B041F12`
  3. `aapt2 dump badging`：`package='com.keepaccounts.app'`、`versionCode='51'`、`versionName='2.4.0'`、`application-label='ZeroTally'`、`targetSdkVersion='36'`、`native-code='arm64-v8a' 'x86_64'`
  4. `apksigner verify --verbose --print-certs`：`Verifies`（APK Signature Scheme v2 = `true`，1 个正式签名者 `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，RSA 2048，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`）
- **验证结论**：全部静态门禁、329 项单测与正式签名 Android Release APK 打包及签名校验均通过。
- **已知限制**：账期卡跟手横滑手感、弹窗二级页系统返回键交互与小屏设备下折行标签视觉排布建议在 Android 实体机安装最新 APK 复核。

## 后续验证建议

1. 在真机安装 `app-release.apk`，打开任意账户详情验证右上角「账户信息 ›」点击跳转、单行复制与「复制全部」体验；
2. 打开平账弹窗验证默认不勾选「生成平账记录」，勾选后点击「平账分类」进入记一笔同款二级分类网格选择，再次打开平账验证按收/支方向分别记住上次分类；
3. 打开信用卡详情验证账期卡左右滑动切期、点击进入「账期详情」查看三栏拆解与消费/还款明细，在账期详情页切换「出账日当天消费（计入下一期 / 计入本期）」观察出账日当天交易归属与「去还这一期」金额实时联动。
