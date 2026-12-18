# 3D 仓库门中间帧铰链、备注退场与线性垂落微调

- **状态**：已执行
- **生效版本**：v2.23.7（Android versionCode 87）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 原地展开中间帧与松手吸附手感、规则单测与文档
- **前置 / 替代文档**：微调 `docs/changes/0110-record-account-3d-door-morph.md`（v2.23.6）中的门板容器顶边、备注/金额栏退场节奏与 3D 垂落曲线；不改变 v2.23.6 的状态机、核心架构与手势仲裁

## 背景

实机录屏逐帧验收确认 3D 仓库门透视与横滑置顶联动效果良好，但发现三处中间帧细节需要精准修正：

1. 展开约 0.30 进度与收起中段，门板容器顶部写死在最终态 `doorTop = rowHeight + 8`，锚定首行尚未完全上移时，第 2 行卡片会向上叠压首行卡片下半截。
2. 备注/金额栏与键盘共用 `p∈[0,0.45]` 的退场节奏，淡出中的「点此输入备注…」文字短暂停留在正在上移的首行卡片文字上方，形成叠字重影。
3. 松手弹簧本身已是先快后慢曲线，门板角度再叠加 `p_door` 的 `easeOutCubic` 形成双重缓动，导致 `90°→20°` 透视阶段压缩在约 150ms 内一闪而过。

## 方案

### 1. 门板顶边铰链实时跟随锚定首行

- 纯规则新增 `doorPanelTopAt(progress, anchorSourceTopY, rowHeight, gap)`：
  - `currentAnchorY(p) = anchorSourceTopY × (1 - anchorProgress(p))`
  - `doorTop(p) = currentAnchorY(p) + rowHeight + gap`
  - 其中 `anchorProgress(p) = easeOutCubic(clamp(p / 0.70))` 与锚定首行卡片 `top` 插值完全同源；`p ≥ 0.70` 后稳定在最终 `doorTop = rowHeight + 8`。
- `ExpandDoorPanel` 进度监听同时计算 `pose` 与 `top`，以同一 state 帧提交，门板顶边在展开与收起全程紧贴首行底边；滚动内容高度上限同步纳入初始铰链位置 `anchorSourceTopY + rowHeight + gap + doorHeight`，避免长网格时早期门板被滚动容器裁切。

### 2. 备注/金额栏独立提速退场

- 新增 `ACCOUNT_INPUT_BAR_PROGRESS_END = 0.24`、`ACCOUNT_INPUT_BAR_TRANSLATE_Y = -36` 与 `inputBarOutgoingProgress(progress)`。
- `RecordKeypad` 中备注与金额栏改为 `inputRange [0, 0.24]`、`translateY [0, -36dp]`、`opacity [1, 0]`、`easeOutCubic`；在锚定首行进入备注栏原区域前已完全透明。
- 「今天」日期按钮（右移 56dp）与数字键盘（下沉 72dp）继续使用 `p∈[0,0.45]` 的原节奏与曲线，未改动。

### 3. 门板线性垂落与更润的松手弹簧

- `doorProgress(progress)` 由 `easeOutCubic(clamp((p - 0.18) / 0.82))` 改为线性 `clamp((p - 0.18) / 0.82, 0, 1)`；`theta = (1 - p_door) × 90°`，仅由弹簧动画提供物理缓动。
- 展开/收起吸附弹簧参数由 `stiffness 260 / damping 28 / mass 0.9` 调整为 `stiffness 210 / damping 25 / mass 1.0`；减弱动态效果 120ms timing 保持不变。

## 实施（改动文件清单）

- 新增：
  - `docs/changes/0111-record-account-3d-door-midframe-tuning.md`（本文件）。
- 修改：
  - `src/features/transactions/components/record-account-expand-rules.ts`：新增 `ACCOUNT_INPUT_BAR_PROGRESS_END`、`ACCOUNT_INPUT_BAR_TRANSLATE_Y`、`inputBarOutgoingProgress`、`doorPanelTopAt`；`doorProgress` 改线性。
  - `src/features/transactions/components/record-account-expand-rules.test.ts`：更新备注栏/门板进度断言，新增铰链跟随与不叠压用例（共 10 个用例）。
  - `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：`ExpandDoorPanel` 接收 `anchorSourceTopY / rowHeight / gap` 并逐帧计算铰链顶部；滚动内容高度纳入初始门板底边。
  - `src/features/transactions/components/RecordKeypad.tsx`：备注/金额栏退场区间改为 `[0, 0.24]`、上移 `-36dp`。
  - `src/features/transactions/components/useRecordAccountGridExpansion.ts`：松手吸附弹簧改为 `210 / 25 / 1.0`。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步版本 v2.23.7 / versionCode 87 与描述。
  - `docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`：补充本变更索引与核心规则描述。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；临时完整系统镜像无头静音模拟器 `ZeroTally_Verify`（`google_apis_playstore` Android 37 x86_64，1080×2400 / 420dpi，`swiftshader_indirect`）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.7（versionCode=87；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 85 passed (85)`、`Tests 430 passed (430)`（耗时 3.61s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 3m 55s`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`67,062,530` 字节（63.96 MB），SHA-256 `463437b56184e105027339dd41ebdc928bffef7d6ff88ae362c16df08add37cd`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='87' versionName='2.23.7'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`application-label:'ZeroTally'`，`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5554`，构造 8 个测试账户）**：
  - 按住拖动 `p≈0.16` 中间帧截图：备注栏「点此输入备注…」与金额已基本透明并上移，位于首行卡片上方，未出现文字叠压；日期与数字键盘仍在原退场节奏中。
  - 按住拖动 `p≈0.30` 中间帧截图：备注文字完全消失；门板顶边紧贴锚定首行底边（留固定 8dp 间距），第 2 行卡片不再向上叠压首行；门板因线性角度处于较收拢的透视状态。
  - 按住拖动 `p≈0.50` 中间帧截图：门板呈清晰的上窄下宽透视与顶部渐变暗影，门板铰链仍紧贴首行底边，无重叠；松手按弹簧吸附完整展开（`p>0.35`）。
  - 展开态向下拖动网格可正常收起并卸载叠加层；展开终态与横向滚动、选户路径未受本次微调影响。
- **已知限制**：本次视觉取证聚焦三个中间帧与终态/收起回归，未再逐一导航快捷卡片编辑页与还款页；中间帧通过 `adb shell input motionevent` 按住并截屏，非逐帧录屏。
