# 系统架构与模块边界说明

- **状态**：参考
- **影响范围**：全项目（`app/`、`src/`）
- **生效版本**：v2.32.0

## 结论概览

本应用采用「按业务职责组织模块 + 薄路由入口 + 单一本地 SQLite 事务层」的架构，核心目标是保证变更局部性：当收支规则、资产汇总口径或分类管理变化时，改动收敛在对应职责目录内，不波及无关模块。

## 目录与职责索引

| 目录 | 为何存在 | 负责什么 | 不负责什么 | 允许谁依赖 |
| --- | --- | --- | --- | --- |
| `app/` | Expo Router 文件路由入口 | 导航装配、参数读取、页面壳 | SQL 访问、业务校验、余额计算 | 仅 Expo Router 运行时 |
| `src/features/transactions/` | 收支与转账核心职责 | 支出/收入/转账/关联退款/负债还款（资产转入与无账户直接还款、可选手续费同事务独立支出流水）、兼容历史 `adjustment` 调账读取与删账回滚（展示层自动隐藏遗留 `opening` 期初项）、编辑删除、余额联动规则、模板交易限制服务边界强制（debt/lent 仅转账、投资理财禁支出）、按月流水与日分组汇总、平账与利息入账事务编排（默认仅改余额，勾选「生成平账记录」时写入分类收支）、删除账户级联事务编排、记账表单与明细组件 | 账户净资产汇总、分类 CRUD | `app/`、`analytics`、`export` |
| `src/features/accounts/` | 资产与负债账户职责 | 账户增改（六模板类型创建后锁定、类型驱动性质、账户信息全模板可填、三开关层级净资产⊆总资产）、信用账期归属（支持逐卡 `statementDayRule: 'next' \| 'current'` 出账日当天消费归属）与就近抵扣展示规则、欠款/借出按日单利与固定存款整期计息、到期提前提醒规则、归档恢复、批量重排、纯余额平账原语、总资产/总负债/净资产汇总规则、资产页组件、通用垂直列表账户选择器（`AccountListPickerView`）、平账弹窗（通过分类选择插槽保持与 `categories` 解耦）与删除账户三重确认流程 UI | 交易流水写入、分类规则、级联删除编排（归 `transactions`） | `app/`、`transactions`、`export`、`reminders` |
| `src/features/categories/` | 收支分类职责 | 预设分类种子、统一合并列表与边缘追随滚动拖拽排序、主表单 + 独立图标页弹窗（新建模板快捷项 / 编辑归属就地切换一级 ↔ 二级）、记一笔同款 5 列一二级分类网格二级选择视图（`CategoryPickerView`）、左滑/删除账务原子迁移、分类树独立 JSON 校验增量/覆盖导入导出 | 账目记账、账户余额 | `app/`、`transactions`、`quick-record`、`export` |
| `src/features/quick-record/` | 快捷记账半屏窗与扇形极速入口职责 | 自定义快捷模板 CRUD、近 30 天加权常用推荐聚合（含今日窗口；近 7 天权重 3 / 8–14 天权重 2 / 15–30 天权重 1，至少出现 2 次，与自定义模板并存，四元组签名覆盖过滤与「常驻」一键固化）、高频推荐为空时的冷启动推荐模板回退（5 个默认日常支出预设、读取当前可用分类与首个可选非归档支出账户、同样受模板覆盖过滤，纯规则见 `recommendation-rules.ts`）、底栏长按 `+` 扇形滑选浮层（模板优先、推荐补位）、单卡 3 秒圆环倒计时原地撤销、单卡长按调金额/切账户（顶层半透明 HUD）与全屏复用记一笔 UI 编辑器 | 完整记账日期/备注/转账、报表分析 | `app/(tabs)/`、`export` |
| `src/features/analytics/` | 多周期账务分析职责 | 分类占比排行、账户资金分布、日均支出、结余率、按月「本月单日分析」逐日柱图与单日详情下钻、按年/全量趋势聚合、单账户统计看板（流入/流出/净流水 KPI、近 30 天/12 月趋势、支出分类 Top 5、月度收支对照） | 交易写入、余额变更 | `app/` |
| `src/features/export/` | 完整 JSON 备份导入导出职责 | Schema v8 完整 JSON 备份（`settings` 含外观主题 `themePreference` 与 `appSettings` 非敏感配置白名单：退款处理 `refund_accounting_mode`/诊断配置/预算/周期/报销/提醒/平账分类记忆 `settle_category_memory_v1`/最近分类图标 `category_recent_icons_v1` 等；`cloud_backup_config` 与 `privacy_security_config_v1` 严格本机隔离不随备份迁移；`iconStylePreference` 已移除宽容忽略；含账户三开关、`statementDayRule`、两级分类、快捷模板、交易明细及 FNV-1a 校验指纹，兼容 v1~v7 及旧版 v8 导入）生成、严格校验（上限 50 MiB）、导入前清空可导出配置防残留、单事务原子恢复及 Android 原生文件读写；只存配置不存日志条目与凭据 | 单笔业务记账规则 | `app/`、`cloud-backup` |
| `src/features/cloud-backup/` | 多备份点云备份与快照恢复职责 | 支持无限多个 WebDAV（HTTPS 默认校验、`PROPFIND`/`MKCOL`/`PUT`/`GET`/`DELETE`）与 Google Drive（OAuth 2.0 PKCE `S256` + `drive.file` + Token 自动续期 + 同名文件 `PATCH` 覆盖）备份点并行同步与旧单通道配置自动迁移；按端点隔离硬件安全凭据（`expo-secure-store`）；账本变动始终默认自动防抖/切后台补传单文件 `ZeroTally-auto.json` 滚动覆盖，手动备份并发生成时间戳快照且不设自动裁剪上限 | 账本 JSON 序列化/反序列化规则（复用 `export`）、核心账目与资产业务规则 | `app/` |
| `src/features/app-update/` | 应用内升级职责（默认零后台联网） | 官方 GitHub Release 强制 HTTPS（含全跳重定向与官方域名白名单）检查、流式 SHA-256 / 包名 / `versionCode` 严格防降级 / 签名证书一致性校验、Android `PackageInstaller` 会话提交、`MY_PACKAGE_REPLACED` 装完清理缓存/刷新小组件/尽力重开与通知兜底、本地专属偏好（不随备份导出）及更新对话框（原生插件 `plugins/with-android-app-updater.js`） | 远端推送、第三方镜像或 JS 热更新 | `app/` |
| `src/features/settings/` | 应用设置、侧边抽屉与安全门禁职责 | 极简设置抽屉（顶栏右侧纯「i」关于图标、置顶外观切换持久化、账单搜索、分类管理、预算管理、周期账单、报销追踪、每日提醒与小组件、云备份、隐私与安全、手势与快捷技巧、高级设置、底部版本号连点 5 次直达诊断页不写开关）、4 位随机数字验证码清空账本弹窗与配置仓储 | 核心账目与资产业务规则 | `app/`、`export`、`cloud-backup` |
| `src/features/security/` | 个性化隐私与安全中心职责 | 应用启动锁（原生顶层 Modal + 硬件返回拦截 + 冷启动就绪门禁）、系统生物识别验证器（`hasHardware && isEnrolled`）、4-6 位 PBKDF2-HMAC-SHA256 加盐 PIN（`SecureStore` 硬件隔离 + 阶梯防爆破锁定 + 变更前身份校验）、后台重锁策略、防截屏/后台遮罩与全应用敏感金额隐私脱敏开关（安全配置仅存本机） | 业务账务与云同步 | `app/`、`accounts`、`transactions` |
| `src/features/budgets/` | 设置可选月度预算职责 | 月度总预算与一级分类预算配置持久化（`app_settings`）、按退款设置计算当月支出进度与预警/超支判定（默认关闭零干扰） | 账目写入与账户余额 | `app/`、`transactions` |
| `src/features/recurring/` | 周期账单、弹性月薪、房贷与信用卡日历职责 | 固定周期自动/手动幂等入账（ISO-8601 周键与季/年 `monthOfCycle`；固定支出与房贷支持每项独立配置 `deductMode: 'single' \| 'ordered' \| 'manual'`：ordered 支持同币种 `deductAccountIds` 顺序整笔扣款、余额/信用可用额度不足自动切换、全部不足跳过不入账；manual 不预设账户并强制关闭自动入账，由 `RecurringManualAccountPickerSheet` 现选本次扣款账户）、弹性月薪提前/延时与扣款核算、等额本息/等额本金房贷、完整剩余还款计划（`app/mortgage-schedule.tsx`）、月供撤回、入账前风险提醒、首页待入账快捷条、提前还款试算及信用卡日历（纯规则 `deduct-order-rules.ts`，服务层拆分为 `service/{store,plans,posting}.ts`） | 底层余额事务（复用 `transactions/service.ts`） | `app/` |
| `src/features/onboarding/` | 首次轻量引导与手势技巧目录职责 | 单一数据源手势清单、一次性首启已读标记与极轻量手势提示弹层 | 业务账务与导航路由逻辑 | `app/` |
| `src/features/reimbursement/` | 设置可选报销追踪职责 | 默认关闭零干扰的待报销/已报销追踪索引（`app_settings`）、关联退款（跟随退款处理设置）与独立收入双口径核销 | 底层交易表结构与余额事务（复用 `transactions/service.ts`） | `app/`、`transactions`（仅单向读 `repository.ts`） |
| `src/features/reminders/` | 可选每日记账本地提醒与账户到期提醒职责 | 本地定时每日通知调度（`expo-notifications`）、提醒时间步进与点击直达记账监听、账户还款/收款日与固定存款到期日提前提醒（预排未来 3 个月系统定时通知并同日聚合，配套 `plugins/with-android-quick-widget.js` 提供原生 Android 桌面小组件） | 远端推送与业务账务 | `app/` |
| `src/features/navigation/` | 主导航路由与共享顶栏上下文职责 | Expo Router 双页 Tab 占位描述符补齐、固定顺序规范化纯逻辑、主界面共享顶栏/抽屉/长按菜单托管/拖拽与回顶回调上下文、底栏纯几何与回顶规则（`bottom-dock-rules.ts`）与扎实贴底通栏（`60dp` 主体 + 宽屏 `680dp` 居中、顶边 `28×2.5dp` 玉青短指示条与图标/文字随 `scrollProgress` 1:1 交叉过渡、居中 `52dp` 无环纯圆「+」略凸 `8dp`、再次点按当前 Tab 平滑回顶、Tab 切换单次选择轻震与一次性上滑箭头） | 具体页面渲染与业务规则 | `app/(tabs)/` |
| `src/db/` | 本地数据库基础设施 | `SqlExecutor` 契约、Schema v11 迁移（含 `ledger_transactions` 只读视图、`app_settings`、`quick_templates`、账户三开关/账户信息/六模板类型/v10 信用账期 `statement_day_rule` 列与账期/利息/存款/提醒可空列及 `repayment`/`fee_of_id`/`cycle_statement_date`/`counterparty`/`adjustment` 调账四列与表级 `CHECK` 约束）、带 `categories_seeded_version` 防重放标记的幂等默认钱包与分类种子、Expo/Node 适配器、变更通知上下文（支持 `skipAutoBackup` 与到期提醒同步） | 业务领域校验与汇总计算 | `app/`、`src/features/*` |
| `src/shared/` | 跨职责通用底层原语 | 金额「分」解析格式化与正数输入规整、日期月份工具、FNV-1a 校验指纹、剪贴板统一封装（`shared/clipboard/`）、版本号单一读取门面（`shared/version/`）、分层 Haptics 震动封装、本地脱敏诊断日志环形缓冲（`src/shared/diagnostics/`，含硬上限熔断与原子落盘）、15 大内置矢量图库与 333 项双模式矢量账户图标引擎（分类 13 组 700+ 项）、异形屏 `SafeScreen`、统一可拖拽 `BottomSheet`、`SlidingSegmentedControl`、支持深色模式的全局 `AppErrorBoundary` 及原子 UI 组件 | 任何记账或资产业务规则 | 全项目 |
| `src/theme/` | 设计令牌与主题系统 | 浅色/深色语义配色、排版、间距、圆角、阴影与主题偏好（`system`/`light`/`dark`）持久化跟随；图标全彩/线框为逐图标选择（分类恒线框），无全局风格开关 | 业务逻辑与数据读写 | `app/`、`src/features/*`、`src/shared/ui/` |

