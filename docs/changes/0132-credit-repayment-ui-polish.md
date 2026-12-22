# 0132 - v2.28.2 信用还款页 UI 优化

- **状态**：已执行
- **生效版本**：v2.28.2（Android versionCode 108）
- **影响范围**：信用/负债还款页面 `app/repayment.tsx`、`RepaymentRouteStage`、新增 `RepaymentFeeSheet`、手势技巧说明；不涉及数据库 Schema（v12）、备份格式（v9）与还款业务事务口径
- **前置文档**：[0130-multi-currency-and-exchange-rates.md](0130-multi-currency-and-exchange-rates.md)、[0131-account-form-ui-polish.md](0131-account-form-ui-polish.md)

## 背景

信用还款页在引入多货币与账期模式后，纵向堆叠了还款模式胶囊、按账期切换行、手续费输入行与上下两张流向卡片。原有两张卡片使用 `flex:1` 与 `justifyContent: 'space-between'` 占满剩余高度，内容被拉开成松散空白；同时顶部手续费输入直接唤起系统键盘、页面信息区无滚动能力，在较矮屏幕/大字号/键盘弹出时卡片会被金额键盘遮挡或挤压。按账期模式下的长文案与 28dp 切期按钮也显得拥挤。

## 方案

### 1. 可滚动概要区与紧凑流向双卡

- `app/repayment.tsx` 将还款页主体拆为「顶栏（拖拽条 + 标题栏，承载下滑关闭手势）」与 `ScrollView` 概要区；概要区独立滚动，账户展开（Dock Bloom）时透明遮罩仍覆盖上部区域，点按可收起账户网格。
- `RepaymentRouteStage` 移除 `routeStage flex:1`、`routeCard flex:1 / minHeight / justifyContent: space-between` 拉伸布局，卡片按自然高度排列：付款账户卡（含本次扣款、还款后预览、手续费入口）→ 居中 24dp 流转箭头 → 还款负债卡（含还款后预览）。信息不再被键盘挤压，小屏与系统键盘下可滚动查看完整内容。

### 2. 还款模式与按账期信息条

- 全额 / 按账期 / 提前还款三枚胶囊高度 36dp 并增加 `hitSlop=4`（44dp 触控热区），选中态统一使用 `actionSurface`、未选中态使用 `chipInactive`，去除多余描边。
- 按账期模式行改为 44dp 独立圆角信息条：左侧「账期 · 已出账/未出账」、右侧「剩余待还金额」，前后切期按钮提升至 36dp + `hitSlop=4`，文本可安全截断不挤压金额。

### 3. 手续费改为付款账户卡片入口 + 底部弹窗

- 移除页面顶部常驻手续费输入栏；无账户直接还款不再显示禁用输入行。
- 付款账户卡片内增加「手续费（选填）」单行摘要（未填写 / 已填金额），点按打开 `RepaymentFeeSheet` 底部弹窗（系统键盘独立避让），支持输入校验、实时预览、清除与保存；保存后写回 `feeInput`，还款保存与预览口径不变。
- 原跨币种「本次扣款」、付款方还款后余额、负债方还款后余额/全额还清预览保留。

### 4. 下滑关闭手势与触摸行为

- 还款页下滑关闭手势由顶栏 / 拖拽条承载，避免与内容区上下滚动争抢；账户网格展开时仍禁用外层手势，由遮罩点按收起。
- 切换还款模式、切换账期、选择付款账户、打开日期选择时主动收起系统键盘。

### 5. 文案同步

- `src/features/onboarding/rules.ts` 信用账期条目补充还款页模式、可滚动概要区与卡片内手续费弹窗说明。
- README 「转账与负债还款」能力行同步说明与实现文件链接；CHANGELOG 增加 v2.28.2 记录。

## 实施（改动文件清单）

