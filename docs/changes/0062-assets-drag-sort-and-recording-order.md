# 0062 - 资产页拖拽排序、四分组信用置顶、记账条常用度排序与资产变化趋势分析

- **状态**：已执行
- **影响范围**：`app/(tabs)/assets.tsx`、`app/asset-trend.tsx`（新增）、`app/_layout.tsx`、`app/record.tsx`、`app/batch-record.tsx`、`src/features/accounts/components/{AccountRow,NetWorthCard}.tsx`、`src/features/accounts/{drag-sort-rules,account-order-rules,usage-query}.ts`（均新增，含单测）、`src/features/analytics/{asset-trend-rules.ts（新增，含单测）,service.ts}`、`src/features/transactions/components/RefundSheet.tsx`、`CHANGELOG.md`、文档索引
- **生效版本**：v2.2.0（未发布，不递增）
- **关联文档**：账户模板类型（六模板）、四分组命名、三开关层级不变式与投资理财 / debt / lent 交易限制的数据层由 0064（account-templates-billing 批次）覆盖，本文只记展示与消费侧；拖拽配方先例见 [0053](0053-categories-overhaul-icons-and-diagnostics.md)，长按防误拦截教训见 [0027](0027-fix-longpress-gestures-floating-hud-and-settings-about.md)。

## 背景

1. 资产页账户只能按创建顺序排列，用户希望像分类管理一样长按拖动排序。
2. 记账时账户条按手动顺序排列，常用账户可能沉底；希望常用度优先且保留手动排序作次序。
3. 负债（信用）账户透支情况需要第一眼可见，分组应置顶。
4. 明细卡可点击直达账务分析，资产卡缺少对应的「资产变化趋势分析」二级页。

## 方案

### A. 资产页组内长按拖拽排序

- 配方与分类管理完全一致：`usePanGesture` + `activateAfterLongPress: 260`（不配 `minDistance: 0`，遵守 0027 教训防单击误拦截）、`disableReanimated + runOnJS`。
- 纯规则收口 `src/features/accounts/drag-sort-rules.ts`：`computeEffectiveDragOffset`（手指位移 + 容器滚动增量融合，钳制组内边界 ±16px 余量）、`computeDragTargetIndex`（72px 步距四舍五入吸附）、`computeRowShiftOffset`（让位位移）、`computeAutoScrollStep`（92px 边缘区、2.5→14px/帧二次曲线加速、高刷 frameScale 缩放）、`moveItemInArray`。
- 行高锁定：`AccountRow` 由 `minHeight: 64` 改为固定 `height: 72`（= `ACCOUNT_ROW_HEIGHT`），保证步距不漂移。
- 震动：激活 `hapticMedium`、跨位 `hapticSelection`、落位 `hapticSuccess`。
- 拖动仅限本组内（`dragState.groupKey` 锁定，`activeCount` = 本组账户数）；归档页不传 `dragEnabled`，不参与。
- 拖动中卡片浮起（`theme.elevation.floating` + scale 1.02 + action 描边）、其余行弹簧让位、`scrollEnabled=false` 锁外层滚动、RAF 边缘自动滚动。
- 落位持久化：调用模板批次已落地的 `accounts/service.reorderAccounts(db, orderedIds)`（单事务批量 UPDATE + `accounts_reordered` before/after 聚合日志）。页面提交**全局序列**（四组按权威组序拼接、组内应用新序），保持跨组相对顺序稳定；乐观更新内存排序防回跳，失败回读撤销。

### B/E. 四分组渲染与信用置顶

- 分组按 `templateType` 经 `groupForTemplate` 归属：credit/debt→信用账户、funds→资金账户、investment/lent→投资理财、stored→储值账户；组序沿用 `ACCOUNT_GROUP_METAS` 权威顺序（信用在上，透支第一眼可见）。
- 组标题直接用 `ACCOUNT_GROUP_METAS.label`，计数随组；空组不渲染。净资产总览卡不动、置顶。
- 页面无假设「资产在前」的锚点/滚动逻辑（全文核对，仅列表渲染顺序变化）。
- 数据层（模板枚举、分组命名、汇总口径）见 0064。

