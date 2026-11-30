# 0060 - 新增账户名称智能默认（占位提示 + 空输入回退）

- **状态**：已执行
- **影响范围**：`app/account-form.tsx`（仅表单层）、CHANGELOG 与文档索引
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0039-account-form-ui-refactor.md](0039-account-form-ui-refactor.md)

## 1. 背景

新建账户时名称输入框此前只有静态示例占位（「输入账户名称，如招商储蓄卡」），空输入保存会报「请输入账户名称」。大量账户其实用「账户类型名称」或所选图标对应的中文名（如 现金 / 储蓄卡 / 招商银行 / 微信支付）即为最自然的名字。用户希望：不输入名称也能直接保存出合理默认名；想自定义时直接键入即可覆盖，无需先删预填文字。

## 2. 方案

- **默认名推导优先级**：手动输入 > 图标显示名（仅当本次会话在新建态通过图标选择器主动切换过图标）> 当前账户类型 label。
  - 类型名取 `getAccountCategoryMeta(category).label`（`src/features/accounts/rules.ts`），切换类型且未手动换过图标时默认名跟随更新。
  - 图标名取 `getIconDisplayLabel(icon)`（`src/shared/ui/icon-catalog.ts`）：品牌图标经 `getBrandIconSpec` 解析，`brand:` 与 `brand-line:` 两种前缀均返回同一中文短名（如 `brand-line:bank-cmb` → 招商银行），通用图标查 `GENERIC_ICON_LABELS`（如 `cash-outline` → 现金）。该行为已有 `src/shared/ui/icon-catalog.test.ts` 断言覆盖。
- **状态字段**：新增组件本地 `iconOverride: string | null`（null = 未主动切换）。图标选择器 `onSelect` 回调中 `setIcon` 之外，仅新建态记录 `iconOverride`；切换账户类型仍走原有 `setIcon(meta.defaultIcon)` 但不触碰 `iconOverride`，因此手动选过的图标名在类型切换后保持，未选过则跟随类型。
- **placeholder 形态**：新建态占位固定为 `账户名称：${defaultName}`（输入框位于核心卡身份行内，上方无重复小节标题），例：默认「账户名称：储蓄卡」，选招行图标后「账户名称：招商银行」。默认名**不写入** `TextInput` 的 `value`，键入即覆盖。编辑态占位与名称回显完全保持现状。
- **空输入回退**：`handleSave` 中新建态 `resolvedName = name.trim() || defaultAccountName`，空输入不再触发「请输入账户名称」错误，直接以默认名走 `createAccount`（表单层兜底，`service.ts` / `rules.ts` 未改动，服务层校验无感）。编辑态空名仍按现状报错，`updateAccount` 传原始输入（服务层 trim），行为不变。`handleSave` 的 `useCallback` 依赖数组补入 `defaultAccountName`。
- **不动项**：初始余额 / 待还欠款校验、卡面信息、三开关、归档 / 删除管理、`accounts/service.ts`、`rules.ts`、图标选择器组件本身。

## 3. 实施（改动文件清单）

- 修改文件：
  - [app/account-form.tsx](../../app/account-form.tsx)：新增 `iconOverride` 状态与 `defaultAccountName` useMemo；`handleSave` 空输入回退与依赖补全；名称占位动态化（编辑态原样）；图标 `onSelect` 记录主动切换；头部「约束简报」补一行。
  - [CHANGELOG.md](../../CHANGELOG.md)：`[2.2.0]` 节「新增与优化」补一条。
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)：索引各补一行 0060。
- 未改动：`src/features/accounts/service.ts`、`rules.ts`、`AccountIconPickerSheet.tsx`、`src/shared/ui/icon-catalog.ts` 及任何事务 / 设置 / 导出 / 主题文件。

## 4. 执行验证记录

- **执行环境**：Windows 11（10.0.26300），Bun 1.4.5，Node.js v26.13.1
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：
  - `node scripts/check-version.mjs`：版本校验通过（v2.2.0）
  - `tsc --noEmit`：0 错误（首跑曾出现 `AccountIconPickerSheet.tsx` 的他人并行改动瞬时错误，复跑已消失，未修他人文件）
  - `eslint .`：0 错误 0 警告
  - `vitest run`：**Test Files 40 passed (40)，Tests 168 passed (168)**（1.29s）
- **验证结论**：通过。仓库无 account-form 组件级测试（vitest 仅收 `src/**/*.test.ts` 纯规则模块），无既有「空名报错」表单断言需更新；品牌 / 通用图标中文显示名解析由既有 `icon-catalog.test.ts` 覆盖，不新增琐碎测试。
- **已知限制**：本次未构建 APK、未做真机验证；占位文案在窄屏下的截断观感与明暗主题占位色需真机确认。

## 5. 后续验证建议

1. 真机新增账户：不输入名称直接保存，确认按当前类型落名（现金 / 储蓄卡 / 网络支付…），无空名报错。
2. 依次切换类型（未动图标）：确认占位「账户名称：xx」实时跟随类型 label。
3. 打开图标选择器选「招商银行」（全彩与线框各试一次）：确认占位变「账户名称：招商银行」，再切换类型占位保持图标名；直接保存落图标名。
4. 键入自定义名称（含前后空格）后清空再保存：确认回到默认名路径；键入名称保存则以 trim 后输入为准。
5. 编辑既有账户清空名称保存：确认仍报「请输入账户名称」，回显与占位示例文案不变。