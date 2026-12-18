# 账户条锚定首行与 3D 仓库门原地展开

- **状态**：已执行
- **生效版本**：v2.23.6（Android versionCode 86）
- **影响范围**：记一笔（支出/收入/转账）、负债还款、快捷卡片编辑复用的 `RecordKeypad` 停靠区与账户网格展开交互、手势技巧目录、README 与变更日志
- **前置 / 替代文档**：替代 `docs/changes/0109-record-account-grid-gesture-morph.md`（v2.23.5）的整面板 `top/height` 变形方案；保留无标题栏/无关闭叉号、点击上方空白收起、复用横向账户小卡片网格，以及 `docs/changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md`、`docs/changes/0021-account-strip-edge-fade-mask.md`、`docs/changes/0083-record-keypad-account-logos.md` 的横向账户条基础交互

## 背景

v2.23.5 虽已实现手势驱动、可打断的原地展开，但仍只是把整个网格面板从账户条矩形放大到停靠区。用户给出了完整的交互与几何方案：需要把界面分为静止顶层、周边退场层、账户横滑层与展开网格层，以视口中心连续 3 张卡作为锚定首行原地承接，其余卡片组成正面朝上的 3D「仓库门」面板绕顶部中心从 90° 垂落，配合周边控件上下分流褪去、边缘卡片淡出、3D 暗影以及完整的手势仲裁与吸附加成。

## 关键设计与坐标计算

### 1. 状态机与手势仲裁

- 阶段 `closed → open → closing → closed`；统一进度 `p∈[0,1]` 由 `Animated.Value` 承载。
- 账户条 RNGH Pan：`activeOffsetY: [-8, 9999]`、`failOffsetX: [-8, 8]`。垂直上滑超过 8dp 才激活展开，横向超过 8dp 立即让位给横向 `ScrollView`。
- 上滑 `onUpdate`：`p = clamp(dragStart + upDistance / dragDistance)`，`dragDistance = max(140dp, 50% × 停靠区高度)`。
- 松手：`velocityY < -420` 展开、`> 420` 收起，否则 `p > 0.35` 展开；`Animated.spring(stiffness 260 / damping 28 / mass 0.9 / overshootClamping)` 从当前进度继续吸附；减弱动态效果时改 120ms timing。
- 展开态网格下滑：`activeOffsetY: [10, 9999]`、`failOffsetX: [-16, 16]`，向下拖动按 `p = clamp(dragStart - downDistance / dragDistance)` 反向回缩；滚动内容仅滚到顶部时允许下滑收起（`useSimultaneousGestures` 与原生滚动协同）。
- 任何时刻点击上方静止区/顶栏/空白、点选账户或按 Android 返回键都执行 `stopAnimation()` 并从当前进度反向吸附到 0；点选后回填账户、触发选择震动，由横向账户条 `ensureSelectedAccountVisible` 自动把新选中卡滚入视野。

### 2. 锚定首行与门板坐标计划

- 手势激活瞬间对横滑条做快照：`sourceCard = { id, x: wrap.x + layout.x - scrollX, y: wrap.y + layout.y, width, height }`（父级叠加账户条相对停靠区的 `stripX/stripY` 转为停靠区坐标）。不重置横向滚动位置。
- 在有序卡片中滑选连续 3 张窗口，使窗口视觉跨度中心 `(first.x + last.x + last.width)/2` 最接近视口中心 `viewportLeft + viewportWidth/2`；其余卡片按原顺序进入 `doorCards`。
- 3 列网格：`edgePadding = 16dp`、`gap = 8dp`、`targetCardWidth = (dockWidth - 2×16 - 2×8) / 3`；行高取快照卡片最大高度（最低 46dp）。
- 锚定首行目标：`x = 16 + col × (targetCardWidth + 8)`、`y = 0`、`width = targetCardWidth`。
- 门板：`doorTop = rowHeight + 8`，门板内卡片目标 `x = 16 + col × (targetCardWidth + 8)`、`y = row × (rowHeight + 8)`，`doorHeight = rows × rowHeight + (rows - 1) × 8`。
- 锚定首行与右侧裁切宽度按 `p_anchor = easeOutCubic(clamp(p / 0.70))` 从横滑原始坐标插值到目标 3 列坐标；裁切宽度由 `viewportWidth` 插值到 `dockWidth`（解除日期按钮方向裁切）。原横向条中锚定卡立即隐藏、非锚定卡在 `p∈[0,0.18]` 内整体淡出，避免重影。

