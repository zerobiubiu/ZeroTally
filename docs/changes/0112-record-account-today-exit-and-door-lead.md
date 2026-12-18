# 「今天」按钮退场提速与门板提前进场

- **状态**：已执行
- **生效版本**：v2.23.8（Android versionCode 88）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 继续展开中间帧衔接、规则单测与文档
- **前置 / 替代文档**：微调 `docs/changes/0111-record-account-3d-door-midframe-tuning.md`（v2.23.7）的今天按钮退场区间与门板进场起点；不改变状态机与核心架构

## 背景

实机录屏逐帧验收确认上一轮 3 个中间帧问题已全部解决，最后发现两处极细微衔接可优化：

1. 展开前段右侧裁切扩张快于「今天」按钮右移，半透明日期按钮会短暂压在刚露出的首行第 3 张卡右侧。
2. 慢速跟手拖拽至键盘退尽后，门板因进场起点 `0.18` 略晚半拍才显现，中间出现短暂空白。

## 方案

### 1. 「今天」按钮同步提速退场

- 新增规则常量 `ACCOUNT_TODAY_BUTTON_PROGRESS_END = 0.24`、`ACCOUNT_TODAY_BUTTON_TRANSLATE_X = 64` 与 `todayButtonOutgoingProgress(progress)`。
- `RecordKeypadAccountStrip` 中日期按钮的 `translateX` 与 `opacity` 插值区间由 `[0, 0.45]`（56dp）调整为 `[0, 0.24]`（64dp），仍使用 `easeOutCubic`。
- 日期按钮在 `p=0.24` 前已完全透明并右移出可视区域；备注/金额栏仍使用同一 `[0, 0.24]` 节奏，数字键盘保持原 `[0, 0.45]` 节奏不变。

### 2. 门板进场起点提前与淡入提速

- `ACCOUNT_DOOR_PROGRESS_START` 由 `0.18` 提前至 `0.12`，线性进度公式为 `p_door = clamp((p - 0.12) / 0.88, 0, 1)`，`theta = (1 - p_door) × 90°`。
- `ACCOUNT_DOOR_OPACITY_END` 由 `0.22` 调整为 `0.14`，透明度改为 `clamp(p_door / 0.14, 0, 1)`，在 `p=0.2432` 前完成淡入。
- 门板顶边铰链跟随、线性垂落、投影补偿与 `stiffness 210 / damping 25 / mass 1.0` 弹簧参数均保持不变。

## 实施（改动文件清单）

- 新增：
  - `docs/changes/0112-record-account-today-exit-and-door-lead.md`（本文件）。
- 修改：
  - `src/features/transactions/components/record-account-expand-rules.ts`：新增今天按钮退场常量与 `todayButtonOutgoingProgress`；更新门板起始进度与透明度终点常量。
  - `src/features/transactions/components/record-account-expand-rules.test.ts`：补充今天按钮退场断言、更新门板起点与透明度区间断言（保持 10 个用例）。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：日期按钮退场插值改用 `[0, 0.24]` 与 `64dp`。
  - `README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步版本 v2.23.8 / versionCode 88。
  - `docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`：补充本变更索引与核心规则描述。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；临时完整系统镜像无头静音模拟器 `ZeroTally_Verify`（`google_apis_playstore` Android 37 x86_64，1080×2400 / 420dpi，`swiftshader_indirect`）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.8（versionCode=88；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 85 passed (85)`、`Tests 430 passed (430)`（耗时 3.78s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 4m 38s`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`67,064,318` 字节（63.96 MB），SHA-256 `2b23aaf365737bba71de8be15e1e703f112bdadba23454a670fa315a4d0ad68d`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='88' versionName='2.23.8'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`application-label:'ZeroTally'`，`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5554`，构造 8 个测试账户）**：
  - 按住拖动约 `p≈0.16` 中间帧截图：备注与金额已近乎完全淡出并上移，右侧「今天」按钮已右移出视野且完全透明，首行第 3 张卡 `Bank02` 完整露出，无叠字；门板较薄一层已在锚定首行下方提前显现。
  - 按住拖动约 `p≈0.20` 中间帧截图：备注与日期文字完全消失，门板已经可见（`p_door≈0.09`、透明度约 0.65），铰链紧贴首行底边（固定 8dp 间距），慢拖过程不再出现空白断层。
  - 按住拖动约 `p≈0.30` 中间帧截图：门板呈上窄下宽透视且已露出两行卡片，无首行叠压、无日期残影；松手吸附展开后点击上方空白可正常收起。
- **已知限制**：中间帧通过 `adb shell input motionevent` 按住并截屏（按手势激活阈值校准进度），非逐帧录屏；未逐一导航快捷卡片编辑页与还款页。
