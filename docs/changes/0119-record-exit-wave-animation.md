# 展开退场动画打磨与横滑条海浪渐变擦除

- **状态**：已执行
- **生效版本**：v2.23.15（Android versionCode 95）
- **影响范围**：记一笔账户展开过程中备注/金额栏、数字键盘、横滑条与「今天」按钮的退场动画，以及展开面板灰底淡入时序；不改变收起态布局样式、账户卡片组件与 3D 门板几何
- **前置 / 替代文档**：补充 `docs/changes/0112-record-account-today-exit-and-door-lead.md`（今天按钮退场条款被本文替代）与 `docs/changes/0117-unify-expanded-grid-card-style.md`

## 背景

用户实机录屏反馈三处问题：

1. 上滑时备注输入框和金额应保持位置不动、仅降低透明度消失，而不是整体上移。
2. 数字键盘退场像生硬下滑，需要更柔和、配合透明度消失的动画。
3. 下滑收起时的整体渐隐让键盘颜色发灰异常；右侧「今天」模块的右撤过程中，原本静止的渐变透明过渡被一起淡掉，只剩白色方块随按钮撤出。

## 方案

- **备注/金额栏**：删除 `ACCOUNT_INPUT_BAR_TRANSLATE_Y` 与 `translateY` 插值，仅在 `p∈[0,0.24]` 用 easeOutCubic 将透明度 1→0。
- **数字键盘**：删除向下 72dp 位移；改为 `p∈[0,0.45]` 轻微缩放 `scale 1→0.96`（`ACCOUNT_KEYPAD_EXIT_SCALE`）叠加同底色 `theme.colors.surface` 遮罩均匀覆没（`keypadCoverOpacity 0→1`）。不使用父级 `opacity` 直接淡化键帽：实拍发现 Android 上带 `elevation` 阴影的键帽在父级 opacity/transform 图层中会出现灰框残留，改为无阴影的纯色遮罩与缩放，中间帧键帽颜色均匀、无灰框。
- **颜色异常修复**：展开层面板灰底 `bodyBackdrop` 与标题栏底色不再从 p=0 就使用 `accountPanelBg` 覆盖半透明键盘；改为 `p∈[0.32,0.45]` 才淡入，且颜色由键盘表面色 `surface` 平滑过渡到 `accountPanelBg`。收起时 p<0.32 已无灰色覆盖层，键盘各组件在原始 `surface` 背景下渐显，颜色不再发灰。标题栏拆分为独立底色层（`panelBackdropOpacity/Color`）与标题内容层（保持 `p∈[0.22,0.55]` 原地淡入）。
- **横滑条/今天按钮海浪渐变**：移除 `accountsOpacity` 整体淡出与今天按钮的右移/淡出；新增 `RecordAccountStripWave`：
  - 遮罩宽度 = `dockWidth + bandWidth`，`bandWidth = clamp(dockWidth×0.36, 88, 148)`；
  - 渐变自左向右：`0%→dockWidth` 为实色 `accountPanelBg`，之后过渡带宽内平滑到透明；
  - 随 `p∈[0,0.32]` 线性平移 `translateX: -(dockWidth+bandWidth) → 0`，视觉上从左侧开始擦除横滑条与卡片，渐变波前向右推进，直至覆盖右侧「今天」模块完全隐藏；
  - 「今天」模块保持静止直至被海浪覆盖；其左侧原右缘渐隐遮罩在水浪到达前保持可见，不再出现白色方块独自右撤。
- **状态机补全**：`AccountExpandPlan` 增加运行时字段 `stripTop/stripHeight`，由 `useRecordAccountGridExpansion` 从 `handleStripLayout` 获取，供海浪遮罩精准覆盖账户条与今天按钮所在行。

## 实施（改动文件清单）

- `src/features/transactions/components/record-account-expand-rules.ts` / `record-account-expand-rules.test.ts`：移除输入栏位移与今天按钮退场常量/函数；新增 `ACCOUNT_KEYPAD_EXIT_SCALE`、`ACCOUNT_STRIP_WAVE_PROGRESS_END`、`ACCOUNT_PANEL_BACKDROP_START`、`stripWaveProgress`、`stripWaveBandWidth`、`stripWaveTranslateX` 与单测。
- `src/features/transactions/components/RecordKeypad.tsx`：输入栏仅透明度淡出；键盘改为缩放 + `surface` 遮罩覆没；移除传给横滑条的 `expansionProgress`。
- `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：移除整体 `accountsOpacity` 与今天按钮平移/淡出，保持静止等待海浪覆盖。
- `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：延迟面板底色淡入并做 `surface→accountPanelBg` 颜色插值；拆分标题栏底色层；渲染 `RecordAccountStripWave`。
- `src/features/transactions/components/RecordAccountStripWave.tsx`（新增）：海浪渐变擦除遮罩组件。
- `src/features/transactions/components/useRecordAccountGridExpansion.ts`：构建计划时补齐 `stripTop/stripHeight`。
- `package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.15 / versionCode 95 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5；临时 AVD `ZeroTallyShot`（`google_apis_playstore/android-37.0/x86_64`，1080×2400，420dpi，只读无头静音，用于可出图中间帧实拍；验证后已删除）。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.15（versionCode=95；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例通过（含新海浪进度/带宽/平移与退场节奏单测）。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 32s`；`app-release.apk` 63.96 MB（`67062994` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='95' versionName='2.23.15'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `6edeb5d39e625f317708ac8015d1ab3731f067aed91bf8543e02800a555a585e`。
  - 模拟器实拍（4 个账户：钱包 / BankA / BankB / BankC，收起态横滑条出现右缘渐隐；以 `input motionevent` 按住慢速上滑逐档截屏）：
    - 1610 / 1570 / 1530 / 1490 / 1450 帧显示：备注占位与金额始终停在原坐标仅透明度下降；数字键盘保持原位轻微缩小、键帽被 `surface` 遮罩均匀覆没，无灰框/嵌套灰块残留。
    - 1530 帧仍可见横滑条右缘白色渐隐遮罩与静止的「今天」按钮；1490 帧左侧已变为面板灰底并向右侧渐变推进，右半仍可见 BankA / BankB 与部分「今天」；1450 帧海浪已覆盖整行、今天按钮被擦除、居中「选择账户」显现，无白色方块独自右移。
    - 前一轮尝试使用父级 `opacity` 淡化键帽时实拍到 elevation 灰框残留，故改为当前遮罩方案并复拍确认。
- **已知限制**：`input motionevent` 连续下滑未触发 RNGH 同时手势，下滑中间帧未逐张截屏；已用真实下滑 `input swipe` 验证可正常收起，且动画为同一进度反向插值；深色模式与 12 账户多行门板未逐帧实拍。
