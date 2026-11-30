# 0067 - 其余模块诊断日志升级：单事件聚合前后状态（settings / export / quick-record / cloud-backup / 配置类模块）

- **状态**：已执行
- **影响范围**：`src/features/settings/repository.ts`、`src/features/export/service.ts`、`src/features/quick-record/service.ts`、`src/features/cloud-backup/{service,config-repository}.ts`、`src/features/{budgets,reminders,reimbursement}/repository.ts`、`src/features/recurring/service.ts`、`src/features/security/security-context.tsx`、`app/diagnostics.tsx`（去重复事件）、测试
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0059-detailed-operation-state-logging.md](0059-detailed-operation-state-logging.md)

## 1. 背景

0059 已把 accounts / transactions 的写操作升级为「一个完整事件一条日志」的单事件聚合流水（`traceWriteOperation`，data 统一 `{ before, after, steps, durationMs }`）。其余模块仍是旧口径：只记 id / 开关或数量，无前后状态。本批按同一形状与分类分级口径补齐 settings、export、quick-record、cloud-backup 及 budgets / recurring / reimbursement / reminders / security 的配置写入。

## 2. 方案

### 2.1 settings：配置写入单点聚合

`setAppSetting` 升级为 `traceWriteOperation` 包装：读取旧值 → 写入配置行，一条 `settings:app_setting_written` 终态，`data = { key, before, after, steps, durationMs }`。before / after 为按键提取的摘要（`summarizeSettingValue`）：

- `diagnostics_config`：enabled / unlocked / maxEntries / retentionDays / maxBytes；
- `cloud_backup_config`：autoBackupEnabled / maxSnapshots + 两通道 enabled / lastBackupAt / lastStatus（绝不携带服务器地址、用户名等连接信息，凭据本就仅存 SecureStore）；
- `budget_config_v1`：enabled / monthlyTotalCents / warningPercent / 分类预算项数；
- `recurring_plans_v1`：计划数 + 每计划 id / kind / amountCents / enabled / autoPost 摘要数组；
- `reimbursement_config_v1` / `reimbursement_records_v1`：开关与结算模式 / 记录数与每记录 transactionId / status / expectedCents / settledCents；
- `daily_reminder_config_v1`：enabled / hour / minute；`privacy_security_config_v1`：七个开关与重锁时长（hasPin 布尔，PIN 哈希从不入库）；
- 其余键（theme_preference 等短值）直接记值，未知长值只记长度。

新增 `SetAppSettingOptions { module, event, silent }`：各业务配置写入记入自己的模块枚举与事件名；`silent` 供外层已聚合单事件的批量写入（全量导入逐键恢复、云备份状态落库）避免重复发事件。`setThemePreferenceSetting` 事件名 `theme_preference_updated`；`setDiagnosticConfig` 记入 `diagnostics:config_updated`（诊断页原手动 logInfo 删除，避免双事件）。

### 2.2 各配置模块接线（事件均经 setAppSetting 单点聚合）

| 模块 | 入口 | 事件 |
| --- | --- | --- |
| budgets | saveBudgetConfig | `budgets:budget_config_updated` |
| recurring | saveRecurringPlans | `recurring:recurring_plans_saved` |
| reimbursement | saveReimbursementConfig / saveRawReimbursementRecords | `reimbursement:reimbursement_config_updated` / `reimbursement_records_saved` |
| reminders | saveDailyReminderConfig | `reminders:daily_reminder_config_updated` |
| security | security-context persistConfig | `security:privacy_security_config_updated` |
| cloud-backup | saveCloudBackupConfig | `cloud-backup:cloud_backup_config_updated`（支持 silent） |

### 2.3 export：生成 info / 覆盖导入 warn

