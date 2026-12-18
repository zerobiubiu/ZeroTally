# 账户条原地变形展开账户网格

- **状态**：已执行
- **生效版本**：v2.23.2（Android versionCode 82）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 停靠区与账户选择交互、手势技巧目录、README 与变更日志
- **前置 / 替代文档**：替代 `docs/changes/0105-record-account-grid-swipe-expand.md`（v2.23.1）的底部弹窗网格交互；保留 `docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`、`docs/changes/0021-account-strip-edge-fade-mask.md` 与 `docs/changes/0083-record-keypad-account-logos.md` 的横向账户条基础交互及 `docs/changes/0104-record-account-strip-expand.md` 的历史背景

## 背景

v2.23.1 已把账户选择改为上滑触发并复用横向小卡片组成 3 列网格，但展开形态仍是基于统一 `BottomSheet` 的独立底部弹窗：从屏幕最下方滑出一张卡片并加遮罩。用户认为这与「直接」的操作预期不符，要求改为真正的原地展开并配一套变形动画，不再从底部弹出卡片。

## 方案

- **移除底部弹窗与 Modal**：删除旧 `RecordAccountGridSheet`（`BottomSheet` + `Modal`），账户网格不再独立弹出，也没有全屏遮罩。
- **键盘停靠区原地变形**：
  - 在 `RecordKeypad` 根容器内测量停靠区尺寸与账户条相对位置；账户条上滑触发后，一个不可滚动的变形面板从账户条原矩形开始展开，顶部与高度连续插值到整个键盘停靠区（覆盖输入栏与数字键盘，舞台区与顶部栏不动、不发生布局位移）。
  - 展开进度驱动连续动画：正常键盘内容先淡出，面板背景与网格淡入并轻微上移；选择账户后反向收起回账户条，网格淡出、键盘恢复；开启系统「减弱动态效果」时时长收短为 120ms。
  - 动画结束后卸载面板；动画期间禁用底层键盘交互与无障碍节点，避免误触和重复朗读。
- **网格内容与选中行为保持不变**：
  - 新增 `RecordAccountGridPanel` 作为停靠区内的面板内容：顶部标题（收支「选择一个账户」、转账槽位标题、还款「选择付款账户」）与关闭按钮，下方按容器宽度自适应 1–4 列（411dp 屏幕 3 列）排列方块网格。
  - 直接复用 `RecordKeypadAccountCard` / `RecordKeypadLeadingAccountCard` 小卡片展示图标、名称与余额，保留选中态、金额隐藏、转账对端角标与还款「无账户支出 / 仅减欠款」。
  - 点选账户或首位选项立即回填并触发收起动画；账户条同步自动滚入新选中账户；支持点击右上角关闭按钮与 Android 系统返回键收起。
- **手势与读屏**：账户条纵向 Pan 手势（`activeOffsetY: [-14, 9999]`、`failOffsetX: [-12, 12]`）仅响应上滑，不干扰横向滚动与直接点按；选中卡片保留「上滑账户条可展开全部账户」读屏提示，并同步更新手势技巧文案。

## 实施（改动文件清单）

- 新增：
  - `src/features/transactions/components/RecordAccountGridPanel.tsx`：停靠区内的原地网格面板内容（标题、关闭按钮、自适应网格、选中回填）。
  - `docs/changes/0106-record-account-grid-in-place-morph.md`：本变更文档。
- 删除：
  - `src/features/transactions/components/RecordAccountGridSheet.tsx`：旧底部弹窗网格组件。
- 修改：
  - `src/features/transactions/components/RecordKeypad.tsx`：管理展开阶段与 `Animated` 进度；测量停靠区与账户条位置；键盘区与变形面板交叉淡入淡出并驱动顶部/高度变形；接入关闭按钮、系统返回键、选中回填与减弱动态效果降级。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：移除局部网格弹层状态与组件，上滑手势改为通知 `RecordKeypad` 原地展开；保留横向滚动、边缘遮罩、自动滚入视野与读屏提示。
  - `src/features/onboarding/rules.ts`：手势技巧改为「账户条上滑原地变形展开」。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：版本升至 v2.23.2、versionCode 82 并同步说明。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.2（versionCode=82；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 5.27s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 45s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,039,622` 字节（63.93 MB）。
  - APK SHA-256：`868c97902144e9fbdab84e78282438fe5a488f59fc27f5d73154732e2c3c12f6`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='82' versionName='2.23.2'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`）**：
  - 进程取证：`emulator.exe` 与 `qemu-system-x86_64-headless.exe` 命令行均包含 `-no-window -no-audio`；安装 release APK 到隔离 AVD。
  - 新增到 5 个账户后打开记一笔并上滑账户条：面板标题「选择一个账户」出现在键盘停靠区顶部（bounds 起始 y=1475px，原键盘输入栏与数字键盘节点均从可访问树隐藏），5 个账户卡片按 3 列网格排列（三列起始 x=42/381/719，卡片宽 318px，两行），每张复用账户小卡片展示图标、名称与余额；未出现独立 Modal 遮罩节点。
  - 点选网格中的「其他账户」：面板自动收起，数字键盘与输入栏恢复，横向账户条自动滚入并选中「其他账户」（`selected=true`）。
  - 再次上滑后点击右上角关闭按钮：面板收起且保留原选中；再次上滑后按 Android 返回键：仅收起面板，记录页仍在。
  - 转账页上滑：标题为「选择转出账户」，「网络支付」卡片显示「转入」角标，3 列网格布局正常。
  - 信用卡记一笔后进入还款页上滑：标题为「选择付款账户」，6 张卡片按 3 列网格排列，首位为「无账户支出 / 仅减欠款」；点选后自动收起并切换为「直接还款」，账户条选中「无账户支出」。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；隔离模拟器验证了原地停靠区展开（无底部弹窗/遮罩）、3 列方块网格、复用横向小卡片、自动收起回填、关闭按钮与系统返回键、转账对端角标与还款首位选项。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 得到全黑画面，无法逐帧查看变形动画曲线与最终像素观感；本轮以动画完成后的节点层级、bounds 与真实滑动/点按验证状态和布局，建议在实体机复核展开/收起动画节奏及浅色/深色观感。

## 后续验证建议

1. 实体机浅色与深色模式下反复上滑/选择/返回，确认账户条到网格的原地变形无闪白、无跳动，网格标题与卡片对齐。
2. 在 10+ 个账户场景下确认网格可上下滚动且底部安全区留白正确；系统字体放大 140%–200% 时检查卡片高度延展。
3. 在转账页选对端账户确认自动互换，在还款页选择「无账户支出」后再切回普通付款账户确认手续费输入框恢复显示。
