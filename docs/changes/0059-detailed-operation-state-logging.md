# 0059 - 诊断日志升级：单事件聚合操作流水、前后状态与分类分级

- **状态**：已执行
- **影响范围**：`src/shared/diagnostics/`、`src/features/accounts/service.ts`、`src/features/transactions/service.ts`、`app/diagnostics.tsx`、既有插桩模块的级别定点修正（categories / export / db / AppErrorBoundary）、测试与文档
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0055-diagnostics-backup-export-and-entry-cleanup.md](0055-diagnostics-backup-export-and-entry-cleanup.md)
- **替代口径**：本文替代 0055 中「事件附加上下文只含标识与开关，不含金额」的隐私口径；0055 作为历史记录保留不改写。

## 1. 背景

用户要求诊断日志「记录操作前后的状态变化，详细记录操作过程」，并追加两条口径：

1. **一个完整事件 = 一条日志**：同一操作（一次改账、一次平账、一次删户、一次含手续费的还款）的多步过程不拆成多条记录，组合进一条日志的 `data`；事务内不逐步落日志，成功提交后（或失败 catch 里）发一条终态。
2. **详细但不怕体积**：单条信息量优先（前后状态、金额、步骤链、耗时），体积由既有三条自动清理策略兜底；同时日志要做好分类（module 枚举）分级（level 语义固定）。

0055 的基础插桩只记 id / type / 开关、刻意不记金额，无法满足「像银行流水链一样可追溯」的排查需求。

## 2. 方案

### 2.1 单事件聚合形状

`logger.ts` 新增 `traceWriteOperation` 包装器：写操作用它包住整个事务，`step(name, detail)` 只把步骤累积进内存数组，终态只发一条日志：

- 成功：按 `level`（默认 info）发 `<event>`，`data = { ...context(), steps, durationMs }`；
- 失败：发 `<event>_failed`（error 级），`data` 追加 `failedStep`（已到达步骤）与末位 `{ step, ok: false, error }` 步骤，异常原样抛出；
- 批量多笔同样一条事件，`data.entries` 为每笔 `{ id, type, amountCents }` 摘要数组。

`context()` 读取 run 内捕获的 before / after 快照，失败时同样附带已捕获部分。事务回滚不产生「过程残留多条」问题：过程只存在于这一条终态的 `steps` 里。

示例（平账，生成记录）：

```json
{
  "before": { "accountId": "acc_bank", "balanceCents": 1000000 },
  "after": { "accountId": "acc_bank", "balanceCents": 1050000 },
  "deltaCents": 50000,
  "generatedRecord": { "id": "tx_x", "type": "income", "amountCents": 50000 },
  "steps": [
    { "step": "读取账户快照", "ok": true, "accountId": "acc_bank", "balanceCents": 1000000, "deltaCents": 50000 },
    { "step": "生成平账记录", "ok": true, "transactionId": "tx_x", "type": "income", "amountCents": 50000, "categoryId": "cat_inc_other" },
    { "step": "写入目标余额", "ok": true, "targetBalanceCents": 1050000 }
  ],
  "durationMs": 4
}
```

示例（编辑账目）：`before` / `after` 为 `{ id, type, amountCents, categoryId, accountId, toAccountId, refundOfId, occurredOn }` 快照，另有 `accountBalances: { before, after }` 记录受影响账户余额前后。余额快照用扁平原始值数组 `[accountId, balanceCents, ...]`：脱敏深度上限为 3，嵌套对象数组会被截断成 `[Truncated]`，扁平数组保证余额完整可读。

### 2.2 覆盖的写操作

