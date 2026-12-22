# 0136 - v2.28.6 转账页 B2-c 舒展无框双卡重构与键盘回归原装

- **状态**：已执行
- **生效版本**：v2.28.6（Android versionCode 112）
- **影响范围**：`app/record.tsx`、`src/features/transactions/components/{TransferRoutePanel,TransferCrossCurrencyCard,RecordStageBody,RecordKeypad}.tsx`、移除 `TransferStripSummary.tsx`、同步 `docs/design/0002-ux-interaction-guardrails.md`、`src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`；不涉及数据库 Schema（v12）、备份格式（v9）或转账事务规则
- **前置与替代文档**：前置 [0134-compact-transfer-route-ui.md](0134-compact-transfer-route-ui.md)、[0135-transfer-dual-horizontal-strips.md](0135-transfer-dual-horizontal-strips.md)（本文替代 `0135` 的双排横滑卡条与移除底部账户条方案）

## 背景

在对比多轮可交互 HTML 预览后，用户最终拍板选定 **B2-c** 方案：保留「记一笔」同款键盘右上角金额与底部单条横滑账户条（不占屏中、不弹窗），同时将上方升级为柔和浅灰画布衬舒展无框双行路由卡（右缘悬浮 `⇅` 消除中间裂隙）与独立「本次变动预览 / 跨币种双输汇率」白卡。

## 方案

1. **舒展无框双行路由卡（`TransferRoutePanel`）**：
   - 转账页画布改为 `theme.colors.surfaceGrouped`，上方纯白无描边 `SurfaceCard` 收纳「转出 / 转入（· 还款）」两行（`minHeight: 72dp`，左侧缩进 `60dp`、右侧缩进 `58dp` 的 `1px` `divider` 分隔线连通一体）。
   - `⇅` 互换圆钮改为右缘垂直居中悬浮（`32×32`, `hitSlop={8}`，无横向裂隙），聚焦行使用左侧 `3dp` 语义色指示条与柔和浅底，长中文账户名不截断，右侧齐整展示当前余额与转后/还清结果。
2. **独立第二张卡片（变动预览 / 跨币种双输汇率）**：
   - 同币种下新增独立「本次变动预览」白卡：有金额时实时展示双方增减（`−¥X → ¥Y` / `+¥X → ¥Z` 或 `已还清`）与「不计入收支」，无金额时安静展示 `{转出} → {转入} / 输入金额实时预览余额`。
   - 跨币种下按需切换为 `TransferCrossCurrencyCard`（并排「转出 | 转入」双输入卡 + `38dp` 参考汇率入口，复用 `InputCaret` 标准左侧占位光标）。
3. **回归原装 `RecordKeypad`**：
   - 移除 `TransferStripSummary.tsx` 及 `RecordKeypad.tsx` 临时引入的 `hideAccountStrip` / `stripLeadingContent` 逻辑，支出/收入/转账/还款全模式重新统一遵循 `0002` Dock Bloom 护栏。

## 实施（改动文件清单）

- 移除：`src/features/transactions/components/TransferStripSummary.tsx`
- 修改：
  - [src/features/transactions/components/TransferRoutePanel.tsx](../../src/features/transactions/components/TransferRoutePanel.tsx)
  - [src/features/transactions/components/TransferCrossCurrencyCard.tsx](../../src/features/transactions/components/TransferCrossCurrencyCard.tsx)
  - [src/features/transactions/components/RecordStageBody.tsx](../../src/features/transactions/components/RecordStageBody.tsx)
  - [src/features/transactions/components/RecordKeypad.tsx](../../src/features/transactions/components/RecordKeypad.tsx)
  - [app/record.tsx](../../app/record.tsx)
  - [docs/design/0002-ux-interaction-guardrails.md](../design/0002-ux-interaction-guardrails.md)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [package.json](../../package.json)、[app.json](../../app.json)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)、[docs/architecture/overview.md](../architecture/overview.md)