### 3. 周边控件退场

`p_out = easeOutCubic(clamp(p / 0.45))`：

- 备注与金额栏：`translateY = -28dp × p_out`，`opacity = 1 - p_out`。
- 右侧「今天」日期按钮：`translateX = 56dp × p_out`，`opacity = 1 - p_out`。
- 底部数字键盘：`translateY = 72dp × p_out`，`opacity = 1 - p_out`。
- 停靠区白底背景在 `p∈[0,0.45]` 内 easeOutCubic 淡入；进入展开阶段后底层正常键盘禁用交互并从无障碍树隐藏，落定后隐藏底层透明度。

### 4. 3D 仓库门几何与 Android 渲染校准

- 目标姿态（纯函数 `computeDoorPose`）：`p_door = easeOutCubic(clamp((p - 0.18) / 0.82))`，`θ = (1 - p_door) × 90°`，目标变换为顶部中心原点下的 `translateZ(-H·sinθ) · rotateX(+θ)`（`perspective: 1000`、`transform-origin: 50% 0%`）。
  - 顶边 `(0,0)` 旋转后保持 `y=0`，平移后 `z = -H·sinθ`，从 `-H` 沿顶部导轨滑回 `0`；
  - 底边 `(0,H)` 旋转后 `y=H·cosθ`、`z=H·sinθ`，再平移 `-H·sinθ` 后 `z≡0`，始终贴合屏幕平面。
  - 透明度在 `p_door∈[0,0.22]` 内线性淡入；暗影遮罩透明度 `0.24 × sinθ`；暗影为自上而下的主题暗色渐变。
- **Android Fabric 实际限制**：RN 0.88 Android Fabric 的已处理 transform 解析把 `translate` 限定为 2 元，且原生 `BaseViewManager` 分解矩阵时不应用 `translateZ`；同时 `AnimatedTransform` 在静态项与嵌套动画项混排时存在取值错位。
- **等效投影校准**：门板改用 `rotateX(+θ)` + `perspective(1000)` + 绕顶部中心的统一 2D 缩放 `q = 1 - H·sinθ / 1000`，Fabric 操作顺序为 `scale(q) → perspective(1000) → rotateX(θ)`，`transform-origin: ['50%', 0, 0]`。该投影与目标变换在底边与顶边完全对齐：
  - 底边经透视后的放大倍数 `1 / (1 - H·sinθ / 1000)` 被 `q` 精确抵消 → 底边宽度恢复满宽 `W`、`y = H·cosθ`；
  - 顶边 `y=0`，宽度收窄为 `q·W`，保持近大远小的仓库门透视；
  - 面板不向前突出屏幕、不越过首行遮挡顶部分类区。
- 门板姿态由独立 `ExpandDoorPanel` 通过进度监听计算并写入静态 transform，仅重渲染面板包装层；卡片子节点保持引用稳定，避免每帧重渲染全部卡片。
- 规则函数 `computeDoorPose` 与 `doorProjectionCompensation` 均有无网络依赖的 Vitest 单测覆盖几何不变量、衰减曲线与补偿投影。

## 实施（改动文件清单）

