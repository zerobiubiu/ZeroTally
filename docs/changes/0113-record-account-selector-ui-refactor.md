# 账户选择区与横滑账户卡片 UI 重构

- **状态**：已执行
- **生效版本**：v2.23.9（Android versionCode 89）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 展开账户选择区、横滑账户条与日期按钮视觉、主题语义令牌、规则单测与文档
- **前置 / 替代文档**：在 `docs/changes/0110-record-account-3d-door-morph.md`（v2.23.6）、`0111-record-account-3d-door-midframe-tuning.md`（v2.23.7）、`0112-record-account-today-exit-and-door-lead.md`（v2.23.8）的 3D 仓库门状态机、手势仲裁、视口组置顶承接与 Fabric 投影补偿几何上做纯 UI 重构，不改动状态机与核心架构

## 背景

实机验收确认 3D 仓库门展开效果后，用户要求对展开后的账户选择区与横滑账户卡片做视觉重构，重点消除文字截断与「廉价灰框感」，并严格收敛在底部键盘模块范围内。

## 方案

### 1. 布局边界与容器质感

- 展开叠加层严格限定在原键盘模块（`RecordKeypad` 停靠区）范围内，顶部与原键盘顶边平齐：平直顶边 + 1px 分割线（亮色 `accountPanelDivider #E8ECEF`，深色 `#28303D`），无顶部大圆角、无抓手、无关闭叉号、无添加账户占位卡；上半部分类区保持原样且无暗色蒙层。
- 容器背景使用新语义令牌 `accountPanelBg`（亮色 `#F5F6F8`，深色 `#0F1216`）；键盘停靠区、收起态横滑条与展开容器统一该灰底，使纯白/抬升卡片形成自然层次；顶部分割与背景淡入进度同步，避免双层叠加产生色带。
- 顶部新增固定居中标题 `选择账户`：14sp Medium、`accountPanelTitle`（亮色 `#4B5563`、深色 `#A8B4C4`），标题栏 `ACCOUNT_HEADER_HEIGHT = 37dp`（`paddingTop 10 + lineHeight 18 + paddingBottom 8 + 1px 顶线`）；标题在 `p∈[0.22,0.55]` 以 `headerTitleProgress`（easeOutCubic）淡入并从 `translateY -6dp` 原地归位到 0，早于锚定首行进入标题区且晚于备注栏清场，全程无叠字。标题栏在展开后不透明覆盖滚动内容顶缘，保证滚动时标题清晰。

### 2. 三列零截断网格几何

- 规则常量新增 `ACCOUNT_EXPAND_EDGE_PADDING = 12`、`ACCOUNT_EXPAND_GAP = 8`、`ACCOUNT_CARD_HEIGHT = 54`、`ACCOUNT_HEADER_HEIGHT = 37`；`targetW = (dockWidth - 2×12 - 2×8) / 3`（412dp 下约 124dp，411dp 下约 123.67dp）。
- 锚定首行目标纵坐标由 `0` 改为 `headerHeight`（37dp），紧贴居中标题下方；门板动态铰链 `doorPanelTopAt(p, anchorSourceTopY, anchorTargetTopY, rowHeight, gap)` 继续实时跟随首行插值底边，终止于 `anchorTargetTopY + rowHeight + gap`。
- 11–12 个账户排成 4 行：总高 `37 + 4×54 + 3×8 = 277dp`，在常规键盘模块高度内完整一屏展示无需滚动；超过一屏时保留原 `ScrollView` 滚动与顶缘下滑收起。

### 3. 紧凑左图右文卡片（横滑条与网格共用）

- 卡片高度统一 `ACCOUNT_CARD_HEIGHT = 54dp`；内边距 `paddingLeft 8 / paddingRight 6 / paddingVertical 8`；左侧 24dp 图标容器无厚重底色框与内边距（全彩品牌图标 24dp、线框图标 22dp），图标与文字间距 6dp。
- 右侧文字区 `flex: 1, minWidth: 0`：第 1 行账户名 12sp Medium 主文字色（亮色 `#1F2937` / 深色 `#EDF2F7`），第 2 行余额 11sp `tabular-nums` 次文字色（亮色 `#6B7280` / 深色 `#8B99AD`），均 `numberOfLines={1}` 且文本区宽度按 390–412dp 预算分配，5 字账户名与 7 位含小数金额完整展示无省略号。
- 未选中卡片移除深灰实线边框：纯白/抬升卡片底 + 12dp 圆角 + 轻弥散阴影（`theme.elevation.card`）；所有卡片保留 1.5dp 边框宽度（未选中透明）确保选中切换零布局抖动。
- 选中态：`accountCardSelectedBg`（亮色薄荷绿 `#EEF7F2` / 深色低饱和品牌绿半透明 `rgba(45,212,191,0.12)`）+ 1.5dp `accountCardSelectedBorder`（亮色 `#2B6E4F` / 深色 `#2DD4BF`）+ `accountCardSelectedAmount` 绿色金额高亮；未加右上角勾选徽标（采用需求允许的纯底色+描边+金额方案，避免占用 5 字名称宽度）。
- 首位特殊选项卡片（如还款「无账户支出」）复用同一套容器、图标、文字与选中态；收起态横滑条直接复用同一组件，日期按钮改为同高度 54dp 白卡无灰框样式，实现横滑条到锚定首行字号、图标、背景与高度零跳变。

