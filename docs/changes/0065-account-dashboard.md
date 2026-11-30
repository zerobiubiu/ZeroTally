# 0065 - v2.2.0 单账户统计看板与账户详情标题栏双按钮

- **状态**：已执行
- **影响范围**：`app/account-dashboard.tsx`（新增）、`app/account-detail.tsx`、`app/_layout.tsx`（仅 Stack 注册）、`src/features/analytics/account-dashboard-rules.ts`（新增）、`account-dashboard-rules.test.ts`（新增）、`src/features/analytics/service.ts`、`service.test.ts`、文档
- **生效版本**：v2.2.0（版本不递增，随本版本既有发布）
- **前置文档**：[0048-analytics-drilldown-and-comparison.md](0048-analytics-drilldown-and-comparison.md)、[0062-assets-drag-sort-and-recording-order.md](0062-assets-drag-sort-and-recording-order.md)、[0064-account-templates-billing-and-fees.md](0064-account-templates-billing-and-fees.md)

## 1. 背景

1. 账务分析页与资产变化趋势页均为「全账本」视角，单个账户（如某张信用卡、某个微信零钱）缺少专属统计视图：累计收支、近期趋势与支出分类构成只能靠人工翻流水估算。
2. 账户详情页编辑入口藏在头卡底部次级按钮排，与「还款 / 记一笔」等动作混排，高频编辑路径偏深；标题栏右上角一直空置。

## 2. 方案

### 2.1 单账户看板页（`app/account-dashboard.tsx`，路由参数 `accountId`）

视觉语言与账务分析 / 资产趋势同套令牌（surfaceGrouped 画布 + surfaceRaised 卡片 + 自绘 View 柱图，零新依赖），信息层级：主（身份卡余额）→ 次（KPI 与趋势柱图）→ 弱（分类构成 / 月度对照 / 口径说明）：

- **账户身份卡**：图标（全彩品牌满幅去壳 / 线框语义色底壳，照账户详情口径）+ 名称 + 类型与三开关精简标签（不计入统计 / 不计入净资产 / 不计入总资产 / 不可选 / 已归档）+ 当前余额（`describeAccountBalance` 负债正数待还口径）。
- **累计统计 KPI**：累计流入 / 累计流出 / 净流水三列 + 关联笔数（全部历史）。
- **流入 / 流出趋势**：近 30 天逐日 / 近 12 月逐月分段切换（`SlidingSegmentedControl` + 选择震动），双柱图照 analytics 配方（峰值归一化、非零最小 4px、零值 2px 灰条）；30 天窗口横向滚动（每列 18px），12 月窗口平铺。
- **支出分类构成**：本账户支出按一级分类净额降序 Top 5 横条占比（复用 `buildCategoryBreakdown` 权威口径：二级并入一级、退款抵扣、正净额占比），无支出显示空态。
- **月度收支对照**：近 6 月每月流入 / 流出 / 净额精简表（跨年自动带两位年份标签），全零窗口显示「近 6 月暂无流水」。
- **口径页脚**：流入 = 收入 + 转入 + 退款入账 + 收到还款；流出 = 支出 − 退款 + 转出 + 转出还款（含还款手续费）；平账与初始余额无流水不参与统计。

### 2.2 统计口径与查询位置

- 纯规则 `src/features/analytics/account-dashboard-rules.ts`（零 SQL、零副作用）：
  - `computeAccountFlowContribution` 单笔视角贡献——与账户详情流水行 `perspectiveAccountId` 展示方向完全一致：本账户转出计流出、转入计流入；支出 / 退款抵扣计流出、收入计流入；负债账户收到还款计流入（欠款减少）、资产账户转出还款计流出；还款手续费是普通支出流水自然计入。
  - `computeAccountFlowTotals`（净流水 = 流入 − 流出）、`buildAccountDailyFlowTrend`（30 天补零升序）、`buildAccountMonthlyFlowTrend`（12 月补零升序）、`buildAccountExpenseCategoryShares`（Top N 截断但占比基数仍为全部正净额合计）、`buildAccountDashboardReport` 组装；窗口常量统一收口。
