# 按历史提交校正收起态选中高亮色与日期按钮边框

- **状态**：已执行
- **生效版本**：v2.23.12（Android versionCode 92）
- **影响范围**：仅展开前收起态横向账户条选中高亮色与日期按钮边框写法；展开层及 3D 门板不变
- **前置 / 替代文档**：修正 `docs/changes/0115-restore-pre-expand-keypad-ui.md` 中凭印象恢复的选中色组与边框细节

## 背景

v2.23.11 恢复展开前键盘时，`accountHighlightTone` 的配色是自行推测的 `expense / income / transfer / action` 四档，且默认 `action` 底色使用了 `actionSurface`。复核要求不得猜测，需以 Git 历史提交为准取回原文。

## 核查结果（`git show HEAD` 对比）

- 原始 `RecordKeypadAccountStrip.tsx` 中 `accountHighlightTone` 只有两档：`action` 与 `transfer`。
  - `transfer`：`border: transfer`、`bg: transferSubtle`、`text: transferTextOnSubtle`。
  - 默认 `action`：`border: action`、`bg: actionSubtle`、`text: actionTextOnSubtle`（不是 `actionSurface`）。
- 原始 `RecordKeypad.tsx` 默认 `accountHighlightTone = 'action'` 并透传给横滑条。
- 原始 `app/record.tsx` 传参为 `accountHighlightTone={txType === 'transfer' && activeTransferSlot === 'target' ? 'transfer' : 'action'}`。
- 原始 `styles.dateCard` 内固定 `borderWidth: 1`，inline 仅设置 `borderColor`，无 inline `borderWidth` 覆盖。
- 原始 `RecordKeypadAccountCard.tsx` 与新增的 `RecordKeypadStripAccountCard.tsx` 逐段比对，除为展开变形追加的可选 `style` / `accessibilityHint` 与组件重命名外，所有视觉样式与文案逻辑一致。

## 实施（改动文件清单）

- `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：`AccountHighlightTone` 收敛为 `'action' | 'transfer'`；`chipColors` 恢复为仅 `transfer` 与默认 `action` 两分支，默认浅底改回 `actionSubtle`；`dateCard` 恢复内联样式层 `borderWidth: 1` 并移除 `borderWidth` inline 覆盖。
- `src/features/transactions/components/RecordKeypad.tsx`：`accountHighlightTone` 默认 `'action'`，移除按 `txType` 自行推导的逻辑，直接透传给横滑条。
- `app/record.tsx`：恢复 `txType === 'transfer' && activeTransferSlot === 'target' ? 'transfer' : 'action'`。
- `package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.12 / versionCode 92 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5。
- **验证命令与实际输出**
  - `git show HEAD:src/features/transactions/components/RecordKeypadAccountStrip.tsx` / `RecordKeypad.tsx` / `app/record.tsx` / `RecordKeypadAccountCard.tsx`：逐行核对旧选中色、默认值、传参表达式与日期按钮边框，按原文修正。
  - `bun run verify`：`版本校验通过：v2.23.12（versionCode=92；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例全部通过。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 43s`；`app-release.apk` 63.96 MB（`67063602` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='92' versionName='2.23.12'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `974210edc19795c8640fe4e77ec0b695529865e6a6e2b5ca0e43b1490379ea73`。
  - 模拟器实装冒烟：`Agent_ATD_37`（端口 5584，只读无头静音）安装 v2.23.12 成功并启动；通过首启后进入记一笔，收起态 `uiautomator` 取证 `钱包，当前余额 ¥0.00 [32,1623][326,1748]`（高 125px ≈ 47.6dp 选中态）、`选择日期，当前 今天 [881,1625][1049,1746]`（高 121px ≈ 46.1dp），原键盘布局尺寸保持正常。
- **已知限制**：`Agent_ATD_37` 无头模拟器 `screencap` 全黑，选中态配色以源码与 Git 历史原文一致性核对为准，未做像素级截图比对。
