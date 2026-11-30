# 0064 - 账户模板类型、账户信息扩展、信用账期、还款手续费与欠款/借出虚拟账户

- **状态**：已执行
- **影响范围**：`src/db/{schema.ts,seed.ts,database-context.tsx}`、`src/features/accounts/{types,rules,repository,service}.ts`、`src/features/accounts/{billing-cycle-rules,interest-rules,due-reminder-rules}.ts`（均新增，含单测）、`src/features/accounts/components/SettleBalanceSheet.tsx`、`src/features/transactions/{types,rules,repository}.ts`、`src/features/transactions/components/RecordKeypad.tsx`、`src/features/export/{types,formatter,service}.ts`、`src/features/reminders/native-reminder.ts`、`app/{account-form,account-detail,repayment,record}.tsx`、`CHANGELOG.md`、文档索引
- **生效版本**：v2.2.0（未发布，不递增）
- **关联文档**：展示与消费侧（资产页四分组渲染、组内拖拽排序、记账条常用度排序）见 [0062](0062-assets-drag-sort-and-recording-order.md)；手续费同事务流水与模板交易限制的 service 接线、单事件聚合日志见 [0059](0059-detailed-operation-state-logging.md)；负债还款先例见 [0037](0037-liability-repayment.md)；每日提醒基建见 [0051](0051-android-widget-and-daily-reminder.md)。

## 背景

1. 账户「资产/负债」二分不足以表达信用卡、储值卡、欠款、借出等形态；用户要求以「模板类型」组织账户，创建后锁定分类。
2. 卡面信息仅银行/信用卡可填过于受限；信用卡缺少出账日/还款日/额度，无法按账期看消费与还款。
3. 还款常伴随手续费，需要与还款同事务入账且不污染还款本金口径。
4. 欠款/借出不是真实资金账户，需要独立的交易限制、按日单利与对方合并视图；投资理财需要固定存款整期计息。

## 方案

### A. 六模板类型与分类锁定（schema v7）

模板类型 `templateType`（DB 列 `template_type TEXT NOT NULL DEFAULT 'funds'`，CHECK 六值）为账户一级分类，**创建后不可更改**；现有 `category` 保留为模板下细分子类型，同样锁定。

| 模板 | label | kind | 展示分组 | 子类型 |
| --- | --- | --- | --- | --- |
| credit | 信用账户 | liability | 信用账户 | credit |
| funds | 资金账户 | asset | 资金账户 | cash / bank / digital / other |
| investment | 投资理财 | asset | 投资理财 | investment |
| stored | 储值账户 | asset | 储值账户 | stored（新增子类型，label 储值卡） |
| debt | 欠款 | liability | 信用账户 | loan（label 由「借款 / 负债」改「欠款」） |
| lent | 借出 | asset | 投资理财 | lent（新增子类型） |

- 权威映射收口 `accounts/types.ts`（`ACCOUNT_TEMPLATE_METAS` / `ACCOUNT_GROUP_METAS`）与 `accounts/rules.ts`（`templateForCategory` / `kindForTemplate` / `groupForTemplate` / `getAccountTemplateMeta` / `getAccountGroupMeta`）。资产页四分组顺序：信用账户、资金账户、投资理财、储值账户（信用在上）；debt→信用组、lent→投资理财组。
- **新建表单**：顶部「账户分类」六选模板胶囊（换行网格）+ 模板下子类型条（仅多子类型模板显示）；切换模板重置子类型为该模板首项并带出默认图标/颜色。
- **编辑锁定**：`UpdateAccountInput` 不含 `templateType` / `category`；`normalizeUpdateAccountInput(existing, input)` 强制沿用原值；`updateAccountRow` 不写这两列；表单编辑态模板/子类型选择器禁用置灰并提示「创建后不可更改」。`createAccount` 经 `validateTemplateCategoryMatch` 校验匹配，缺省模板按子类型推导（兼容旧调用）。
- **存量迁移（v6→v7）**：SQLite 无法修改 CHECK，关外键后原子重建 accounts 表（`accounts_v7`），category CHECK 扩容 stored/lent；`template_type` 按存量 category 回填（credit→credit、loan→debt、investment→investment、stored→stored、lent→lent、其余→funds）；transactions 外键随 RENAME 自动改指向新表（legacy_alter_table 默认关闭），历史流水零丢失。迁移幂等，照既有 `schema_migrations` 惯例。

### B. 账户信息扩展（全模板可填）

