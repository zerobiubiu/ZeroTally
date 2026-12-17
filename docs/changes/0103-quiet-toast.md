# 提示改成底栏上方的圆角短条

- **状态**：已执行
- **生效版本**：v2.22.7（Android versionCode 79）
- **影响范围**：删除、归档等短暂提示的外观
- **前置 / 替代文档**：收束 `docs/changes/0102-toast-not-covered-by-tab-bar.md` 的通栏外观，并修订 `docs/design/0002-ux-interaction-guardrails.md` 的提示条条款

## 背景

撤销提示抬到底栏上方之后，做成了铺满屏宽的深色通栏，左侧还有倒计时圆环和关闭图标。它像第二条底栏，比「刚删了一笔，可以撤销」这件事吵得多。

## 方案

- 提示改成居中的圆角短条：一句说明，需要时右侧一个「撤销」。
- 去掉倒计时圆环和关闭图标。到时仍自行收起，带撤销约 3.2 秒，普通提示约 2.2 秒。
- 外层不再铺底色，点在短条以外仍落到列表。位置仍在底栏正上方，打开新页面时由新页面盖住。

## 实施（改动文件清单）

- 修改：`src/shared/ui/ToastProvider.tsx`、`src/theme/DESIGN.md`、`docs/design/0002-ux-interaction-guardrails.md`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/README.md`、`docs/changes/README.md`
- 新增：`docs/changes/0103-quiet-toast.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.7（versionCode=79；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 6m 47s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,038,422` 字节（63.93 MB）。
  - APK SHA-256：`bef48fa1c6275efd85c7ac4c3cac088026993f7ed91d6f7ba922e7210f78ef7c`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='79' versionName='2.22.7'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 420 项单测与 Release 正式签名 APK 校验通过。短条观感未在真机上查看。
- **已知限制**：本轮未在实体手机上看短条的观感。

## 后续验证建议

- 删除一笔普通账目：底栏上方出现一条不铺满的圆角提示，只有说明和「撤销」，没有圆环和叉。
- 点短条以外的列表和底栏仍可操作。点「撤销」能恢复账目。