### v2.16.0 新增与扩展职责

| 目录 / 模块 | 职责与关键口径 | 公开接口 / 实现位置 |
| --- | --- | --- |
| `src/shared/motion/` | 系统「减弱动态效果」订阅（`useReducedMotion`）与统一动效时长/弹簧预设；开启时弹性缩放与长距离位移降级为 120ms 短时淡入淡出，手指跟手拖拽不取消 | `use-reduced-motion.ts`、`presets.ts` |
| `src/shared/layout/` | 宽屏内容宽度规则：窗口宽度 >= 600dp 时核心内容居中等宽 680dp、底部弹窗/快捷面板等宽 520dp | `content-width-rules.ts`、`use-content-width.ts` |
| `src/shared/ui/` 扩展 | 全局 `ToastProvider/useToast` 短暂提示与撤销（同时只显示最新一条，主界面占在底栏上方且由新页面盖住，倒计时圆环、渐隐退出）、`Skeleton`/`LedgerSkeleton`/`AssetsSkeleton`、`MoneyText`（脱敏 + 读屏金额）、`StatusBadge`、`FormField`；`shared/privacy/mask.ts` 供 `features/security` 与共享组件共用 | `ToastProvider.tsx`、`toast-queue.ts`、`Skeleton.tsx`、`MoneyText.tsx`、`StatusBadge.tsx`、`FormField.tsx`、`src/shared/privacy/mask.ts` |
| `src/features/settings/` 扩展 | 交互偏好持久化（明细行备注摘要、全局触感反馈总开关、情景提示已读集合）与四组状态摘要聚合 Hook（仅经各 feature 公开只读门面）；设置抽屉外观置顶并重构为账务工具 / 财务规划 / 数据与安全 / 偏好与帮助四组 | `repository.ts`、`use-ledger-row-note-setting.ts`、`components/useSettingsStatusSummaries.ts`、`components/InteractivePreferencesSection.tsx` |
| `src/features/onboarding/` 扩展 | 首启 3 要素卡片、情景式 `ContextualTipBanner` 与已读幂等规则（记满 3 笔、账户数 >= 3、单月记满 10 笔） | `rules.ts`、`repository.ts`、`ContextualTipBanner.tsx` |
| `src/features/transactions/` 扩展 | 常规单笔删除资格规则与 `restoreTransaction`（保留原 ID 原样恢复并重放余额增量）；记一笔分类近 30 天高频备注查询；总览大字号堆叠规则；明细页扁平 `FlatList` 与日小计纯文本切换；记一笔顶栏三栏等宽固定结构（分类管理常驻，无闪电入口） | `delete-undo-rules.ts`、`service/delete.ts`、`service/queries.ts`、`layout-rules.ts`、`components/RecordTopBar.tsx`、`app/(tabs)/index.tsx` |
| `src/features/accounts/` 扩展 | 账户行/交易行弹性最小高度与缩进分割线；账户拖拽按实测行高动态步距；账户表单低频卡信息默认折叠；账户详情顶栏仅保留无文字看板图标（编辑/归档走账户信息与表单，对账走设置抽屉）；归档撤销 | `AccountRow.tsx`、`AccountDetailHeroCard.tsx`、`AccountDetailTransactionsSection.tsx`、`AccountFormBankInfoCard.tsx`、`useAccountManageActions.ts`、`rules/drag-sort-rules.ts` |
| `src/features/statement-import/` 扩展 | 新增公开门面 `index.ts`、三步进度指示组件、预览筛选胶囊与最近批次状态查询 | `index.ts`、`service.ts`、`components/StatementImportStepper.tsx` |
| 只读状态摘要扩展接口 | `recurring/service/store.ts` 待入账计数、`reimbursement/service.ts` 报销状态、`cloud-backup/service/status.ts` 同步摘要、`accounts/reconciliation/service.ts` 对账距今天数；设置抽屉状态摘要与全局撤销 | `getPendingRecurringCount`、`getReimbursementStatusSummary`、`getCloudBackupStatusSummary`、`getReconciliationStatusSummary`、`src/shared/ui/toast-queue.ts` |

