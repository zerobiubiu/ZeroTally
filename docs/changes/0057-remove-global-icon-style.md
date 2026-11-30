# 0057 - 移除全局图标风格偏好：分类恒线框、账户分组双模式横滑选择、全彩满幅渲染与键盘避让修复

- **状态**：已执行
- **影响范围**：`src/theme/`、`src/shared/ui/`、`src/features/{settings,export,accounts,categories,analytics,quick-record,transactions}/`、`app/`、`docs/`、`CHANGELOG.md`
- **生效版本**：v2.2.0（未发布，版本号不递增；备份 Schema 保持 6）
- **前置文档**：[0054-icongo-dual-mode-icons-and-ui-fixes.md](0054-icongo-dual-mode-icons-and-ui-fixes.md)、[0055-diagnostics-backup-export-and-entry-cleanup.md](0055-diagnostics-backup-export-and-entry-cleanup.md)
- **替代关系**：替代 0054 中「全局图标风格偏好（设置侧栏『银行与品牌图标』三段切换 + 全局覆盖渲染）」部分；0054 已定稿不改写，其 icongo 双模式矢量图标库、逐图标 `brand:` / `brand-line:` 存储与浮窗展开修复继续有效。0055 中备份白名单含 `icon_style_preference` 的表述自本文起失效（该键不再导出）。

## 背景

1. **全局切换多余**（用户反馈）：不需要全局控制图标线框/全彩模式，账户按单个图标自行配置即可，设置抽屉里的「按图标 / 全彩 / 线框」三段全局开关属于冗余入口，且全局覆盖会悄悄改写用户逐图标做出的选择。
2. **分类图标应恒线框**（用户追加）：分类管理的图标全部只用线框模式，不要全彩；分类编辑弹窗里的「全彩 / 线框」切换一并移除。
3. **账户选择器改为分组罗列双模式**（用户追加，替代此前「浮窗保持现状」）：不再提供模式切换开关，把全彩与线框两种变体按分组分开罗列（组内纯净），并支持横向滑动切换分组。
4. **全彩图标「外壳导致偏小」**（只读审计后照单实施）：全彩 `brand:` 图标自带圆角底板即本体，应满幅撑满展示位、外层不再套壳；线框/普通图标现状不动。
5. **搜索框唤起键盘后浮窗顶部超出屏幕**（用户报 bug）：点击账户图标浮窗搜索框唤起系统输入法后，浮窗「过度向上」，顶部超出屏幕/安全区。

最终语义：**分类恒线框、账户逐图标自选（全彩/线框分组罗列）、无全局开关**。

## 方案

### 1. 删除全局图标风格偏好

- `src/theme/theme-context.tsx`：删除 `IconStylePreference` 类型、`iconStyle` 状态 / `setIconStyle` 与 `useOptionalIconStyle`；主题（system/light/dark）相关全部保留。
- `src/shared/ui/AppIcon.tsx`：删除全局风格覆盖（`useOptionalIconStyle` 消费）；品牌图标渲染模式 = `styleOverride`（仅选择器预览用）?? 按名称前缀（`brand-line:` 线框 / `brand:` 全彩）。`styleOverride` prop 保留（分类编辑弹窗网格预览仍在用）。
- `src/features/settings/repository.ts`：删除 `ICON_STYLE_PREFERENCE_KEY`、`getIconStylePreferenceSetting` / `setIconStylePreferenceSetting`，并从 `EXPORTABLE_SETTING_KEYS` 白名单移除 `icon_style_preference`。
- `src/features/settings/components/SettingsPanel.tsx`：删除「银行与品牌图标」三段切换、`ICON_STYLE_OPTIONS` 与 `handleSelectIconStyle`；外观主题切换、「搜索账单」入口、版本号连点解锁等现状保留。
- `app/_layout.tsx`：启动/导入后的偏好同步只读取主题，不再读取与注入图标风格。

### 2. 导出链（Schema 保持 6）

- `src/features/export/types.ts`：`settings` 去掉 `iconStylePreference` 字段。
- `src/features/export/formatter.ts`：删除 `VALID_ICON_STYLES`、构建参数与解析/规范化中的该字段；旧备份文件若携带 `settings.iconStylePreference` 或 `appSettings.icon_style_preference`，按未知字段/白名单外键宽容忽略，不报错（校验指纹对原始 `settings` 计算，旧文件往返不受影响）。
- `src/features/export/service.ts`：删除图标风格的导出读取与导入写入调用。

### 3. 分类图标恒线框