### C. 记账账户条 = 常用度 + 手动排序（双口径）

- **资产页口径**：手动 `sortOrder` 升序（拖拽落库），不受常用度影响。
- **记账条口径**：`orderAccountsForRecording(accounts, usageCounts)` —— 近 **90 天**（`ACCOUNT_USAGE_WINDOW_DAYS`，比快捷推荐的 30 天更长以降低偶发单笔扰动）使用次数降序 → 次数相同 `sortOrder` 升序 → 名称 `localeCompare('zh-Hans-CN')` 稳定兜底；纯函数不改入参。
- 常用度 SQL：`src/features/accounts/usage-query.ts` `countAccountUsage(db, sinceIsoDate)`，参数化只读直查 `transactions` 表（`account_id` 全类型计 1，`to_account_id` 非空再计 1，即转账/还款两端均计）。**架构边界**：accounts 模块不 import transactions 模块，与 quick-record/repository 推荐聚合同形态以只读 SQL 直查共享表；因 transactions/repository 归模板批次并发所有，频次查询独立落本文件。
- 消费方接线：`app/record.tsx`（收支/转账账户条 `keypadAccounts`，转账双卡 `TransferRoutePanel` 仍用原数组不受影响）、`app/batch-record.tsx`（账户选择浮窗 `pickerAccounts`）、`RefundSheet`（退回账户条）。均先按 `isAccountSelectableForTxType`（模板批次已落 rules）过滤当前类型不可用账户（expense 剔除投资理财，debt/lent 仅转账），编辑/回填账户始终保留。
- **默认选中机制原样保留**：`resolveRememberedAccountId` 四层回退（rules.ts）、record.tsx 编辑回填 / 复制回填 / 预填账户 / `accountLocked` 锁定 / 切换类型回退等推导代码一行未动；排序只改列表呈现顺序。「默认选第一个」兜底语义保留（排序后第一个 = 最常用，自然更合理）。
- **留待协调**：`app/repayment.tsx` 付款来源条排序（该文件归模板批次）；快捷 composer（quick-record/** 禁改）。

### D. 资产变化趋势分析页

- 入口：`NetWorthCard` 新增 `onPressTrend` prop，数据区包 `Pressable`（`accessibilityLabel="进入资产变化趋势分析"`，`hapticLight` + 按压降透明，照明细卡 `onPressAnalytics` 形态），右上角「趋势 ›」提示徽标；小眼睛独立按钮不受影响。卡片视觉不动。
- 路由：`app/asset-trend.tsx` + 根 `_layout.tsx` Stack 注册（标题「资产变化趋势」）。
- **趋势口径（锚点逆推回放）**：以当前各账户余额为锚点，`computeAssetTrendSeries` 先按月聚合参与账户的 `computeBalanceDeltas` 净增量，再从当前月逐月回滚：`endOf(M) = 锚点 − Σ(月份 > M 的增量)`；当前月为「至今」实时值。参与账户 = 未归档且（计入总资产或净资产），与总览卡三开关口径一致；转账/还款两端、退款入账均回放。**局限（页脚已声明）**：平账与初始余额不产生流水，历史各月不含其调整影响。
- 周期：近 6 月 / 近 12 月 / 全部（自最早流水月起），`SlidingSegmentedControl` 同账务分析。
- 图表：自绘 View 柱图（与 analytics 同款 `CHART_BAR_MAX_HEIGHT=96` 配方，零新增依赖）；净资产可为负，按 [min,max] 区间归一化柱高，负值柱用 expense 色；>12 点转横向滚动密集模式；点按某月下方卡片显示该月末净资产/总资产/总负债三项明细；hero 卡显示当前净资产大数字 + 选中月环比变化。金额走 `maskSensitiveAmount` 隐私遮罩。
- 编排：`analytics/service.getAssetTrendReport(db, range)` 只读组合 `findAllAccounts` + `findAllTransactionsForExport`；analytics 可只读 accounts/transactions，边界合规。

### AccountRow 附带改造（本批独占）

- 全彩品牌图标满幅去壳：`isBrandIconName && !isBrandLineIconName` 时 iconBadge 去 bg/radius、`AppIcon size 40`；线框/普通图标保留底章 size 20。
- 徽标非法态收敛（净资产 ⊆ 总资产不变式读侧防御）：`!includeInTotalAssets` 一律显示「不计入统计」，不再出现「计入净资产但不计入总资产」文案分支。

## 实施清单

| 文件 | 改动 |
| --- | --- |
| `src/features/accounts/drag-sort-rules.ts` + `.test.ts` | 新增：组内拖拽纯规则 + 3 组确定性单测 |
| `src/features/accounts/account-order-rules.ts` + `.test.ts` | 新增：常用度+sortOrder 排序纯规则 + 3 组单测 |
| `src/features/accounts/usage-query.ts` + `.test.ts` | 新增：近 N 天账户参与次数只读聚合 + 真实 SQLite 集成测试 |
| `src/features/analytics/asset-trend-rules.ts` + `.test.ts` | 新增：锚点逆推按月回放纯规则 + 5 组单测 |
| `src/features/analytics/service.ts` | 追加 `getAssetTrendReport` 只读编排 |
| `src/features/accounts/components/AccountRow.tsx` | 拖拽 props/手势/浮起让位动画、固定行高 72、全彩去壳、徽标防御 |
| `src/features/accounts/components/NetWorthCard.tsx` | `onPressTrend` 数据区入口 + 趋势徽标 |
| `app/(tabs)/assets.tsx` | 四分组渲染（信用置顶）、组内拖拽编排、边缘自动滚动、reorderAccounts 落库、总览卡趋势入口 |
| `app/asset-trend.tsx` | 新增趋势页（分段周期、hero+环比、自绘柱图、月度明细、口径脚注） |
| `app/_layout.tsx` | Stack 注册 asset-trend |
| `app/record.tsx` | `keypadAccounts` 常用度排序 + 类型过滤（默认选中推导零改动） |
| `app/batch-record.tsx` | `pickerAccounts` 常用度排序 + 行类型过滤 |
| `src/features/transactions/components/RefundSheet.tsx` | 退回账户条常用度排序 + refund 口径过滤 |

## 执行验证记录

- 新增单测：`drag-sort-rules.test.ts`（3）、`account-order-rules.test.ts`（3）、`usage-query.test.ts`（2，真实 SQLite）、`asset-trend-rules.test.ts`（5）共 13 用例全绿；连同 `analytics/service.test.ts` 共 18 用例通过（vitest run，2026-11-30）。
- `tsc --noEmit`：本批全部文件零错误；余下错误均在模板批次进行中的 `accounts/{rules,service}.test.ts` 与 `export/formatter.test.ts`（他人文件，未触碰，待其收尾后全量 verify 复核）。
- `eslint`：本批 17 个改动/新增文件 0 error 0 warning。
- 未打 APK、未 git 提交（按任务约束）。

## 后续验证建议

1. 模板批次（0064）落地后跑全量 `bun run verify` 复核共享文件。
2. 真机验证：组内拖拽跨位震动与边缘追随滚动、松手落库后冷启动顺序持久；拖拽中下拉刷新不误触。
3. `app/repayment.tsx` 付款来源条与快捷 composer 接入 `orderAccountsForRecording`（留待协调，见上）。
4. 趋势页真机核对：负净资产月份柱色、全部模式长历史横向滚动、隐私遮罩联动。