### v2.15.0 新增与扩展职责

| 目录 / 模块 | 职责与关键口径 | 公开接口 / 实现位置 |
| --- | --- | --- |
| `src/features/statement-import/` | 微信支付 / 支付宝 / 银行 XLSX、CSV 账单本地解析（UTF-8/GB18030 回退、日期与金额规范化）、分类推荐、文件内与账本指纹查重、单事务批量入账与批次安全撤销（已编辑或关联退款/手续费/报销/周期账目整体拒绝） | `app/statement-import.tsx`、`service.ts`、`parse.ts`、`xlsx.ts`、`rules.ts` |
| `src/features/accounts/reconciliation/` | 账户对账中心：账面/实际余额差额计算与历史持久化、上次对账后新增或修改流水过滤、差额定位（仅存本机配置不改余额） | `app/reconciliation.tsx`、`service.ts`、`rules.ts`、`components/ReconciliationRecordsSection.tsx` |
| `src/features/export/protection/` 与 `rollback.ts` | 可选独立备份密码保护：PBKDF2-HMAC-SHA256 (100,000 次) 派生密钥、gzip + AES-256-GCM 加密信封、设备密钥失败关闭、明文历史兼容；覆盖导入/清空前本机回滚点及来回恢复 | `app/backup-protection.tsx`、`service.ts`、`rollback.ts` |
| `src/features/analytics/` 扩展 | 资产趋势洞察：净资产增长率（基期非正不计算）、资产负债率（总资产为 0 不计算）、月度变化来源归因与口径残差；净值归因与月度快照汇总对齐 | `asset-trend-rules.ts`、`components/AssetTrendInsightsCard.tsx` |
| `src/features/budgets/` 扩展 | 二级分类预算、剩余每日可用金额、最近 24 个月预算方案快照与近 6 月复盘；分类删除时同步清理或合并预算与历史快照 | `repository.ts`、`rules.ts`、`components/BudgetTotalCard.tsx` |
| `src/features/recurring/` 扩展 | 房贷分段利率调整（按生效月解析、最多 24 条）与历史版本对照（最多 12 条）；`forecast/` 提供订阅管理与未来 12 个月现金流预测、当前自然年固定支出构成 | `service/mortgage-rate.ts`、`forecast/rules.ts`、`forecast/components/CashflowForecastSections.tsx`、`app/cashflow.tsx` |
| `src/features/cloud-backup/` 与 `settings/` 扩展 | 恢复/清空后通过自动备份代际令牌与抑制窗口阻止旧定时任务或空账本回传；备份保护入口、本机回滚点恢复与更新后的设置侧栏入口 | `cloud-backup/service/pending-state.ts`、`settings/components/AdvancedBackupSection.tsx`、`SettingsPanel.tsx` |

