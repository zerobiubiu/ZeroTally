# 恢复明细删除后的撤销提示

- **状态**：已执行
- **生效版本**：v2.22.5（Android versionCode 77）
- **影响范围**：明细与资产页删除普通账目后的撤销提示
- **前置 / 替代文档**：修复 `docs/changes/0100-toast-above-bottom-bar.md` 引入的显示遗漏，不改写该文

## 背景

v2.22.4 把提示按根栈页面归到各自的提示槽。明细页实际导航名是 `index`，资产页是 `assets`，底栏上方的槽只认 `(tabs)`。删除普通账目后提示写进了队列，但没有任何槽认领，底栏上方不再出现「已删除 1 笔账目 · 撤销」。

## 方案

- 弹出时把空名称、`(tabs)`、`index`、`assets` 都收成主界面提示槽。
- 读不到导航状态时也归到这个槽，避免删除成功后提示被丢掉。
- 账户详情等其它全屏页仍用自己的路由名，贴在该页底部。

## 实施（改动文件清单）

- 修改：`src/shared/ui/toast-queue.ts`、`src/shared/ui/toast-queue.test.ts`、`src/shared/ui/ToastProvider.tsx`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/README.md`、`docs/changes/README.md`
- 新增：`docs/changes/0101-restore-delete-undo-toast.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.5（versionCode=77；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 420 passed (420)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 34s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,040,406` 字节（63.93 MB）。
  - APK SHA-256：`16eb97f6f9b46062dbe3f9ac29c12d6c43b34889d6dd5c5c22021d4f2aa9f4d3`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='77' versionName='2.22.5'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 420 项单测与 Release 正式签名 APK 校验通过。删除后撤销条是否重新出现在底栏上方，现有单测只覆盖归属规则，未在真机上点按。
- **已知限制**：本轮未在实体手机上点删除后看撤销条。

## 后续验证建议

- 在明细页左滑删除一笔没有关联退款的普通账目，底栏上方应出现「已删除 1 笔账目」和「撤销」。
- 点「撤销」后账目恢复。资产页同样删除时，提示也出现在底栏上方。