- 目录：`CATEGORY_ICON_GROUPS`「商业与App」组 46 项全部改为 `brand-line:` 前缀（每品牌仅线框一份，天然去重）；其余分组不变。
- `CategoryEditorDialog`：移除「全彩 / 线框」切换与 `brandMode` 状态；品牌图标一律以 `brand-line:<id>` 呈现与保存；`defaultIcon` 经 `toCategoryLineIcon` 归一（存量 `brand:` 打开编辑即转线框，保存落库线框变体）。
- 存量兼容（渲染入口映射，不做数据迁移、不破坏导出兼容）：新增 `brand-icons.ts` 的 `toCategoryLineIcon`（仅把 `brand:` 前缀映射为 `brand-line:`，其余原样），在分类语境渲染点套用：`CategoryManageRows`（一级/二级行）、`CategoryHierarchyPicker`（记一笔分类选择）、`TransactionRow` / `TransactionDetailSheet`（明细与详情徽标）、`QuickRecordTile`（快捷卡片）、`analytics/rules.ts`（分析下钻图标）、`app/budgets.tsx`（分类预算行）。**账户图标不做任何映射**，`brand:` 全彩不受影响。
- `findIconGroupKey` 改为「先精确命中自身变体、再回退另一变体」，兼容存量全彩分类图标定位到线框分组、账户双变体各自定位到自己的纯净分组。

### 4. 账户选择器分组罗列双模式 + 横向滑动切组

- 目录：`ACCOUNT_ICON_GROUPS` 拆为 9 组——「通用账户」（单色图标，含并入的 `mci:currency-gbp`）+ 支付与App / 国内银行 / 国际卡与跨境 / 专户与理财各拆「·全彩」「·线框」两组（`splitBrandGroupByMode` 单点派生，线框组与全彩组同序对应）；组内纯净，绝不混排两种变体。
- `AccountIconPickerSheet`：删除 header 的全彩/线框胶囊切换与 `brandMode` 状态；点选即按图标自身变体保存（全彩组存 `brand:<id>`、线框组存 `brand-line:<id>`），无全局覆盖。
- **分组支持横向滑动切换**：网格区改为原生 `ScrollView horizontal pagingEnabled` 每组一页（页内 4 列网格 + 独立纵向滚动，`scrollEnabled` 仅在浮窗展开态开启，半屏态让位给 BottomSheet 上滑展开/下拉关闭手势；原生分页绕开 RNGH 手势竞争）；分组条点按直达对应页（`scrollTo`），横滑落定（`onMomentumScrollEnd` + 慢拖 `onScrollEndDrag` 兜底）同步分组条选中态并把胶囊滚入可视区；搜索态退化为跨组单页结果列表，清空搜索恢复分组分页。标题栏、搜索框、分组条仍固定于 `header` 插槽，`expandable + scrollable` 两段展开结构保留。

### 5. 全彩图标满幅渲染（去壳）

- `AppIcon.tsx` 全彩分支：`boxSize = size`（删 ×1.22 放大）、删 `padRatio`/`innerSize` 内缩，`Svg width/height = boxSize` 满幅；保留 `borderRadius = 0.28 × box`、`colorPlateBg`、`overflow: hidden` 与白底银行标 hairline 描边。线框分支与 `renderVectorIcon` 不动；viewBox 的 8% 留白不动（未重跑生成脚本）。
- 账户展示点配套（判断 `isBrandIconName(name) && !isBrandLineIconName(name)`，全彩去外层 bg/radius、size 提到容器尺寸；线框/普通图标保持原容器原 size），本次仅实施以下两处：
  - `AccountPickerSheet.tsx`（transactions/components）iconWrap：全彩去圆壳 bg，18→38（选中态靠行底色 + checkmark）；
  - `AccountIconPickerSheet.tsx` 网格 cell：全彩 22→34（cell 底色表达选中态，保留）。
- **范围外四处（已改派对应独占 worker）**：`AccountRow.tsx`（20→40，归资产排序布局 worker）、`app/account-detail.tsx` 头部/迷你卡（22→44、16→32，归模板/账期 worker）、`app/account-form.tsx` 内嵌徽章（22→40）与 `app/repayment.tsx` cardIconWrap（22→44，归模板/账期 worker）。
- 分类等非账户场景经 `AppIcon` 统一口径自然受益，无需逐点改。

### 6. 键盘避让修复（浮窗顶部超出屏幕）