## 依赖方向约束

```mermaid
flowchart TD
  App["app/ (Expo Router 路由壳)"] --> Features["src/features/*"]
  App --> Theme["src/theme/"]
  App --> DbCtx["src/db/database-context"]

  Tx["features/transactions"] --> Acc["features/accounts"]
  Tx --> Cat["features/categories"]
  Settings["features/settings"] --> Db["src/db/"]

  Tx --> Db
  Acc --> Db
  Cat --> Db

  Features --> Shared["src/shared/"]
  Features --> Theme
  Shared --> Theme
```

硬性边界：

1. `accounts` 与 `categories` 互相独立，且禁止反向依赖 `transactions`（唯一受控只读例外：`accounts/usage-query.ts` 仅查询 `transactions.account_id/to_account_id` 聚合近 90 天使用频次用于账户条排序）。
2. `shared/` 禁止依赖 `features/` 或 `db/`。
3. `app/` 路由文件禁止直接执行 SQL、直接导入内部 `repository.ts` 或绕过 `service` 修改余额。

## Feature 内部结构与公共 API

- 全部 feature 均提供 `index.ts` 公共门面导出公开类型、规则与服务接口（`statement-import` 在 v2.16.0 补齐门面）；`app/` 页面层通过公开门面或 `service.ts` 调用，不直连内部 `repository.ts`。`shared/motion`、`shared/layout`、`shared/ui` 不依赖 `features/` 或 `db/`；`SettingsPanel` 状态摘要仅聚合各 feature 只读公开门面，不直连内部 `repository.ts`。对账、备份保护、现金流预测分别归属 `accounts/reconciliation`、`export/protection` 与 `recurring/forecast`，不形成跨职责循环依赖。
- `transactions`：`service.ts` 仅作为 barrel，用例实现按 `write` / `refund` / `repayment` / `batch` / `delete` / `settle` / `queries` 拆分在 `service/` 下，跨用例共用辅助集中在 `service/shared.ts`；长按菜单类型 `TransactionPressMenuState` 归属 `row-actions-rules.ts`，消除与 `navigation` 的循环依赖。
- `accounts`：规则全部收敛到 `accounts/rules/`（已移除旧根目录兼容垫片），由 `rules/index.ts` 统一出口。
- `cloud-backup` 与 `recurring`：服务层按子职责分别拆分为 `service/{shared,pending-state,endpoints,sync,auto-backup}.ts` 与 `service/{store,plans,posting}.ts`，根目录 `service.ts` 保持向后兼容 barrel。
- 防膨胀护栏：ESLint 对 `src/features/**/service*.ts`、`src/features/**/service/**/*.ts`、`src/features/**/components/*.tsx`、`app/**/*.tsx` 与 `src/shared/ui/*.tsx` 启用 `max-lines` 550（忽略空行与注释）告警检查，全仓保持 0 警告。

## 核心规则权威归属索引

