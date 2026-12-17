# 删除撤销提示抬到底栏正上方

- **状态**：已执行
- **生效版本**：v2.22.6（Android versionCode 78）
- **影响范围**：主界面删除撤销提示的可见位置
- **前置 / 替代文档**：补上 `docs/changes/0100-toast-above-bottom-bar.md` 与 `docs/changes/0101-restore-delete-undo-toast.md` 仍被底栏盖住的问题

## 背景

底栏组件是绝对定位贴在屏幕底部的。v2.22.4 起撤销提示按普通文档流排在底栏节点后面，实际画在底栏所占的同一块区域里，整条被底栏盖住。v2.22.5 只修正了页面名归属，提示仍然看不见。

## 方案

- 主界面提示改为绝对定位，底边对齐底栏总高度（含安全区和圆钮略凸），浮在底栏正上方。
- 主界面提示槽直接显示当前提示，不再按页面名过滤，避免删除撤销再次被滤掉。
- 提示仍留在主界面这一层。打开记一笔或其他全屏页时，新页面盖住它。

## 实施（改动文件清单）

- 修改：`src/shared/ui/ToastProvider.tsx`、`app/(tabs)/_layout.tsx`、`src/features/settings/components/SettingsDrawer.tsx`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/README.md`、`docs/changes/README.md`
- 新增：`docs/changes/0102-toast-not-covered-by-tab-bar.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.6（versionCode=78；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 6m 13s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,033,938` 字节（63.93 MB）。
  - APK SHA-256：`99476e9cae98e45829f8cd76ecca71defbe0c2bc64f57bec5b7d6cd1f916a8ee`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='78' versionName='2.22.6'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 420 项单测与 Release 正式签名 APK 校验通过。撤销条是否露在底栏上方，现有单测无法覆盖界面叠放。
- **已知限制**：本轮未在实体手机上点删除后看撤销条是否露在底栏上方。

## 后续验证建议

- 明细页左滑删除一笔普通账目，底栏正上方应出现深色「已删除 1 笔账目 · 撤销」，且不盖住底栏本身。
- 点「撤销」后账目恢复。打开记一笔时，这条提示被记一笔页面盖住。
