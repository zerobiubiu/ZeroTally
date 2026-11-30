# 0054 - icongo 双模式矢量图标、账户图标浮窗修复、分类交互分离、转账/还款统一布局手势及平账内置键盘

- **状态**：已执行
- **影响范围**：`app/`、`src/shared/ui/`、`src/theme/`、`src/features/accounts/`、`src/features/categories/`、`src/features/transactions/`、`src/features/settings/`、`scripts/`、`plugins/`、`package.json`、`app.json`、`CHANGELOG.md`
- **生效版本**：v2.2.0（Android `versionCode: 48`）
- **前置文档**：[0053-categories-overhaul-icons-and-diagnostics.md](0053-categories-overhaul-icons-and-diagnostics.md)

## 背景

在 v2.1.0 体验反馈中集中暴露出以下界面、图标与交互问题：

1. **账户图标选择浮窗上滑展开内容留白**：`AccountIconPickerSheet` 开启了 `expandable` 但未启用 `BottomSheet` 内置 `scrollable` 协同，且内层 `<ScrollView>` 硬编码 `maxHeight: 360`，上滑至全屏后下半屏空白。
2. **银行与商业 App 图标以汉字替代且缺少线框模式**：此前大量银行/本土 App 用单字汉字色块替代，辨识度与质感不足，且无法在全彩官方标与默认 UI 风格线框间切换。
3. **分类新建弹窗混入层级切换选项**：新建分类时表单出现「一级分类 / 二级分类」切换项，破坏了原本只控制图标、颜色、名称的清爽体验；层级互转应仅作为编辑页独立切换按钮按需触发。
4. **转账与负债还款界面 2 列账户网格错位且与收支账户选择模式割裂**：此前转账与还款在键盘上方替换为静态路径条、在主区铺设 2 列账户网格，导致卡片不齐且模式跳动（还款还额外放置分段切换条）。
5. **负债还款页面下滑退出手势不够流畅**：原页面主区包裹 `ScrollView` 与 `SlidingSegmentedControl` 争抢触摸、缺少 `failOffsetY` 与激活首帧偏移扣除（RNGH v3 激活跳动），且斜向容差偏窄。
6. **平账弹窗呼出系统软键盘**：`SettleBalanceSheet` 使用系统 `TextInput` 唤起系统键盘，与记一笔/还款的内置计算键盘割裂且遮挡内容。

## 方案

### 1. 账户图标选择浮窗展开协同修复与全彩/线框切换

- 将 `AccountIconPickerSheet` 改造为 `BottomSheet` 原生 `expandable + scrollable` 协同结构（`collapsedRatio={0.62}`）：标题栏、紧凑「全彩 / 线框」胶囊开关、搜索框与分组标签固定于 `header` 插槽，4 列图标网格直挂内置 `flex: 1` `ScrollView`（移除 `maxHeight: 360`），上滑展开同步铺满全屏高度。

### 2. 引入 `react-native-svg` 与 `jaywcjlove/icongo` 真实双模式矢量图标引擎

- 引入 Expo SDK 58 配套 `react-native-svg@15.16.0`，同步在 `plugins/with-windows-cmake-path-fix.js` 追加 `react-native-svg` 短路径联接（`.c/6` 与 `rnsvg_autolinked_build -> v`）。
- 通过 `scripts/extract-icongo-vectors.mjs` 从 `@icongo/bl`（33 家国内银行 + 汇丰/渣打/花旗/星展/恒生/美银/瑞银等官方行徽）、`@icongo/lg`（多色银联/Mastercard/PayPal/Google/抖音等）、`@icongo/ccp`（原生卡面线框 `*Outline`）与 `@icongo/si` 精选提取，并补齐本土金融/专户 24×24 原生双模式几何矢量，生成离线静态注册表 `src/shared/ui/icongo-vectors.ts`（共 **117 项真实双模式矢量，零汉字替代**）。
- 支持 `brand:<id>`（全彩）与 `brand-line:<id>`（透明极简线框，遵循语义色）双前缀，放行 `categories/portability.ts` 的 `ICON_NAME_RE`，并在 `ThemeContext` + `SettingsPanel` 新增全局「银行与品牌图标（按图标 / 全彩 / 线框）」持久化配置。

### 3. 分类管理新建与编辑弹窗交互分离

- **新建态（`editingCategory === null`）**：完全移除一级/二级与上级选项，恢复纯净的「名称 + 颜色（仅一级）+ 图标（含品牌全彩/线框切换）」表单，同时保留加固后的防键盘错位布局。
- **编辑态（`editingCategory !== null`）**：在底部操作区上方新增按需层级切换按钮（一级显示「转为二级分类」，二级显示「转为一级分类」与「更换上级」），点按后才展开目标上级选择条。

### 4. 转账与负债还款统一上下双卡占满整页 + 彻底复用键盘上方横向账户条 + 丝滑下滑手势

- **全面统一 `RecordKeypad`**：移除特殊 `transferRouteSummary` 分支，支出、收入、转账与负债还款全部统一复用键盘上方横向直选账户条（支持 `leadingAccountOption` 首位插槽供还款「无账户支出」使用，支持 `accountHighlightTone` 与转账对端角标 `counterpartBadge`）。
- **转账页（`TransferRoutePanel` + `app/record.tsx`）**：彻底删除 2 列账户网格，将「转出账户」与「转入账户」双卡上下对称铺满主舞台（居中悬浮竖向互换按钮），点选上方或下方卡片即聚焦对应槽位并直接在键盘上方横向账户条切换，点选对端账户自动互换。
- **负债还款页（`app/repayment.tsx`）**：彻底移除顶部分段切换条与 2 列网格，采用同款上下占满双卡（上「付款账户 / 无账户支出」，居中向下箭头，下「还款负债」含还款后余额/全额还清预览），底部横向账户条首位提供「无账户支出」卡片，零模式跳动。
- **流畅下滑手势重构（`app/repayment.tsx`、`app/record.tsx`）**：还款页与转账页主舞台取消多余 `ScrollView` 争抢，改用单一零跳动下滑手势（采集首帧 `translationY` 基准消除 RNGH v3 激活跳动、`activeOffsetY: 8`、`failOffsetY: -10`、`failOffsetX: [-36, 36]` 及基于剩余距离与速度的丝滑惯性退出）。

