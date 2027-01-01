# 0140 · 快捷记账卡片排序（v2.32.0）

- **状态**：已替代（交互已由 [0141-quick-record-inline-edit.md](0141-quick-record-inline-edit.md) 替代，保留服务端排序契约）
- **影响范围**：快捷记账面板、扇形菜单、批量记账的快捷追加条
- **生效版本**：v2.32.0（Android `versionCode` 116）
- **前置文档**：[0058 · 推荐与常驻](0058-quick-record-recommendation-promotion.md)、[0129 · 推荐模板](0129-quick-record-starter-recommendations.md)

## 背景与方案

之前新增和常驻的卡片排在最后，用户无法把常用卡片移到首页或长按「+」的扇形菜单。普通卡片已有轻点记账、长按编辑和滑动微调，因此使用独立的「排序」入口。

- 至少有两张可用的自建或已常驻卡片时，上滑底栏，点「排序」。所有页的卡片按编号列出，可上移、下移，三张起可置顶。撤销倒计时结束前不能进入排序，排序时不会触发记账、微调和整窗滑动。
- 点「保存」后回到第一页；取消、点遮罩或系统返回只丢弃本次调整。若保存失败，保留待保存顺序供重试。暂不可用的卡片保留原位置，新增卡片追加到末尾。
- 扇形菜单优先取前 5 张，批量记账沿用同一顺序。推荐规则不变，先点「常驻」再排序。仅改变卡片顺序，不改交易、账户余额或备份格式。

## 改动文件

- `src/features/quick-record/`：`repository.ts`、`service.ts`、`service.test.ts`；`components/` 下的 `QuickRecordOrderEditor.tsx`、`QuickRecordSheet.tsx`、`QuickRecordSheetChrome.tsx`、`useQuickRecordSheetData.ts`、`useQuickRecordSheetGestures.ts`。
- 首启和「手势与快捷技巧」共享的 `src/features/onboarding/rules.ts`，以及 `app/about.tsx`。
- `package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md` 与本记录。

## 后续验证建议

在实体机上用多个同名、不同账户的卡片验证读屏提示，并在完整备份跨设备恢复后核对顺序。

## 执行验证记录

- **环境**：Windows x64，Android 17（API 37）只读无头模拟器，正式签名 Release APK。
- **全量门禁** `bun run verify`（不带路径参数）：版本校验与 TypeScript 通过，ESLint 0 错误、4 条既有文件行数警告；`vitest run` 共 91 个测试文件、482 项测试全部通过。
- **定向验证** `bun run verify src/features/quick-record src/features/onboarding/rules.test.ts src/features/export/service.test.ts src/features/export/formatter.test.ts src/features/transactions/batch-rules.test.ts`：8 个文件 67 项测试通过。真实 SQLite 用例覆盖同名卡跨页、停用恢复、旧备份并列序号、非法列表及写入中途失败回滚。
- `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL`。`aapt2 dump badging` 显示 `com.keepaccounts.app`、`2.32.0` / `116`，含 `arm64-v8a`、`x86_64`。`apksigner verify --verbose --print-certs` 通过正式 V2 签名校验。`sha256sum android/app/build/outputs/apk/release/app-release.apk`：`0f8e68d0e161a3a5e31e6d3171c1eee34381c605afc748b37bcb6c00ebb427cf`。
- `adb -s emulator-5584` 配合 `input`、`uiautomator dump`、`screencap` 和 `am force-stop`：从无卡片开始依次常驻 5 张、再新增 2 张，核对排序入口、上下移动、取消、点遮罩、系统返回和撤销倒计时禁用。最终包从第二页将第 7 张「餐饮饮食」置顶并保存，强制停止重开后仍排首位，批量追加条 7 项顺序和扇形菜单前 5 项一致。复核浅色及 320dp 宽、130% 字号的深色排序界面，测试卡片的金额与账户名完整可见。关于和手势指南文案已在控件树核对。已关闭模拟器。
- **结论与限制**：上述场景通过；未进行实体机或 TalkBack 实测。扇形菜单沿用原布局，部分长标签边缘会被相邻图标遮挡。
