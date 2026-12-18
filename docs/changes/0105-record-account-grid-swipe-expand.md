# 账户条改为上滑展开方块账户网格

- **状态**：已执行
- **生效版本**：v2.23.1（Android versionCode 81）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的横向账户条与账户选择弹层、手势技巧目录、README 与变更日志
- **前置 / 替代文档**：替代 `docs/changes/0104-record-account-strip-expand.md`（v2.23.0）的「展开按钮 + 单行账户列表」交互；保留 `docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`、`docs/changes/0021-account-strip-edge-fade-mask.md` 与 `docs/changes/0083-record-keypad-account-logos.md` 的横向直选账户条基础交互

## 背景

v2.23.0 在账户条右侧增加了「展开」按钮，并把完整账户做成单行列表弹窗。实际使用中按钮显得生硬，单行列表信息量低，账户较多时仍需逐行查找。用户明确要求：去掉展开按钮，改为在横向账户条上向上滑展开；展开后的账户以方块网格堆叠展示账户图标、名称与余额，直接复用横向滑动时的账户小卡片，点选账户后自动关闭。

## 方案

- **移除展开按钮与单行列表**：`RecordKeypadAccountStrip` 不再渲染展开按钮、溢出判断与旧弹层接入；`AccountPickerSheet` 还原为批量记账专用的原始单段单行列表，不受本次改造影响。
- **账户条上滑手势**：在账户条外层接入 RNGH 纵向 Pan 手势（`activeOffsetY: [-14, 9999]`、`failOffsetX: [-12, 12]`），仅向上滑生效，横向滑动仍由原横向 `ScrollView` 处理；滑起超过阈值或快速上滑松手时轻震并打开账户网格弹层。下滑不会误触发，横向点击账户仍直接选中。
- **新增方块账户网格弹层**：新增 `RecordAccountGridSheet`，基于统一 `BottomSheet` 展示标题「选择一个账户」（转账/还款按槽位显示对应标题），主体直接复用 `RecordKeypadAccountCard` / `RecordKeypadLeadingAccountCard` 小卡片，按可用宽度自适应 1–4 列（1080×2400 / 411dp 下为 3 列）排列为方块网格，卡片统一展示图标、名称与余额，保留选中态、金额隐藏、转账对端角标与还款「无账户支出 / 仅减欠款」。
- **选完自动收起**：点选任意账户或首位特殊选项后立即回填选择、触发选择轻震并关闭弹层；横向账户条同步自动滚入新选中账户。
- **可访问性与教程**：选中账户卡片补充「上滑账户条可展开全部账户」读屏提示；同步更新「手势与快捷技巧」目录、README、CHANGELOG 与文档索引。

## 实施（改动文件清单）

- 新增：
  - `src/features/transactions/components/RecordAccountGridSheet.tsx`：方块账户网格弹层组件。
  - `docs/changes/0105-record-account-grid-swipe-expand.md`：本变更文档。
- 修改：
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：移除展开按钮与溢出逻辑；新增上滑手势打开网格弹层；传入账户网格弹层标题并补充读屏提示。
  - `src/features/transactions/components/RecordKeypadAccountCard.tsx`：两张账户小卡片支持网格定宽样式 `style`、可选 `onLayout` 与 `accessibilityHint`，保持横向条原有默认为空行为。
  - `src/features/transactions/components/RecordKeypad.tsx`：移除旧 `AccountPickerSheet` 接入与局部弹层状态；默认标题改为「选择一个账户」，将标题传给账户条。
  - `src/features/transactions/components/AccountPickerSheet.tsx`：还原移除非必需的 `leadingOption` / `expandable` 扩展，保持批量记账原行为。
  - `app/record.tsx`：非转账场景弹层标题同步为「选择一个账户」，转账保留槽位标题。
  - `src/features/onboarding/rules.ts`：手势技巧改为「在账户条向上滑」展开方块账户网格。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：版本升至 v2.23.1、versionCode 81 并同步说明。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.1（versionCode=81；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 4.27s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 4m 29s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,041,690` 字节（63.94 MB）。
  - APK SHA-256：`4af3801e65f380d36d13477ad713f41c2e8d16ad0ef219b5ec7fdecf42015f92`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='81' versionName='2.23.1'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`）**：
  - 进程取证：`emulator.exe` 与 `qemu-system-x86_64-headless.exe` 命令行均包含 `-no-window -no-audio`；安装 release APK 到隔离 AVD。
  - 干净种子仅 1 个账户时打开记一笔：账户条无任何「展开」按钮，原横向账户条与日期按钮布局保持原样。
  - 新增到 5 个账户后打开记一笔：账户条仍无展开按钮；横向滑动可移动账户卡片且不会误触弹层；直接点按「储蓄卡」立即切换选中，未弹出网格。
  - 在账户条上滑（220ms）：弹出标题「选择一个账户」，5 个账户按 3 列方块网格排列（卡片 bounds 宽度 318px，三列分别起始 x=42/381/719；第二行 2 张），每张卡片显示图标、账户名与余额，当前账户选中态正确。
  - 点选网格中的「其他账户」：弹层自动关闭；横向账户条自动滚入并选中「其他账户」（`selected=true`），未停留在弹层。
  - 切换转账页在账户条上滑：弹层标题为「选择转出账户」，3 列网格中「网络支付」卡片显示「转入」对端角标，当前转出账户选中。
  - 信用卡记一笔后进入还款页在账户条上滑：弹层标题为「选择付款账户」，6 张卡片按 3 列网格排列，首位为「无账户支出 / 仅减欠款」；点选后自动关闭并切换为「直接还款」，账户条选中「无账户支出」。
  - 在账户条向下滑不会误触发弹层，页面保持原状。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；隔离模拟器真实手势与点按验证了上滑展开、三列方块网格、复用横向小卡片、自动关闭回填、转账对端角标、还款首位特殊选项、横向滚动与下滑不误触。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 得到全黑画面，无法用截图核对像素观感；本轮以 uiautomator 节点层级、bounds、无障碍描述与真实滑动/点按结果验证，建议在实体机复核浅色/深色与窄屏视觉。

## 后续验证建议

1. 实体机浅色与深色模式下用 2 个、5 个、15+ 个账户分别上滑账户条，确认方块网格列数、行间距、滚动与卡片文字截断观感。
2. 系统字体放大到 140%–200% 时核对网格卡片高度延展与名称省略。
3. 在转账页点选网格中的对端账户确认自动互换，在还款页选择「无账户支出」后再切回普通付款账户确认手续费输入框恢复显示。
