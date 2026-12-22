# 0131 - v2.28.1 账户新建与编辑表单 UI 优化

- **状态**：已执行
- **生效版本**：v2.28.1（Android versionCode 107）
- **影响范围**：账户新建/编辑表单、账户结算货币选择、编辑表单分类锁定呈现、手势技巧说明；不涉及数据库 Schema（v12）与备份格式（v9）变更
- **前置文档**：[0130-multi-currency-and-exchange-rates.md](0130-multi-currency-and-exchange-rates.md)

## 背景

v2.28.0 新增账户结算货币时，直接在账户核心卡片内铺开 16 枚币种胶囊：在 1080×2400 屏幕上占满 4 行、与余额/备注行左边界不对齐，新建与编辑账户页面被明显拉长；编辑已有余额账户时 16 枚胶囊全部置灰占用页面空间且提示只写「已有余额或流水」，与实际的快捷模板/周期计划锁定口径不一致。编辑账户顶部还保留整片不可点击的 6 类模板与子类型胶囊，新建态的 6 个模板胶囊按 4+2 不均匀换行，整体视觉重心与表单排版不够整齐。

## 方案

### 1. 结算货币：单行摘要 + 底部选择面板

- `AccountFormCoreSection` 删除卡片内 16 枚币种胶囊，改为与余额/备注行同一 `compactRow` 结构的单行摘要：左侧固定标签「结算货币」，右侧显示币种符号 + 代码、中文名与跳转箭头，点按打开 `AccountCurrencyPickerSheet`。
- 新增 `AccountCurrencyPickerSheet`（基于统一 `BottomSheet`，两列 8 行网格）：每个币种块显示符号徽章、币种代码、中文名与选中勾选；JPY/KRW 在代码旁标注「无小数」；标题「选择结算货币」、副标题「账户余额、限额与流水均按所选币种记录」；点选后回调更新账户表单并收起面板。
- 摘要行在编辑锁定态改为只读：显示锁形图标、无箭头，下方单独展示锁定原因（已有余额或流水 / 已有快捷模板 / 已被周期计划引用，不可更改）；`accessibilityState.disabled` 与 `accessibilityHint` 同步表达锁定。
- 新增服务辅助函数 `getAccountCurrencyLockInfo` 与内部查询 `readAccountCurrencyLockInfo`，`updateAccount` 与表单共用同一套余额、流水、快捷模板、周期计划锁定判定。

### 2. 编辑态分类只读摘要

- 编辑账户时不渲染 6 个模板胶囊与子类型胶囊，改为单张摘要卡：主行显示「模板类型 · 子类型」（如「资金账户 · 储蓄卡」），副行说明「模板与子类型创建后不可更改」，右侧展示「已锁定」锁形徽章。

### 3. 新建态分类布局与触控尺寸

- 6 个账户模板胶囊按每行 3 个、共 2 行的等宽网格排布，替代此前 4+2 的不均衡换行；子类型胶囊保持自动换行。
- 模板与子类型胶囊最小高度统一为 40dp（配合 `hitSlop=4` 扩大触控区），底部「计入总资产 / 计入净资产 / 记账时可选」三枚属性胶囊高度提升至 44dp。

### 4. 交互文案同步

- 首启/手势技巧共用目录 `src/features/onboarding/rules.ts` 的多货币条目补充「点按结算货币摘要行选择 / 锁定并显示原因」。
- README 多货币使用步骤同步为摘要行打开两列选择面板与只读锁定原因说明。

## 实施（改动文件清单）

