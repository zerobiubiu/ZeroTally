# 原地展开网格对齐与动画底层修正

- **状态**：已执行
- **生效版本**：v2.23.3（Android versionCode 83）
- **影响范围**：记一笔、负债还款与快捷卡片编辑复用的原地变形账户网格（`RecordAccountGridPanel`、`RecordKeypad`）
- **前置 / 替代文档**：修正 `docs/changes/0106-record-account-grid-in-place-morph.md`（v2.23.2）的网格垂直对齐与展开动画底层显隐

## 背景

评审指出 v2.23.2 原地展开实现中的两处细节问题：

1. `RecordAccountGridPanel` 的滚动内容使用垂直居中，导致 5 个账户时标题与首行卡片之间空出约 140dp，不如顶部对齐直接。
2. `RecordKeypad` 变形动画让正常键盘内容在进度 0.55 就淡出到透明，但此时变形面板只覆盖停靠区约 2/3，底部会短暂露出空白底色。

另外在修掉淡出问题后复测发现：仅在容器上设置 `importantForAccessibility="no-hide-descendants"` 仍可能因视图扁平化而让底层键盘留在无障碍树中，因此改为在展开动画落定、面板已完全覆盖停靠区后再将底层内容设为透明并从无障碍树移除。

## 方案

- **网格顶部对齐**：移除 `RecordAccountGridPanel` 中 `scrollContent` 的 `justifyContent: 'center'`，保留内边距与 `flexGrow: 1`；标题下方常规内边距后紧接首行卡片，多余空间留在面板底部。
- **动画期间保持底层可见**：移除 `normalContentOpacity` 提前淡出插值，展开过程中原输入栏与数字键盘保持不透明，由持续扩大的不透明变形面板按几何覆盖；面板内容仍按进度淡入并轻微上移。
- **落定后隐藏底层**：新增 `gridSettled` 状态，仅在展开动画完成且面板已完全覆盖停靠区后将底层内容设为透明，并配合 `collapsable={false}` 与无障碍隐藏属性从读屏/测试树移除；收起动画一开始即恢复底层可见。
- 其余原地变形、方块网格、选完自动收起、关闭按钮与系统返回键、转账对端角标与还款首位选项保持不变。

## 实施（改动文件清单）

- 修改：
  - `src/features/transactions/components/RecordAccountGridPanel.tsx`：`scrollContent` 改为顶部对齐。
  - `src/features/transactions/components/RecordKeypad.tsx`：移除底层提前淡出；增加 `gridSettled` 落定状态、底层隐藏样式与 `collapsable={false}`。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：版本升至 v2.23.3、versionCode 83。
  - `docs/README.md`、`docs/changes/README.md`：补充本变更文档索引。
- 新增：`docs/changes/0107-record-account-grid-review-fixes.md`。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；Android 模拟器 `Agent_ATD_37`（port 5584，隔离无头静音）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.3（versionCode=83；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`（测试耗时 5.03s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 34s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,040,210` 字节（63.93 MB）。
  - APK SHA-256：`641e8a2e7d68162b48b33c7e15ba3e4721647be0510d9511ca17acc1c949cf8c`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='83' versionName='2.23.3'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5584`，覆盖安装保留 5 账户数据）**：
  - 5 个账户打开记一笔并上滑账户条：面板标题「选择一个账户」bounds `[42,1475][954,1537]`，首行账户卡片 bounds 起点 y=`1579`（与标题底部间距 42px ≈ 16dp，紧贴标题下方），三列 x 起点 `42/381/719`，第二行 y=`1725`；网格顶部对齐、底部留空生效。
  - 展开落定后 dump 中不再出现底层「保存账目」与「选择日期，当前 今天」节点（`hasKeypadSave=false`、`hasDate=false`），无障碍树只保留网格面板节点。
  - 点选「其他账户」：面板自动收起，键盘节点恢复，横向账户条自动滚入并选中「其他账户」（`selected=true`）。
- **验证结论**：版本门禁、类型检查、ESLint、全量 420 项单测、正式签名 Release APK 与校验均通过；模拟器验证了网格顶部对齐、首行紧贴标题、展开落定后底层键盘从无障碍树隐藏、选完自动收起回填。
- **已知限制**：无头 ATD 镜像下 `adb exec-out screencap -p` 仍为全黑，无法逐帧观察动画曲线与像素级视觉效果；本轮以动画完成后的节点层级、bounds 与真实点按结果验证，建议实体机复核展开过程中底层键盘被面板逐步覆盖的观感。

## 后续验证建议

1. 实体机慢速观察上滑展开：底层键盘保持可见直到被面板完全覆盖，不出现空白底色；收起时键盘随面板缩小自然露出。
2. 浅色/深色模式下确认标题与首行卡片间距约 16dp、网格底部留白不显突兀。
3. 用 TalkBack 确认展开后焦点只落在网格卡片与关闭按钮上，收起后焦点回到账户条。
