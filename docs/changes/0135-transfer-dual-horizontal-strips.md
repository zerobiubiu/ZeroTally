# 0135 - v2.28.5 转账页改为上下双横滑账户条并移除键盘上方账户条

- **状态**：已执行
- **生效版本**：v2.28.5（Android versionCode 111）
- **影响范围**：`app/record.tsx`、`src/features/transactions/components/{RecordKeypad,TransferRoutePanel,TransferCrossCurrencyCard,TransferStripSummary,RecordStageBody}.tsx`、同步 `docs/design/0002-ux-interaction-guardrails.md`、`src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`；不涉及数据库 Schema（v12）、备份格式（v9）、支出/收入/还款模式的 Dock Bloom 或转账事务规则
- **前置与替代文档**：前置 [0134-compact-transfer-route-ui.md](0134-compact-transfer-route-ui.md)（本文替代 `0134` 的「点上方行 → 底部横滑条选户」交互）

## 背景

`v2.28.4` 实机体验后，用户提供标注截图并明确要求：

1. 将转账页上下「转出 / 转入」两处都改为**独立横向滚动选择**（采用类似底部 `60dp` 白卡尺寸的紧凑双层卡条，一屏约露 3 张，顶部加「转出 / 转入」小标题）。
2. 将键盘上方重复的横向账户选择条**从转账模式完全移除**，保留右侧「今天」按钮原位，左侧空出或按需展示「对方 / 参考汇率」摘要。

## 方案

1. **上下双层紧凑横滑流向卡（`TransferRoutePanel`）**：
   - 在单张 `SurfaceCard` 内上下各布置一条独立 `ScrollView horizontal`（`nestedScrollEnabled`），直接复用 `60dp` 白卡 `RecordKeypadAccountCard`（宽按可视区 `~2.75` 张动态计算并钳制在 `108..136dp`，露下一张边缘提示可横滑，保留对端「转入 / 转出」角标）。
   - 每条顶部小标题行显示语义圆点与「转出 / 转入（· 还款）」，右侧紧邻当前账户名（无输入时）或实时 `转后余额 / 转后欠款 / 转后无欠款 / 转后已透支` / `还清` 徽标（有输入时）。
   - 中间保留 `28dp` 居中 `swap-vertical` 互换圆钮；点到对端卡自动互换；选中户变更或互换后自动滚动该卡至舒适视野。
2. **移除键盘上方重复账户条（`RecordKeypad` / `TransferStripSummary`）**：
   - `RecordKeypad` 新增可选 `hideAccountStrip` 与 `stripLeadingContent`；支出/收入/还款模式默认 `false`，行为与 Dock Bloom 护栏 100% 保持不变。
   - 转账模式传 `hideAccountStrip={true}`，不再挂载 `RecordAccountDockBloom` 与横向账户条；右侧「今天」原位固定不变，左侧渲染 `TransferStripSummary`（跨币种可点改参考汇率、同币种往来户轻量回显对方、普通同币种自然留白）。
   - 同步移除 `TransferCrossCurrencyCard` 底部的重复汇率行，使其仅保留紧凑并排「转出 | 转入」双输入卡（复用 `InputCaret`）。
3. **接线收敛**：
   - `app/record.tsx` 将转账模式的 `accounts` 传为已按常用度排序并过滤的 `keypadAccounts`，移除旧底部「选择转出账户 / 选择转入账户」副标题（跨币种时仅显示 `转出 {src}` / `转入 {dst}`）。

## 实施（改动文件清单）

- 新增：
  - [src/features/transactions/components/TransferStripSummary.tsx](../../src/features/transactions/components/TransferStripSummary.tsx)
- 修改：
  - [src/features/transactions/components/RecordKeypad.tsx](../../src/features/transactions/components/RecordKeypad.tsx)
  - [src/features/transactions/components/TransferRoutePanel.tsx](../../src/features/transactions/components/TransferRoutePanel.tsx)
  - [src/features/transactions/components/TransferCrossCurrencyCard.tsx](../../src/features/transactions/components/TransferCrossCurrencyCard.tsx)
  - [src/features/transactions/components/RecordStageBody.tsx](../../src/features/transactions/components/RecordStageBody.tsx)
  - [app/record.tsx](../../app/record.tsx)
  - [docs/design/0002-ux-interaction-guardrails.md](../design/0002-ux-interaction-guardrails.md)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [package.json](../../package.json)、[app.json](../../app.json)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)、[docs/architecture/overview.md](../architecture/overview.md)

