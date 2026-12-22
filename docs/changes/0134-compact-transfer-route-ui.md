# 0134 - v2.28.4 转账页免滚动紧凑 UI 重构与共享光标提取

- **状态**：已执行
- **生效版本**：v2.28.4（Android versionCode 110）
- **影响范围**：`app/record.tsx`、`src/features/transactions/components/{InputCaret,RepaymentInputsCard,TransferRoutePanel,RecordStageBody,CounterpartyField}.tsx`、同步 `src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`；不涉及数据库 Schema（v12）、备份格式（v9）、`RecordTopBar`、`RecordKeypad` 或转账事务规则
- **前置与替代文档**：前置 [0019-redesign-transfer-route-panel.md](0019-redesign-transfer-route-panel.md)、[0130-multi-currency-and-exchange-rates.md](0130-multi-currency-and-exchange-rates.md)、[0133-dedicated-credit-repayment-ui.md](0133-dedicated-credit-repayment-ui.md)（本文替代 `0019` 的并排/拉伸双卡与悬浮叠压互换圆钮布局）

## 背景

完成独立信用还款页（`0133`）免滚动紧凑重构与标准占位光标修复后，用户要求按同一设计思路改造转账页。原转账页存在以下体验问题：

1. 旧版 `TransferRoutePanel` 使用 `flex: 1` 双卡拉伸、厚描边及悬浮叠压互换圆钮，视觉繁重且与 `RecordKeypad` 之间留白不均衡，短屏与跨币种/填写对方场景容易显得局促或遮挡。
2. 跨币种转账缺少并排清晰的「转出 | 转入」双输入卡，金额与参考汇率提示分散，占位光标交互未与还款页对齐。
3. `CounterpartyField` 自带横向内边距，若直接放进统一边距的滚动容器会产生双重缩进。

## 方案

1. **提取共享闪烁光标 `InputCaret`**：
   - 将 `RepaymentInputsCard.tsx` 内局部定义的 `InputCaret` 抽离至 `src/features/transactions/components/InputCaret.tsx`，供还款与跨币种转账双输入卡共同复用。
   - 采用原生驱动 `530ms` 方波闪烁（零中间补间帧），尊重 `useReducedMotion()` 降级为常亮 `opacity: 1`；空值占位聚焦时光标位于占位字符**左侧头部**，已有真实输入聚焦时光标位于文本**右侧末端**。
2. **单张紧凑流向卡（`TransferRoutePanel`）**：
   - 移除 `flex: 1` 拉伸双卡、厚描边与悬浮叠压互换圆钮，合并为单张 `SurfaceCard`：「转出」行 + `28dp` 内嵌互换分隔行（居中 `32×32` `swap-vertical` 圆钮，`hitSlop={8}`）+「转入 / 转入 · 还款」行。
   - 聚焦行以左侧 `3dp` 语义色指示条 + 柔和浅底标识（转出 `action` / `actionSurface`，转入 `transfer` / `transferSubtle`）；右侧紧邻堆叠当前余额与实时 `转后` 余额预览，负债账户还清时展示 `StatusBadge`（`还清`）。
   - 账户不足 2 个时保留告警横幅；导出 `TransferSlot` 类型维持接口兼容。
3. **跨币种按需并排双输入卡与单点汇率入口**：
   - 仅当源与目标账户币种不同时，在流向卡下方追加一张紧凑 `SurfaceCard`：并排「转出 {src} | 转入 {dst}」输入卡，内置共享 `InputCaret` 与独立兄弟清除 `×` 按钮（避免无障碍焦点吞没）。
   - 下方附 `34dp`「参考汇率」单行点击区直达 `ExchangeRateSheet`；同步在 `app/record.tsx` 对跨币种转账向 `RecordKeypad` 传 `rateHint={null}`，避免上下相邻重复展示汇率提示。
4. **滚动兜底与对齐收敛（`RecordStageBody` / `CounterpartyField`）**：
   - 转账分支统一改为带 `bodyScrollGesture`、`useContentWidth()` 宽屏 `680dp` 限宽、`paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, gap: 8` 的 `ScrollView`；常规同币种流向卡高度约 `144dp`，含跨币种或 `CounterpartyField` 均可在常规屏与 `1080×1920` 短屏下流畅展示并保留溢出滚动兜底。
   - 移除 `CounterpartyField` 内部重复的 `paddingHorizontal` 与 `paddingBottom`，使其与流向卡左右边缘对齐；`app/record.tsx` 切换顶部类型时重置 `scrollOffsetY(0)`，避免分类网格偏移误阻断转账页下拉关闭手势。

## 实施（改动文件清单）

- 新增：
  - [src/features/transactions/components/InputCaret.tsx](../../src/features/transactions/components/InputCaret.tsx)
  - [src/features/transactions/components/TransferCrossCurrencyCard.tsx](../../src/features/transactions/components/TransferCrossCurrencyCard.tsx)
