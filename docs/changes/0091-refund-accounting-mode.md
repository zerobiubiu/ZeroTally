# 退款处理可选计入收入或冲减原支出

- **状态**：已执行
- **生效版本**：v2.17.0（Android versionCode 67）
- **影响范围**：`src/db/`、`src/features/transactions/`、`src/features/analytics/`、`src/features/budgets/`、`src/features/settings/`、`src/features/export/`、`src/features/reimbursement/`、`src/features/onboarding/`、`app/`、`plugins/with-android-quick-widget.js`、用户文档
- **前置文档**：`docs/changes/0086-ledger-row-account-and-refund-states.md`、`docs/changes/0088-full-upgrade-backup-import-reconciliation-insights.md`、`docs/changes/0090-ux-review-corrections-and-guardrails.md`

## 背景

原有实现同时存在两套退款口径：明细页日小计把退款计入到账日收入且保留原支出，周期总览、搜索汇总、账务分析、预算和桌面小组件却把退款从支出中抵扣。用户需要能在设置中明确选择其一：

- **计入收入**：退款按真实到账日计入收入，不改变原账单支出。
- **冲减原支出**：退款不视为收入，改为扣减原账单的支出金额。

切换必须只改变收支统计，不修改原始交易金额、到账流水和账户余额。

## 方案

### 配置持久化

- 在 `app_settings` 新增 `refund_accounting_mode`，合法值为 `income`（默认）和 `offset`；缺键、未知值或损坏值一律回退 `income`。
- 设置入口位于「设置 › 数据与安全 › 高级设置 › 退款处理」，复用统一分段滑块 `SlidingSegmentedControl`，提供读屏文字、读取失败重试、保存中禁用和失败提示。
- 保存成功后调用 `notifyChange()` 触发刷新与自动备份。该键加入可备份配置白名单 `EXPORTABLE_SETTING_KEYS`；恢复旧备份未携带该键时清空本机旧值并按默认 `income` 处理。

### 数据库只读视图

- 升级 SQLite Schema 至 v11，新建只读视图 `ledger_transactions`。底层 `transactions` 表、`amount_cents`、外键和写入事务保持不变。
- 视图按 `refund_of_id` 精确匹配原账单，实时汇总每笔支出的累计关联退款（`refunded_cents`）；只有明确指向该原单的退款流水才参与扣减，同日其他支出不受影响，不按日小计平均分摊。读取当前配置得到 `offset_refunds`，再派生：
  - `expense_cents`：仅支出行贡献统计支出；冲减模式下为 `amount_cents - refunded_cents`，超退允许为负。
  - `income_cents`：收入行正常计入；退款行仅在计入收入模式下计入，冲减模式为 0。
- 视图在查询时读取 `app_settings`，切换设置不需要改写流水或重新计算历史表。

### 统一统计口径

- `src/features/transactions/rules.ts` 新增 `ledgerKind`、`ledgerAmountCents`，并让 `computeMonthlySummary`、`groupTransactionsByDay` 共用同一套收支归属。
- 日、月、年、全部周期汇总与分页 SQL 均查询 `ledger_transactions`；SQL 汇总与纯规则一致。
- 冲减模式下，退款贡献归入原账单的发生日期、原分类和原付款账户；跨月、跨年、跨账户退款仍回到原账单；同日多笔支出中，只有被退款的原账单按自身关联退款精确扣减，日小计为各笔净额之和。退款流水本身保留在到账日并可查看、修改、删除，但不再贡献支出或收入。
- 多次退款累计扣减；超额退款产生负支出（明细显示「多退」，分析保留负额与零额分类/账户项，图表以正负双向柱表示）。
- 搜索汇总同时返回 `totalExpenseCents`、`totalOriginalExpenseCents` 与 `totalRefundCents`；冲减时可按净额区间筛选并展示原额对照；选择「收入」类型下钻时，计入收入模式的退款流水也纳入结果。
- 单账户统计看板的真实资金流入/流出不变；分类构成按退款设置计算，并读取不受到账日期或到账账户限制的累计退款。
- 桌面小组件改为读取 `ledger_transactions` 的当月 `expense_cents` / `income_cents`，并沿用既有隐私脱敏规则。
- 预算统计改为从 `ledger_transactions` 聚合支出；报销核销创建关联退款或独立收入的方式保持不变，关联退款跟随全局退款设置。

