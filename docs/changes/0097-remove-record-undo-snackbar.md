# 记一笔与扇形入账后不再弹出撤销条

- **状态**：已执行
- **生效版本**：v2.22.1（Android versionCode 73）
- **影响范围**：记一笔保存反馈、底栏扇形极速入账、首启教程与手势说明、设计护栏
- **前置 / 替代文档**：修订 `docs/design/0002-ux-interaction-guardrails.md` 的全局提示条条款；不改写 `docs/changes/0089-modern-hci-ux-redesign.md` 与 `docs/design/0001-modern-hci-ux-redesign-proposal.md`

## 背景

v2.16.0 起，完整记一笔新建保存和长按「+」扇形松手入账都会在底部弹出 4.5 秒「已记 · 撤销」提示条。日常连续记账时这条提示会挡住刚回到的明细，撤销也不是这条路径上需要的动作。

## 方案

- 新建一笔记账保存成功后直接返回，不再弹出撤销条。成功反馈保留保存时的成功震动，以及回到明细后列表里的新账目。
- 编辑保存仍提示「已保存修改」；勾选继续记账仍提示「已保存，继续记下一笔」。
- 扇形松手入账后只保留轻震和列表刷新，不再弹出同一条撤销提示。
- 快捷卡片 3 秒原地撤销、明细常规删除撤销、账户与分类归档撤销、周期账单入账撤回都不在本次范围内。

## 实施（改动文件清单）

- 修改：`src/features/transactions/components/record-save-feedback.ts`、`app/record.tsx`、`app/(tabs)/_layout.tsx`、`src/features/onboarding/rules.ts`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/design/README.md`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/README.md`、`docs/changes/README.md`
- 新增：`docs/changes/0097-remove-record-undo-snackbar.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.1（versionCode=73；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 419 passed (419)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 55s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,033,718` 字节（63.93 MB）。
  - APK SHA-256：`bf8587058a326531051068a3904f02be1906414ec6470d7824d9439874e89f05`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='73' versionName='2.22.1'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint（零告警）、全量 419 项单测与 Release 正式签名 APK 校验全部通过。记一笔页与扇形入账是否不再弹出撤销条，现有单测无法覆盖界面，需安装后走查。
- **已知限制**：本轮未在实体手机或模拟器上实机点击保存与扇形入账；这是原生页面，浏览器无法打开。

## 后续验证建议

- 安装最新 APK 后确认：完整记一笔保存后直接回到明细且底部没有撤销条；编辑保存与连续记账的短提示仍在；长按「+」扇形松手入账后没有撤销条；快捷卡片 3 秒撤销和明细删除撤销仍可用。