- **根因**：`src/shared/ui/BottomSheet.tsx` 两段式布局高度固定为 `expandedHeight`（≈屏高−安全区），键盘弹起时外层 `KeyboardAvoidingView behavior="padding"` 已把容器压缩/上移到键盘上缘，而 sheet 仍按原全屏高度渲染 → 「固定全屏高 + 容器上移」双重叠加，顶部顶出屏幕（搜索框在 header 插槽、聚焦即自动展开的账户图标浮窗最明显）。
- **修复（基座单点）**：监听 `keyboardDidShow` 记录实测键盘高度，`avoidKeyboard && keyboardVisible` 时把两段式渲染高度夹紧为 `min(expandedHeight, windowHeight − keyboardHeight − topInset − 18)`（下限 200）；键盘收起恢复原高度。header（标题/搜索框/分组条）保持可见可点，网格区高度收缩让位键盘；半屏/展开态均正确（键盘弹起自动展开逻辑保留）。
- **手势互斥复核**：键盘弹起时 `scrollEnabled = expanded || keyboardVisible` 既有逻辑使页内纵向滚动可用；横滑分页为原生 `pagingEnabled`，与下拉关闭/上滑展开的 RNGH 手势正交，不新增竞争。
- **受影响弹窗回归**：基座改动仅作用于 `avoidKeyboard` 且键盘可见的两段式弹窗；`GoogleDriveConfigSheet`、`WebDavConfigSheet`、`MortgagePrepaySheet`、`RecurringEditorSheet`、`SalaryPostSheet`、`RefundSheet`、budgets/search/security 内嵌弹窗同口径受益（高度夹紧只会让顶部更靠内，不会更靠外）；`SettleBalanceSheet` 显式 `avoidKeyboard={false}`（内置键盘）不受影响；非两段式（`maxHeight`）弹窗走原路径不变。

### 7. 全彩/线框配对盘点（best-effort，结论：已全配对，无需改生成脚本）

- 盘点 `scripts/extract-icongo-vectors.mjs` 生成的 **117 项**资产：`color` 图形 117/117 齐全；线框侧 42 项有专属 `outline` 图形（ccp 卡面线框 / si 单色 / 手写双模式几何），其余 75 项（si 单色品牌与 bl 银行行徽）以 `outlineStrategy: 'stroke-contour'` 从全彩图形描边派生线框——`AppIcon` 线框分支 `asset.outline ?? asset.color` 保证每个 id 都能渲染出非空线框。
- **配对缺口清单：空**。不存在「只有全彩没有线框」或「只有线框没有全彩」的品牌；`BRAND_SEEDS` 为每个 id 同时注册 `brand:`/`brand-line:` 两名，账户目录全彩/线框分组由同一份种子同序派生，天然一一对应、无幽灵配对。
- 因此本轮**未改生成脚本、未重跑 `icons:extract`**（无缺口可补，不硬造）；新增单测固化配对契约：注册表与资产一一对齐、两侧 id 一致、线框图形非空、无单变体幽灵配对。

## 实施（改动文件清单）

- 新增文件：
  - `docs/changes/0057-remove-global-icon-style.md`
- 修改文件：
  - `src/theme/theme-context.tsx` — 删除全局图标风格类型/状态/hook
  - `src/shared/ui/AppIcon.tsx` — 删除全局覆盖，保留前缀双模式与 `styleOverride` 预览 prop；全彩分支满幅渲染（去 ×1.22 与内缩）
  - `src/shared/ui/brand-icons.ts` — 新增 `toCategoryLineIcon` 分类语境映射，头注释同步
  - `src/shared/ui/icon-catalog.ts` — 分类品牌组改线框、账户目录拆 9 个纯净分组、`findIconGroupKey` 精确优先
  - `src/shared/ui/icon-catalog.test.ts` — 按新分组契约更新断言（纯净分组、双变体对应、恒线框映射、检索双变体命中），新增 117 项配对契约用例
  - `src/features/settings/repository.ts`、`src/features/settings/components/SettingsPanel.tsx` — 删除持久化键/读写函数/白名单项与三段切换
  - `src/features/export/types.ts`、`formatter.ts`、`service.ts`、`service.test.ts` — settings 去字段、宽容忽略旧字段、删读写调用与对应断言
  - `app/_layout.tsx` — 启动同步仅主题
  - `src/features/accounts/components/AccountIconPickerSheet.tsx` — 删模式切换，分组分页横滑 + 点按跳组 + 搜索单页
  - `src/shared/ui/BottomSheet.tsx` — 键盘弹起时两段式高度夹紧，修复浮窗顶部超出屏幕
  - `src/features/transactions/components/AccountPickerSheet.tsx` — 全彩品牌图标去外层圆壳并满幅撑大展示位（18→38）
  - `src/features/categories/components/CategoryEditorDialog.tsx` — 恒线框呈现与保存、删模式切换与相关样式
  - `src/features/categories/components/CategoryManageRows.tsx`、`CategoryHierarchyPicker.tsx`、`src/features/quick-record/components/QuickRecordTile.tsx`、`src/features/transactions/components/TransactionRow.tsx`、`TransactionDetailSheet.tsx`、`src/features/analytics/rules.ts`、`app/budgets.tsx` — 分类语境渲染套用 `toCategoryLineIcon`
  - `CHANGELOG.md`、`docs/README.md`、`docs/changes/README.md` — 条目修订与索引追加

