# 0075 提醒页补键盘避让，修复提醒文案输入被键盘遮挡

- **状态**：已执行
- **影响范围**：设置内「提醒与小组件」二级页（`app/reminders.tsx`）的键盘避让
- **生效版本**：v2.4.1（Android `versionCode: 52`，与 0074 同属一次未发布迭代）
- **前置 / 关联文档**：
  - [docs/changes/0074-fix-bottom-sheet-keyboard-flicker.md](0074-fix-bottom-sheet-keyboard-flicker.md)（同一次键盘避让全量排查中发现的其余缺口）

## 背景

0074 的全量输入框排查（37 处 `TextInput` / 24 类宿主）确认：闪烁反馈环仅存在于共享底部弹窗基座且已修复；但「提醒与小组件」页的「提醒文案」输入框**没有任何键盘避让**。Android 15+（targetSdk 35+）强制边到边后 Activity 窗口不随软键盘收缩，该输入框位于页面中下部，唤起键盘时会被键盘遮挡，用户看不到正在输入的内容。属既有设计缺口（非 0074 回归），本次一并补齐。

同页排查中「账单搜索主页关键词」输入框位于页面顶部，键盘不会遮挡，无需改动。

## 方案与实施

与同为「带原生标题栏二级页」的账户表单（`app/account-form.tsx`）、批量记账（`app/batch-record.tsx`）保持同构：

- `app/reminders.tsx`：在 `Stack.Screen` 与 `ScrollView` 之间包裹 `KeyboardAvoidingView`，`behavior="padding"`（恒定，不引入实测高度反馈）、`keyboardVerticalOffset={insets.top + 56}`（抵消原生标题栏高度，使补高恰等于键盘高度）；`ScrollView` 补 `keyboardShouldPersistTaps="handled"` 与兄弟页一致；被包裹子树统一重缩进。

### 改动文件清单

- `app/reminders.tsx`
- `CHANGELOG.md`
- `docs/changes/0075-reminders-keyboard-avoidance.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK Build-Tools 37.0.0、Android Studio JBR、`signing.local.json`（Alias `zerotally-release`）。
- **验证命令与实际输出**：
  1. `bun x eslint app/reminders.tsx`：0 错误、0 警告；
  2. `bun run typecheck`：0 错误；
  3. `bun run verify`：版本校验 v2.4.1 通过、tsc 0 错误、eslint 0 警告、vitest 56 文件 / 329 测试全过；
  4. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 21s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`65,892,994` 字节 / 62.84 MB），SHA-256 `d00da90c80d90e197f4e77e29c6fe2d87d3094520534c461854d6aeadb8201da`；
  5. `aapt2 dump badging`：`versionCode='52'`、`versionName='2.4.1'`、`application-label='ZeroTally'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`、正式签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：静态门禁通过；提醒页键盘避让与兄弟二级页同构，恒定 padding 不引入反馈环。
- **已知限制**：模拟器经 adb 注入对 TextInput 聚焦不稳定，未能在模拟器单独录到提醒文案输入画面；建议真机开启每日提醒后点按「提醒文案」确认输入框随键盘上移、不被遮挡。

## 后续验证建议

1. 真机进入 设置 → 提醒与小组件，开启「开启本地定时提醒」，点按「提醒文案」输入框，确认键盘弹出后输入框与保存按钮可见、可正常输入与保存；
2. 收起键盘后页面布局恢复原状，无残留垫高。