| 规则 | 权威定义位置 | 执行位置 | 影响方 | 验证测试 |
| --- | --- | --- | --- | --- |
| 金额以整数「分」存储、正数输入两位小数截断/规整、上限与千分位格式化 | `src/shared/money/money.ts` | 全部表单与展示组件 | 全项目 | `src/shared/money/money.test.ts` |
| 业务日期（`YYYY-MM-DD`）与月度归属（`YYYY-MM`） | `src/shared/date/date.ts` | 明细筛选、记账日期、日分组 | `transactions` | `src/shared/date/date.test.ts` |
| 交易余额增量计算（支出扣减、收入与退款增加、转账一减一增、负债还款减少欠款并可选扣减资产账户、结构化调账按有符号 `adjustmentDeltaCents` 增减）与关联退款连带回滚约束（不限制退款金额上限） | `src/features/transactions/rules.ts` | `src/features/transactions/service.ts` 事务内 | `accounts` 余额、`transactions` | `src/features/transactions/rules.test.ts`、`transactions/service/*.test.ts` |
| 日、月、年、全部收支统一按退款处理设置汇总。默认按到账日计入收入；冲减模式以 `refund_of_id` 精确匹配原账单，仅扣减该笔原账单并归入原单日期、分类和账户，同日多笔支出不按日分摊；不重复计算退款流水。转账、还款和调账不计收支。 | `src/db/schema.ts`（`ledger_transactions` 视图）、`src/features/transactions/rules.ts`（`ledgerKind`、`ledgerAmountCents`） | 明细、搜索、分析、预算、桌面小组件 | `transactions`、`app_settings` | `transactions/service/refund-mode.test.ts`、`analytics/service.test.ts`、`budgets/repository-extra.test.ts` |
| 总资产、总负债与净资产汇总（三开关层级净资产⊆总资产：关总资产强制关净资产；总负债按计入统计账户负余额绝对值，归档一律排除；负债欠款以负数净值存储） | `src/features/accounts/rules/account-rules.ts` (`computeNetWorthSummary` / `enforceSwitchHierarchy`) | 资产页总览与账户平账、创建/编辑/导入规整 | `accounts`、`export` | `src/features/accounts/rules.test.ts`、`accounts/service.test.ts` |
| 账户六模板类型与分类锁定（模板→子类型映射、kind 与四分组归属由模板唯一决定；账户信息全模板可填） | `src/features/accounts/rules/account-rules.ts` (`templateForCategory` / `kindForTemplate` / `groupForTemplate` / `normalizeAccountCardInfo`) | `accounts/service.ts` 创建与更新（编辑沿用原模板/子类型） | `accounts`、`export`、资产页分组 | `accounts/rules.test.ts`、`accounts/service.test.ts` |
| 信用账期归属（支持逐卡配置 `statementDayRule: 'next' \| 'current'` 决定出账日当天消费归下期或本期、短月钳制不跨月传递、统一以 `endDate < todayIso` 判定已出账与单期还款日推导）与还款抵扣（指定账期的还款先抵该期，其余最早账期优先，以当前总欠款为锚） | `src/features/accounts/rules/billing-cycle-rules.ts` | `transactions/service.ts` (`getCreditCycles` / `getCreditCycleDetail`)，账户详情、账期详情与还款页共用 | `accounts`、`app/` | `accounts/rules/billing-cycle-rules.test.ts`、`transactions/service/*.test.ts` |
| 模板交易限制矩阵（debt/lent 仅转账禁支出/收入/退款/还款两端；投资理财禁支出；平账不受限为利息入账通道）与账户条过滤口径 | `src/features/transactions/rules.ts` (`checkAccountTransactionRestriction` / `isAccountSelectableForTxType`) | `transactions/service.ts` 写路径、RecordKeypad 账户条 | `transactions`、`quick-record`、`app/` | `transactions/rules.test.ts`、`transactions/service/*.test.ts` |
| 欠款/借出按日单利（实际天数/365 双端含当日）与固定存款整期计息（本金×年利率×存期/12，到期日=起存日+存期月月末钳制），按余额变动分段、四舍五入到分；平账入账后同事务顺延计息起点 | `src/features/accounts/rules/interest-rules.ts` | 账户详情利息头卡与「利息计入余额」平账预填 | `accounts` | `accounts/rules/interest-rules.test.ts` |
| 账户到期提醒（到期日−提前天数，短月钳制；覆盖信用/欠款/借出月度到期日与投资理财固定存款到期日，预排未来 3 个月并同日聚合单条系统定时通知） | `src/features/accounts/rules/due-reminder-rules.ts` | `reminders/native-reminder.ts` (`syncAccountDueReminders`)、`db/database-context.tsx` | `accounts`、`reminders` | `accounts/rules/due-reminder-rules.test.ts` |
| 还款手续费（>=0 整数分、>0 须有可记支出付款来源账户；通过 `fee_of_id` 外键关联独立 expense 流水落其他支出，编辑冲抵重建、删还款连带清除） | `src/features/transactions/rules.ts` (`validateRepaymentFeeCents`) | `transactions/service.ts` 还款事务、`app/repayment.tsx` | `transactions`、`accounts` 余额 | `transactions/rules.test.ts`、`transactions/service/*.test.ts` |
| 平账与利息入账（默认仅调余额并按需顺延计息起点，勾选「生成平账记录」时写入分类收支；建户期初不生成流水且列表隐藏历史遗留 `opening`）与删除账户级联清除（连带流水/悬空退款/快捷模板并回滚对手方余额） | `src/features/transactions/rules.ts` 余额增量规则 | `src/features/transactions/service.ts` (`settleAccountBalance` / `deleteAccountWithTransactions`) | `accounts` 余额、`transactions`、`analytics`、`quick-record` | `transactions/service/*.test.ts` |
| 交易可选账户门禁（归档或 `isSelectable=false` 拒绝新账目，历史编辑豁免） | `src/features/transactions/service.ts` (`verifyTransactionReferences` 等) | 记账/转账/退款/快捷模板服务与可选列表过滤 | `transactions`、`quick-record` | `transactions/service/*.test.ts` |
| 分类删除保护（已被账目引用时仅允许归档停用）、两级层级互转与种子防复活标记（`categories_seeded_version`） | `src/features/categories/rules.ts`、`src/db/seed.ts` | `src/features/categories/service.ts`、`src/db/seed.ts` | `categories`、`transactions`、`analytics`、`export` | `src/features/categories/rules.test.ts`、`categories/service.test.ts`、`src/db/schema.test.ts` |
| 记账金额键盘表达式解析与分精度加减求值 | `src/features/transactions/amount-expression.ts` | `app/record.tsx`、`RecordKeypad.tsx` | `transactions` | `src/features/transactions/amount-expression.test.ts` |
| 记账账户双向展开 · 分组面板（方案 A：收起态 60dp 白卡横滑条 + 64×60dp 今天按钮；上滑或下滑 ≥8dp 均锁定展开，ExpandDockShell 三向撑满底部输入区；展开态 44dp 紧凑抬头「选择账户 · N 个 + ×」+ 按 `ACCOUNT_GROUP_METAS` 分组 3 列 60dp 白卡，选中卡带右上角对勾；展开态上下滑仅滚动不收起，仅通过选户/点 `×`/点空白/点上方遮罩/返回键收起并保留原账户） | `src/features/transactions/components/record-account-expand-rules.ts`、`useRecordAccountGridExpansion.ts`、`src/theme/tokens.ts` | `RecordKeypad.tsx`、`RecordKeypadAccountCard.tsx`、`RecordKeypadTodayCard.tsx`、`RecordAccountDockBloom.tsx`、`RecordAccountDockCard.tsx` | `transactions`、`quick-record`、`app/record.tsx`、`app/repayment.tsx`、`useRecordDismissGestures.ts` | `record-account-expand-rules.test.ts`、`src/theme/tokens.test.ts` |
| 收支分类账户记忆四层回退规则（精确分类 → 一级大类 → 同收支类型 → 默认首活跃账户）与单次手动锁定策略 | `src/features/transactions/rules.ts` | `src/features/transactions/repository.ts`、`app/record.tsx` | `transactions` | `src/features/transactions/rules.test.ts`、`transactions/service/*.test.ts` |
| 账务分析分类占比按一级分类聚合（二级并入所属一级） | `src/features/analytics/rules.ts` | `src/features/analytics/service.ts` | `analytics` | `src/features/analytics/rules.test.ts`、`analytics/service.test.ts` |
| 云备份安全边界（WebDAV 默认 HTTPS 与防路径穿越、Google OAuth PKCE `S256` + `state` 防 CSRF、按端点隔离硬件加密凭据、始终开启的单文件滚动自动备份与无上限手工快照并行同步、旧单通道配置自动迁移） | `src/features/cloud-backup/rules.ts`、`native-runtime.ts` | `src/features/cloud-backup/service.ts`、`webdav-provider.ts`、`google-drive-provider.ts` | `cloud-backup`、`app/cloud-backup.tsx`、`app/_layout.tsx` | `src/features/cloud-backup/rules.test.ts`、`cloud-backup/service.test.ts` |

## 用例导航索引

