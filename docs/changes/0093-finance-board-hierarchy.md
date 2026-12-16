# 四页财务看板统一阅读层级

- **状态**：已执行
- **生效版本**：v2.19.0（Android versionCode 69）
- **影响范围**：账务分析、资产变化趋势、单账户统计、信用卡账期详情
- **前置文档**：`docs/design/0002-ux-interaction-guardrails.md`、`src/theme/DESIGN.md`

## 背景

这四页都是查看已经发生的财务汇总，但阅读顺序互不一致：

1. 账务分析把支出、收入、结余做成同样大的三列，和明细总览「支出为主」的层级脱节。
2. 资产变化趋势把「近 6 月 / 近 12 月 / 全部」放在当前净资产前面，而这个开关并不改变顶部数字。
3. 单账户统计把当前余额做成主数字，净流水和流入、流出并列成小号三列。用户刚从账户详情进来，余额已经看过。
4. 账期详情把剩余待还和本期消费净额做成同样大的两个数字。
5. 单账户与资产趋势的密集柱图标签用了 9px、10px、11px，低于设计尺度规定的最小 12px。资产趋势、单账户统计、账期详情在宽屏下没有沿用 680dp 居中内容区。

## 方案

每页只保留一个主数字，控件放在它真正改变的内容旁边，其余指标降一级。不改统计口径、路由和还款动作。

- **账务分析**：本期支出使用 30px 主数字，收入和结余放在下一行。切期按钮触控区改为 48dp。趋势轴标签固定 12px，超过 12 根柱时只显示首尾、选中柱和固定步长。
- **资产变化趋势**：当前净资产留在最上方。时间范围移到「月末净资产」图上方。进入页面仍默认展开最近一个月；该月净资产保持较大，总资产和总负债缩小。
- **单账户统计**：身份卡里的当前余额改为 18px。累计统计以净流水为 30px 主数字，累计流入和流出放在下面。打开页面即读出最近一段的流入、流出和净额。
- **账期详情**：剩余待还为 30px 主数字。消费总额、退款抵扣、已抵扣还款、本期消费净额排成次级网格；系统字体达到 140% 时改为单列。切期按钮改为 48dp。
- 四页滚动内容在窗口宽度 ≥ 600dp 时居中限宽 680dp。卡片内分割线改为 1px `divider` 色，不再使用半像素发丝线。

## 实施

- `app/analytics.tsx` 所引用的 `AnalyticsSummaryCard`、`AnalyticsTrendSection`、分类与账户卡片
- `app/asset-trend.tsx`、`src/features/analytics/components/AssetTrendInsightsCard.tsx`
- `app/account-dashboard.tsx`、`src/features/analytics/components/AccountDashboardSections.tsx`
- `app/credit-cycle-detail.tsx`、`src/features/accounts/components/CreditCycleSummaryCard.tsx`
- `src/features/analytics/chart-axis-rules.ts` 与对应单测
- `package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md` 版本戳

## 执行验证记录

- **执行环境**：Windows，bun，Android SDK build-tools 37.0.0，Android Studio JBR。
- **验证命令与实际输出**：
  - `bun run verify`：版本校验通过 v2.19.0（versionCode=69；SQLite Schema v11，备份格式 v8）；`tsc --noEmit`、`eslint .` 通过；Vitest 83 个文件、415 项测试通过。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 4m 22s`。
  - `aapt2 dump badging`：`package: versionCode='69' versionName='2.19.0'`；`application-label:'ZeroTally'`；`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --print-certs`：退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，67,036,974 字节；SHA-256 `ecd62611de5197a1d4070ca313da1d5b3724af2186061a3987a0dbb8a3e04c13`。
- **验证结论**：版本、类型、静态检查、单元测试与 Release 签名包通过。本轮没有在模拟器里逐页点开这四页。
- **已知限制**：柱图在超过 12 根时隐藏部分横轴文字，选中柱和首尾仍显示；每根柱的无障碍标签仍包含完整日期和金额。
