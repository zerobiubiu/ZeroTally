# 0069 - 账务正确性、日志完整性与备份可靠性修复

- **状态**：已执行
- **影响范围**：`src/db/`、`src/features/{accounts,transactions,recurring,reimbursement,categories,quick-record,cloud-backup,export,settings,security,reminders,onboarding}/`、`src/shared/diagnostics/`、`app/`
- **生效版本**：v2.3.0（Schema v8、备份格式 v7）
- **前置文档**：[0055](0055-diagnostics-backup-export-and-entry-cleanup.md)、[0058](0058-quick-record-recommendation-promotion.md)、[0059](0059-detailed-operation-state-logging.md)、[0064](0064-account-templates-billing-and-fees.md)、[0067](0067-module-state-logging.md)
- **替代关系**：替代 0064 的账期区间、就近抵扣、手续费备注关联、到期提醒与「导出版本保持 6」口径；替代 0059 / 0067 的「备注不入日志」、20 项 / 3 层截断与配置摘要口径；替代 0055 / 0064 的自动备份冷却丢弃行为

## 1. 背景

对 v2.2.0 全量审计时，以用例复现出一批缺陷，部分错误行为已被写成测试断言。本次合并修复。

## 2. 方案

### 2.1 账务

- 账期区间改为 `[上一出账日, 本出账日前一天]`，与归属函数逐日互证；切换账期按原始出账日重新落地。
- 抵扣规则：指定账期的还款（`cycle_statement_date`）先抵该期；其余已还额度以当前总欠款为锚，最早账期优先。详情与还款页共用 `getCreditCycles`。
- 计息按余额变动分段；利息入账走 `settleAccountBalance({ interestPosting })`，同事务顺延起息日（欠款 / 借出到次日，固定存款到到期日）。平账不产生流水，视为一直存在。
- 手续费以 `fee_of_id` 外键关联；编辑时原地更新首条以保留其退款。级联清除由 `collectCascadeRemovals` 统一展开。
- 周期入账与报销核销在同一事务内写流水与标记。
- 对方子账：转账记 `counterparty`，`splitBalanceByCounterparty` 拆分余额，期初与平账差额归默认对方，合计恒等于账户余额。
- 归档、删除、关闭可选前须剩余至少一个能记支出的账户。

### 2.2 数据库

- Schema v8 新增 `fee_of_id`、`cycle_statement_date`、`counterparty`；存量手续费按备注回填并清掉内部 ID。
- `expo-client` 不再使用 `withExclusiveTransactionAsync`（每次新开连接且不继承 `foreign_keys`），改为主连接 + 常驻事务连接，写操作排队。事务内只能使用传入的 `tx`。

### 2.3 日志

- 落盘前先水合历史；清理策略就绪前不裁剪；崩溃与退到后台时同步落盘。
- 上限放宽到深度 8、数组 2000 项、字符串 2000 字；体积仍由三条清理规则兜底。
- `traceWriteOperation` 支持 `mergeInto`：子操作并入外层步骤链，一个事件一条；失败时未落库的状态记为 `attempted`。
- 记录原始输入、备注、图标与分类前后树；模块参数改为编译期枚举。
- 敏感键按单词匹配，布尔标记保留；文本中的卡号、URL 凭据、Bearer 令牌遮罩。云备份连接信息只记指纹。

### 2.4 备份

- 待备份令牌持久化，成功后才清除；冷却、并发、失败返回重试间隔，启动时补传。导入 / 清空后的抑制期不回传，避免误操作覆盖唯一的自动备份。
- 备份格式升 v7：配置不限长度；旧备份手续费按备注补建关联。v2.2.0 未发布，升版不影响已发布版本。

### 2.5 提醒与界面

- 到期提醒预排 3 个月系统定时通知（09:00），内容未变不重排。
- 其余界面修复见 `CHANGELOG.md` 2.3.0。

## 3. 实施（主要文件）

- 数据库：`src/db/{schema,expo-client,seed,database-context}.ts(x)`
- 账户：`accounts/{billing-cycle-rules,interest-rules,due-reminder-rules,rules,service}.ts`
- 交易：`transactions/{types,rules,repository,service}.ts`、新增 `components/CounterpartyField.tsx`
- 其他服务：`recurring/service.ts`、`reimbursement/{repository,service}.ts`、`categories/{service,portability}.ts`、`quick-record/{repository,service}.ts`、`cloud-backup/{service,config-repository}.ts`、`export/{types,formatter,service}.ts`、`settings/repository.ts`、`security/security-context.tsx`、`reminders/native-reminder.ts`
- 日志：`src/shared/diagnostics/logger.ts`、`AppErrorBoundary.tsx`
- 页面：`app/{_layout,account-detail,account-form,advanced-settings,batch-record,cloud-backup,diagnostics,record,repayment}.tsx`、`TransferRoutePanel.tsx`
- 测试：新增 `src/db/expo-client.test.ts`、`src/features/ledger-integrity.test.ts`，修订 9 个既有测试文件
- 教程：`onboarding/rules.ts`（技巧页由数据源驱动）

## 4. 后续验证建议（真机）

1. 从旧版本覆盖安装：账目、余额、手续费关联完整，历史日志仍在。
2. 信用卡：出账日当天消费落入下一期；分别按账期、全额还款后核对各期剩余。
3. 欠款「转账还款」方向、填写对方后的子账与合计；利息入账后应计归零。
4. 设置明天到期、提前 1 天提醒：收到一次通知且不随记账重复，点击进入资产页。
5. 记账后 1 分钟内再次修改、或立即杀掉 App：云端自动备份最终包含最新数据。
6. 快速连续记账与批量记账：无 `database is locked`。

## 5. 执行验证记录

- 环境：Linux x64、Bun、Node、Vitest 5.1.1
- 验证命令与输出见文末「收尾验证」
- 已知限制：无 Android SDK / JDK，未打 APK、未做真机验证；通知、手势、键盘与 SecureStore 行为需真机确认

### 收尾验证

```text
$ bun run verify
版本校验通过：v2.3.0
tsc --noEmit：通过
eslint .：通过
Test Files  54 passed (54)
     Tests  300 passed (300)

$ bunx expo export --platform android
entry-*.hbc（6.9MB），Metro 打包成功
```
