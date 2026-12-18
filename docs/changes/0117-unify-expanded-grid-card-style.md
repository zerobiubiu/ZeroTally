# 展开网格统一复用横滑条账户卡片

- **状态**：已执行
- **生效版本**：v2.23.13（Android versionCode 93）
- **影响范围**：展开后的 3 列账户网格卡片组件、行高与选中高亮；收起态键盘外观与 3D 门板状态机不变
- **前置 / 替代文档**：替代 `docs/changes/0113-record-account-selector-ui-refactor.md` 与 `docs/changes/0114-record-account-badge-and-390dp.md` 中关于「展开网格 54dp 白卡无灰框 / 薄荷绿选中态 / 图标角部角标」的卡片样式条款

## 背景

v2.23.11-v2.23.12 恢复了展开前横滑条的 46dp 白卡灰描边、语义色选中态与行内角标，但展开后的 3 列网格仍使用另一套 54dp 无描边白卡 + 薄荷绿选中 + 图标角部角标。用户指出：**上滑展开的账户卡片应与横向滚动时样式一致，而不是展开后切换一套样式**。

## 方案

- **单卡片实现**：恢复 `RecordKeypadAccountCard.tsx` 为唯一账户卡片组件，包含 46dp 白底灰描边、22px 图标容器（全彩直出 / 线框着色底框）、12sp 双行文字、`action / transfer` 语义选中态与行内「转入/转出」角标；删除 `RecordKeypadStripAccountCard.tsx`。
- **单配色入口**：新增并导出 `getAccountChipColors(colors, accountHighlightTone)`，横滑条与展开层均调用它，不再各自维护配色。
- **展开层传参**：`RecordKeypad` 将 `accountHighlightTone` 同时传给 `RecordKeypadAccountStrip` 与 `RecordAccountExpandOverlay`；`RecordAccountExpandOverlay` 内部计算同一 `chipColors` 并把可选 `style`（宽度撑满网格列）传给卡片，不再覆盖卡片高度或样式。
- **行高统一**：`ACCOUNT_CARD_HEIGHT` 由 54dp 调整为 46dp（与横滑条卡片 `minHeight: 46` 一致），`buildAccountExpandPlan` 默认行高直接使用 `ACCOUNT_CARD_HEIGHT`；4 行网格总高由 `277dp` 变为 `245dp`。锚定行高度插值与门板铰链公式保留，仍兼容收起态选中卡实测 48dp 到网格 46dp 的细微高度差。
- **保留展开层架构**：3D 仓库门、锚定首行承接、12dp 边距、居中「选择账户」标题、灰底平直顶栏与手势状态机均不变；展开后选中态与横滑条一致使用 `action / transfer` 语义高亮。

## 实施（改动文件清单）

- `src/features/transactions/components/RecordKeypadAccountCard.tsx`：恢复为唯一卡片实现，新增 `AccountHighlightTone`、`AccountChipColors`、`getAccountChipColors` 与可选 `style` / `accessibilityHint` / `onLayout`。
- `src/features/transactions/components/RecordKeypadStripAccountCard.tsx`：删除。
- `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：直接复用 `RecordKeypadAccountCard` / `RecordKeypadLeadingAccountCard` 与 `getAccountChipColors`，移除重复配色分支。
- `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：新增 `accountHighlightTone` 属性，使用同一套卡片与 `chipColors`，移除高度强制覆盖。
- `src/features/transactions/components/RecordKeypad.tsx`：向展开层透传 `accountHighlightTone`。
- `src/features/transactions/components/record-account-expand-rules.ts` / `record-account-expand-rules.test.ts`：`ACCOUNT_CARD_HEIGHT` 与网格行高测试更新为 46dp，保留 46→54dp 高度插值单测。
- `package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.13 / versionCode 93 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.13（versionCode=93；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例全部通过。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 55s`；`app-release.apk` 63.96 MB（`67066990` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='93' versionName='2.23.13'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `01617e013cf0ac153ccbc73e480bfaa42ffe11d69d2b28807db50930c82a4563`。
  - 模拟器实装复验（`Agent_ATD_37`，端口 5584，只读无头静音；通过界面新增测试账户至 4 个）：
    - 收起态横滑条：`钱包 [32,1623][326,1748]`、`BankA [347,1625][641,1746]`、`BankB [662,1625][870,1746]`、`选择日期 [881,1625][1049,1746]`。
    - 上滑展开后：标题「选择账户」`[466,1476][614,1523]`；3 列网格 `钱包 [32,1544][357,1665]`、`BankA [378,1544][703,1665]`、`BankB [724,1544][1049,1665]`、`BankC [32,1686][357,1807]`。未选中卡片高 121px ≈ 46.1dp，与收起态 `BankA` 的 121px ≈ 46.1dp 完全一致；网格列宽 325px ≈ 123.8dp、行间距 21px = 8dp，4 行总高 37 + 4×46 + 3×8 = 245dp。
- **已知限制**：`Agent_ATD_37` 无头模拟器 `screencap` 输出全黑，配色一致性以源码共用同一卡片组件与 `getAccountChipColors` 核对为准，未做像素级截图比对；选中态卡片在横滑条与网格中高度存在约 1.5dp 的旧组件边框/内边距固有差异。
