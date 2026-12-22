# 0130 - v2.28.0 多货币账户、交易时汇率与手动改汇率

- **状态**：已执行
- **影响范围**：全项目（数据库 Schema v12、备份格式 v9、账户/交易/统计/快捷记账/周期/报销/导入导出/设置抽屉/桌面小组件）
- **生效版本**：v2.28.0（Android versionCode 106）
- **前置文档**：[0129-quick-record-starter-recommendations.md](0129-quick-record-starter-recommendations.md)

## 背景

应用此前只支持单一人民币口径：账户没有结算货币，交易金额直接按「分」汇总；不同币种的消费、转账与还款无法如实记录，也无法在交易发生时锁定汇率。需求要求：

1. 每个账户可设置自己的资产结算货币（消费货币由账户决定）；
2. 支持多货币体系与实时汇率波动，交易按交易时汇率结算并保存快照；
3. 汇率可手动修改，且只重算折算额，不破坏原始资金流；
4. 统计、预算与分析按账本基准币汇总，账户与单账户视图按原币展示。

## 方案

- **币种与精度**：新增 16 种常用币种（CNY/USD/HKD/EUR/GBP/JPY/KRW/AUD/CAD/SGD/MYR/THB/CHF/NZD/TWD/MOP；JPY/KRW 0 位小数，其余 2 位），金额继续以整数最小货币单位存储；旧数据默认 CNY。
- **Schema v12**：`accounts.currency`；`transactions.currency / exchange_rate / base_amount_minor / to_amount_minor`；重建 `ledger_transactions` 视图，收支与退款统计改用基准币口径（`expense_cents` / `income_cents` / `refund_cents`），并保留 `refunded_cents`（原币）与 `refunded_base_minor`（基准币）。
- **服务层统一写入**：`resolveExchangeRateToBase` 解析显式汇率或当前有效汇率；`resolveCounterAmountMinor` 处理跨币种转账/还款对端金额（同币种强制一致，跨币种可显式或自动交叉换算）；退款强制与原支出同币种；批量、账单导入、周期入账、报销核销统一经交易服务写入口径。
- **汇率与基准币设置**：`src/features/currency/` 负责基准币、接口汇率缓存、手动覆盖、离线缓存刷新与全局 `CurrencyProvider`；切换基准币在单事务内重算交易 `exchange_rate` / `base_amount_minor`、汇率表与预算配置，不改账户原币余额；手动覆盖优先于自动汇率。
- **UI**：账户表单币种选择与锁定；记一笔/还款金额区按账户币种输入并展示汇率提示（点按打开 `ExchangeRateSheet` 手动改汇率，立即重算折算/对端金额）；跨币种转账/收款双金额；交易详情展示交易币种、汇率、折合基准币并可随时修改；设置 › 财务规划新增「货币与汇率」页；批量、快捷记账、周期/现金流、报销、账单导入、账户详情/看板/账期与桌面小组件按各自币种/基准币口径适配。
- **备份 v9**：保存账户币种与交易汇率字段，根 `currency` 为基准币；校验币种一致性、跨币种对端金额与退款同币种；兼容 v1-v8 旧备份（缺失字段按 CNY、汇率 1、`baseAmountMinor = amountCents` 回填）。

## 实施（改动文件）

### 新增

- `src/shared/currency/currency.ts`、`src/shared/currency/currency.test.ts`：币种元数据、解析/格式化、跨币种换算、汇率表与重算纯规则及单测。
- `src/features/currency/{types,rules,service,currency-context,index}.ts`、`src/features/currency/components/ExchangeRateSheet.tsx`、`src/features/currency/service.test.ts`：汇率设置服务、全局 Provider、汇率编辑弹窗与测试。
- `app/currency-settings.tsx`：货币与汇率设置页（基准币切换确认、刷新实时汇率、逐币种手动改汇率/恢复自动）。
- `src/features/transactions/service/multi-currency.test.ts`、`src/features/export/multi-currency.test.ts`：交易/转账/退款/还款/改汇率/搜索筛选与备份导入导出多货币集成测试。

### 修改