- 新增：[src/features/accounts/components/AccountCurrencyPickerSheet.tsx](../../src/features/accounts/components/AccountCurrencyPickerSheet.tsx) — 两列结算货币选择底部面板。
- 修改：
  - [src/features/accounts/components/AccountFormCoreSection.tsx](../../src/features/accounts/components/AccountFormCoreSection.tsx) — 编辑态分类摘要卡、新建态 3 列模板行、结算货币摘要行与锁定原因。
  - [src/features/accounts/components/AccountFormStyles.ts](../../src/features/accounts/components/AccountFormStyles.ts) — 摘要卡、模板行、货币摘要行与 44dp 属性胶囊样式。
  - [src/features/accounts/components/useAccountForm.ts](../../src/features/accounts/components/useAccountForm.ts) — `currencyPickerOpen` 状态、加载 `getAccountCurrencyLockInfo` 与锁定原因返回。
  - [app/account-form.tsx](../../app/account-form.tsx) — 接入 `AccountCurrencyPickerSheet` 与新的核心区 props。
  - [src/features/accounts/service.ts](../../src/features/accounts/service.ts) — 抽出 `getAccountCurrencyLockInfo` 并让 `updateAccount` 复用锁定判定。
  - [src/features/accounts/service.test.ts](../../src/features/accounts/service.test.ts) — 补充空账户与周期计划锁定状态断言。
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)、[README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)、[package.json](../../package.json)、[app.json](../../app.json)（v2.28.1 / versionCode 107）。
  - `docs/changes/0131-account-form-ui-polish.md`、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)。

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / 1080×2400，serial `emulator-5584`）；正式签名配置 `signing.local.json`。
- **验证命令与结果**
  - `bunx vitest run src/features/accounts`：12 个测试文件 / 65 个用例全通过；`bun run typecheck`、定向 ESLint 均通过。
  - `bun run verify`：通过（退出码 0）——`版本校验通过：v2.28.1（versionCode=107；README 已同步；SQLite Schema v12，备份格式 v9）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误（既有 5 个 `max-lines` 告警：`app/record.tsx` 768 行、`app/repayment.tsx` 665 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行、`RepaymentRouteStage.tsx` 559 行）；`vitest run` 89 个测试文件 / 466 个用例全通过（3.87s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 3m 15s`），产物 `android/app/build/outputs/apk/release/app-release.apk` 67,167,950 字节（约 64.06 MB）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='107' versionName='2.28.1'`、`targetSdkVersion:'36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum android/app/build/outputs/apk/release/app-release.apk`：`ba1a75ce29a11df3366c5b814f7930d11ef41ee2d10a025a79f285bb79fccd5b`。
  - **隔离模拟器实测（最终 release APK，`pm clear` 全新安装，`uiautomator dump` + `input tap` 取证）**：
    - 新建账户表单：6 个模板胶囊按 3×2 等宽网格排布（列宽一致，单行高 40dp），子类型胶囊与底部属性胶囊触控高度分别为 40dp/44dp；核心卡片内结算货币收口为单行「结算货币 ¥ CNY 人民币 ›」，原 16 枚币种胶囊占用的 4 行区域移除，表单整体明显收短。
    - 点结算货币摘要行打开两列底部面板：16 种币种全部可见，货币块展示符号徽章、代码、中文名，JPY/KRW 标注「无小数」；长名称「马来西亚林吉特」完整显示。选中 MYR 后摘要行显示 `RM MYR 马来西亚林吉特`，再次打开面板时选中态勾选徽标绝对定位不挤压文字（MYR 名称控件边界选中前后一致），切换 USD 后金额前缀即时变为 `$`。
    - 新建 USD 账户并输入初始余额 100 保存后，资产页显示「储蓄卡，当前余额 $100.00」；`am force-stop` 后重新启动仍显示 `$100.00`，持久化通过。
    - 编辑已有余额账户：顶部为只读摘要卡「资金账户 · 储蓄卡 / 模板与子类型创建后不可更改 / 已锁定」；结算货币摘要行 `enabled=false`、显示 `$ USD 美元` 并在下方显示「已有余额或流水，不可更改」。
    - 编辑零余额钱包：结算货币行可点（`enabled=true`），打开面板选择 HKD 保存后返回资产页显示「钱包，当前余额 HK$0.00」，USD 账户按实时汇率折算总资产 `¥671.20`。
  - 截图限制：`Agent_ATD_37` 无头实例 `screencap` 为黑屏，全程以 `uiautomator dump` 控件树文本/描述/边界 + 真实点按取证；验证后仅执行 `adb -s emulator-5584 emu kill` 关闭该隔离实例。
- **验证结论**：通过；新建与编辑账户的分类/货币区域排版、锁定态与解锁态货币切换、币种选择面板选中态、保存及重启持久化均在自动化测试与 release APK 中生效。
- **已知限制**：`Agent_ATD_37` 无头模拟器无法截图，未做视觉像素比对；深色模式与 390dp 窄屏仅通过代码与边界计算复核，未做真机截图复审；未在实体真机复核。

## 后续验证建议

1. 在深色模式下复查结算货币选择面板与编辑态分类摘要卡的对比度与分隔线可见性。
2. 在 390dp 窄屏验证两列币种块长币种名（如马来西亚林吉特）不截断、锁定原因文案最多两行不挤压备注行。
3. 若后续币种数量继续增加，可在币种面板顶部增加搜索或常用币种分组。
