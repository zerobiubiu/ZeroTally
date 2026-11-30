# 0066：快捷批量记账重做（类型融合弹选 + 复制/继承行 + 内置键盘）

- **状态**：已执行
- **影响范围**：`app/batch-record.tsx`、`src/features/transactions/batch-rules.ts`（新增）、`src/features/transactions/batch-rules.test.ts`（新增）、`CHANGELOG.md`、`docs/README.md`、`docs/changes/README.md`
- **生效版本**：v2.2.0
- **前置文档**：[0047-quick-batch-recording.md](0047-quick-batch-recording.md)、[0058-quick-record-recommendation-promotion.md](0058-quick-record-recommendation-promotion.md)

## 背景

用户批评原快捷批量记账页「既不快捷也不批量」：每行「支出/收入」是两个独立类型胶囊靠单击循环切换，分类/账户同样单击循环，金额走系统数字键盘逐行弹收，同分类连续多笔（批量记账最常见形态）每行都要重复选分类选账户，没有任何复制/继承能力。本次按「最少点击记完 N 笔」目标整页重做。

## 方案

1. **类型与分类融合弹选**：删除行内「支出/收入」循环切换。当前行的分类胶囊（图标 + 「一级 · 二级」标签，底色随收支语义色）点按弹出与记一笔同款层级选择浮窗（复用 `CategoryHierarchyPicker`：5 列网格、一级→二级钻取、图标+名称），浮窗顶部为全仓统一 `SlidingSegmentedControl` 支出/收入分段；选支出分类即支出、选收入分类即收入，一步定类型与分类。点选二级分类立即确认收起（最少点击）；点选一级可继续钻取，底部「确定」确认。
2. **复制行**：每行行尾「复制」小图标 + 内置键盘左下角「复制」键，均把当前行完整副本（类型/分类/金额表达式/账户/备注）插入该行下一行并把编辑焦点落到副本，支持连续复制多行。
3. **继承默认（复制上一行快捷）**：键盘右下角「下一笔」落当前行（含加减运算先求值写回）并在其后插入继承行——只继承类型/分类/账户，金额空聚焦、备注清空；列表底部「再加一行（继承上一行）」同口径。首行用分类账户记忆（`resolveRememberedAccountId` 四层回退）+ 默认支出分类。
4. **内置计算键盘**：金额不再弹系统键盘。底部固定编辑坞复用记一笔 `RecordKeypad` 的 4×4 计算键盘形态与 `amount-expression` 规则（两位小数、9 位整数、加减试算、退格长按清空、待计算时主键变「=」）；`RecordKeypad` 组件本体未修改（其保存/账户条语义与批量页不符，按同款键帽/令牌在本页装配）。备注输入聚焦时内置键盘收起让位系统键盘，「完成」收回。
5. **行编辑模型**：草稿行列表紧凑卡片（#序号 + 分类图标/标签 + 账户 + 带符号金额 + 备注预览），点按行选中交由底部编辑坞修改（分类弹选、账户复用 `AccountPickerSheet` 弹选、金额键盘、备注），选中行描边高亮；新增/复制/下一笔产生的行自动滚入视野。行删除保留行尾按钮（仓库既有交互语言）。
6. **合计与原子入账**：编辑坞顶行实时「N 笔 · 支 xx · 收 xx」+「全部入账（N）」；装配走新增纯规则 `buildBatchInputs`（空行跳过、金额非正/超上限/缺分类账户按行号报错整批拒绝），提交仍消费 `createTransactionsBatch` 单事务原子入账，服务端契约与校验零改动。
7. **模板/推荐追加条保留**：继续消费 `listQuickRecordButtons(db)` 新契约 `{ custom, recommendations }`，模板优先、推荐补位，点按一键追加完整行（单笔空行时原地替换），芯片加收支语义色点。

## 实施（改动文件清单）

- **页面重做**：`app/batch-record.tsx`（整页重写：融合分类弹选浮窗 `BatchCategoryPickerSheet`、复制/继承、底部编辑坞与内置键盘、实时合计）。
- **纯规则与单测**：新增 `src/features/transactions/batch-rules.ts`（行继承 `createInheritedRow`、复制 `copyBatchRow`/`insertRowAfter`、合计 `summarizeBatchRows`、入账装配 `buildBatchInputs`、落行规整 `settleRowAmountExpr`、分类标签 `resolveBatchCategoryLabel`）与 `batch-rules.test.ts`（15 条确定性单测）。
- **文档与索引**：本文档、`CHANGELOG.md`（2.2.0 追加）、`docs/README.md`、`docs/changes/README.md`。
- **未改动**：`transactions/service.ts`（只消费 `createTransactionsBatch`/`getCategoryAccountMemory`）、`RecordKeypad.tsx`、`CategoryHierarchyPicker.tsx`、`quick-record/service.ts`、`QuickRecordSheet.tsx`、入口路由与参数（`/batch-record` 无参进入，保持现状）。

## 执行验证记录

- **执行环境**：Windows 11、Bun（hoisted linker）。
- **定向验证**：`bun x vitest run src/features/transactions/batch-rules.test.ts amount-expression.test.ts` → 2 个测试文件 19 条单测全部通过（含本变更新增 15 条）；`tsc --noEmit` 与 ESLint 对本次三个改动文件 0 错误 0 警告。
- **全量 `bun run verify`**：版本校验通过（v2.2.0）；typecheck 阶段失败项全部位于并行在改的他人文件（`src/features/accounts/**`、`app/account-form.tsx`、`src/features/analytics/asset-trend-rules.ts`、`src/features/export/formatter.test.ts`、`TransactionRow.tsx`/`TransactionPressMenuOverlay.tsx`、`transactions/service.ts` 日志插桩中间态等），与本变更无关；已按协调规则等待后重跑，剩余失败仍全部为他人文件，本变更文件在各次运行中均零报错。
- **已知限制**：按任务约束本次不打 APK、不 git 提交；全量 verify 全绿需待并行账户/分析 worker 落地后由主 agent 统一复跑。

## 后续验证建议

1. 快捷面板顶栏批量图标进入本页：点分类胶囊弹出融合浮窗，切「收入」分段选工资分类，确认行类型与标签同步变绿。
2. 输金额 →「下一笔」连记 3 笔同分类不同金额，核对每笔只键入数字；「复制」键与行尾复制图标各复制一行后改数，核对副本插入位置与焦点。
3. 模板/推荐芯片一键追加、行尾删除、日期胶囊改补记日期后「全部入账」，核对明细笔数、金额与账户余额单事务联动；构造一行非法金额验证整批拒绝且行号提示正确。