- 只读查询编排 `src/features/analytics/service.ts` 新增 `getAccountDashboardReport(db, accountId, todayIso)`：`findAccountById` + 单次参数化 SELECT（`t.account_id = ? OR t.to_account_id = ?`，JOIN 分类两级取归属字段），账户不存在返回 null；无任何写入。查询放 analytics 域，未触碰 transactions/{service,repository} 与 accounts/{rules,service,types}（并行约束）。

### 2.3 账户详情标题栏双按钮

`Stack.Screen options.headerRight` 放两个 36×36 图标按钮（照周期账单页配方）：「看板」`bar-chart-outline` 跳 `/account-dashboard?accountId=`、「编辑」`create-outline` 跳既有 `/account-form?id=`；均带 accessibilityRole / accessibilityLabel、hitSlop 8、hapticLight 与按压透明度。页内原「编辑」次级按钮位改为「查看看板」次级入口（编辑已上提标题栏，平账保持原位），头卡其余内容（账期 / 利息 / 提醒 / 同对方合并净额 / 复制链路 / 悬浮 CTA）零改动。

## 3. 实施（改动文件清单）

- 新增文件：
  - [app/account-dashboard.tsx](../../app/account-dashboard.tsx)
  - [src/features/analytics/account-dashboard-rules.ts](../../src/features/analytics/account-dashboard-rules.ts)、[account-dashboard-rules.test.ts](../../src/features/analytics/account-dashboard-rules.test.ts)（12 条确定性单测）
- 修改文件：
  - [app/account-detail.tsx](../../app/account-detail.tsx)（标题栏 headerRight 双按钮、次级排「编辑」改「查看看板」、约束简报与新增两枚样式）
  - [app/_layout.tsx](../../app/_layout.tsx)（仅注册 `account-dashboard` Stack.Screen）
  - [src/features/analytics/service.ts](../../src/features/analytics/service.ts)（新增只读 `getAccountDashboardReport` 与行映射）
  - [src/features/analytics/service.test.ts](../../src/features/analytics/service.test.ts)（新增 2 条真实 SQLite 集成测试：转账双向 / 退款抵扣 / 还款含手续费 / 双窗口 / 分类构成、负债视角与不存在账户）
  - [CHANGELOG.md](../../CHANGELOG.md)、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)

## 4. 执行验证记录

- **执行环境**：Windows 11，Bun，Expo SDK 58 / React Native 0.88
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：
  - `node scripts/check-version.mjs`：`版本校验通过：v2.2.0`
  - `tsc --noEmit`：0 错误；`eslint .`：0 错误 0 警告
  - 专项 `vitest run src/features/analytics/account-dashboard-rules.test.ts src/features/analytics/service.test.ts`：**2 文件 / 19 用例全绿**（首轮 1 处本任务断言错误——等额分类并列时权威口径为首见稳定序而非名称序——已修正断言）
  - 全量 `vitest run`：**52 文件 / 278 用例全部通过**（含并行 worker 已落地文件）
- **验证结论**：全量门禁通过，本任务文件零报错。
- **已知限制**：柱图点按仅为无障碍朗读（看板无下钻交互）；30 天日柱 9px 标签在窄屏依赖横向滚动；未打 APK（按任务约束）。

## 5. 后续验证建议

1. 资产页进入任一账户详情：标题栏右上角应出现「看板 + 编辑」双图标；点看板进 `/account-dashboard`，点编辑进账户表单（与原次级编辑同目标）；头卡底部次级排应为「平账（未归档）+ 查看看板」。
2. 看板身份卡余额 / 类型 / 开关标签与详情页头卡一致；负债账户显示正数待还口径。
3. 造数核对：同一账户记收入、支出、退款、双向转账、信用卡还款（含手续费）后，累计流入 / 流出 / 净流水与页脚口径公式一致；平账不改变任何统计值。
4. 近 30 天 / 近 12 月切换有选择震动，30 天窗口可横向滚动且含今日；月度对照表跨年月份带两位年份。
5. 归档账户与不计入统计账户仍可打开看板（只读视角不受三开关影响）；删除账户后旧路由参数进入应显示「账户不存在」。
6. 暗色模式下柱图 / 横条 / 表格对比度正常；TalkBack 逐柱与逐行朗读金额完整。