- 「卡面信息」更名「账户信息」（表单分组标题、详情卡片标题、复制文案）；DB 列名不动。`normalizeAccountCardInfo` 去掉 category 参数与非银行卡清空逻辑，cardNumber/bankName/bankBranch/openedOn 全模板可填。
- 新增可空列（v7 一并迁移）：`statement_day` / `repayment_day`（1-31）、`credit_limit_cents`、`counterparty`、`interest_rate_bp`、`interest_start_date`、`deposit_term_months`、`deposit_start_date`、`reminder_days_before`。
- 模板开放矩阵（`normalizeAccountExtraInfo`，未开放模板一律归 null）：statementDay/creditLimitCents 仅 credit；repaymentDay 与 reminderDaysBefore 开放 credit/debt/lent；interestRateBp 开放 debt/lent/investment；interestStartDate 仅 debt/lent；depositTermMonths/depositStartDate 仅 investment；counterparty 全模板。
- 校验：日字段 1-31 整数；额度非负整数分；年利率 0-10000 基点（1bp=0.01%）；存期 1-600 整数月；提醒 0-7 整数；日期须合法 ISO。短月按「当月最后一天」钳制（规则函数见 C/E）。
- **导出/导入**：`ExportedAccount` 增 `templateType`/`templateLabel` 与全部新字段；`EXPORT_SCHEMA_VERSION` 保持 **6**（新增字段均可空，旧备份缺失宽容：模板按 category 推导、新字段归 null；显式非法 templateType 拒绝；模板与子类型不匹配时以子类型映射为准）。导入恢复改走 `insertAccountRow` 单点落库。
- **为何不升 7（前向兼容取舍）**：本轮新增的 `templateType` 与 9 个账户信息字段均为可空/可推导，旧备份（v1~v6）导入新 App 时模板按 category 推导、新字段归 null，无损核心账本。反向——新 App 产出的备份仍标 `schemaVersion: 6`，旧版 App（只认 ≤6）导入时**不会报错**，但会静默忽略未知的新字段（templateType / 账期 / 利息 / 对方等），仅恢复 core 账户与流水。这是有意的主版本内前向兼容取舍：保持 6 让旧 App 仍能导入核心账本（优雅降级）；若升 7，旧 App 会因 `schemaVersion > 支持上限` 直接拒导（更差）。代价：跨版本降级恢复会丢失新账户字段，需在新 App 重新配置。用户可见提示：导出 / 云备份成功文案已注明「含账户模板与账期等新字段，旧版本导入仅恢复核心账本」。实现核对：`validateLedgerImportJson` 逐字段白名单读取、对未知字段宽容忽略（无严格键校验），新字段缺失一律归 null / 按 category 推导，与上述决策一致。

### C. 信用账期归属与分账期还款

- 纯规则 `accounts/billing-cycle-rules.ts`（零 transactions 依赖）：账期以出账日标识，区间 **(上一出账日, 本出账日]**；**出账日当天（含短月钳制日）的消费归入下一期**。短月钳制不跨月传递（2 月 28 日钳制不污染 3 月 31 日）：月偏移一律从原始 statementDay 重新计算。
- 区间聚合只读函数落 `transactions/repository.ts`（`summarizeAccountTransactionsByDateRange`：净支出=支出−退款；`findEarliestExpenseDate`），accounts 页面编排调用，守住模块边界。
- **账期仅为展示口径**：账户余额是单一数字，还款不改变账期归属、不记核销状态。还款后各期显示金额按「最早账期优先就近抵扣」：以当前总欠款为额度按出账日升序逐期占用，额度不足的期显示部分剩余、其后各期为 0（`allocateRepaymentToCycles`，配单测）。
- 详情页信用头卡：本期消费净额 / 剩余待还 + 上一期/下一期切换（不超过当前未出账期）+「去还这一期」带参跳 repayment（`params: { liabilityAccountId, statementDate }`）。
- **三种还款方式**（repayment.tsx，仅 credit 且已设出账日展示；无出账日 credit 与 debt 仅全额/自定义）：全额还款（=当前全部欠款）、按账期还款（选期，默认该期消费净额，可改）、提前还款（未出账本期消费净额预填，任意金额）。三者只是金额预填与账期选择 UI 差异，落库仍走现有 repayment 交易；**新建还款金额不允许超过当前总欠款**（编辑态保持原逻辑）。

### D. 还款手续费