### 5. 平账弹窗内置 4×4 数字计算键盘

- 在 `src/features/accounts/settle-keypad-rules.ts` 独立实现支持 0、资产前导负号及加减表达式的整数分计算状态机（零反向依赖 `transactions`）与单测。
- 重构 `SettleBalanceSheet.tsx` 移除 `TextInput` 与 `avoidKeyboard`，改用只读大号等宽金额框 + 内置 4×4 数字计算键盘（支持 `1-9/0/./⌫(长按清空)/-/+/清空/确认(=)`、实时差额与可选平账记录分类），彻底不唤起系统软键盘。

## 实施（改动文件清单）

- 新增文件：
  - `scripts/extract-icongo-vectors.mjs` — `icongo` 精选矢量提取与双模式注册表生成脚本
  - `src/shared/ui/icongo-vectors.ts` — 117 项离线双模式真实 SVG 矢量注册表
  - `src/features/accounts/settle-keypad-rules.ts`、`src/features/accounts/settle-keypad-rules.test.ts` — 平账内置计算键盘纯规则与单测
  - `docs/changes/0054-icongo-dual-mode-icons-and-ui-fixes.md` — 本次变更记录
- 修改文件：
  - `package.json`、`bun.lock`、`app.json`、`CHANGELOG.md` — 引入 `react-native-svg@15.16.0` 与 `@icongo/{bl,ccp,lg,si}`，递增版本至 `2.2.0`（`versionCode: 48`）
  - `plugins/with-windows-cmake-path-fix.js` — 新增 `react-native-svg` 短路径联接与构建别名压缩
  - `src/theme/theme-context.tsx`、`src/features/settings/repository.ts`、`src/features/settings/components/SettingsPanel.tsx`、`app/_layout.tsx` — 新增并持久化全局图标风格偏好（`follow`/`color`/`outline`）
  - `src/shared/ui/brand-icons.ts`、`src/shared/ui/AppIcon.tsx`、`src/shared/ui/icon-catalog.ts`、`src/shared/ui/icon-catalog.test.ts` — 切换为 `react-native-svg` 真实双模式矢量渲染并扩展至 117 项品牌/银行图标（分类 340+、账户 110+）
  - `src/features/accounts/components/AccountIconPickerSheet.tsx` — 修复上滑展开留白并加入全彩/线框切换
  - `src/features/accounts/components/SettleBalanceSheet.tsx` — 替换为内置 4×4 数字计算键盘，取消系统软键盘唤起
  - `src/features/categories/components/CategoryEditorDialog.tsx`、`src/features/categories/portability.ts` — 分离新建与编辑层级交互、放行 `brand-line:` 图标导入导出
  - `src/features/transactions/components/RecordKeypad.tsx`、`src/features/transactions/components/TransferRoutePanel.tsx`、`app/record.tsx`、`app/repayment.tsx` — 统一转账与还款上下双卡占满布局、全场景复用键盘上方横向账户条并优化下滑手势流畅度
  - `app/about.tsx`、`app/diagnostics.tsx`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md` — 同步版本号与文档索引

## 执行验证记录

- **执行环境**：Windows（Node + Bun + Vitest + Android Gradle / SDK Build Tools 37.0.0，JAVA_HOME `Android Studio/jbr`）
- **验证命令与实际输出**：
  - `bun run verify` → `版本校验通过：v2.2.0`；`tsc --noEmit`、`eslint .` 无错误；`vitest run` → 39 个测试文件 / 158 用例全部通过。
  - `bun x expo prebuild --platform android --no-install --clean` → 原生目录重建完成。
  - `bun run build:apk` → `BUILD SUCCESSFUL`，产物 `android/app/build/outputs/apk/release/app-release.apk`（65,201,730 bytes / 62.18 MB）。
  - `aapt2 dump badging` → `package name='com.keepaccounts.app' versionCode='48' versionName='2.2.0'`。
  - `apksigner verify --print-certs` → 校验通过（exit 0），V2 签名证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`b3df3efda0b8b55c5d31e17df45ea5d785bd3eaf4eb05460825d7f5419e50d59`。
- **验证结论**：类型、ESLint、全量单测、Android 原生 Release 构建、包名/版本号与签名证书均校验通过，v2.2.0 安装包可交付。
- **已知限制**：自动测试覆盖静态类型、ESLint、117 项矢量结构完整性、平账键盘计算规则及全量业务单测；全彩/线框真机观感、浮窗展开与还款下滑手势阻尼手感需在 Android 真机安装新包实测确认。

## 后续验证建议

1. 在 Android 真机测试账户图标选择浮窗上滑展开、全彩/线框切换及设置中「银行与品牌图标」全局开关。
2. 测试分类管理「新建分类」（无一级/二级切换项、键盘零错位）与「编辑分类」（底部独立切换按钮展开上级挑选）。
3. 测试「记一笔 → 转账」与「负债账户 → 还款」的上下双卡占满布局、键盘上方横向账户条统一切换（含「无账户支出」）以及任意位置下拉退出的跟手流畅度。
4. 在账户详情打开「平账」，确认直接展示内置 4×4 数字计算键盘且不弹出系统键盘，验证资产负余额、加减试算与生成平账记录。
