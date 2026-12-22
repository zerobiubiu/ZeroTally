# 0128 - v2.26.3 快捷记账常用推荐计算模型优化

- **状态**：已执行
- **生效版本**：v2.26.3（Android versionCode 104）
- **影响范围**：`src/features/quick-record/` 推荐聚合、纯规则与测试；用户可见推荐排序与文案；不改变数据库 Schema（v11）、备份格式（v8）与自定义模板四元组签名/覆盖契约
- **前置文档**：[0058-quick-record-recommendation-promotion.md](0058-quick-record-recommendation-promotion.md)

## 背景

旧模型对近 30 天活跃流水按 `type + category + amount + account` 四元组纯计数，`HAVING COUNT(*) >= 2`，按 `usage_count DESC, MAX(created_at) DESC` 排序。存在以下问题：

1. **无时间衰减**：3 周前集中出现 3 次的模式会长期压过近两天刚形成 2 次的习惯；使用发生得越早，越不影响排名。
2. **未来日期流水计入**：查询只有 `occurred_on >= since`，没有 `<= today` 上界，预记/未来账会参与推荐。
3. **同分决胜用录入时间**：`MAX(created_at)` 反映录入/导入时间而非发生时间，补记或导入历史账单会被误判为近期常用。
4. **候选上限与模板数量耦合**：服务层先按 `custom.length + 8` 预放大 SQL LIMIT，再覆盖过滤截断。
5. **规则分散在 SQL**：常用门槛、排序与覆盖过滤缺少可独立单测的统一模型。

## 方案

### 1. 时间分档加权模型（`recommendation-rules.ts`）

- 统计窗口：含今日共 30 个自然日 `[today-29, today]`，截止今天。
- 四元组仍完全相同才聚合，金额保持精确匹配（一键入账金额必须真实，不做金额聚类猜测）。
- 权重：近 7 天（含今天，`[today-6, today]`）每笔 3 分；8–14 天前（`[today-13, today-7]`）每笔 2 分；15–30 天前每笔 1 分。等价整数得分 `score = 总次数 + 2 × 近 7 天次数 + 1 × 8–14 天次数`。
- 门槛仍为窗口内至少出现 2 次。
- 稳定性排序：得分降序 → 总次数降序 → 最近发生日期（`occurred_on`）降序 → 四元组签名字典序升序。
- 新增 `resolveRecommendationWindow(todayIso)`、`recommendationScore`、`rankRecommendedQuickButtons`；覆盖过滤复用既有 `filterUncoveredRecommendations`，先去覆盖/去重再截取 8 条。

### 2. 仓储聚合修正（`repository.ts`）

- `findRecommendedQuickButtons` 改为 `findRecommendedQuickCandidates(db, window)`：SQL 仅按四元组聚合 `usage_count`、`recent_count`、`mid_count`、`MAX(occurred_on)`，不再在 SQL 里 `HAVING` / `ORDER BY` / `LIMIT`。
- 增加 `occurred_on <= untilIso` 截止今日上界，排除未来日期流水；继续保留手续费 `fee_of_id IS NULL`、平账备注 `平账(%`、收支类型、停用分类、归档/不可选账户、欠款/借出与投资理财支出限制。
- 分档次数计算参数化使用窗口边界，避免 SQL 与纯规则口径漂移。

### 3. 服务层并行与单一权威（`service.ts`）

- `listQuickRecordButtons` 并行拉取活跃模板与推荐候选，统一由 `rankRecommendedQuickButtons` 完成门槛过滤、排名、模板覆盖剔除与截断，移除 `MAX_RECOMMENDATIONS` 局部常量与预放大 LIMIT 逻辑。

## 实施（改动文件清单）