### 4. 主题令牌

- `src/theme/tokens.ts` 新增语义令牌：`accountPanelBg`、`accountPanelTitle`、`accountPanelDivider`、`accountCardTitle`、`accountCardBalance`、`accountCardSelectedBg`、`accountCardSelectedBorder`、`accountCardSelectedAmount`；`BORDER_WIDTH` 新增 `selection: 1.5`。
- `src/theme/design-tokens.json` 与 `src/theme/tokens.test.ts` 补充浅色/深色对比度配对（浅色名称/余额/标题/选中态与深色对应配对全部满足 WCAG AA ≥ 4.5:1），深色选中背景以近似混合色 `#13292A` 入校验。

## 实施（改动文件清单）

- 规则与测试：
  - `src/features/transactions/components/record-account-expand-rules.ts`：新增网格/标题/卡片常量、`headerTitleProgress`；修改网格外边距、`headerHeight` 目标 y、`doorPanelTopAt` 目标顶部参数与 plan 返回字段。
  - `src/features/transactions/components/record-account-expand-rules.test.ts`：更新几何与铰链断言，新增标题进场与 4 行一屏断言（共 12 个用例）。
- UI 组件：
  - `src/features/transactions/components/RecordKeypadAccountCard.tsx`：重构为紧凑左图右文白卡与统一选中态，移除 `AccountChipColors` 与旧灰色边框/图标底框。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：灰底、54dp 卡片、白卡日期按钮、统一渐变遮罩底色与 12dp/8dp 内容间距；移除旧高亮色调传参。
  - `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：灰底容器、平直顶栏与 1px 分割线、居中标题及进场动画、门板铰链目标 y 更新、统一卡片渲染。
  - `src/features/transactions/components/RecordKeypad.tsx`、`app/record.tsx`：停靠区背景统一、传入 12dp/8dp 规则常量，移除 `accountHighlightTone` 旧属性。
- 主题：
  - `src/theme/tokens.ts`、`src/theme/design-tokens.json`、`src/theme/tokens.test.ts`：新增账户选择面板语义令牌、边框宽度与对比度门禁配对。
- 文档与版本：
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步 v2.23.9 / versionCode 89 与说明。
  - `docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`：补充本变更索引与规则归属描述。
  - 新增 `docs/changes/0113-record-account-selector-ui-refactor.md`（本文件）。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；临时完整系统镜像无头静音模拟器 `ZeroTally_Verify`（`google_apis_playstore` Android 37 x86_64，1080×2400 / 420dpi，`swiftshader_indirect`）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.9（versionCode=89；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 85 passed (85)`、`Tests 432 passed (432)`（耗时 3.61s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 3m 54s`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`67,064,914` 字节（63.96 MB），SHA-256 `fe5984b92b49c0ca5482a7f7c4516490244861ce21e59463da977b8becb7767b`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='89' versionName='2.23.9'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`application-label:'ZeroTally'`，`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5554`）**：
  - 通过应用完整 JSON 备份导入流程（`advanced-settings` 选择 `backup-12.json` 覆盖恢复）载入 12 个真实中文测试账户，包含 5 字名称与 7 位含小数金额（`浦发信用卡 ¥12,506.40`、`山东省农信 ¥20,612.50`、`梦潇的荷包 ¥150.00`、`招商银行 ¥9,234.56` 等）。
  - **亮色收起态**：横滑条灰底 + 54dp 白卡无灰框 + 选中卡薄荷绿底/墨绿描边/绿色金额，日期按钮为同高白卡；`浦发信用卡`、`山东省农信` 名称与 7 位金额完整。
  - **亮色展开态**：顶部平直 1px 分割线 + 居中 `选择账户` 标题；3 列卡片边界 `x=32..357 / 378..703 / 724..1049`（约 124dp 宽、12dp 外边距），12 张卡片全部名称与金额无 `...` 截断；4 行总高完整一屏显示（卡片 y 至 2115px，无滚动）。
  - **中间帧**：`p≈0.16` 备注/金额与日期已淡出，标题未出现、无叠字；`p≈0.35` 标题部分淡入并位于首行上方，锚定首行平滑承接、3D 门板顶边紧贴首行底边；`p≈0.55` 标题完全落位、首行位于标题栏下方。
  - **深色模式**：展开容器 `#0F1216`、抬升卡片 `#181C23`、标题 `#A8B4C4`、顶部分割线 `#28303D`、选中态低饱和品牌绿 tint + `#2DD4BF` 描边与 `#86E8DC` 金额，无硬编码串色或分割线断层；收起态横滑条与键盘区衔接一致。
  - **最终 APK 复验**：安装 v2.23.9 APK 后展开网格标题/12 账户齐全，点选第二张 `山东省农信` 自动收起并在横滑条选中可见。
- **已知限制**：390dp 宽度按同一文本宽度预算计算通过，本轮实机截图尺寸为 411dp（1080×2400 / 420dpi）；快捷卡片编辑页与还款页复用同一组件路径，未逐页实机导航；中间帧通过按住 `motionevent` 截屏，非逐帧录屏。