- 修改：
  - [src/features/transactions/components/RepaymentInputsCard.tsx](../../src/features/transactions/components/RepaymentInputsCard.tsx)
  - [src/features/transactions/components/TransferRoutePanel.tsx](../../src/features/transactions/components/TransferRoutePanel.tsx)
  - [src/features/transactions/components/RecordStageBody.tsx](../../src/features/transactions/components/RecordStageBody.tsx)
  - [src/features/transactions/components/CounterpartyField.tsx](../../src/features/transactions/components/CounterpartyField.tsx)
  - [app/record.tsx](../../app/record.tsx)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [package.json](../../package.json)、[app.json](../../app.json)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)、[docs/architecture/overview.md](../architecture/overview.md)

## 执行验证记录

- **执行环境**：Windows（PowerShell / `bun 1.4.5` / Android Build-Tools `37.0.0` / 独立无头模拟器 `Agent_ATD_37`，`1080×2400 @ 420dpi` 及 `wm size 1080x1920` 短屏，未触碰真机）。
- **验证命令与实际输出**：
  - `bun run verify`：退出码 `0`。
    - `check:version`：`版本校验通过：v2.28.4（versionCode=110；README 已同步；SQLite Schema v12，备份格式 v9）`
    - `typecheck`：`tsc --noEmit` 0 错误。
    - `lint`：`eslint .` 0 errors, 3 warnings（均为既有 `max-lines` 告警：`app/record.tsx` 779 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行；拆分 `TransferCrossCurrencyCard.tsx` 后 `TransferRoutePanel.tsx` 已低于 550 行）。
    - `test`：`Test Files 89 passed (89)`，`Tests 466 passed (466)`，耗时 `3.66s`。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：退出码 `0`，`BUILD SUCCESSFUL in 3m 10s`（579 actionable tasks: 551 executed, 28 up-to-date），产物 `android/app/build/outputs/apk/release/app-release.apk`（`67,172,050` 字节，约 `64.06 MB`）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='110' versionName='2.28.4' targetSdkVersion='36' native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，v2 签名通过（1 signer），证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`CB0988EDB18AB17BAA89C599BEA979DE4A72E1EED4585EBD8CD8988004F64DC0`。
- **模拟器实测（`Agent_ATD_37` / `emulator-5584`，测试后已关闭）**：
  - 同币种流向卡布局（`1080×2400`）：转出行 `[42,186][1038,346]`、居中互换圆钮 `[498,341][582,425]`、转入行 `[42,419][1038,576]`，整卡高 `390px ≈ 149dp`；键盘顶边 `y=1458`，间距充足零叠压。
  - 短屏布局（`1080×1920`）：流向卡 `y=186..579`，键盘顶边 `y=978`，保留约 `399px ≈ 152dp` 空间，免滚动完整可见。
  - 交互与落库：互换后选 `Credit`（欠款 `¥500.00`）输入 `500`，右侧准确显示 `还清` 徽标（`[918,502][982,550]`）；保存后资产页核验 `Credit` 为 `暂无欠款 ¥0.00`、`CMB` 为 `¥1,500.00`、净资产恒定 `¥2,171.20`。
  - 跨币种转账（`USBank $100.00 -> CMB`，输入 `10` USD）：盲点选户与保存后资产页核验 `USBank` 为 `$90.00`、`CMB` 为 `¥1,567.12`（按实时汇率约 `6.712` 入账 `¥67.12`）、净资产恒定 `¥2,171.20`。
  - 预测文案精简复验：将原「转后当前余额」修正为「转后余额 / 转后欠款 / 转后无欠款 / 转后已透支」并重打 APK 覆盖安装，实测输入 `100` 后显示 `转后已透支 -¥100.00` 与 `转后余额 ¥1,667.12`。
- **验证结论**：代码静态门禁、全部 466 项单测、Release APK 构建与签名校验及模拟器核心交互与账务结果均通过。
- **已知限制**：
  - 无头模拟器 `Agent_ATD_37` 下的 `screencap` 返回纯黑图，视觉层级基于 `uiautomator dump` 真实像素坐标核验，真机浅色/深色观感与大字号渲染待人工确认。
  - 跨币种双输入卡挂载 `InputCaret`（`530ms` 原生方波闪烁）会阻止 `UiAutomation.waitForIdle()` 返回，因此跨币种场景通过选户后真实点击保存并回资产页 `uiautomator dump` 核验账务结果。
  - 既有 3 处 `max-lines` 告警未在本任务范围内拆分。

## 后续验证建议

- 真机浅色/深色模式下确认跨币种转账双输入卡闪烁光标、大字号缩放及 `680dp` 宽屏折叠屏排版细节。
- 若有往来账场景，可在欠款/借出账户间转账时复核 `CounterpartyField` 建议胶囊多行折行与软键盘弹起避让。