| 用例 | 入口路由 | 服务编排 | 规则与仓储 | 自动化测试 |
| --- | --- | --- | --- | --- |
| UC-01 记一笔（支出/收入/转账） | `app/record.tsx`（转账采用 B2-c 无框双卡 `TransferRoutePanel` + `TransferCrossCurrencyCard` 与原装 `RecordKeypad`） | `transactions/service.ts` (`createTransaction`) | `transactions/rules.ts`、`repository.ts` | `transactions/service/*.test.ts` |
| UC-02 编辑/删除账目并回滚重算余额 | `app/record.tsx` | `transactions/service.ts` (`updateTransaction` / `deleteTransaction`) | `transactions/rules.ts`、`repository.ts` | `transactions/service/*.test.ts` |
| UC-03 按月/按年/全部查看流水、多维搜索筛选与周期汇总 | `app/(tabs)/index.tsx`、`app/search.tsx` | `transactions/service.ts` (`getMonthlyLedger` / `getYearlyLedger` / `getAllLedger` / `searchTransactions`) | `transactions/rules.ts`、`search-rules.ts`、`repository.ts` | `transactions/service/*.test.ts`、`search-rules.test.ts` |
| UC-04 资产与负债账户管理（类型驱动、三开关、卡信息、初始余额直接落库不生期初流水）及净资产汇总 | `app/(tabs)/assets.tsx`、`app/account-form.tsx`（含 `AccountIconPickerSheet.tsx`）、`app/archived-accounts.tsx` | `accounts/service.ts` (`createAccount` / `updateAccount`) | `accounts/rules/account-rules.ts`、`accounts/rules/form-rules.ts`、`repository.ts` | `accounts/service.test.ts`、`accounts/rules/form-rules.test.ts`、`transactions/service/*.test.ts` |
| UC-05 账户详情（大卡右上角「账户信息 ›」直达独立账户信息页单行/整组复制、底部悬浮记一笔、吸顶收起小卡：信用有欠款柔和还款+主色记一笔、无欠款与普通资产主色记一笔、流水直排）、内置键盘平账（默认调余额、可选勾选生成平账记录经二级分类网格选类并按收/支持久化记忆）、独立信用还款页（免滚动紧凑布局：单行目标账单卡 + 紧凑模式/两行切期条 + 「本次还款/手续费」并排双输入与标准左侧占位光标，复用底部 `RecordKeypad`）与归档/删除 | `app/account-detail.tsx`、`app/account-info.tsx`、`app/repayment.tsx`、`SettleBalanceSheet.tsx`、`CategoryPickerView.tsx`、`app/account-form.tsx`（编辑页账户管理 + `AccountDeleteFlow`） | `transactions/service.ts` (`settleAccountBalance` / `createRepaymentTransaction` / `deleteAccountWithTransactions`)、`accounts/service.ts`、`settings/index.ts` (`getSettleCategoryMemory` / `saveSettleCategoryMemory`) | `accounts/rules/account-rules.ts`、`accounts/rules/detail-scroll-rules.ts`、`accounts/rules/settle-keypad-rules.ts`、`transactions/rules.ts` | `accounts/service.test.ts`、`accounts/rules/detail-scroll-rules.test.ts`、`accounts/rules/settle-keypad-rules.test.ts`、`settings/repository.test.ts`、`transactions/service/*.test.ts` |
| UC-06 分类管理（合并列表、边缘追随滚动拖拽排序、一级 ↔ 二级互转、迁移删除、独立 JSON 导入导出） | `app/categories.tsx` | `categories/service.ts`、`categories/portability.ts` | `categories/rules.ts`、`drag-sort-rules.ts`、`repository.ts` | `categories/service.test.ts`、`drag-sort-rules.test.ts` |
| UC-07 侧边抽屉设置、关于页、隐藏诊断日志导出、高级设置与验证码清空账本 | `app/(tabs)/_layout.tsx`、`app/about.tsx`、`app/diagnostics.tsx`、`app/advanced-settings.tsx` | `settings/components/SettingsDrawer.tsx`、`SettingsPanel.tsx`、`ClearLedgerDialog.tsx`、`shared/diagnostics/logger.ts`、`db/seed.ts` | `settings/repository.ts`、`db/schema.ts` | `src/db/schema.test.ts`、`src/shared/diagnostics/logger.test.ts` |
| UC-08 多周期账务分析（按月「本月单日分析」与逐日下钻 / 按年 / 全部、分类占比、趋势与账户分布） | `app/analytics.tsx`（点击明细顶部总览卡进入） | `analytics/service.ts` (`getScopedAnalytics` / `getMonthlyAnalytics`) | `analytics/rules.ts` | `analytics/rules.test.ts`、`analytics/service.test.ts` |
| UC-09 完整 JSON 备份导出与校验原子导入恢复 | `app/advanced-settings.tsx` | `export/service.ts`、`export/native-io.ts` | `export/formatter.ts`、`shared/integrity/checksum.ts` | `export/formatter.test.ts`、`export/service.test.ts` |
| UC-10 底栏上滑快捷记账半屏窗（含推荐常驻化与原地抖动编辑排序/删除）、长按 `+` 扇形极速记账与原地 3 秒倒计时撤销 | `app/(tabs)/_layout.tsx` | `quick-record/components/QuickRecordSheet.tsx`、`QuickRecordEditGrid.tsx`、`useQuickGridDrag.ts`、`QuickRadialOverlay.tsx`、`quick-record/service.ts` | `quick-record/repository.ts`（面板、扇形和批量记账共用 `quick_templates.sort_order`，排序仅调整可见卡片，保留暂不可用卡片的位置）、`grid-rules.ts`、`scrub-rules.ts`、`radial-menu-rules.ts`、`recommendation-rules.ts` | `quick-record/service.test.ts`、`grid-rules.test.ts`、`scrub-rules.test.ts`、`radial-menu-rules.test.ts`、`recommendation-rules.test.ts` |
| UC-11 多备份点云备份（WebDAV / Google Drive 多点并发同步）、始终开启的单文件滚动自动备份与无上限手工快照恢复 | `app/cloud-backup.tsx`、`SettingsPanel.tsx`、`app/_layout.tsx` | `cloud-backup/service.ts`、`WebDavConfigSheet.tsx`、`GoogleDriveConfigSheet.tsx`、`CloudSnapshotsSheet.tsx` | `cloud-backup/rules.ts`、`config-repository.ts`、`webdav-provider.ts`、`google-drive-provider.ts`、`native-runtime.ts` | `cloud-backup/rules.test.ts`、`cloud-backup/service.test.ts` |
| UC-12 快捷批量记账（横滑追加条、单行独立日期、错误定位、误删撤销、返回防丢失、内置 tonal 键盘与实时合计原子入账） | 设置侧栏「账务工具 › 批量记账」→ `app/batch-record.tsx` | `transactions/service.ts` (`createTransactionsBatch`) | `transactions/batch-rules.ts`、`components/useBatchRecord.ts`、`BatchDraftList.tsx`、`BatchEditorDock.tsx`、`BatchKeypadGrid.tsx`、`amount-expression.ts`、`quick-record/service.ts`（追加条） | `transactions/batch-rules.test.ts` |
| UC-13 资产页组内拖拽排序、四分组信用置顶与记账账户条常用度排序 | `app/(tabs)/assets.tsx`、`app/record.tsx`、`app/batch-record.tsx`、`RefundSheet.tsx` | `accounts/service.ts` (`reorderAccounts`) | `accounts/rules/drag-sort-rules.ts`、`accounts/rules/account-order-rules.ts`、`usage-query.ts`、`transactions/rules.ts`（模板交易限制过滤） | `accounts/rules/drag-sort-rules.test.ts`、`accounts/rules/account-order-rules.test.ts`、`usage-query.test.ts` |
| UC-14 资产变化趋势分析（净资产卡直达、按月锚点逆推回放柱图与逐月环比） | `app/asset-trend.tsx` | `analytics/service.ts` (`getAssetTrendReport`) | `analytics/asset-trend-rules.ts`、`accounts/rules/account-rules.ts`（汇总口径） | `analytics/asset-trend-rules.test.ts` |
| UC-15 明细行手指锚定竖向长按菜单（`左上>右上>左下>右下`，支持滑选与松手定格点选）、左滑类型感知菜单（修改/复制/删除/退款）与单日结余点按切换 | `app/(tabs)/index.tsx`、`app/account-detail.tsx`、`app/search.tsx` | `transactions/components/useTransactionListInteractions.tsx`、`TransactionPressMenuOverlay.tsx`、`TransactionDetailSheet.tsx` | `transactions/row-actions-rules.ts`、`transactions/rules.ts` | `transactions/row-actions-rules.test.ts` |
| UC-16 信用卡账期左右滑切、账期详情二级页（消费/退款/还款拆解与明细、逐卡出账日当天消费归属切换、「去还这一期」）与分账期还款及可选手续费 | `app/account-detail.tsx`、`app/credit-cycle-detail.tsx`、`app/repayment.tsx`、`app/account-form.tsx` | `transactions/service.ts` (`getCreditCycles` / `getCreditCycleDetail` / `createRepaymentTransaction`)、`accounts/service.ts` (`updateAccountStatementDayRule`) | `accounts/rules/billing-cycle-rules.ts`、`transactions/rules.ts` (`validateRepaymentFeeCents`) | `accounts/rules/billing-cycle-rules.test.ts`、`accounts/service.test.ts`、`transactions/service/*.test.ts` |
| UC-17 首启轻量手势引导与「手势与快捷技巧」速查页（单一数据源目录） | `app/(tabs)/_layout.tsx`（首启弹层）、`app/gestures-guide.tsx` | `onboarding/components/FirstLaunchGuideSheet.tsx` | `onboarding/rules.ts`、`onboarding/repository.ts` | `onboarding/rules.test.ts` |
| UC-18 单账户统计看板（累计流入/流出/净流水 KPI、近 30 天/12 月流入流出趋势、支出分类 Top 5 与近 6 月收支对照） | `app/account-dashboard.tsx` | `analytics/service.ts` (`getAccountDashboardReport`) | `analytics/account-dashboard-rules.ts` | `analytics/account-dashboard-rules.test.ts`、`analytics/service.test.ts` |
| UC-19 欠款 / 借出账户按对方拆分子账（一户多人、同名跨户合计） | `app/record.tsx`、`app/account-detail.tsx` | `transactions/service.ts` (`getCounterpartyBreakdown` / `getMergedCounterpartyBreakdown`)、`CounterpartyField.tsx` | `transactions/rules.ts` (`splitBalanceByCounterparty`) | `features/ledger-integrity.test.ts` |
| UC-20 周期账单、房贷完整还款计划、月供撤回与首页待入账快捷条 | `app/recurring.tsx`、`app/mortgage-schedule.tsx`、`app/(tabs)/index.tsx` | `recurring/service.ts`、`recurring/use-recurring-posting.ts` | `recurring/rules.ts`、`recurring/mortgage-rules.ts`、`recurring/mortgage-schedule-rules.ts` | `recurring/rules.test.ts`、`recurring/mortgage-rules.test.ts`、`recurring/mortgage-schedule-rules.test.ts` |