- `CreateRepaymentInput` / `UpdateRepaymentInput` 增可选 `feeCents`（>=0 整数分，缺省 0）；`validateRepaymentFeeCents` 纯校验：**>0 必须有付款来源账户**（无账户直接还款无处扣费，UI 禁用输入并提示）。
- 流水口径：**不新增交易类型、不加表列**。手续费>0 时同事务生成一笔独立 `expense`（分类自动落「其他支出」cat_exp_other，缺省回落任意可用支出一级分类；账户=付款来源账户；备注 `还款手续费 ¥x.xx（还款#<repaymentId>）` 与还款记录关联）。编辑还款先冲抵旧手续费流水再按新金额/账户重建；删除还款连带清除手续费并回滚余额（service 接线由 0059 批次完成，本批次提供 rules 纯函数与 `findRepaymentFeeRows` 仓储）。
- repayment.tsx：顶栏下新增手续费输入行（元文本、两位小数截断、默认空=0），付款来源「还款后」预演扣减本金+手续费；编辑态回显关联手续费金额。

### E. 欠款/借出虚拟账户、利息与固定存款

- **交易限制矩阵**（`transactions/rules.ts` `checkAccountTransactionRestriction` 纯函数 + `isAccountSelectableForTxType` 账户条过滤口径，service 写路径强制由 0059 批次接线）：

| 模板 | expense | income | transfer（两端） | refund 入账 | repayment（目标/来源） | 平账 |
| --- | --- | --- | --- | --- | --- | --- |
| debt / lent | 禁 | 禁 | 允许 | 禁 | 禁 | 允许 |
| investment | 禁 | 允许 | 允许 | 允许 | 来源允许 | 允许 |
| credit / funds / stored | 允许 | 允许 | 允许 | 允许 | 按 kind | 允许 |

- 平账（settle/adjust）不受交易限制——它是余额校准通道，利息入账走它。
- **按日单利**（debt/lent，`interest-rules.ts`）：应计利息 = |本金| × 年利率(bp)/10000 × 实际天数/365，区间 [起息日, 截止日] 双端含当日，四舍五入到分；无息/缺起息日/起息日前=0；不做复利、不自动计提。
- **固定存款**（investment）：存期+年利率+起存日三要素齐备即视为固定存款（不另加布尔开关，表单「固定存款 · 选填」分组，留空=普通投资理财）。到期日=起存日+存期月（月末钳制）；到期利息=|本金| × 年利率 × 存期/12，**一次性整期计息、不按日计提**（与 debt/lent 按日单利的口径差异），未到期同口径整期展示；到期不自动入账、不做提醒通知。
- **利息计入余额**：详情头卡「应计利息 ¥xx（年化 x.xx%）」/「存期 x 个月 · 年化 x.xx% · YYYY-MM-DD 到期」+ 按钮 → 平账弹窗预填目标余额（debt 欠款更负、lent/固定存款更正；`SettleBalanceSheet` 增 `initialTargetCents` 预填 prop），默认不生成流水（可勾选生成，口径=平账调整而非消费）。
- **对方/归属人**：`counterparty` 全模板可填；同名可挂多个 debt/lent 账户。详情页头卡显示「张三：净欠/净借出 ¥xx（N 个账户合并）」（未归档同模板同名账户余额求和，正=净借出、负=净欠），不做独立管理页。

### F. 到期日与提前提醒

- debt/lent 复用 `repaymentDay`（表单 label 按模板「每月还款日」/「每月收款日」）；statementDay 仍仅 credit。`reminderDaysBefore`（0=不提醒，1-7）开放 credit/debt/lent，表单分段 0/1/2/3/7。
- 纯规则 `accounts/due-reminder-rules.ts`：提醒日=当月到期日−提前天数（短月钳制），已过滚下月；`collectDueRemindersForToday` 扫描当日命中账户。
- **调度方案**：`reminders/native-reminder.ts` 新增 `syncAccountDueReminders(db)`，在 `database-context.tsx` 启动与每次账本变动（revision）后调用：先取消旧计划再按当日命中重建，**聚合为单条本地通知**（避免 N 条轰炸），文案如「招行信用卡 还款日临近（12月10日）；张三借款 还款日临近（12月12日）」，复用每日提醒渠道、点击直达资产页。**不新增权限请求**：仅已授权时调度，未授权静默跳过；不做后台常驻定时器，App 未打开的当天不保证送达（与每日提醒 DAILY 触发器互补）。每日记账提醒现状零回归。
- 详情头卡精简行「下次还款/收款：X月X日（提前 x 天提醒）」。

