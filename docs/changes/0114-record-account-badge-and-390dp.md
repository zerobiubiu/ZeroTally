# 账户卡对端角标脱离名称行与 390dp 验收收口

- **状态**：已执行
- **生效版本**：v2.23.10（Android versionCode 90）
- **影响范围**：转账模式账户卡片对端角标布局、账户卡字号/字重令牌、展开叠加层高度边界、规则文档与验收记录
- **前置 / 替代文档**：修正并补全 `docs/changes/0113-record-account-selector-ui-refactor.md`（v2.23.9）的对端角标布局与窄屏验收收口

## 背景

v2.23.9 完成后评审指出两处收口项：

1. 转账页 `RecordKeypadAccountCard` 的 `counterpartBadge`（「转入/转出」）仍在名称行内联，会与 5 字账户名争夺 390dp 屏下约 69.7dp 的文字宽度并产生省略号。
2. 验收要求覆盖 390–412dp，需补 390dp（1080px @ 444dpi）实机复拍；同时检查门板最大高度边界与字号是否走主题令牌。

## 方案

- **对端角标移出文字区**：
  - 移除名称行内联角标，将「转入/转出」角标改为绝对定位到 24dp 图标容器底部角部的单行紧凑胶囊（28×14dp、圆角 7dp、1dp transfer 语义色描边与文字、`surfaceRaised` 背景），仅略微叠压图标底缘且不进入右侧文字区（角标右缘与文字区之间保留约 2dp 间距）。
  - 父级 Pressable 的无障碍标签继续包含 `，转入` / `，转出`，可见文字提示与读屏提示均保留；账户名称恢复独占整行宽度。
- **门板高度边界补全**：`RecordAccountExpandOverlay` 的最大内容高度按 `max(anchorSourceTopY, plan.headerHeight) + rowHeight + gap + doorHeight` 计算，覆盖标题栏高于源首行时的极值情况（常规布局仍以源首行为最大）。
- **字号与字重令牌收口**：
  - 新增 `FONT_SIZE.caption = 11`（同步 `design-tokens.json` 字号表）；
  - 账户名/余额/标题分别使用 `theme.fontSize.xs/ caption/ sm` 与 `theme.fontWeight.semibold/regular`，移除组件内硬编码字号与字重；颜色继续全部使用 v2.23.9 新增语义令牌。
- **选中边框零跳变说明**：所有卡片固定 1.5dp `theme.borderWidth.selection`（未选中透明、选中品牌绿），布局宽度始终一致，无需额外 padding 补偿；390dp 实机截图中选中与未选中账户卡宽度一致。
- **390dp 实机复验**：通过 `adb shell wm density 444`（1080px≈389dp）重开记录页并用 12 个中文测试账户核对展开网格与转账页角标；结束后 `wm density reset` 恢复 420dpi。

## 实施（改动文件清单）

- 修改：
  - `src/features/transactions/components/RecordKeypadAccountCard.tsx`：对端角标移至图标底部角部；字号/字重改用主题令牌。
  - `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：标题字号/字重改用主题令牌；内容最大高度按 `max(sourceTop, headerHeight)` 计算。
  - `src/theme/tokens.ts`、`src/theme/design-tokens.json`：新增 `FONT_SIZE.caption = 11`。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步 v2.23.10 / versionCode 90 与说明。
  - `docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`：补充本变更索引与描述。
- 新增：
  - `docs/changes/0114-record-account-badge-and-390dp.md`（本文件）。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；临时完整系统镜像无头静音模拟器 `ZeroTally_Verify`（`google_apis_playstore` Android 37 x86_64，1080×2400，`swiftshader_indirect`）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.10（versionCode=90；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 85 passed (85)`、`Tests 432 passed (432)`（耗时 3.71s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 4m`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`67,066,094` 字节（63.96 MB），SHA-256 `f5a769beeb1f91b08cbba7947acaf39379b56fbdafc3551609899f1531e750c3`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='90' versionName='2.23.10'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`application-label:'ZeroTally'`，`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5554`，12 个中文测试账户）**：
  - **390dp（density 444）展开网格**：卡片边界 `x=33..356 / 379..702 / 724..1047`（约 116dp 宽、12dp 边距）、4 行全部一屏显示（y 至 2099px）；`浦发信用卡 ¥12,506.40`、`山东省农信 ¥20,612.50`、`梦潇的荷包 ¥150.00`、`工商银行 ¥76,543.21` 等全部完整显示无省略号；居中标题与平直顶线正常。
  - **390dp 转账页角标**：`山东省农信` 5 字账户名与 `¥20,612.50` 完整展示；`转入` 角标以单行 28×14dp 紧凑胶囊贴附在 24dp 图标底部角部（位于文字区左侧之外，与文字保留约 2dp 间距），无换行、无裁切、无遮挡名称；展开网格中同样正常。
  - **宽度一致性**：选中与未选中卡片实测宽度一致（约 311px @444dpi），固定透明/彩色 1.5dp 边框无宽度跳变。
  - **最终 APK 复验**：安装 v2.23.10 APK、`wm density reset` 恢复 420dpi 后进入记一笔，横滑条账户名称与余额展示正常。
- **已知限制**：快捷卡片编辑页与还款页复用同一组件路径，未逐页实机导航；390dp 验收通过 `wm density` 调整逻辑宽度，物理屏幕分辨率仍为 1080×2400。