## 执行验证记录

- **执行环境**：Windows 10.0.26300，Bun + TypeScript（tsc）+ ESLint + Vitest 5.1.1；未打 APK、未 prebuild（按任务约束）。
- **验证命令与实际输出**：
  - `bun run verify`（本次全部改动落地后）→ `版本校验通过：v2.2.0`；`tsc --noEmit` 无错误；`eslint .` 无错误；`vitest run` → **40 个测试文件 / 169 用例全部通过**（含新增「分类恒线框」「账户纯净分组」「117 项配对契约」用例；export 往返用例已去除图标风格断言、保留 budget_config_v1 清理断言）。
  - 收尾复核（范围收敛还原 AccountRow/account-detail 后）：对本改动全部文件跑 `eslint` 零错误；`icon-catalog.test.ts`、`analytics/rules.test.ts` 等相关单测通过。此时全仓 `tsc`/`vitest` 的失败项全部位于并行模板/账期 worker 在途文件（`accounts/{types,rules,service,usage-query}`、`analytics/asset-trend-rules`、`app/batch-record.tsx` 及其夹具波及的 `export/formatter.test.ts`、`export/service.test.ts` 账户字段断言），非本改动引入，待其落地后由统一核对复跑全绿。
  - 全仓 grep `IconStylePreference|useOptionalIconStyle|icon_style_preference|iconStyle|setIconStyle`：`src/`、`app/`、`scripts/`、`plugins/` 仅剩 `formatter.ts` 中说明「旧备份宽容忽略」的注释一处（刻意保留），代码消费方清零。
- **验证结论**：本改动自身类型、Lint 与单测全部通过；全局偏好删除、导出宽容兼容、分类恒线框映射、账户双变体纯净分组与配对契约均有单测覆盖。全仓绿依赖并行 worker 收尾（见上）。
- **已知限制**：账户选择器横滑分页与 BottomSheet 下拉关闭/上滑展开的手势协同、分组条跟随滚动为原生 ScrollView 实现，需真机复核手感；键盘高度夹紧与全彩满幅渲染需真机复核观感；旧库中残留的 `icon_style_preference` 行不再被读取（无迁移删除，属无害死数据）；`AccountRow.tsx`、`app/account-detail.tsx`、`app/account-form.tsx`、`app/repayment.tsx` 四处全彩去壳配套已改派对应独占 worker，不在本文范围。

## 后续验证建议

1. 真机打开账户图标选择浮窗：横滑切组流畅、分组条选中态跟随并自动滚入视野；点按分组条直达对应页；半屏态上滑展开/下拉关闭不被横滑抢占；展开态页内纵向滚动正常。
2. 分别在全彩组与线框组点选同一银行图标，确认保存值分别为 `brand:<id>` 与 `brand-line:<id>`，账户列表/详情按所选变体渲染。
3. 用含存量 `brand:` 分类图标的旧库验证：分类管理、记一笔分类选择、明细/详情、快捷卡片、分析下钻、预算页全部显示线框；打开分类编辑保存后落库为 `brand-line:`。
4. 导入一份携带 `iconStylePreference` 的 2.2.0 早期备份，确认不报错、字段被忽略、其余设置正常恢复；设置抽屉外观卡仅剩主题三段切换。
5. 真机点击浮窗搜索框唤起键盘：浮窗顶部不超出屏幕/安全区，标题/搜索框/分组条可见可点，网格收缩让位键盘；收起键盘恢复原高度；半屏与展开态均正确。
6. 真机核对账户选择浮窗与图标选择网格中全彩银行标满幅无外层壳、线框与普通图标容器不变；分类各场景恒线框（账户列表/详情等其余展示点由对应 worker 交付后一并复核）。