# 计算键盘保存直接按算式结果入账

- **状态**：已执行
- **生效版本**：v2.22.3（Android versionCode 75）
- **影响范围**：记一笔、还款、快捷模板、批量记账与平账的计算键盘主按钮
- **前置 / 替代文档**：无

## 背景

金额键盘在检测到加减算式时，会把右下角主按钮从「保存 / 下一笔 / 确认」换成「=」。用户必须先按等号把算式收成一个数，再按一次才能入账。保存路径本身已经会把表达式求成整数分，这一步只是多按一次。

## 方案

- 主按钮不再切换成等号。记一笔、还款和快捷模板始终显示「保存」，再记同样直接保存。
- 批量记账的「下一笔」沿用原有落行求值，一次按键就按结果落行并新增继承行。
- 平账「确认」直接使用已求值的目标金额。
- 输入过程中的结果预览保留。结果不大于 0、超出上限或平账差额为 0 时，仍按原校验提示，不入账。

## 实施（改动文件清单）

- 修改：`src/features/transactions/components/RecordKeypad.tsx`、`src/features/transactions/components/RecordKeypadGrid.tsx`、`src/features/transactions/components/useRecordFormHandlers.ts`、`src/features/transactions/components/BatchKeypadGrid.tsx`、`src/features/transactions/components/BatchEditorDock.tsx`、`src/features/accounts/components/SettleBalanceKeypad.tsx`、`src/features/accounts/components/SettleBalanceSheet.tsx`、`src/features/quick-record/components/QuickTemplateComposerContent.tsx`、`src/features/onboarding/rules.ts`、`app/record.tsx`、`app/repayment.tsx`、`app/batch-record.tsx`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/README.md`、`docs/changes/README.md`
- 新增：`docs/changes/0099-save-evaluates-keypad-expression.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.3（versionCode=75；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 419 passed (419)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 12s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,031,478` 字节（63.93 MB）。
  - APK SHA-256：`2574b37ae4974b78841746b9a0080ef2609607f08b19aa78da5e4877163f991d`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='75' versionName='2.22.3'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 419 项单测与 Release 正式签名 APK 校验通过。保存是否直接按算式入账，现有单测覆盖求值规则，未在真机上点按键盘。
- **已知限制**：本轮未在实体手机上输入算式后直接点保存。

## 后续验证建议

- 记一笔输入 `12+3.5` 后直接点保存，入账金额应为 15.50 元；点再记同样按结果入账并留在记账页。
- 结果为 0 或负数时不入账，并提示金额须大于 0。
- 批量记账点「下一笔」、平账点「确认」时，算式同样直接按结果处理。