- 数据库与导出：`src/db/schema.ts`（v12 迁移与新视图）、`src/features/export/{types,formatter,formatter-validate-entities,service}.ts`（备份 v9 与兼容回填）、`src/features/export/formatter.test.ts`（版本号断言）。
- 账户：`src/features/accounts/{types,repository,service}.ts`、`rules/{account-rules,form-rules,settle-keypad-rules}.ts`、`components/{AccountFormCoreSection,AccountFormTemplateCards,AccountDetailHeroCard,AccountDetailTransactionsSection,AccountInfoSections,CreditCycleSummaryCard,SettleBalancePreview,SettleBalanceSheet,account-form-helpers,useAccountForm,useAccountDetail}.tsx/ts`、`reconciliation/components/ReconciliationRecordsSection.tsx`、`app/{account-detail,account-form,credit-cycle-detail,reconciliation,batch-record}.tsx`。
- 交易：`src/features/transactions/{types,rules,amount-expression,repository,repository-mutations,search-rules}.ts`、`service/{shared,write,repayment,refund,batch,settle,queries}.ts`、`components/{RecordKeypad,RecordKeypadInputBar,RecordStageBody,TransferRoutePanel,RepaymentRouteStage,RefundSheet,RefundSheetForm,BatchDraftList,BatchEditorDock,SearchFilterSheet,TransferRoutePanel,TransactionDetailHeader,TransactionDetailMetaCard,TransactionDetailRelatedSection,TransactionDetailSheet,DeleteTransactionDialog,transaction-row-presentation,useRecordBootstrap,useRecordFormHandlers,useBatchRecord,repayment-bootstrap}.tsx/ts`、`app/{record,repayment,search,budgets}.tsx`。
- 其他模块：`src/features/analytics/{rules,account-dashboard-rules,asset-trend-rules,service}.ts`、`components/AccountDashboardSections.tsx`、`app/account-dashboard.tsx`；`src/features/quick-record/*`（推荐/模板币种、快捷卡片/浮层/编辑页）；`src/features/recurring/*`（编辑器、计划卡、快捷条、房贷/工资弹层、预测规则/服务与订阅编辑）；`src/features/reimbursement/{service,components/ReimbursementSheets}.tsx`、`app/reimbursements.tsx`；`src/features/statement-import/components/StatementPreviewRow.tsx`、`app/statement-import.tsx`；`src/features/settings/{repository,components/SettingsPanel,components/useSettingsStatusSummaries}.ts(x)`；`app/_layout.tsx`；`app/about.tsx`；`plugins/with-android-quick-widget.js`（桌面小组件读取基准币符号/小数位）。
- 文档与版本：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`src/features/onboarding/rules.ts`。

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / 1080×2400，serial `emulator-5584`）；正式签名配置 `signing.local.json`。
- **验证命令与结果**
  - `bun run verify`：通过（退出码 0）——`版本校验通过：v2.28.0（versionCode=106；README 已同步；SQLite Schema v12，备份格式 v9）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误（5 个 `max-lines` 告警：`app/record.tsx` 768 行、`app/repayment.tsx` 665 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行、`RepaymentRouteStage.tsx` 559 行，均为多货币 UI 逻辑增长超过 550 行阈值）；`vitest run` 89 个测试文件 / 466 个用例全通过（3.51s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 2m 55s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 67,162,926 字节（约 64.05 MB）；桌面小组件 Kotlin（含基准币符号/小数位读取）随 `:app:compileReleaseKotlin` 编译通过。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='106' versionName='2.28.0'`、`targetSdkVersion:'36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum android/app/build/outputs/apk/release/app-release.apk`：`1630bd97cd73fdcb31ce1277be5bba1297a42a5b1e1421f7eafd7dfb3a400d6e`。
  - **收尾修正复验**：合并对方子账改为按有效汇率折算为当前账户币种后再合并（标题恢复「全部账户合计」）；账单解析器直接按所选账户币种精度解析金额（JPY/KRW 无小数，移除页面二次归一化）；金额表达式切换币种时逐个操作数截断小数位；被周期计划引用的零余额账户同样禁止修改结算货币。新增/更新 `amount-expression.test.ts`、`statement-import.test.ts`、`accounts/service.test.ts` 用例并通过定向 Vitest（15 个文件 / 79 个用例及账户服务 7 个用例），随后执行完整 `verify` 与重新打包校验。上述隔离模拟器两轮实测基于同版本前一轮构建；收尾修正仅在单元测试与重新构建的 release APK 产物层验证。
  - **隔离模拟器实测（第一轮：设置页与基准币切换）**：release APK 安装后 `pm clear` 冷启动，关闭首启引导，打开设置抽屉 → 财务规划 →「货币与汇率」，页面显示「基准 CNY」与 16 种币种。点 USD「改汇率」输入 7.2 保存后，列表显示 `1 USD = 7.2 CNY · 手动覆盖` 并出现「恢复自动」；点击 USD 币种芯片确认后，标题变为「美元（USD）」，汇率表重基为 `1 CNY = 0.138889 USD · 自动汇率`；再切回 CNY 后显示 `1 USD = 7.2 CNY · 自动汇率`（桌面小组件与设置摘要随后均按基准币刷新）。验证后 `adb -s emulator-5584 emu kill` 关闭该实例。
  - **隔离模拟器实测（第二轮：全新安装 + 记账/改汇率持久化）**：重新以 `-read-only -no-snapshot` 冷启动、安装 APK 并 `pm clear`。资产页新增账户，在表单选择「美元 USD」（金额前缀即时变为 `$`），初始余额填 100 保存后资产页显示「储蓄卡，当前余额 $100.00」「余额 100.00 美元」；首次启动自动拉取到实时汇率（记账页初始提示 `1 USD = 6.7084 CNY`）。点按金额区打开「修改交易汇率」改为 7.2 保存，提示变为 `1 USD = 7.2 CNY · 改`；输入 10 保存后：
    - 账户余额 `$90.00`，资产页净资产按当前有效汇率折算为 `¥603.76`（90 × 6.7084）；
    - 明细页月度支出 `¥72.00`（10 USD × 7.2）、当日小计 `支 ¥72.00`，流水行仍按原币显示 `-$10.00` 与账户「储蓄卡」；
    - 点开交易详情，显示「交易币种 USD · 美元」「交易汇率（CNY）1 USD = 7.2 CNY · 修改」「折合基准币 ¥72.00」；
    - 点修改把该笔汇率改为 7.5 保存后，详情即时变为 `1 USD = 7.5 CNY` 与 `¥75.00`，返回明细页月度支出/日小计变为 `¥75.00`，流水行仍为 `-$10.00`（原币金额与账户余额不变）；
    - `am force-stop` 后重新启动，明细页仍显示 `¥75.00` 与 `-$10.00`，验证持久化。
  - 截图限制：`Agent_ATD_37` 无头实例未使用截图判定，全程以 `uiautomator dump` 控件树文本/描述/边界 + `input tap` 真实点按取证；验证后执行 `adb -s emulator-5584 emu kill` 仅关闭该隔离实例。
- **验证结论**：通过；多货币账户创建与显示、实时/手动汇率、基准币切换与重基、交易写入与详情改汇率、基准币统计与原币流水展示、SQLite 持久化及 JSON 备份兼容均在自动化测试与 release APK 中生效。
- **已知限制**：5 个大型页面/组件触发 ESLint `max-lines` 告警（不阻断 `verify`），后续改动可进一步拆分 hook；模拟器为 x86_64 ATD 且未截图，未在实体真机复核；汇率接口依赖网络（离线时保留缓存或手动汇率，缺失时保存会提示先设置汇率）。

## 后续验证建议

1. 实体真机验证桌面小组件在基准币切换为 USD/JPY 后显示正确符号与小数位。
2. 在真实网络波动下连续刷新汇率并核对手动覆盖优先级与离线回退。
3. 若继续迭代，拆分 `app/record.tsx` 的多货币状态为独立 hook、拆分 `RepaymentRouteStage`/`RecurringEditorFields`，消除 `max-lines` 告警。