- accounts：`account_created`（after 全量快照）、`account_updated`（before/after 全量快照）、`balance_settled`（余额前后 + deltaCents）、`account_archived` / `account_restored`（isArchived 前后，warn）、`accounts_reordered`（前后顺序数组）。账户快照含名称、模板/子类型、余额、三开关、银行/开户行/开户日期与模板专属字段；完整卡号绝不入日志，以 `hasCardInfo` 布尔表达。
- transactions：`transaction_created` / `transaction_updated`、`refund_created`（原支出快照 + 已退总额前后 + 退款金额 + 入账账户余额前后）/ `refund_updated`、`repayment_created` / `repayment_updated`（负债与来源账户余额前后，含手续费流水步骤）、`transaction_deleted`（before 完整快照 + 连带退款/手续费数与 ids，warn）、`balance_settled`（余额前后 + 是否生成记录及其 id/amountCents）、`account_deleted`（账户快照 + removedIds + 对手方增量，warn）、`transactions_batched`（entries 摘要数组）。
- 过程步骤命名示例：校验引用 → 写入流水行 → 回滚旧增量并应用新增量；读取账户快照 → 生成平账记录 → 写入目标余额；汇总连带清除范围 → 删除关联流水行 → 回滚对手方余额 → 删除快捷模板与账户行。

### 2.3 脱敏边界不放松

`SENSITIVE_KEY_RE`（pass/token/secret/pin/auth/cookie/credential/card_number/keystore）与字符串 320 / 对象 25 键 / 深度 3 截断原样保留；普通数组仍 20 项截断，仅 `steps` 键单独放宽到 **50 项**（`MAX_STEPS_ITEMS`），保证一条事件的过程链完整。密码、PIN、令牌、云盘凭据与完整卡号仍一律禁止写入 data。备注（note）不入日志。

### 2.4 隐私口径变更

日志仅存本机；允许记录账目金额（`*Cents`）、前后余额、差值、日期、分类/账户 id 与名称。诊断页 InlineNotice、记录开关 subtitle 与导出 ActionSheet subtitle 统一改为「日志仅存本机，自动脱敏密码/凭据/卡号；包含操作前后状态与金额变化」。这是对 0055「不含金额」口径的正式替代。

### 2.5 体积口径

单条信息量优先，不为省体积削减字段。默认字节上限由 2 MiB 上调至 **5 MiB**（`DEFAULT_DIAGNOSTIC_CLEANUP_POLICY.maxBytes`，选项列表已有 5 MiB 档）；条目 800 / 保留 30 天不变，三条清理策略照旧自动裁剪，持久化防抖 600ms 保持，终态日志经 `schedulePersist` 必然落盘。已持久化的旧配置保留用户自选值，仅新装与缺省回落生效 5 MiB。

### 2.6 分类分级

level 语义固定（写入 logger.ts 头部约定）：

| level | 语义 |
| --- | --- |
| error | 操作失败/异常/数据完整性问题（含事务回滚终态 `<event>_failed`） |
| warn | 破坏性或不可逆操作成功（删除账目/删户/清空账本/导入覆盖/归档/停用）与降级事件（云备份失败重试、权限缺失跳过） |
| info | 常规写操作成功终态（创建/编辑/平账/还款/转账/设置变更/备份成功） |
| debug | 纯过程/诊断线索（启动步骤、水合、调度检查） |

module 统一枚举 `DIAGNOSTIC_MODULES`（types.ts 导出，供 UI 过滤与测试断言）：accounts / transactions / quick-record / categories / budgets / recurring / reimbursement / reminders / security / cloud-backup / export / settings / diagnostics / db / app。

逐条核对既有插桩后的定点修正：`category_archived`、`category_deleted`、`database_reset_done`、`full_backup_imported` 由 info 改 warn；`categories_imported` 按模式分级（replace=warn，merge=info）；AppErrorBoundary 的 module 由枚举外 `ui` 改 `app`；账户恢复保留 warn。settings / export / quick-record 等模块的同类前后状态升级留待后续批次。

### 2.7 读侧分类分级 UI

`app/diagnostics.tsx` 保留级别筛选 chips，新增「模块」横向 chips（选项 = 缓冲区实际出现过的模块，按枚举顺序，含「全部模块」；仅出现 ≥2 个模块时显示），级别 × 模块组合过滤。过滤纯函数抽到 `src/shared/diagnostics/filter-rules.ts`（`filterDiagnosticEntries` / `listPresentDiagnosticModules`）配单测。时间线一行 = 一个完整事件，点按展开 data JSON 即见 before/after 与 steps 链。

