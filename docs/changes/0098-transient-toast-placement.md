# 全局提示改为短暂一条，不再固定挡住操作

- **状态**：已执行
- **生效版本**：v2.22.2（Android versionCode 74）
- **影响范围**：全局提示条位置与停留时间、删除/归档撤销提示、手势说明与设计护栏
- **前置 / 替代文档**：修订 `docs/design/0002-ux-interaction-guardrails.md` 的全局提示条条款；不改写 `docs/changes/0090-ux-review-corrections-and-guardrails.md`

## 背景

提示条固定在底栏上方，默认停 4.5 秒，删除撤销停 5 秒，最多同时铺开 3 条并继续排队。这条带状区域盖住列表底部和主按钮附近，停留期间会挡住其他操作。

## 方案

- 同时只保留最新一条。新提示替换当前条，不再上下罗列，也不再显示「还有 N 条排队」。
- 提示改到顶栏下方，宽度随文案收拢。倒计时圆环和文案不接收点击，只有「撤销」和关闭按钮可点，条外操作直接落到页面。
- 普通提示约 2.2 秒后渐隐，带撤销的约 3.2 秒。读屏且带操作时仍至少 8 秒。
- 记一笔新建保存和扇形入账仍然不弹出撤销条。快捷卡片原地撤销不变。

## 实施（改动文件清单）

- 修改：`src/shared/ui/toast-queue.ts`、`src/shared/ui/toast-queue.test.ts`、`src/shared/ui/ToastProvider.tsx`、`src/features/transactions/components/useTransactionListInteractions.tsx`、`src/features/accounts/components/useAccountManageActions.ts`、`app/categories.tsx`、`src/features/onboarding/rules.ts`、`src/theme/DESIGN.md`、`src/theme/tokens.ts`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/design/README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`
- 新增：`docs/changes/0098-transient-toast-placement.md`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.2（versionCode=74；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 419 passed (419)`。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 5m 15s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,032,834` 字节（63.93 MB）。
  - APK SHA-256：`de343982b770f6a7921cc8b8238bc3611bd340d5f621898e9f7991bef27b1a16`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='74' versionName='2.22.2'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint、全量 419 项单测与 Release 正式签名 APK 校验通过。提示条是否挡住底栏和列表点击，现有单测无法覆盖，需安装后走查。
- **已知限制**：本轮未在实体手机上点按提示条以外的区域。

## 后续验证建议

- 安装最新 APK 后删除一笔普通账目：提示出现在顶栏下方，约 3 秒内消失，期间仍能点底栏、滑列表和点其他账目；点「撤销」仍能恢复。
- 连续触发两条提示时，屏幕上只保留后一条。