| UC-21 外部账单本地导入（微信/支付宝/银行 CSV/XLSX）、分类推荐、查重与导入批次安全撤销 | `app/statement-import.tsx` | `statement-import/service.ts`、`parse.ts`、`xlsx.ts` | `statement-import/rules.ts`、`csv.ts` | `statement-import/statement-import.test.ts` |
| UC-22 账户对账中心（带符号实际余额、差额、历史与对账后变化流水） | `app/reconciliation.tsx`、`app/account-detail.tsx` | `accounts/reconciliation/service.ts` | `accounts/reconciliation/rules.ts` | `accounts/reconciliation/reconciliation.test.ts` |
| UC-23 备份保护（独立密码 AES-256-GCM）、加密导入解锁与本机回滚点恢复 | `app/backup-protection.tsx`、`app/advanced-settings.tsx`、`app/cloud-backup.tsx` | `export/protection/index.ts`、`export/service.ts`、`export/rollback.ts` | `export/protection/envelope.ts`、`cloud-backup/service/pending-state.ts` | `export/protection/protection.test.ts`、`export/backup-safety.test.ts` |
| UC-24 现金流与订阅管理（未来 12 个月预测与年度固定支出汇总） | `app/cashflow.tsx` | `recurring/forecast/service.ts`、`recurring/service/plans.ts` | `recurring/forecast/rules.ts` | `recurring/forecast/forecast.test.ts` |
| UC-25 房贷分段利率调整与历史对照、二级预算与每日可用、资产趋势洞察 | `app/mortgage-schedule.tsx`、`app/budgets.tsx`、`app/asset-trend.tsx` | `recurring/service/mortgage-rate.ts`、`budgets/repository.ts`、`analytics/asset-trend-rules.ts` | `recurring/mortgage-rules.ts`、`budgets/rules.ts` | `recurring/mortgage-rate.test.ts`、`budgets/repository-extra.test.ts`、`analytics/asset-trend-insights.test.ts` |
| UC-26 选择退款计入收入或冲减原支出（历史重算，不改真实余额、信用账期、资金流和导出原额） | `app/advanced-settings.tsx` | `settings/repository.ts`（`getRefundAccountingMode` / `setRefundAccountingMode`） | `db/schema.ts`、`transactions/rules.ts` | `settings/repository.test.ts`、`transactions/service/refund.test.ts`、`export/service.test.ts` |