### 展示与不变边界

- 冲减模式下，明细行显示净支出（如 `-¥70.00`），左侧辅助信息保留原额与已退额；全额退清显示 `¥0.00`，超退显示 `多退 ¥5.00` 并以中性色呈现。
- 交易详情主金额按当前统计口径显示净额，并展示 `原额 / 已退`；退款流水详情标注「退款 · 冲减原支出」。关联退款列表中的金额保持原始到账额；信用账期详情逐笔仍显示真实扣款与退款到账额，账期归属与待还金额不变。
- 退款记录仍不写入分类账户记忆；资产总览、资产趋势、对账记录、信用账期归属和导出 JSON 中的原始交易金额均不因此改变。

## 改动文件清单

- **设置**：`src/features/settings/repository.ts`、`src/features/settings/index.ts`、`src/features/settings/repository.test.ts`、`src/features/settings/components/RefundAccountingSection.tsx`、`app/advanced-settings.tsx`
- **数据库**：`src/db/schema.ts`、`src/db/schema.test.ts`
- **交易与展示**：`src/features/transactions/types.ts`、`src/features/transactions/rules.ts`、`src/features/transactions/repository.ts`、`src/features/transactions/search-rules.ts`、`src/features/transactions/rules.test.ts`、`src/features/transactions/search-rules.test.ts`、`src/features/transactions/components/transaction-row-presentation.ts`、`src/features/transactions/components/TransactionRow.tsx`、`src/features/transactions/components/TransactionDetailHeader.tsx`、`src/features/transactions/components/TransactionDetailRelatedSection.tsx`、`src/features/transactions/components/LedgerFlatRowItem.tsx`、`src/features/transactions/service/queries.test.ts`、`src/features/transactions/service/refund.test.ts`、`src/features/transactions/service/refund-mode.test.ts`
- **账户/预算/分析/报销**：`src/features/accounts/components/AccountDetailTransactionsSection.tsx`、`src/features/budgets/repository.ts`、`src/features/budgets/repository-extra.test.ts`、`src/features/budgets/components/BudgetMonthlyReview.tsx`、`app/budgets.tsx`、`src/features/analytics/rules.ts`、`src/features/analytics/types.ts`、`src/features/analytics/service.ts`、`src/features/analytics/rules.test.ts`、`src/features/analytics/service.test.ts`、`src/features/analytics/account-dashboard-rules.ts`、`src/features/analytics/account-dashboard-rules.test.ts`、`src/features/analytics/components/AnalyticsCategoryRankCard.tsx`、`src/features/analytics/components/AnalyticsSummaryCard.tsx`、`src/features/analytics/components/AnalyticsTopAndAccountCards.tsx`、`src/features/analytics/components/AnalyticsTrendSection.tsx`、`src/features/analytics/components/AccountDashboardSections.tsx`、`app/account-dashboard.tsx`、`src/features/reimbursement/service.ts`、`src/features/reimbursement/types.ts`、`src/features/reimbursement/service.test.ts`、`src/features/reimbursement/components/ReimbursementSheets.tsx`
- **搜索/账期/小组件/导出**：`app/search.tsx`、`app/credit-cycle-detail.tsx`、`app/reimbursements.tsx`、`app/reminders.tsx`、`plugins/with-android-quick-widget.js`、`src/features/export/service.test.ts`
- **引导/版本/文档**：`src/features/onboarding/rules.ts`、`app/about.tsx`、`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/architecture/overview.md`、`docs/changes/README.md`

## 执行验证记录

