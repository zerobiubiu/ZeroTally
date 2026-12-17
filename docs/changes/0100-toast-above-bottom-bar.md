# 撤销提示改回底栏上方，并与页面同一层

- **状态**：已执行
- **生效版本**：v2.22.4（Android versionCode 76）
- **影响范围**：全局提示条的布局位置；主界面底栏、侧栏与根栈页面
- **前置 / 替代文档**：修订 `docs/design/0002-ux-interaction-guardrails.md` 的提示条条款；不改写 `docs/changes/0098-transient-toast-placement.md`

## 背景

v2.22.2 把提示条浮到顶栏下方，避免挡住底栏，但撤销提示离操作区太远，不容易注意到。若再做成盖住列表的浮层，又会挡住点击。

## 方案

- 提示条不再使用全屏绝对定位。主界面把它排在列表和底栏之间，有提示时列表缩短，底栏仍完整可点。
- 提示记在弹出时的根栈页面上。再打开记一笔或其他页面时，新页面盖住上一页，提示条一起被盖住，不会浮到新页面上。
- 分类、账户等全屏页的提示贴在该页内容底部。侧栏打开时，主界面提示改到侧栏底部，避免被遮罩挡住。
- 仍同时只显示最新一条。普通提示约 2.2 秒，带撤销约 3.2 秒，读屏且带操作时至少 8 秒。

## 实施（改动文件清单）

- 修改：`src/shared/ui/ToastProvider.tsx`、`app/(tabs)/_layout.tsx`、`app/_layout.tsx`、`src/features/settings/components/SettingsDrawer.tsx`、`src/features/onboarding/rules.ts`、`src/theme/DESIGN.md`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/design/README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`
- 新增：`docs/changes/0100-toast-above-bottom-bar.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.4（versionCode=76；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 419 passed (419)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,033,410` 字节（63.93 MB）。
  - APK SHA-256：`128652dac580220735d9eb62cf80c63d53aa99490911b364ebabdaf1199b1a90`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='76' versionName='2.22.4'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 419 项单测与 Release 正式签名 APK 校验通过。提示条是否被新页面盖住，现有单测无法覆盖界面叠放。
- **已知限制**：本轮未在实体手机上确认提示条与新页面的盖住关系。

## 后续验证建议

- 在明细页删除一笔普通账目：撤销提示出现在底栏正上方，列表底部让出一行，底栏仍可点。
- 提示还在时打开记一笔：记一笔页面盖住提示，返回后若倒计时未结束，提示仍在底栏上方。
- 打开设置侧栏后触发一条提示：提示出现在侧栏底部，而不是被遮罩挡住。