- `generateLedgerExport`：一条 `export:ledger_export_generated`（info），after 为账户/分类/交易/模板/配置数量摘要，steps = 读取全量账本与配置 → 构建导出产物。
- `importFullLedgerBackup`：一条 `export:full_backup_imported`（warn，覆盖为破坏性操作），before 为事务内读取的本地账本数量快照，after 为导入数量；steps = 读取本地账本快照 → 清空本地账本 → 写入账户 → 写入分类 → 写入快捷模板 → 写入交易 → 写入应用配置。逐键 `setAppSetting` 与主题写入全部 silent，失败由包装器发 `full_backup_imported_failed`（error）。

### 2.4 quick-record：模板操作聚合，入账不重复

create / update / delete 各一条终态（delete 为 warn），before / after 为模板快照 `{ id, name, type, amountCents, categoryId, accountId }`（金额可记，备注不入日志）。`executeQuickRecord` 委托 `createTransaction`，入账事件由 transactions 层记录，quick-record 层不发事件（有单测断言）。

### 2.5 cloud-backup：成功 info / 失败 warn 降级

`backupToCloudProvider` 成功发 `backup_<mode>_success`（info）、失败发 `backup_failed`（warn 降级，函数吞错返回结果的语义不变），均单条聚合：provider / filename / prunedCount / transactionCount + before / after 通道状态快照（lastBackupAt / lastStatus / lastError，上次备份时间 → 本次）+ steps（生成账本快照 → 上传快照 → 裁剪历史快照 → 落库备份状态；失败末位 `{ step:'备份失败', ok:false, error }`）+ durationMs。状态落库 `saveCloudBackupConfig` 走 silent，避免与备份终态重复。`runAutoCloudBackupIfNeeded` 逐通道委托本函数，每通道一条事件；其冷却/抑制跳过属调度检查，不发事件。

### 2.6 口径不变

一个完整事件一条记录；level 语义（破坏性 warn / 常规 info / 失败 error / 降级 warn）；module 取 `DIAGNOSTIC_MODULES` 枚举；SENSITIVE_KEY_RE 与截断机制不放松（steps 50 项、普通数组 20 项）；金额可记、凭据禁记。

## 3. 实施（改动文件清单）

- `src/features/settings/repository.ts`：setAppSetting 聚合包装 + summarizeSettingValue + SetAppSettingOptions；主题/诊断 setter 透传 options 与专属事件名。
- `src/features/export/service.ts`：generate / import 单事件聚合，导入逐键写入 silent。
- `src/features/quick-record/service.ts`：模板增改删聚合快照日志。
- `src/features/cloud-backup/service.ts`：备份成功/失败单条聚合含通道前后状态；`config-repository.ts`：saveCloudBackupConfig 模块归属 + silent。
- `src/features/budgets/repository.ts`、`src/features/reminders/repository.ts`、`src/features/reimbursement/repository.ts`、`src/features/recurring/service.ts`、`src/features/security/security-context.tsx`：配置写入按各自模块/事件接线。
- `app/diagnostics.tsx`：删除与 setDiagnosticConfig 重复的手动 config_updated 日志。
- 测试：新增 `src/features/settings/repository.test.ts`（4 用例）；`quick-record/service.test.ts`、`export/service.test.ts`、`cloud-backup/service.test.ts` 各补 1 个聚合断言用例。

## 4. 执行验证记录

- `bun run verify` 全绿：版本校验 v2.2.0、tsc 0 错误、eslint 0 问题、Vitest **51 文件 / 264 用例全部通过**。
- 关键断言：setAppSetting 单条终态含 before/after 与 steps；silent 零事件；导入 warn 含本地 before 快照且逐键写入零重复事件；executeQuickRecord 仅 transactions 层一条事件；云备份成功/失败各一条且含通道前后状态。

## 5. 后续验证建议

- 真机执行一次覆盖导入与一次云备份，诊断页按模块筛选确认各只出现一条事件、展开可见 before/after 与 steps。
- 抽查导出诊断包：cloud_backup_config 摘要不含 serverUrl / username，security 摘要不含 PIN 材料。
