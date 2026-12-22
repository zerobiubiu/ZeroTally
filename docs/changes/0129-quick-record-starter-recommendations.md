# 0129 - v2.27.0 快捷记账冷启动推荐模板

- **状态**：已执行
- **生效版本**：v2.27.0（Android versionCode 105）
- **影响范围**：`src/features/quick-record/`（推荐规则、仓储、服务、推荐区组件、类型）、首启/手势文案与用户向说明；不改变数据库 Schema（v11）、备份格式（v8）与自定义模板/高频推荐既有契约
- **前置文档**：[0058-quick-record-recommendation-promotion.md](0058-quick-record-recommendation-promotion.md)、[0128-quick-record-recommendation-model.md](0128-quick-record-recommendation-model.md)

## 背景

高频「常用推荐」依赖近 30 天内同一四元组至少出现 2 次。新装、清空账本或近 30 天没有重复模式时，常用推荐一条都没有，面板下方整区隐藏，只剩「还没有自定义快捷卡片」提示，缺少起步引导。本次在常用推荐为空时给出少量推荐模板。

## 方案

### 1. 冷启动推荐模板（纯规则）

- `recommendation-rules.ts` 新增 `STARTER_QUICK_TEMPLATE_SPECS`（5 个默认日常支出预设，顺序即展示优先级）：堂食外卖 ¥20、公交地铁 ¥5、水果零饮 ¥15、日用百货 ¥30、食材调料 ¥30（均使用预设分类稳定 ID，金额为固定初始建议）。
- 新增 `buildStarterRecommendedQuickButtons(context, activeTemplates, limit)`：
  - 无可用支出账户或 `limit <= 0` 返回空；
  - 仅生成上下文中存在的分类（停用/删除自动跳过），名称、图标、颜色取数据库当前值；
  - 生成 `source: 'suggested'` 项，稳定 ID 为 `sugg_expense_${categoryId}_${amountCents}_${accountId}`；
  - 复用 `filterUncoveredRecommendations`（按四元组签名剔除已被自定义模板覆盖项并去重）后截断至最多 `MAX_RECOMMENDATIONS`（8）条。

### 2. 可用分类与账户查询（仓储）

- 新增 `findStarterQuickTemplateContext(db, categoryIds)`：
  - `categories`：未停用、类型为 expense 且命中预设 ID 的分类；
  - `expenseAccount`：未归档、可选、模板类型非欠款/借出/投资理财的账户按 `sort_order, created_at, id` 取首个，无则 `null`。
- 不新增 Schema 或索引；仅在回退路径执行两条只读查询（与候选查询串行，有高频推荐时不增加额外查询）。

### 3. 服务回退与 UI 区分

- `listQuickRecordButtons` 先按 0128 加权模型排名并覆盖过滤；仅当结果为空时才查询模板上下文并回退为推荐模板。有高频推荐时行为与上限不变。
- `QuickRecordButtonItem.source` 扩展 `'suggested'`；`QuickRecordRecommendations` 当全部为 suggested 时区头显示「推荐模板」，否则继续显示「常用推荐」。
- 推荐模板行复用现有点按即记账 / 3 秒圆环撤销 / 「常驻」逻辑：点「常驻」创建同签名模板后，下次刷新由四元组覆盖规则自动剔除并补位；在快捷面板、长按 `+` 扇形与批量记账追加条中同样生效。
- `QuickRecordGridPager` 既有空态提示「还没有自定义快捷卡片，可随时添加或把下方推荐设为常驻」继续兼容两类推荐。

## 实施（改动文件清单）