### G. 三开关层级不变式（净资产 ⊆ 总资产）

- `enforceSwitchHierarchy`：关总资产 ⇒ 强制关净资产；`normalizeCreate/Update` 与导入校验统一规整；v7 迁移对存量 `include_in_total_assets=0` 账户归一 `include_in_net_worth=0`。
- `computeNetWorthSummary`：总负债=计入统计（总资产或净资产开关）账户的负余额绝对值之和；净资产仅按 includeInNetWorth；归档一律排除。
- 表单 UI 联动：关总资产时净资产胶囊自动关闭且禁用置灰。

### H. 信用账户还款优先（详情 CTA 层级）

- 底部悬浮主按钮按模板分派：**credit=「还款」**（实色主按钮直达 repayment）、**debt=「转账还款」**、**lent=「转账收款」**（走 record 转账预填本账户，因 debt/lent 禁 repayment）、其余=「记一笔」。
- 「平账」降为卡片内次级按钮（与编辑并列，secondary），吸顶迷你卡保留次级平账胶囊；credit 迷你卡保留还款胶囊。遵循既有 Button variant 令牌，不引入新样式体系。

### I. 全彩品牌图标满幅去壳（配套）

- account-form 内嵌徽章（40×40）、account-detail 头部 iconCircle（44×44）与迷你卡 miniIconCircle（32×32）、repayment 双卡 cardIconWrap（44×44）：`isBrandIconName(icon) && !isBrandLineIconName(icon)` 时去 bg/radius 壳、AppIcon size 撑满容器；线框/普通图标保持原容器原 size。

### J. 排序落库与账户条常用度

- `accounts/repository.reorderAccounts(db, orderedIds)` 单事务批量 UPDATE sort_order（10/20/30…）；service 编排校验重复/不存在并聚合单条 `accounts_reordered` before/after 日志（0062 拖拽 UI 消费）。
- repayment.tsx 付款来源条接入 `orderAccountsForRecording` + `countAccountUsage`（近 90 天，0062 提供），不改选择推导；RecordKeypad 账户条按 `isAccountSelectableForTxType` 过滤当前类型不可用账户；record.tsx 预填账户不满足类型限制时回退记忆规则、切换类型时已选账户不可用则回退首个可选账户。

## 实施清单

1. schema v7 迁移（accounts 重建 + 10 新列 + 模板回填 + 三开关归一）、seed 显式 template_type。
2. accounts types/rules/repository/service：六模板权威映射、分类锁定、账户信息全模板、扩展字段规整、三开关层级、reorderAccounts。
3. 新纯规则三件套（billing-cycle / interest / due-reminder）+ 单测；transactions rules 手续费与交易限制纯函数 + 单测；repository 区间聚合/最早支出/手续费查找。
4. export types/formatter/service：新字段往返、宽容导入、insertAccountRow 单点恢复。
5. reminders 到期提醒调度 + database-context 接线。
6. account-form（模板选择器/锁定/账户信息与模板专属卡片/三开关联动/徽章去壳）、account-detail（账户信息卡/账期头卡/利息与固定存款头卡/对方合并/还款优先 CTA/去壳）、repayment（手续费/三还款方式/账期选择/常用度排序/去壳）、record 与 RecordKeypad 过滤口径。
7. SettleBalanceSheet 预填 prop；schema/accounts/transactions/export 测试补断言。

## 执行验证记录

- `bun run verify` 全绿：版本校验 v2.2.0、tsc、eslint、vitest **50 文件 / 257 用例通过**（含本批次新增：账期归属与就近抵扣 9 例、按日单利与固定存款 8 例、到期提醒 8 例、模板映射/锁定/三开关/扩展字段规整、手续费纯规则与同事务流水、模板限制服务边界强制、v6→v7 迁移回填与 CHECK 扩容、导出新字段往返与宽容导入）。
- 未打 APK、未 git 提交（按任务约束）。

## 后续验证建议

1. 真机核对信用卡账期头卡跨月切换与「去还这一期」预填；出账日 31 在 2 月的钳制展示。
2. 真机核对到期提醒通知（授权/未授权两态）与每日记账提醒互不回归。
3. 固定存款到期利息手动入账后余额与平账记录（勾选生成时）自洽。
4. 旧版本备份（v1~v6）导入后模板推导与三开关归一抽查。