- 新增：[src/features/transactions/components/RepaymentFeeSheet.tsx](../../src/features/transactions/components/RepaymentFeeSheet.tsx) — 还款手续费编辑底部弹窗。
- 修改：
  - [app/repayment.tsx](../../app/repayment.tsx) — 顶栏手势拆分、概要区 `ScrollView`、手续费弹窗状态与处理、键盘收起、样式。
  - [src/features/transactions/components/RepaymentRouteStage.tsx](../../src/features/transactions/components/RepaymentRouteStage.tsx) — 紧凑流向双卡、按账期信息条、模式胶囊与付款账户卡内手续费入口。
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)、[package.json](../../package.json)、[app.json](../../app.json)（v2.28.2 / versionCode 108）。
  - `docs/changes/0132-credit-repayment-ui-polish.md`、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)。

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / 1080×2400 及临时 `wm size 1080x1920` 短屏验证，serial `emulator-5584`）；正式签名配置 `signing.local.json`。
- **验证命令与结果**
  - `bun run typecheck`：通过；定向 ESLint（`app/repayment.tsx`、`RepaymentRouteStage.tsx`、`RepaymentFeeSheet.tsx`）：0 错误，仅保留既有 `max-lines` 告警。
  - `bun run verify`：通过（退出码 0）——`版本校验通过：v2.28.2（versionCode=108；README 已同步；SQLite Schema v12，备份格式 v9）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误（5 个 `max-lines` 告警：`app/record.tsx` 768 行、`app/reimbursements.tsx` 558 行、`app/repayment.tsx` 696 行、`RecurringEditorFields.tsx` 552 行、`RepaymentRouteStage.tsx` 621 行）；`vitest run` 89 个测试文件 / 466 个用例全通过（5.91s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 4m 25s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 67,164,994 字节（约 64.05 MB）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='108' versionName='2.28.2'`、`targetSdkVersion:'36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum android/app/build/outputs/apk/release/app-release.apk`：`66e7dba1ac13ab7955cd39711b5edd11f574863768c7bb2df6a0b0a22b250df7`。
  - **隔离模拟器实测（最终 release APK，`pm clear` 全新安装，`uiautomator dump` + `input tap` 取证）**：
    - 新建信用账户（待还欠款 1000、出账日 5、还款日 10）进入信用还款页：顶部不再出现常驻手续费输入行；三枚模式胶囊高 36dp 且等宽；付款账户卡自然高度紧凑排列，「还款后 已透支 -¥1,000.00」与卡片内「手续费（选填）未填写」单行显示；居中的流转箭头位于两卡之间，还款负债卡「还款后 全额还清」完整可见，金额键盘起始位置约 1459px，卡片底部约 1092px，无重叠遮挡。
    - 切换「按账期还款」：显示 44dp 圆角信息条，左侧「1月5日出账 · 未出账」，右侧「剩余待还 0.00」，上一期/下一期按钮 36dp 触控区（含 `hitSlop=4`）。
    - 点按付款账户卡内手续费入口打开「还款手续费」底部弹窗（标题、付款账户：钱包 · 人民币（CNY）、输入框、清除/保存手续费按钮），输入 5 保存后卡片摘要显示「手续费 ¥5.00」；切回全额还款时付款账户「还款后 已透支 -¥1,005.00」（含手续费）、负债方「全额还清」，金额键盘上方显示 `1000.00` 与 `留空默认全额还清`。
    - 点击「保存还款」成功入账并返回账户详情，流水显示「还款 · 信用卡，19:26，+¥1,000.00，钱包 → 信用卡」，待还欠款归零；手续费经独立支出流水口径写入（服务层单测覆盖）。
    - 在 1080×1920 短屏（与最终 APK 相同 UI 代码构建）确认概要区可上下滚动：初始可见部分负债卡片被视口裁切时，向上滑动即可完整露出「待还欠款 ¥1,000.00」与卡片内容，底部金额键盘与账户条不覆盖内容；验证后已恢复 `wm size reset` 并仅执行 `adb -s emulator-5584 emu kill` 关闭该隔离实例。
  - 截图限制：`Agent_ATD_37` 无头实例 `screencap` 为黑屏，全程以 `uiautomator dump` 控件树文本/描述/边界 + 真实点按取证。
- **验证结论**：通过；还款页信息不再被 flex 拉伸或底部键盘挤压遮挡，按账期栏与紧凑双卡层级清晰，手续费弹窗输入/保存/预览链路正常，保存还款入账成功。
- **已知限制**：`Agent_ATD_37` 无头模拟器无法截图，未做像素级对比；短屏滚动验证在相同 UI 代码的中间构建上完成；深色模式、390dp 窄屏与带手续费历史还款的编辑回显未在最终 release APK 上实机复核；未在实体真机复核。

## 后续验证建议

1. 在深色模式与 390dp 窄屏复核按账期信息条长金额、超长账户名称截断与卡片对比度。
2. 编辑已存在且带手续费的还款记录：确认卡片摘要回显原手续费，弹窗可清除/覆盖并可正常保存。
3. 在系统字体放大 1.3× 与软键盘弹出场景下复核概要区滚动与手续费弹窗无遮挡。
