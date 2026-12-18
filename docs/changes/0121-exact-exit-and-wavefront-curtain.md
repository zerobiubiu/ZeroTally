# 精确退场节奏与波前羽化幕布重构

- **状态**：已执行
- **生效版本**：v2.23.17（Android versionCode 97）
- **影响范围**：记一笔账户展开过程中备注/金额、数字键盘退场动画，首行锚定卡裁切与右侧「今天」/渐隐遮罩接管；保留展开后 3 列 UI、状态机、门板铰链与 3D 仓库门几何
- **前置 / 替代文档**：替代 `docs/changes/0119-record-exit-wave-animation.md` 的退场与海浪方案、`docs/changes/0120-keypad-elevation-during-transition.md` 的键盘动画实现

## 背景

实机录屏与中间帧验收发现 3 处未达预期：输入栏需严格原位纯淡出；数字键盘需根治 Android 渐隐灰框偏色并按更深景深退场；首行硬矩形宽度裁切导致第 3 卡垂直硬边与「今天」白块撤出，需要统一向右推进的羽化波前幕布。

## 方案

1. **备注/金额严格原位渐隐**：`ACCOUNT_INPUT_BAR_PROGRESS_END = 0.22`；删除任何位移，透明度 `1 - easeOutCubic(clamp(p/0.22,0,1))`，与标题 `p∈[0.22,0.55]` 衔接。
2. **数字键盘离屏合成 + 景深微缩**：
   - 动画包装 `Animated.View` 开启 `needsOffscreenAlphaCompositing`，过渡期（`gridPhase !== 'closed'`）开启 `renderToHardwareTextureAndroid` 并关闭全部键帽 `theme.elevation.card`；
   - `p_key = easeOutCubic(clamp(p/0.30,0,1))`：`scale = 1 - 0.06*p_key`、`translateY = 14*p_key`、`opacity = 1 - p_key`；新增纯函数 `keypadExitProgress/Scale/TranslateY/Opacity` 与常量单测。
3. **波前幕布（Wavefront Curtain）**：
   - 移除 `anchorClip` 的插值 `width` 与 `overflow:'hidden'`，锚定 3 张卡片完整渲染（宽度固定为停靠宽度）；
   - 新增 `RecordAccountWaveCurtain`：左侧 `32dp` 水平渐变（`transparent → surfaceRaised`）+ 右侧实色 `surfaceRaised` 遮蔽至屏幕右缘，`opacity` 恒为 1；`p_wave = easeOutCubic(clamp(p/0.32,0,1))`，`waveDistance = fadeWidth + todaySlotWidth + rightPadding`，幕布 `translateX = waveDistance * p_wave`；`p_wave=1` 时羽化带左缘滑出屏幕最右缘，整行无遮挡；
   - 新增共享 `RecordKeypadTodayCard`（横滑条可点击卡 / 叠加层透明底无边框克隆）；横滑条在叠加层激活时通过 `suppressRightChrome` 以 `opacity:0` 隐藏原静止右缘渐隐与「今天」但保持槽位布局，叠加层克隆像素对齐接管；
   - `RecordKeypadAccountStrip` 在拖拽激活快照中携带实测 `todaySlot` 布局，状态机换算为停靠区坐标写入 `AccountExpandPlan.todaySlot`；
   - 「今天」克隆绑定同一 `p_wave` 与同一 `translateX`，始终领先羽化波前一步，仅在 `p_wave∈[0.55,1.0]` 内以 smoothstep 柔和淡出至 0，且透明背景无可见外框；
   - 删除旧 `RecordAccountStripWave.tsx` 与旧 `stripWave*` 纯函数。

## 实施（改动文件清单）

- `src/features/transactions/components/record-account-expand-rules.ts` / `record-account-expand-rules.test.ts`：输入栏 0.22、键盘 0.30 常量/纯函数、波前幕布 `waveProgress/waveDistance/waveTranslateX/waveTodayOpacity` 等与单测；`AccountStripViewportSnapshot.todaySlot`、`AccountExpandPlan.todaySlot`。
- `src/features/transactions/components/RecordKeypad.tsx`：输入栏仅透明度；键盘容器离屏合成 + 硬件纹理 + 缩放/14dp 下沉/透明度插值；传递 `suppressRightChrome`、`occurredOn`、`hideDateButton`。
- `src/features/transactions/components/RecordKeypadGrid.tsx`：过渡期 `disableElevation`（上一版本已加，本版继续配合离屏合成使用）。
- `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：共享 `RecordKeypadTodayCard`；实测 `todaySlot`；`suppressRightChrome` 隐藏原静止右渐隐与今天按钮并保持槽位。
- `src/features/transactions/components/RecordKeypadTodayCard.tsx`（新增）：静态卡与透明克隆共用。
- `src/features/transactions/components/RecordAccountWaveCurtain.tsx`（新增）：波前羽化幕布 + 同步领跑 Today。
- `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：移除硬裁切；接入波前幕布；接收 `occurredOn/hideDateButton`。
- `src/features/transactions/components/useRecordAccountGridExpansion.ts`：把 `todaySlot` 换算到停靠区并写入计划。
- `src/features/transactions/components/RecordAccountStripWave.tsx`：删除。
- 版本与文档：`package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5；临时 AVD `ZeroTallyShot`（`google_apis_playstore/android-37.0/x86_64`，1080×2400，420dpi，只读无头静音，实拍后已删除）。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.17（versionCode=97；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误 0 警告；Vitest `85` 文件 / `433` 用例全部通过（含输入 0.22、键盘 0.30、波前距离/位移/今天淡出等断言）。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 49s`；`app-release.apk` 63.96 MB（`67067242` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='97' versionName='2.23.17'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `16f62c2b19a4208d7db01d1d61cf20efa804e34ca34ed7b8cabbc9dd0f4ec638`。
  - 模拟器实拍（4 个账户：钱包 / BankA / BankB / BankC；`input motionevent` 按住慢速上滑，以 1640/1620/1600/1570 等坐标步进截帧）：
    - 早期帧（p≈0.02）：横滑条右缘渐隐被叠加层幕布接管，BankB 右侧呈柔和渐变淡出而非垂直硬切；「今天」透明无边框克隆位于波前右侧同步右移，无白色方块/圆角外框。
    - 中段帧（p≈0.08–0.15）：锚定 3 卡完整渲染无裁切竖边；备注/金额保持原纵坐标仅透明度降低；数字键盘整体均匀变淡并轻微内缩（无灰框、无缩小白色内块重影）；「今天」随幕布同速右撤并淡出。
    - 后段帧：「选择账户」在备注清空后淡入，无叠字；门板与 3 列网格保持原样式。
- **已知限制**：中间帧的 p 值按 `motionevent` 位移/拖拽距离估算，未逐帧读取内部 Animated.Value；纯函数区间与曲线均由 Vitest 断言覆盖。深色模式未逐帧实拍。
