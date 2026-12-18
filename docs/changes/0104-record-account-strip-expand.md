# 记一笔账户较多时可展开完整账户列表

- **状态**：已执行
- **生效版本**：v2.23.0（Android versionCode 80）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的横向账户条与账户选择弹窗、手势技巧目录、README 与变更日志
- **前置 / 关联文档**：`docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`（横向直选账户条）、`docs/changes/0021-account-strip-edge-fade-mask.md`（边缘渐变遮罩）、`docs/changes/0083-record-keypad-account-logos.md`（账户 logo）、`docs/changes/0073-global-picker-overhaul-account-info-and-credit-cycle.md`（保留记一笔快速账户条的全局选择器收口）

## 背景

记一笔、还款与快捷卡片编辑共用键盘上方的横向直选账户条。账户较少时可以直接点选并自动滚入视野；账户变多后只能横向滑动查找，卡片会被屏幕边缘裁切，逐个滑动选择不够方便。需求是在不改变现有直选体验与布局的前提下增加一个「展开」入口。

## 方案

- **保留原有横向直选**：账户卡片、边缘渐变遮罩、自动滚入视野、选中态、转账对端角标、还款首位「无账户支出」与右侧日期按钮全部保持原样。
- **仅在账户超出可视宽度时显示展开入口**：实时比较账户内容宽度与账户滚动区全宽（含展开按钮自身宽度，避免按钮出现后布局抖动或无法收回），超出时才在账户滚动区与日期按钮之间显示 48dp 宽「展开」按钮；账户较少无需滚动时不渲染该按钮，布局与当前版本一致。
- **复用完整账户列表弹窗**：
  - 点按「展开」打开 `AccountPickerSheet`，并仅在记账账户场景启用 `expandable` 两段式展开模式（默认收起约 62% 屏高，点抓手或上滑可展开至近全屏并上下浏览，点选立即生效并收起）。
  - 弹窗与横向条使用同一份按当前记账类型筛选、按近 90 天常用度与手动排序生成的账户集合，保持选中项、余额、品牌图标、金额隐藏、转账对端角标（如「转入」）与还款首位「无账户支出 / 仅减欠款」一致。
  - 弹窗标题按场景区分：转账为「选择转出账户 / 选择转入账户」，还款为「选择付款账户」，普通记账与快捷卡片编辑为「选择账户」。
  - 批量记账仍复用非展开模式的 `AccountPickerSheet`，行为不变。
- **教程与文案同步**：在「手势与快捷技巧」目录补充账户多时展开完整账户列表的说明，并同步 README 与 CHANGELOG。

## 实施（改动文件清单）

- 修改：
  - `src/features/transactions/components/RecordKeypad.tsx`：统一生成可选账户集合并传入账户条与弹窗；新增可选 `accountPickerTitle`；接入同场景 `AccountPickerSheet` 与选中回填。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：新增账户溢出检测与「展开」按钮（含无障碍标签与触控热区），保留原横向滚动、边缘遮罩与选中账户自动滚入视野。
  - `src/features/transactions/components/AccountPickerSheet.tsx`：新增可选首位特殊选项与 `expandable` 展开模式，保持既有单段行为为默认值。
  - `app/record.tsx`、`app/repayment.tsx`：按场景传入账户选择弹窗标题。
  - `src/features/onboarding/rules.ts`：新增账户多时展开完整账户列表的手势技巧条目。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步版本 v2.23.0、versionCode 80 与变更说明。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。
- 新增：`docs/changes/0104-record-account-strip-expand.md`。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.0（versionCode=80；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 5.30s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 40s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,041,918` 字节（63.94 MB）。
  - APK SHA-256：`7d4b862f2080a58760e1821e762cb29ad4b668f90c9d70cea5e3982b34da05c9`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='80' versionName='2.23.0'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`）**：
  - 进程取证：`emulator.exe` 与 `qemu-system-x86_64-headless.exe` 命令行均包含 `-no-window -no-audio`；安装 release APK 到隔离 AVD。
  - 初始仅 1 个账户（钱包）时记一笔页账户条只显示账户卡与日期按钮，无「展开」按钮，原布局保持不变。
  - 新增到 5 个账户后打开记一笔：账户条右侧出现「展开全部账户，共 5 个」（bounds `[744,1624][870,1745]`），日期按钮保持 `[881,1624][1049,1745]`；点按后弹出标题「选择账户」，5 个账户按顺序列出且当前账户选中；抓手无障碍描述为「展开至全屏，或向下滑动关闭」。
  - 点按抓手后展开成功，抓手描述变为「收起至半屏，或向下滑动关闭」，列表上移至顶部；点选「其他账户」后弹窗收起，横向账户条自动滚动到「其他账户」且 `selected=true`，展开按钮仍保留。
  - 切换转账页打开展开弹窗：标题为「选择转出账户」，对端账户显示「转入」标记，当前转出账户选中。
  - 信用卡记一笔后进入还款页：5 个资产账户加首位选项共 6 个，展开弹窗标题为「选择付款账户」，首行「无账户支出 / 仅减欠款」可点选；选中后返回「直接还款」页面且「无账户支出」卡片为选中态。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；隔离模拟器层级与真实点击验证了账户较少时不显示入口、多账户溢出时显示入口、弹窗展开/收起、账户选中回填、转账对端角标与还款首位特殊选项。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 得到全黑画面，无法用截图核对像素观感；本轮以 uiautomator 节点层级、无障碍描述、bounds 与真实点按结果验证，建议在实体机复核浅色/深色与窄屏视觉。

## 后续验证建议

1. 在实体机浅色与深色模式下，用 2 个、3 个、10+ 个账户分别打开记一笔，确认按钮仅在溢出时出现，展开弹窗可点抓手/上滑展开并顺畅滚动。
2. 系统字体放大到 140%–200% 时核对「展开」按钮文字、弹窗行高与账户名称截断。
3. 在转账页点选对端账户确认互换，在还款页切换回普通付款账户确认手续费输入框恢复显示。
