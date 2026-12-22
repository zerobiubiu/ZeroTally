# 0137 - v2.29.0 账户展开面板双向滑展开与方案 A 分组 3 列白卡

- **状态**：已执行
- **生效版本**：v2.29.0（Android versionCode 113）
- **影响范围**：记一笔 / 转账 / 信用还款 / 快捷卡片共用的账户展开层（`RecordAccountDockBloom.tsx`、`RecordAccountDockCard.tsx`、`RecordKeypadAccountCard.tsx`、`useRecordAccountGridExpansion.ts`、`record-account-expand-rules.ts`、`record-account-expand-rules.test.ts`），移除 `RecordAccountDockFlipCards.tsx`；同步 `docs/design/0002-ux-interaction-guardrails.md`、`src/features/onboarding/rules.ts`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`；不涉及数据库 Schema（v12）与备份格式（v9）
- **前置与替代文档**：前置 [0124-record-account-bidirectional-dock-bloom.md](0124-record-account-bidirectional-dock-bloom.md)、[0125-record-account-plan-a-flip-polish.md](0125-record-account-plan-a-flip-polish.md)、[0126-blank-tap-close-and-content-height.md](0126-blank-tap-close-and-content-height.md)（本文按用户明确要求更新展开手势与展开态 UI）

## 背景

用户确认转账页 B2-c 后提出下一项优化：

1. 将键盘上方横向账户条的展开手势由「仅上滑打开」改为「**上下滑动均可展开**」。
2. 展开后**上下滑动不触发收起**（便于安心滚动选择账户），改为仅通过**选中账户**或**点击其他位置 / 关闭**收起并保留原账户。
3. 对比 A / B / C / D 可交互预览后，用户选定 **方案 A：紧凑抬头 + 按大类分组 3 列白卡**。

## 方案

1. **双向展开手势与展开后锁稳**：
   - `record-account-expand-rules.ts` 新增 `dockExpandProgressFromAnyVerticalDrag`、`dockExpandOnlySpringVelocity`、`resolveDockExpandOnlySnap`（保留旧纯函数兼容历史测试）；`useRecordAccountGridExpansion.ts` 接入新规则。
   - `RecordAccountDockBloom.tsx` 将收起态手势改为 `activeOffsetY: [-8, 8]`、`failOffsetX: [-8, 8]`（横滑继续交还 ScrollView）；展开态彻底移除 `downPan`，由原生 `ScrollView` 自由上下滚动。
   - 收起态透明层在 `active` 时设 `pointerEvents="none"` 防止二次触发；保留选户后 70ms 静默滚居中并收起、右上角 `×` 按钮、空白/卡缝 `Pressable`、宿主页上方透明遮罩与系统返回键收起。
2. **方案 A 紧凑抬头与分组 3 列白卡**：
   - 保留 `ExpandDockShell` `top/left/width/height/borderRadius` 三向撑满容器绽放动画，收起横滑条在 `p∈[0,0.16]` 柔和淡出，展开内容层在 `p∈[0.18,0.85]` 淡入上浮（`12→0`），避免绝对定位飞入与分组标题重叠；删除不再引用的 `RecordAccountDockFlipCards.tsx`。
   - 顶部增设 `44dp` 紧凑抬头：「选择账户 · N 个」+ 右侧 `28×28` 圆形 `×` 按钮（`hitSlop={10}` 满足 48dp 触控热区）。
   - 下方复用 `groupForTemplate` 与 `ACCOUNT_GROUP_METAS` 权威分组顺序（信用账户置顶，还款「其他方式」首位），每组渲染克制标题与 `3` 列 `60dp` 白卡（`gridCardWidth = Math.floor(geometry.cardWidth)` 防 Android 浮点折行）；`RecordKeypadAccountCard` 新增可选 `showSelectedCheck`，仅展开态在选中卡右上角显示 `checkmark` 对勾。

## 实施（改动文件清单）

- 新增：
  - [src/features/transactions/components/RecordAccountPanelHeader.tsx](../../src/features/transactions/components/RecordAccountPanelHeader.tsx)
- 移除：`src/features/transactions/components/RecordAccountDockFlipCards.tsx`
- 修改：
  - [src/features/transactions/components/record-account-expand-rules.ts](../../src/features/transactions/components/record-account-expand-rules.ts)
  - [src/features/transactions/components/record-account-expand-rules.test.ts](../../src/features/transactions/components/record-account-expand-rules.test.ts)
  - [src/features/transactions/components/useRecordAccountGridExpansion.ts](../../src/features/transactions/components/useRecordAccountGridExpansion.ts)
  - [src/features/transactions/components/RecordKeypadAccountCard.tsx](../../src/features/transactions/components/RecordKeypadAccountCard.tsx)
  - [src/features/transactions/components/RecordAccountDockCard.tsx](../../src/features/transactions/components/RecordAccountDockCard.tsx)
  - [src/features/transactions/components/RecordAccountDockBloom.tsx](../../src/features/transactions/components/RecordAccountDockBloom.tsx)
  - [docs/design/0002-ux-interaction-guardrails.md](../design/0002-ux-interaction-guardrails.md)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [package.json](../../package.json)、[app.json](../../app.json)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)、[docs/architecture/overview.md](../architecture/overview.md)

## 执行验证记录

- **执行环境**：Windows（PowerShell / `bun 1.4.5` / Android Build-Tools `37.0.0` / 独立无头模拟器 `Agent_ATD_37`，`1080×2400 @ 420dpi`，未触碰真机）。
- **验证命令与实际输出**：
  - `bun run verify`：退出码 `0`。
    - `check:version`：`版本校验通过：v2.29.0（versionCode=113；README 已同步；SQLite Schema v12，备份格式 v9）`
    - `typecheck`：`tsc --noEmit` 0 错误。
    - `lint`：`eslint .` 0 errors, 3 warnings（拆出 `RecordAccountPanelHeader.tsx` 后消除 `RecordAccountDockBloom.tsx` 的临时 `max-lines` 告警；仅余 3 处既有告警：`app/record.tsx` 783 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行）。
    - `test`：`Test Files 89 passed (89)`，`Tests 467 passed (467)`（含新增双向展开纯函数单测），耗时 `4.49s`。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：退出码 `0`，`BUILD SUCCESSFUL in 4m 46s`（579 actionable tasks: 551 executed, 28 up-to-date），产物 `android/app/build/outputs/apk/release/app-release.apk`（`67,173,086` 字节，约 `64.06 MB`）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='113' versionName='2.29.0' targetSdkVersion='36' native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，v2 签名通过（1 signer），证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`6D3D2ABC0BFB6CC2D05977167AC45736A01E861945D88257AE51B2D382274BCE`。
- **模拟器实测修复与 7 项回归（`Agent_ATD_37` / `emulator-5584`，测完已关闭）**：
  - 首轮实测抓到 Android 下不可滚空白区 `Pressable` 在拖动抬手时误判点击关闭面板；修复为仅位移 `< 8dp` 的原地轻点才收起并重打 APK 覆盖安装。
  - 方案 A 布局核验（4 个账户跨 3 组）：顶部抬头「选择账户 · 4 个」与圆形 `×` `[970,1457][1043,1531]`；`信用账户 · 1` → `Credit [32,1643][354,1801]`、`资金账户 · 2` → `钱包 [32,1896][354,2053]` / `CMB [376,1896][699,2053]`、`储值账户 · 1` → `BusCard [32,2149][354,2306]`，3 列等宽零折行。
  - 7 项手势结果全过：
    - `1_SWIPE_DOWN_EXPAND` → `panelOpen=True`（下滑展开）
    - `2_SWIPE_DOWN_INSIDE_OPEN` → `panelOpen=True`（展开态空白区大幅下滑不收起）
    - `3_SWIPE_UP_INSIDE_OPEN` → `panelOpen=True`（展开态空白区大幅上滑不收起）
    - `4_TAP_BLANK_DISMISS` → `panelOpen=False`、`钱包`（轻点空白收起保留）
    - `5a_SWIPE_UP_EXPAND` → `panelOpen=True`（上滑展开）
    - `5b_TAP_UPPER_DISMISS` → `panelOpen=False`、`钱包`（点上方分类区收起保留）
    - `6_TAP_CLOSE_X_DISMISS` → `panelOpen=False`、`钱包`（点右上 `×` 收起保留）
    - `7_PICK_CMB_CLOSE` → `panelOpen=False`、`CMB`（点选自动收起并切换）
- **验证结论**：代码静态门禁、467 项单测、Release APK 构建与签名校验及 7 项模拟器手势回归全部通过。
- **已知限制**：
  - 无头模拟器 `screencap` 返回纯黑图，布局依赖 `uiautomator dump` 真实坐标核验，真机浅/深色下对勾、分组标题对比度及上下滑展开阻尼建议人工抽看。
  - 既有 3 处 `max-lines` 告警未在本任务范围内拆分。

## 后续验证建议

- 真机验证记一笔、转账、信用还款、快捷卡片 4 处入口的上下滑展开阻尼手感与横滑误触率。
- 真机浅/深色模式下核验 3 列白卡选中对勾与分组标题对比度。
