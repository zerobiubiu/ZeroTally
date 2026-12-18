# 过渡期关闭键帽 elevation 消除阴影重影

- **状态**：已执行
- **生效版本**：v2.23.16（Android versionCode 96）
- **影响范围**：展开/收起过渡期间数字键盘键帽 elevation；收起静止态键盘样式不变
- **前置 / 替代文档**：补强 `docs/changes/0119-record-exit-wave-animation.md` 的数字键盘退场实现

## 背景

v2.23.15 用 `surface` 遮罩替代父级 `opacity` 后，中间帧键帽已不再出现大面积灰框；但键盘外层仍保留 `transform: scale` 动画，而键帽自身带 `theme.elevation.card`。Android 在父级 transform 图层中会单独渲染 elevation 阴影，存在阴影层与白色键面错位形成“灰色外框 + 缩小白色内块”重影的风险。

## 方案

- `RecordKeypadGrid` 新增可选属性 `disableElevation?: boolean`（默认 `false`），所有带 `theme.elevation.card` 的键帽（数字键、运算符键、退格键、左下角副键）在过渡期改为 `!disableElevation && theme.elevation.card`。
- `RecordKeypad` 传入 `disableElevation={gridPhase !== 'closed'}`：仅在展开、按住拖动、弹簧收起等过渡阶段关闭键帽阴影；收起落定后恢复原键盘 elevation。
- 仍保留 `scale 1→0.96` + `surface` 遮罩覆盖动画，非过渡状态视觉不变。

## 实施（改动文件清单）

- `src/features/transactions/components/RecordKeypadGrid.tsx`：新增 `disableElevation` 属性并控制 4 处键帽 elevation。
- `src/features/transactions/components/RecordKeypad.tsx`：按 `gridPhase !== 'closed'` 传入 `disableElevation`。
- `package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.16 / versionCode 96 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5；临时 AVD `ZeroTallyShot`（`google_apis_playstore/android-37.0/x86_64`，1080×2400，420dpi，只读无头静音，验证后已删除）。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.16（versionCode=96；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例全部通过。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 4m 37s`；`app-release.apk` 63.96 MB（`67063246` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='96' versionName='2.23.16'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `c1b676e50cb0605e6a13a261c31de3c4a00424702c567122f2e26880aecaf304`。
  - 模拟器实拍（4 个账户：钱包 / BankA / BankB / BankC；`input motionevent` 按住慢速上滑至 p≈0.15–0.25 截取 1610/1570/1530/1500 帧）：键帽过渡期无 elevation 阴影层，呈纯白矩形面按 `surface` 遮罩均匀淡出，未见灰色外框或缩小白色内块重影；备注/金额原地淡出、横滑条左缘已出现面板灰过渡且右缘渐隐与「今天」保持静止。
- **已知限制**：深色模式未逐帧实拍；收起静止态 elevation 恢复未单独截对比图，仅由 `gridPhase !== 'closed'` 条件与 UI 冒烟确认正常。