## 3. 实施（改动文件清单）

- `src/shared/diagnostics/logger.ts`：头部约定改写；`traceWriteOperation` 单事件聚合包装器；`sanitizeValue` 增加 arrayLimit 参数，`steps` 键放宽 50 项；导出包注释口径同步。
- `src/shared/diagnostics/types.ts`：`DIAGNOSTIC_MODULES` / `DiagnosticModule`；默认 maxBytes 5 MiB；enabled 注释口径。
- `src/shared/diagnostics/filter-rules.ts`（新增）+ `filter-rules.test.ts`（新增）：级别 × 模块组合过滤与模块选项派生。
- `src/shared/diagnostics/logger.test.ts`：模块枚举、steps 截断放宽、默认 5 MiB、traceWriteOperation 成功/失败单条终态断言。
- `src/features/accounts/service.ts`：六个写操作全部改为单事件聚合 before/after 日志（含模板 worker 新增的 reorderAccounts 与模板专属字段快照）。
- `src/features/transactions/service.ts`：十个写操作单事件聚合日志；接入模板交易限制校验（`checkAccountTransactionRestriction`：debt/lent 仅转账、investment 禁支出，覆盖记一笔/转账两端/退款入账/还款两端）；还款手续费同事务生成独立支出流水（`buildRepaymentFeeNote` 备注关联、`resolveFeeCategoryId` 落「其他支出」）、编辑冲抵重建、删除还款连带清除、删户清除外部账户上的悬空手续费，`countAccountTransactions` 口径同步。
- `app/diagnostics.tsx`：模块筛选 UI、隐私口径文案（InlineNotice / 开关 subtitle / 导出 subtitle）。
- 级别定点修正：`src/features/categories/service.ts`、`src/features/categories/portability.ts`、`src/features/export/service.ts`、`src/db/seed.ts`、`src/shared/ui/AppErrorBoundary.tsx`。
- 测试同步：`src/features/transactions/service.test.ts` 新增「平账/编辑单条聚合日志」与「手续费全生命周期」两个确定性用例；`src/features/accounts/rules.test.ts`、`src/features/export/formatter.test.ts`、`src/features/export/service.test.ts` 的过时断言按新契约（千分位额度、全模板卡信息、开关层级）同步。
- 文档：本文、`CHANGELOG.md` [2.2.0] 诊断条目修订、`docs/README.md` 与 `docs/changes/README.md` 索引追加。

## 4. 执行验证记录

- `bun x tsc --noEmit`：0 错误。
- `bun x vitest run src/features/transactions src/shared/diagnostics`：9 文件 / 68 用例全绿（含新增聚合日志与手续费用例）。
- `bun x vitest run`（全量）：50 文件 / 256 用例，254 通过；仅 2 失败位于并行 agent 新建且仍在改写的 `src/features/accounts/billing-cycle-rules.test.ts`（账期规则，非本次改动文件）。
- `bun x eslint`（本次全部改动文件）：0 错误 0 警告。
- `bun run verify`：版本校验 v2.2.0 通过、typecheck 通过；lint 剩余 2 错误位于并行 agent 正在改写的 `app/account-detail.tsx`（react-hooks/set-state-in-effect），非本次改动引入，待其落地后复跑。

## 5. 后续验证建议

- 真机打开诊断页，执行一次改账 + 一次含手续费还款 + 一次删户，确认时间线各只出现一条事件、展开可见 before/after 与 steps 链，模块 × 级别组合过滤生效。
- 导出 JSON 诊断包，抽查 `cardNumber` 类键仍为 `[REDACTED]`、金额字段完整、steps 不超 50 项截断。
- settings / export / quick-record 模块的前后状态升级在后续批次按同一 `traceWriteOperation` 形状接入。