### v2.28.0 多货币与汇率扩展

| 目录 / 模块 | 职责与关键口径 | 公开接口 / 实现位置 |
| --- | --- | --- |
| `src/shared/currency/` | 16 种币种元数据（币种代码、中文名、符号、最小单位小数位：JPY/KRW 为 0，其余 2）；整数最小单位解析/格式化/截断；`convertMinorUnits`、`rateToBaseFromRatesPerBase`、`crossRateFromRatesPerBase`、`rebaseRatesPerBase` 与汇率文本解析；`setActiveBaseCurrency` 同步默认基准币口径 | `currency.ts`、`currency.test.ts` |
| `src/features/currency/` | 基准货币（`base_currency`）、接口汇率缓存（`fx_rates_v1`）与手动覆盖（`fx_manual_rates_v1`）持久化；免费汇率接口刷新与离线缓存；切换基准货币单事务原子重算交易汇率快照/基准折算额/汇率表/预算；全局 `CurrencyProvider`、`ExchangeRateSheet` 与设置页 `app/currency-settings.tsx` | `service.ts`、`rules.ts`、`currency-context.tsx`、`components/ExchangeRateSheet.tsx`、`service.test.ts` |
| Schema v12 与交易汇率 | `accounts.currency`（默认 CNY）；`transactions.currency` / `exchange_rate`（1 原币 = X 基准币交易时快照）/ `base_amount_minor`（折算基准币最小单位）/ `to_amount_minor`（跨币种转账/还款对端账户币种金额）；`ledger_transactions` 视图的 `expense_cents` / `income_cents` / `refund_cents` 统一为基准币口径并保留原币 `refunded_cents` 与 `refunded_base_minor`；旧交易迁移自动 `base_amount_minor = amount_cents` | `src/db/schema.ts` |
| 交易与账户适配 | 账户表单可选/锁定结算货币；记一笔与还款金额区按账户币种输入并展示实时汇率（可点按手动修改）；跨币种转账/还款自动或显式对端金额；退款必须与原支出同币种；交易详情展示并修改单笔交易汇率（仅重算基准折算额，不改原币金额/余额/关联）；批量记账按行账户币种输入并折算基准币合计；账单导入按入账账户币种换算；单账户详情/看板/账期与对方子账按原币统计；总览、搜索汇总/金额区间、分析、预算、资产趋势、现金流预测与报销总览按基准币折算 | `transactions/rules.ts`、`transactions/service/{write,repayment,refund,batch,queries}.ts`、`transactions/components/*`、`accounts/*`、`analytics/{rules,account-dashboard-rules,asset-trend-rules}.ts`、`quick-record/*`、`recurring/*`、`reimbursement/*`、`statement-import/*` |
| 备份格式 v9 | 导出账户 `currency` 与交易 `currency` / `exchangeRate` / `baseAmountMinor` / `toAmountMinor`，根 `currency` 为当前基准币；导入校验币种一致性、跨币种对端金额与退款同币种；旧备份（v1-v8）缺少字段时按 CNY、汇率 1、`baseAmountMinor = amountCents` 回填 | `src/features/export/{formatter,service,types,formatter-validate-entities}.ts`、`multi-currency.test.ts` |
| 设置与文案 | 设置 › 财务规划新增「货币与汇率」入口与基准币状态摘要；设置页支持切换基准币（二次确认）、刷新实时汇率、逐币种改汇率/恢复自动；手势技巧目录新增多货币说明；启动引导与关于页同步多货币与 Schema v9 说明 | `app/currency-settings.tsx`、`settings/components/SettingsPanel.tsx`、`useSettingsStatusSummaries.ts`、`onboarding/rules.ts`、`app/about.tsx` |

**多货币关键不变量**：账户余额、限额与账户详情始终以账户原币最小单位存储与展示；交易 `amount_cents` 为源账户原币金额，`to_amount_minor` 为目标账户原币金额；统计/预算/分析使用 `base_amount_minor`（冲减退款使用 `refunded_base_minor`）的基准币口径；切换基准货币只重写交易 `exchange_rate` / `base_amount_minor`、汇率表与预算配置，不改任何账户原币余额和交易原币金额。

## 变更场景模拟验证

1. **修改核心规则（如转账收取手续费）**：目标职责为 `features/transactions/`；仅需更新 `transactions/types.ts`、`transactions/rules.ts` 余额增量规则、`transactions/repository.ts` 与 `app/record.tsx` 表单输入；`accounts/rules/account-rules.ts` 与 `categories/` 无需附带修改。
2. **新增用例（如月度分类占比统计页）**：在 `features/transactions/` 新增聚合查询与视图或新建 `features/statistics/` 只读消费 `transactions` 仓储接口；不改动记账写入事务与账户余额逻辑。
3. **替换底层存储驱动（如切换加密 SQLite）**：仅需新增实现 `src/db/types.ts` 中 `SqlExecutor` 接口的适配器并替换 `src/db/expo-client.ts`；全部 `features/*` 业务代码与单测零改动。
4. **修改数据结构（如账户新增信用额度字段）**：在 `src/db/schema.ts` 递增迁移版本号并新增列，更新 `features/accounts/` 内类型、仓储与表单组件；`transactions` 与 `categories` 无附带修改。
5. **修改 UI 配色或深色模式策略**：仅调整 `src/theme/palette.ts` 与 `src/theme/tokens.ts` 语义令牌映射；所有业务组件引用语义令牌，无需逐页硬改色值。
6. **新增独立功能（如周期性预算管理）**：新增 `src/features/budgets/` 职责目录，通过只读接口读取分类与月度支出汇总，不侵入记账核心写入逻辑。