## 执行验证记录

- **执行环境**：Windows（PowerShell / `bun 1.4.5` / Android Build-Tools `37.0.0` / 独立无头模拟器 `Agent_ATD_37`，`1080×2400 @ 420dpi` 及 `wm size 1080x1920` 短屏，未触碰真机）。
- **验证命令与实际输出**：
  - `bun run verify`：退出码 `0`。
    - `check:version`：`版本校验通过：v2.28.5（versionCode=111；README 已同步；SQLite Schema v12，备份格式 v9）`
    - `typecheck`：`tsc --noEmit` 0 错误。
    - `lint`：`eslint .` 0 errors, 3 warnings（均为既有 `max-lines` 告警：`app/record.tsx` 813 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行）。
    - `test`：`Test Files 89 passed (89)`，`Tests 466 passed (466)`，耗时 `3.60s`。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：退出码 `0`，`BUILD SUCCESSFUL in 2m 53s`（579 actionable tasks: 551 executed, 28 up-to-date），产物 `android/app/build/outputs/apk/release/app-release.apk`（`67,174,930` 字节，约 `64.06 MB`）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='111' versionName='2.28.5' targetSdkVersion='36' native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，v2 签名通过（1 signer），证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`7749844B8831492F0E46AF5D756DDD32E1C748561F221283C9A78029A56482E5`。
- **模拟器实测（`Agent_ATD_37` / `emulator-5584`，测完已关闭）**：
  - 支出模式护栏未破坏：`选择日期 [881,1612][1049,1769]` 与底部横滑账户条（`钱包 / CMB / Credit`）均正常存在。
  - 转账模式（`1080×2400`）：转出横滑条 `y=281..438`（`钱包 / CMB（带转入角标）/ Credit`，一屏露 2 张完整 + 第 3 张边缘），居中互换 `[498,459][582,543]`，转入横滑条 `y=633..790`（`钱包（带转出角标）/ CMB / Credit`）；键盘上方仅保留右侧 `今天 [881,1612][1049,1769]`，左侧干净无账户条；距键盘顶 `y=1481` 留白充裕。
  - 点对端自动互换 + 自动滚入视野 + 预览：点转出条 `CMB` 自动互换为 `CMB -> 钱包` 并滚动居中至 `[378,281][701,438]`；点转入条 `Credit` 输 `500` 后滚动居中至 `[379,639][702,796]`，顶部显示 `转后余额 ¥1,500.00` 与 `还清` 徽标（`[918,569][982,617]`）。
  - 短屏（`1080×1920`）：双横滑卡底边 `y=796`（含卡底内边距约 `822`），备注/金额键盘顶边 `y=1001`，保留约 `179px ≈ 68dp` 余量，免滚动完整可见。
  - 落库核验：保存 `CMB -> Credit 500` 后横滑转出条选 `USBank`（`[683,281][1006,438]`）输 `10` USD 保存，资产页核验 `Credit` `暂无欠款 ¥0.00`、`钱包` `¥0.00`、`CMB` `¥1,567.12`、`USBank` `$90.00`、总资产 `¥2,171.20`、总负债 `¥0.00`。
- **验证结论**：代码静态门禁、466 项单测、Release APK 构建与签名校验及模拟器核心交互与账务结果均通过。
- **已知限制**：
  - 无头模拟器 `screencap` 返回纯黑图，布局依赖 `uiautomator dump` 真实坐标核验，真机浅/深色观感与横滑阻尼建议人工抽看。
  - 跨币种双输入卡挂载 `InputCaret`（`530ms` 原生方波闪烁）会阻止 `UiAutomation.waitForIdle()` 返回，跨币种分支已通过真实选户保存与资产页回查核验。
  - 既有 3 处 `max-lines` 告警未在本任务范围内拆分。

## 后续验证建议

- 真机确认双横滑条手势滑动流畅度、与外层下拉关闭手势无冲突，以及浅/深色下选中卡片描边与角标观感。