- 核心：
  - [src/features/quick-record/types.ts](../../src/features/quick-record/types.ts) — `source` 扩展 `'suggested'` 并补充中文注释。
  - [src/features/quick-record/recommendation-rules.ts](../../src/features/quick-record/recommendation-rules.ts) — 预设模板规格、模板上下文类型、`buildStarterRecommendedQuickButtons`。
  - [src/features/quick-record/repository.ts](../../src/features/quick-record/repository.ts) — `findStarterQuickTemplateContext` 查询。
  - [src/features/quick-record/service.ts](../../src/features/quick-record/service.ts) — 高频为空时回退推荐模板。
  - [src/features/quick-record/components/QuickRecordRecommendations.tsx](../../src/features/quick-record/components/QuickRecordRecommendations.tsx) — 「推荐模板 / 常用推荐」区头切换。
  - [src/features/quick-record/components/QuickRecordSheet.tsx](../../src/features/quick-record/components/QuickRecordSheet.tsx) — 注释同步。
- 测试：
  - [src/features/quick-record/recommendation-rules.test.ts](../../src/features/quick-record/recommendation-rules.test.ts) — 新增冷启动模板顺序/字段/缺失分类跳过/覆盖过滤/limit/无账户 1 个用例。
  - [src/features/quick-record/service.test.ts](../../src/features/quick-record/service.test.ts) — 更新覆盖后回退断言；新增「冷启动无高频给推荐模板，常驻后退出并继续补位」与「按当前分类名生成、跳过停用分类、无可用支出账户不返回」2 个用例。
- 文案与文档：
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)、[docs/architecture/overview.md](../architecture/overview.md)、[package.json](../../package.json)、[app.json](../../app.json)（v2.27.0 / versionCode 105）。
  - `docs/changes/0129-quick-record-starter-recommendations.md`、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)。

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / 1080×2400，serial `emulator-5584`）。
- **验证命令与结果**
  - `bun x vitest run src/features/quick-record`：4 个测试文件 / 32 个用例全通过（1.04s）。
  - `bun run verify`：通过 —— `版本校验通过：v2.27.0（versionCode=105；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误 0 警告；`vitest run` 85 个测试文件 / 450 个用例全通过（4.64s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 4m 22s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 67,066,978 字节（约 63.96 MB）。
  - `aapt2 dump badging`：`package='com.keepaccounts.app'`、`versionCode='105'`、`versionName='2.27.0'`、`targetSdkVersion='36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum android/app/build/outputs/apk/release/app-release.apk`：`c25a39693f7536e12f55f6d744a39f9dadacd17d044941b8f1d8f98537d0abe9`。
  - 隔离模拟器实测（`adb -s emulator-5584`，release APK，安装后 `pm clear` 确保全新冷启动，`uiautomator dump` 控件树取证）：关闭首启引导后上滑底栏打开快捷记账面板，「推荐模板」区头下顺序显示 ① `记一笔 堂食外卖 -¥20.00` → ② `记一笔 公交地铁 -¥5.00`，上方为空模板提示与「添加快捷卡片」按钮（无高频推荐时不再整区隐藏）。点「常驻」堂食外卖后出现 `已常驻 · 堂食外卖` 提示，自定义网格新增 `快捷记账 堂食外卖 -¥20.00，账户 钱包` 卡片，推荐模板自动补位为 ① `公交地铁 -¥5.00` → ② `水果零饮 -¥15.00`。验证后已 `adb -s emulator-5584 emu kill` 仅关闭该隔离实例。
- **验证结论**：通过；冷启动推荐模板、常驻覆盖剔除与补位在 SQLite 单测与 release APK UI 中一致生效。
- **已知限制**：推荐模板金额为固定初始建议（需先点「常驻」再按需长按微调），不做个性化推断；未在实体真机复测；无头模拟器截图可能全黑，未用截图判定。

## 后续验证建议

1. 全新安装依次把 5 个推荐模板全部常驻：确认最后一条被常驻后推荐区自然隐藏，自定义网格分页正常。
2. 停用/删除默认分类或归档全部支出账户：确认对应推荐模板跳过或整区回退为空态。
3. 记录同一模式 2 次流水后确认推荐区头从「推荐模板」切回「常用推荐」，且高频推荐排序仍按 0128 加权模型。
