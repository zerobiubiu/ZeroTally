# 账户网格改为可打断的原地连续展开

- **状态**：已执行
- **生效版本**：v2.23.5（Android versionCode 85）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 停靠区与账户网格展开交互、手势技巧目录、README 与变更日志
- **前置 / 替代文档**：替代 `docs/changes/0108-record-account-drawer-overlay.md`（v2.23.4）从屏幕底部整体上滑的抽屉动画；保留无标题栏/无关闭叉号、点击上方空白收起、复用横向账户小卡片网格的设计及 `docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`、`docs/changes/0021-account-strip-edge-fade-mask.md`、`docs/changes/0083-record-keypad-account-logos.md` 的横向账户条基础交互

## 背景

v2.23.4 的展开动画让整个抽屉面板从屏幕底部平移上来，用户反馈「不应该从底部滑上来，应该是原地展开」，并要求做成**可打断的连续性动画**：展开过程应由手势连续驱动、松手可弹性吸附，动画未结束时也能从当前进度反向收回而不是重置重播。

## 方案

- **从账户条原地展开覆盖键盘**：
  - 测量账户条相对停靠区的 `stripTop / stripHeight` 与停靠区总高度；展开进度 `p` 驱动面板的 `top` 从 `stripTop` 插值到 `0`、`height` 从 `stripHeight` 插值到停靠区高度，最终覆盖整个输入栏、账户条与数字键盘。
  - 面板背景在前 10% 进度内淡入，原键盘保持可见直到被面板几何覆盖；网格内容不单独淡入，而是随面板裁剪由下至上逐步露出，顶部内边距与无标题纯网格结构保持不变。
  - 动画结束（`gridSettled`）后底层键盘才隐藏并从无障碍树移除；收起开始即恢复底层可见。
- **手势连续驱动与弹簧吸附**：
  - 账户条纵向 Pan 手势（`activeOffsetY: [-10, 9999]`、`failOffsetX: [-12, 12]`）激活后立即进入连续展开：`onUpdate` 将上滑距离除以拖拽行程（停靠区高度 38%，最小 100dp）映射为 0–1 进度并实时 `setValue`，手指下拖会同步回缩。
  - 松手按速度与进度吸附：向上速度 `< -420` 展开、向下速度 `> 420` 收起，否则进度 `>= 0.28` 展开；使用 `Animated.spring`（stiffness 260 / damping 28 / mass 0.9，`overshootClamping: true`）从当前进度继续；开启减弱动态效果时改为 120ms timing。
  - 建立进度监听同步 `progressRef`，任何收起操作都会 `stopAnimation()` 并从当前进度反向弹回，不重置起点。
- **可打断与上方空白收起**：
  - 透明收起区域（`Pressable` 绝对铺满停靠区上方页面，`zIndex` 低于停靠区）在展开阶段即可点击：点击上方空白/页面区域会中断当前展开或弹簧并立即从当前进度反向收起。
  - 展开动画未结束时点选账户或按 Android 返回键同样从当前进度反向收起；保留无标题栏、无关闭叉号。
- **阈值实测调优**：初版按停靠区高度 50% 与进度 0.38 作为阈值，模拟器 220ms 快速上滑实测未达到阈值而回弹；调整为行程 38%、阈值 0.28、速度阈值 420 后快速上滑稳定展开，短拖仍会回弹关闭。

## 实施（改动文件清单）

- 修改：
  - `src/features/transactions/components/RecordKeypad.tsx`：恢复账户条位置测量；以 `top/height/opacity` 插值实现从账户条矩形到停靠区的原地展开；新增手势开始/更新/结束、弹簧吸附、进度监听与可打断收起逻辑；保留底层落定隐藏、透明上方收起区域与返回键处理。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：上滑手势由松手一次性触发改为激活即开始、`onUpdate` 连续上报、`onDeactivate/onFinalize` 结束上报；保留横向滚动与直接点选。
  - `src/features/onboarding/rules.ts`：手势技巧更新为「账户条上滑原地展开账户网格」，说明跟随手势与松手弹性开合。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：版本升至 v2.23.5、versionCode 85。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。
- 新增：`docs/changes/0109-record-account-grid-gesture-morph.md`。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.5（versionCode=85；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 4.30s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 4m 35s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,041,438` 字节（63.94 MB）。
  - APK SHA-256：`680f788758091d93a3e9dab1b36295833ccc1c5127c197e7f68bb17f2c38316e`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='85' versionName='2.23.5'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`）**：
  - 5 个账户打开记一笔并执行 220ms 快速上滑：网格原地展开覆盖键盘区（透明收起区域 bounds `[0,160][1080,2400]`，首行卡片 `[42,1479][360,1604]`，三列排列），无标题、无关闭叉号；落定后底层「保存账目」与日期节点从无障碍树隐藏。
  - 短拖验证（500ms 上拖 40px，进度低于阈值）：松手后弹簧回弹收起，数字键盘与日期按钮恢复，未停留在半开状态。
  - 点击上方空白 `(540,1200)`：展开状态自动收起，数字键盘与日期按钮恢复，当前选中不变。
  - 快速上滑后立刻点击上方空白（中断展开弹簧）：从当前进度反向收回，最终为关闭态且键盘恢复。
  - 再次上滑并点选「其他账户」：抽屉自动收起，横向账户条自动滚入并选中「其他账户」（`selected=true`，bounds `[288,1623][582,1748]`）。
  - 进程取证：`emulator.exe` 与 `qemu-system-x86_64-headless.exe` 命令行均包含 `-no-window -no-audio`；验证结束后已关闭隔离模拟器，未触碰实体设备。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；模拟器验证了原地从账户条矩形展开、手势连续驱动与阈值回弹、展开中断反向收起、点击上方空白收起、选完自动收起与无标题/无叉号表现。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 仍为全黑，无法逐帧核对拖动跟手线性度、弹簧手感与像素观感；本轮以手势阈值行为、中断后的最终状态、节点层级与 bounds 验证，建议实体机复核拖动跟手、松手吸附与中断反向动画的观感。

## 后续验证建议

1. 实体机慢速上拖/下拖账户条：确认面板顶部与高度实时跟随手指，网格随面板裁剪露出，无跳变或空白。
2. 在不同拖动距离松手：确认超过阈值弹簧展开、低于阈值弹回、快速轻扫能展开；展开弹簧中途点击上方空白或选账户能从当前进度反向收回。
3. 转账选对端账户自动互换、还款选「无账户支出」后切回普通付款账户确认手续费输入框恢复显示。