## 执行验证记录

- **执行环境**：Windows（PowerShell / `bun 1.4.5` / Android Build-Tools `37.0.0` / 独立无头模拟器 `Agent_ATD_37`，`1080×2400 @ 420dpi` 及 `wm size 1080x1920` 短屏，未触碰真机）。
- **验证命令与实际输出**：
  - `bun run verify`：退出码 `0`。
    - `check:version`：`版本校验通过：v2.28.6（versionCode=112；README 已同步；SQLite Schema v12，备份格式 v9）`
    - `typecheck`：`tsc --noEmit` 0 错误。
    - `lint`：`eslint .` 0 errors, 3 warnings（均为既有 `max-lines` 告警：`app/record.tsx` 783 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行）。
    - `test`：`Test Files 89 passed (89)`，`Tests 466 passed (466)`，耗时 `4.66s`。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：退出码 `0`，`BUILD SUCCESSFUL in 4m 34s`（579 actionable tasks: 551 executed, 28 up-to-date），产物 `android/app/build/outputs/apk/release/app-release.apk`（`67,174,342` 字节，约 `64.06 MB`）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='112' versionName='2.28.6' targetSdkVersion='36' native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，v2 签名通过（1 signer），证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`DE8CA67DBADFC9EE06572D4A9A0C87D9D52347B7BAC5F3F46E1FCAD186DFE86B`。
- **模拟器实测（`Agent_ATD_37` / `emulator-5584`，测完已关闭）**：
  - 空态（`1080×2400`）：转出行 `[37,192][1043,381]`、转入行 `[37,384][1043,572]`（两行连通一体零裂隙），右缘悬浮 `⇅` 圆钮 `[928,340][1012,424]`（距余额右缘 `x=891` 有 `37px` 间隔）；第二张卡空态安静单行 `钱包 → CMB / 输入金额实时预览余额`（`y=631..674`）；底部恢复原装 `RecordKeypad`（横滑账户条 + `今天`）。
  - 交互与预览（互换后选 `Credit` 输 `500`）：`CMB` 行显示 `¥2,000.00 / 转后余额 ¥1,500.00`，`Credit` 行显示 `待还 ¥500.00` + `还清` 徽标（`[808,481][872,529]`）；独立「本次变动预览」白卡显示 `CMB −¥500.00 → ¥1,500.00` 与 `Credit +¥500.00 → ¥0.00（已还清）`（`y=631..804`）。
  - 短屏（`1080×1920`）：双卡底边约 `y=836`，键盘顶边 `y=978`，保留约 `142px ≈ 54dp` 余量免滚动可见。
  - 落库核验：保存 `CMB -> Credit 500` 后横滑底部账户条选 `USBank`（`[535,1612][860,1769]`）输 `10` USD 保存，资产页核验 `Credit` `暂无欠款 ¥0.00`、`钱包` `¥0.00`、`CMB` `¥1,567.12`、`USBank` `$90.00`、总资产 `¥2,171.20`、总负债 `¥0.00`。
- **验证结论**：代码静态门禁、466 项单测、Release APK 构建与签名校验及模拟器核心交互与账务结果均通过。
- **已知限制**：
  - 无头模拟器 `screencap` 返回纯黑图，布局依赖 `uiautomator dump` 真实坐标核验，真机浅/深色画布对比与悬浮 `⇅` 阴影观感建议人工抽看。
  - 跨币种双输入卡挂载 `InputCaret`（`530ms` 原生方波闪烁）会阻止 `UiAutomation.waitForIdle()` 返回，跨币种分支已通过真实选户保存与资产页回查核验。
  - 既有 3 处 `max-lines` 告警未在本任务范围内拆分。

## 后续验证建议

- 真机浅/深色模式下核验浅灰画布与无框白卡对比、长中文账户名展示以及 `⇅` 互换按钮按压手感。