- **环境**：Windows 10.0.26300 x64；Bun 1.4.5；Node v26.15.0；Android SDK Build-Tools 37.0.0；Android 模拟器 `Medium_Phone_API_37.0`（`emulator-5584`，无头静音，1080×2400，密度 420dpi）
- **静态与单元验证**：`bun run verify`（版本门禁、`tsc --noEmit`、`eslint .`、Vitest 全量 82 个测试文件）
  - 版本校验：`v2.17.0（versionCode=67；README 已同步；SQLite Schema v11，备份格式 v8）`
  - 类型检查与 ESLint：通过（0 error、0 warning）
  - 单测：`82 passed`，`411 passed`
- **重点用例**：`refund-mode.test.ts`、`refund.test.ts`、`rules.test.ts`、`search-rules.test.ts`、`accounts`/`analytics`/`budgets`/`settings`/`export`/`reimbursement` 相关测试均通过，覆盖默认模式、切换与切回、跨年跨账户退款、同日多笔支出按 `refundOfId` 逐单扣减不按日分摊、多次与超额退款、搜索净额/原额、预算按原账单月冲减、备份往返与缺键恢复、桌面小组件 SQL 所依赖的视图字段。
- **APK 构建与校验**：
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`，`BUILD SUCCESSFUL`，产物 `android/app/build/outputs/apk/release/app-release.apk`（67,036,206 bytes）
  - `aapt2 dump badging`：`package name='com.keepaccounts.app' versionCode='67' versionName='2.17.0'`；`native-code: 'arm64-v8a' 'x86_64'`
  - `apksigner verify --print-certs`：退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`
  - `sha256sum`：`68c5d0a54a6589670b6f54979a33aab34717f48239bbeca666d296b789d09eaa`
- **模拟器实机验证**（安装覆盖于隔离模拟器，未触碰用户真机）：
  - 初始默认「计入收入」：12 月总览 `支出 ¥274.50 / 收入 ¥12,910.00 / 结余 ¥12,635.50`，退款行显示 `+¥5.00、+¥20.00、+¥30.00` 并计入收入。
  - 高级设置切换到「冲减原支出」后：总览变为 `支出 ¥164.50 / 收入 ¥12,800.00 / 结余 ¥12,635.50`；退款行显示 `冲减原支出 12月05日` 且不再为 `+` 收入；原支出行显示 `-¥50.00`、`-¥70.00`（原额 ¥100 · 已退 ¥30），超退行显示 `多退 ¥5.00`；日小计同步为 `支 ¥114.50 / 收 ¥12,800.00`。
  - 强制停止并重启应用后仍保持冲减模式；账务分析总额、单日柱状图与分类排行同步显示冲减后的金额；搜索当日明细汇总显示 `支出 ¥114.50 / 原额 ¥224.50 / 收入 ¥12,800.00`，同时仍可查看原始退款流水。
  - 切回「计入收入」后恢复为 `支出 ¥274.50 / 收入 ¥12,910.00 / 结余 ¥12,635.50`。所有验证截图保存于 `.temp/refund-v217-*.png`（未纳入版本库）。
- **清理**：未新增依赖或临时脚本；`android/` 为本地构建产物未纳入版本库，验证截图保存在忽略目录 `.temp/`。

## 已知限制与后续建议

- 桌面小组件在应用首次启动完成 Schema v11 迁移前仍可能因旧数据库没有 `ledger_transactions` 视图而显示 `¥0.00`；应用打开一次完成迁移后即恢复正常。若需覆盖升级后未启动应用即刷新的极端时序，可在 Kotlin 侧增加旧表兜底查询。
- 冲减模式下超额退款会产生负支出；分析图表已支持双向柱和负额分类，但预算支出进度仍按「最低为零」展示（不把超退当作负预算占用）。
- 后续如增加「退款手续费/部分冲减比例」等更细粒度规则，应扩展 `ledger_transactions` 视图与 `ledgerAmountCents` 单点规则，不要在页面层新增口径。
