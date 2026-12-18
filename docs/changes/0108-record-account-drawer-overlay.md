# 账户选择改为无标题栏抽屉动画

- **状态**：已执行
- **生效版本**：v2.23.4（Android versionCode 84）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 停靠区与账户选择抽屉、手势技巧目录、README 与变更日志
- **前置 / 替代文档**：调整 `docs/changes/0106-record-account-grid-in-place-morph.md`、`docs/changes/0107-record-account-grid-review-fixes.md` 的原地变形面板交互；保留 `docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`、`docs/changes/0021-account-strip-edge-fade-mask.md` 与 `docs/changes/0083-record-keypad-account-logos.md` 的横向账户条基础交互

## 背景

v2.23.3 的原地变形面板仍有标题栏与关闭叉号，内容与面板分开淡入，且点击上方空白区域不能收起。用户明确要求：改为抽屉动画向上滑出覆盖整个键盘区；去掉标题栏和叉号；点击上方空白处自动收起；抽屉展开动画与内容露出需要配合。

## 方案

- **无标题栏、无关闭按钮的网格抽屉**：
  - 删除 `RecordAccountGridPanel` 的标题栏、关闭按钮及相关属性与样式，面板仅保留直接复用的横向账户小卡片方格网格（1–4 列自适应，411dp 屏幕为 3 列，顶部对齐，保留底部安全区）。
  - 网格继续展示账户图标、名称与余额，保留选中态、金额隐藏、转账对端角标与还款首位「无账户支出 / 仅减欠款」。
- **抽屉动画覆盖整个键盘**：
  - 抽屉面板固定在停靠区底部、高度等于正常键盘停靠区高度；展开时以原生驱动 `translateY` 从停靠区底部（完全位于屏幕下方）上滑到停靠区顶部，覆盖整个输入栏、账户条与数字键盘，原键盘在抽屉上滑过程中保持可见直到被覆盖。
  - 网格内容随抽屉一起上移，由屏幕底部边缘依次露出，并附加 12dp 的轻微上移归位，不再单独淡入；点选账户或收起时抽屉反向滑回，键盘恢复。减少动态效果时动画时长缩短为 120ms。
  - 动画落定后通过 `gridSettled` 隐藏底层键盘并从无障碍树移除；收起开始即恢复底层可见。
- **点击上方空白收起**：
  - 在 `RecordKeypad` 返回结构中渲染一个透明全区域 `Pressable` 作为抽屉遮罩（`zIndex` 低于停靠区），覆盖键盘上方整个页面区域；抽屉展开时点击上方空白/页面区域即触发收起，同时保留 Android 系统返回键收起。
  - 抽屉关闭时遮罩卸载，不阻挡页面原有交互。
- **清理旧参数**：移除不再使用的 `accountPickerTitle` 属性及 `app/record.tsx`、`app/repayment.tsx` 的传参。

## 实施（改动文件清单）

- 修改：
  - `src/features/transactions/components/RecordAccountGridPanel.tsx`：移除标题栏与关闭按钮，改为无标题纯网格内容；顶部内边距增大到 12dp。
  - `src/features/transactions/components/RecordKeypad.tsx`：移除原地几何/透明度变形插值与账户条布局测量；改为停靠区底部抽屉 `translateY` 动画（原生驱动）、内容轻微归位、透明上方收起遮罩、底层落定隐藏与返回键收起；移除 `accountPickerTitle`。
  - `app/record.tsx`、`app/repayment.tsx`：移除 `accountPickerTitle` 传参。
  - `src/features/onboarding/rules.ts`：手势技巧更新为「账户条上滑展开账户抽屉」，说明点选/点上方空白均可收起。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：版本升至 v2.23.4、versionCode 84。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。
- 新增：`docs/changes/0108-record-account-drawer-overlay.md`。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.4（versionCode=84；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 5.03s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 19s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,038,914` 字节（63.93 MB）。
  - APK SHA-256：`d42abb07887fe0c9d48f311a475476f593228f995db4a6fa416cfc6d3f28a6e3`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='84' versionName='2.23.4'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`）**：
  - 5 个账户打开记一笔并上滑账户条：抽屉覆盖整个键盘停靠区，dump 中不存在「选择一个账户」标题与「关闭账户选择」关闭按钮（`hasTitle=false`、`hasX=false`）；卡片按 3 列网格顶部排列（首行 bounds `y=1476..1601`，三列 x 起点 `42/381/719`，第二行 `y=1622..1747`）。
  - 展开落定后底层「保存账目」与日期按钮节点不再出现在无障碍树（`hasKeypadSave=false`、`hasDate=false`）；透明收起区域节点 `收起账户选择` bounds 为 `[0,160][1080,2400]`。
  - 点击上方空白处 `(540,1200)`：抽屉自动收起，数字键盘恢复，当前选中仍为「钱包」。
  - 再次上滑并点选网格中的「其他账户」：抽屉自动收起，横向账户条自动滚入并选中「其他账户」（`selected=true`，bounds `[288,1623][582,1748]`）。
  - 切换转账页上滑：抽屉正常展开，网格中「网络支付」卡片显示「转入」角标；点击上方空白同样收起。
  - 进程取证：`emulator.exe` 与 `qemu-system-x86_64-headless.exe` 命令行均包含 `-no-window -no-audio`；验证结束后已关闭隔离模拟器，未触碰实体设备。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；隔离模拟器验证了无标题栏/无叉号抽屉、覆盖键盘、网格顶部对齐、点击上方空白收起、选完自动收起回填与转账对端角标。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 仍为全黑，无法逐帧查看抽屉上滑与内容露出的动画配合和像素观感；本轮以完成态节点层级、bounds 与真实滑动/点按验证，建议实体机复核动画节奏、抽屉上滑过程与浅色/深色观感。

## 后续验证建议

1. 实体机慢速上滑触发：确认抽屉从屏幕底部向上滑出覆盖整个键盘，网格内容随抽屉一起由下向上露出，过程无空白或闪烁。
2. 点击键盘上方空白区、分类区及抽屉内其他区域，确认仅点上方区域收起且不会误触页面控件；抽屉关闭后原页面交互立即恢复。
3. 转账选对端账户自动互换、还款选「无账户支出」后切回普通付款账户确认手续费输入框恢复显示。