- 核心：
  - [src/features/quick-record/types.ts](../../src/features/quick-record/types.ts) — 新增 `QuickRecommendationCandidate`（`item` + `usageCount/recentCount/midCount/lastOccurredOn`）。
  - [src/features/quick-record/recommendation-rules.ts](../../src/features/quick-record/recommendation-rules.ts) — 权重常量、窗口解析、加权得分、稳定排名，复用覆盖过滤与扇形补位。
  - [src/features/quick-record/repository.ts](../../src/features/quick-record/repository.ts) — 聚合查询截止今日、按 `occurred_on` 聚合分档次数。
  - [src/features/quick-record/service.ts](../../src/features/quick-record/service.ts) — 并行拉取模板与候选 + 统一排名。
- 测试：
  - [src/features/quick-record/recommendation-rules.test.ts](../../src/features/quick-record/recommendation-rules.test.ts) — 新增窗口边界、加权得分、近期优先并过滤偶发、同分决胜、覆盖后截断 5 个用例。
  - [src/features/quick-record/service.test.ts](../../src/features/quick-record/service.test.ts) — 新增真实 SQLite「分档权重 + 未来日期/平账排除」与「按 `occurred_on` 而非 `created_at` 计权」2 个用例。
- 文案与文档：
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)、[docs/architecture/overview.md](../architecture/overview.md)、[package.json](../../package.json)、[app.json](../../app.json)（v2.26.3 / versionCode 104）。
  - `docs/changes/0128-quick-record-recommendation-model.md`、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)。

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / 1080×2400，serial `emulator-5584`）。
- **验证命令与结果**
  - `bun x vitest run src/features/quick-record`：4 个测试文件 / 29 个用例全通过（327ms）。
  - `bun run verify`：通过 —— `版本校验通过：v2.26.3（versionCode=104；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误 0 警告；`vitest run` 85 个测试文件 / 447 个用例全通过（3.56s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 3m 52s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 67,069,714 字节（约 63.96 MB）。
  - `aapt2 dump badging`：`package='com.keepaccounts.app'`、`versionCode='104'`、`versionName='2.26.3'`、`targetSdkVersion='36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar .../build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum android/app/build/outputs/apk/release/app-release.apk`：`2155aeb44b03641dc4a5fce9494015425634a939cce8400cbf0e6396a6435f7c`。
  - 隔离模拟器实测（`adb -s emulator-5584`，release APK，`uiautomator dump` 控件树取证；ATD 无头截图可能全黑，未用截图判定）：安装后在记一笔界面录入 3 笔 `堂食外卖 ¥18.00`（日期 2026-12-01，15–30 天档，得分 3）与 2 笔 `水果零饮 ¥25.00`（2026-12-21 今天，近 7 天档，得分 6），另含 1 笔仅一级分类 `餐饮饮食 ¥25.00` 的偶发流水（仅 1 次，应被门槛过滤）。上滑底栏打开快捷记账面板，「常用推荐」控件树顺序为：① `记一笔 水果零饮 -¥25.00`（y=2153）→ ② `记一笔 堂食外卖 -¥18.00`（y=2274）；单次一级分类流水未出现。旧纯计数模型会先 3 次后 2 次，本次实际排序证明近期加权与 ≥2 门槛生效。验证后已 `adb -s emulator-5584 emu kill` 仅关闭本机隔离实例。
- **验证结论**：通过；计算模型、SQLite 行为与 release APK UI 排序一致。
- **已知限制**：未在实体真机复测（仅隔离无头模拟器）；未对超大数据量做 profiler 采样（聚合查询在个人账本规模下走既有 `idx_transactions_occurred_on` 范围扫描）；推荐仍要求四元组金额精确匹配，不推断「近似金额」。

## 后续验证建议

1. 连续多日在同一分类/金额记账后，观察推荐是否从旧高频平滑过渡到新习惯；确认单日高频突发不会长期挤掉持续使用更久的模式（可按需微调 7/14 天权重）。
2. 未来日期预记同模式流水，确认不计入推荐；导入历史账单后确认排序按 `occurred_on` 而非导入时间。
3. 若后续希望「月度固定支出」进入推荐，单独评估窗口与 `MIN_RECOMMENDED_USAGE` 调整，不与当前日/周习惯模型混用。
