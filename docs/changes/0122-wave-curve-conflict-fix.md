# 波前幕布推进曲线修正（消除验收与公式冲突）

- **状态**：已执行
- **生效版本**：v2.23.18（Android versionCode 98）
- **影响范围**：仅波前幕布与「今天」按钮的推进时间曲线；波前幕布几何、32dp 羽化带宽、waveDistance 定义、同速 translateX 关系、Today 淡出区间与 3D 门板/状态机均不变
- **前置 / 替代文档**：修正 `docs/changes/0121-exact-exit-and-wavefront-curtain.md` 中 `p_wave=easeOutCubic(p/0.32)` 的推进曲线

## 背景

v2.23.17 实拍复核与计算确认原规格内部存在冲突：

- 按 `p_wave = easeOutCubic(clamp(p/0.32,0,1))`，`p=0.12` 时 `p_wave=0.756`，`translateX=112×0.756≈84.7dp`，Today 左缘 `≈335.4+84.7=420dp` 已完全出屏；羽化带左缘 `≈384dp` 越过第 3 张卡右缘（`≈380dp`），v17 中间帧里 Today 已消失、BankB 完整可见。
- 这与验收要求「`p≈0.12` 与 `p≈0.20` 截图：第 3 张卡右侧为柔和渐变边缘、Today 位于渐变带右侧同步右移」不可能同时成立。

## 方案

- 将推进曲线改为 `p_wave = easeInQuad(clamp(p / 0.32, 0, 1))`（`easeInQuad(t)=t²`，前缓后快，仍保持 `p∈[0,0.32]` 区间与 `p=0.32` 完全滑出屏幕）。
- 其余数学关系全部保持：
  - `waveDistance = fadeWidth(32) + todaySlotWidth + rightPadding` 不变；
  - 幕布与「今天」仍绑定同一 `p_wave` 与同一 `translateX = waveDistance × p_wave`，Today 始终领先羽化带一步；
  - 幕布 `opacity` 恒为 1；
  - 「今天」透明无边框克隆仍在 `p_wave∈[0.55,1]` 按 smoothstep 淡出，`waveTodayFadeStartProgress = 0.32 × sqrt(0.55) ≈ 0.2373`。
- 修正后关键位置：
  - `p=0.12`：`p_wave=0.140625`、`translateX≈15.75dp`，Today 仍基本完整可见，羽化带覆盖第 3 张卡右侧；
  - `p=0.20`：`p_wave=0.390625`、`translateX≈43.75dp`，Today 仍部分可见，羽化带继续向右侧揭开第 3 张卡；
  - `p=0.32`：`p_wave=1`、`translateX=112dp`，羽化带左缘滑出屏幕最右缘。
- `RecordAccountWaveCurtain` 的 `translateX` 插值 easing 改用导出的 `easeInQuad` 函数，确保动画与纯函数/单测完全同源。

## 实施（改动文件清单）

- `src/features/transactions/components/record-account-expand-rules.ts`：新增导出 `easeInQuad`；`waveProgress` 改用 `easeInQuad`；`waveTodayFadeStartProgress` 按 easeInQuad 反解。
- `src/features/transactions/components/RecordAccountWaveCurtain.tsx`：`translateX` 插值 easing 从 `Easing.out(Easing.cubic)` 改为 `easeInQuad`，移除不再使用的 `Easing` 导入。
- `src/features/transactions/components/record-account-expand-rules.test.ts`：新增 `easeInQuad` 与 `p=0.12/0.16/0.20` 的 `waveProgress`/`waveTranslateX` 断言；同步 Today 淡出区间断言。
- 版本与文档：`package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5；临时 AVD `ZeroTallyShot`（`google_apis_playstore/android-37.0/x86_64`，1080×2400，420dpi，只读无头静音，实拍后已删除）。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.18（versionCode=98；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误 0 警告；Vitest `85` 文件 / `433` 用例通过（含 `easeInQuad`、p=0.12/0.16/0.20 的 `waveProgress`/`waveTranslateX` 与 Today 淡出区间断言）。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 4m 17s`；`app-release.apk` 63.97 MB（`67072922` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='98' versionName='2.23.18'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `025993801a2808ffb736eb260c89133851a63726c669252bd7ff866cbfc397eb`。
  - 模拟器实拍（4 个账户：钱包 / BankA / BankB / BankC；按住 `motionevent` 慢速上滑，1640/1620/1600/1580 等步进截帧）：与 v2.23.17 对比，原本提前消失的「今天」现在在早中段帧仍位于屏幕右侧并随幕布同步右移，BankB 右侧由 32dp 羽化带柔和淡出揭开（无垂直硬切边）；输入栏保持原纵坐标渐隐；数字键盘呈均匀纯白半透明淡出且无灰框/白块；符合曲线修正预期的 p≈0.12–0.20 可见性。
- **已知限制**：中间帧 p 值仍按手势位移估算；深色模式未逐帧实拍。