- 新增：
  - `src/features/transactions/components/record-account-expand-rules.ts`：锚定选择、坐标计划、分段进度、门板姿态与 2D 补偿投影纯规则。
  - `src/features/transactions/components/record-account-expand-rules.test.ts`：9 个规则单测（锚定选窗、3 列网格坐标、门板几何不变量、透明度/暗影/补偿投影）。
  - `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：停靠区内展开叠加层（背景、3D 门板、锚定首行、滚动与下滑收起手势、卡片复用）。
  - `src/features/transactions/components/useRecordAccountGridExpansion.ts`：展开阶段状态机、快照转计划、拖拽跟手、弹簧吸附、返回键/外部收起/可见性同步。
- 修改：
  - `src/features/transactions/components/RecordKeypad.tsx`：接入展开状态机 Hook、周边退场 Animated 包装、展开叠加层与宿主顶栏收起接口。
  - `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：手势激活回传卡片视口快照；方向锁 8dp；锚定卡隐藏、非锚定卡 18% 淡出与日期按钮退场动画。
  - `app/record.tsx`、`src/features/quick-record/components/QuickTemplateComposerContent.tsx`：展开态用透明 `Pressable` 覆盖顶部静止区（含顶栏），点击只收起账户网格而不会切换收支类型或触发其他顶栏按钮。
  - `src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`：同步手势文案与版本 v2.23.6 / versionCode 86。
  - `docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`：补充文档索引与核心规则归属。
- 删除：
  - `src/features/transactions/components/RecordAccountGridPanel.tsx`（旧抽屉面板，已由 `RecordAccountExpandOverlay.tsx` 替代）。

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK Build-Tools 37.0.0；Android Studio JBR；`signing.local.json`（Alias `zerotally-release`）；临时完整系统镜像无头静音模拟器 `ZeroTally_Verify`（`system-images;android-37.0;google_apis_playstore;x86_64`，1080×2400 / 420dpi，`-no-window -no-audio -gpu swiftshader_indirect`）。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.23.6（versionCode=86；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 85 passed (85)`、`Tests 429 passed (429)`（耗时 3.73s）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 4m 39s`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`67,056,938` 字节（63.95 MB），SHA-256 `b732f2917ff0fc6cc1acfed7228633a6c208add26ba11715ff87effa4e533a42`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='86' versionName='2.23.6'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`application-label:'ZeroTally'`，`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 = `true`，1 个签名者；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **模拟器真实 UI 验证（仅操作 `emulator-5554`，构造 12 个测试账户）**：
  - 横向滑动仍正常滚动账户条，不误触展开；滚动后上滑，锚定首行准确对应当前视口中心连续 3 张卡（如 `Bank05 / Bank06 / Bank07`），门板按原顺序收纳其余 9 张（含锚定窗口之前的 `钱包 / Bank01 / Bank02 / Bank03 / Bank04`）。
  - 按住拖动 `p≈0.07` 抓拍：锚定首行在原横滑坐标无缝承接、无重影，备注栏/日期/键盘保持原位。
  - 按住拖动 `p≈0.30` 抓拍：锚定首行已按 easeOutCubic 上移并接近撑满 3 列，门板呈上窄下宽透视并带自上而下暗影，周边键盘与备注淡出；松手因 `p < 0.35` 回弹关闭。
  - 完整上滑展开：12 张卡片落定为 3 列全宽网格（卡片 `x=42..360 / 381..699 / 720..1038` px，对应 16dp 边距、121dp 列宽、8dp 间距），点击门板卡片 `Bank05` / `Bank01` 均自动收起并选中，横向条自动滚动到新选中卡附近可见。
  - 展开态在网格上向下拖动：收起并保留原选中卡；点击分类区域空白与顶栏「收入」静止区：均收起网格且收支类型保持「支出」不变；按 Android 返回键仅收起网格、不退出记一笔页面。
  - 深色模式下展开态卡片、背景、强调色与暗影均正常可读。
- **已知限制**：快捷卡片编辑页与负债还款页复用同一 `RecordKeypad` / 展开叠加层，本次未在两页逐一导航点选（共享路径由类型检查、全量单测与记一笔页实机验证覆盖）；无头 ATD 镜像截图全黑，本次视觉取证使用临时完整 `google_apis_playstore` 系统镜像 AVD；中间态截图通过 `adb shell input motionevent` 按住并截屏取得，非视频逐帧录制。
