# 四页财务看板按各自任务分开排版

- **状态**：已执行
- **生效版本**：v2.20.0（Android versionCode 70）
- **影响范围**：账务分析、资产变化趋势、单账户统计、信用卡账期详情
- **前置文档**：`docs/changes/0093-finance-board-hierarchy.md`
- **替代关系**：替代 0093 中「四页共用一个主数字模板」的排版；0093 里的宽屏限宽、12px 轴标签、1px 分割线和切期触控区仍然有效

## 背景

0093 把四页都收成「一个 30px 主数字，其余降一级」。这四页回答的问题并不相同，套同一套层级会把对照、趋势、账户和账单都做成同一种卡。

## 方案

每页只按自己的任务排，不互相模仿。

- **账务分析**：支出、收入、结余恢复并列（20px）。这一页先回答「这一期收支结余怎么样」，再由下方的「支出分析 / 收入分析」决定柱图、分类和大额排行。环比、日均、结余率和峰值日仍留在摘要卡里。
- **资产变化趋势**：顶部仍是当前净资产，时间范围仍放在月末柱图上，因为那个开关不改变当前净资产。选中月份的净资产、总资产、总负债恢复同一字号，三者是该月的资产负债构成。
- **单账户统计**：身份卡里的当前余额恢复为 30px，用来锚定「这是哪个账户、现在多少」。累计流入、流出、净流水恢复并列（16px），表示全部历史的来龙去脉，不再单独放大净流水。趋势图仍默认读出最近一段。
- **账期详情**：改成账单行。消费总额、退款抵扣、本期消费净额、已抵扣还款逐行左标签右金额；剩余待还作为这一期的结果放在最后一行（24px），下面才是「去还这一期」。左右滑动切期保留。

统计口径、入口和还款动作不变。

## 实施

- `src/features/analytics/components/AnalyticsSummaryCard.tsx`
- `src/features/analytics/components/AnalyticsStyles.ts`
- `src/features/analytics/components/AssetTrendInsightsCard.tsx`
- `app/account-dashboard.tsx`
- `src/features/accounts/components/CreditCycleSummaryCard.tsx`
- `package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md` 版本戳

## 执行验证记录

- **执行环境**：Windows，bun，Android SDK build-tools 37.0.0，Android Studio JBR。
- **验证命令与实际输出**：
  - `bun run verify`：版本校验通过 v2.20.0（versionCode=70；SQLite Schema v11，备份格式 v8）；`tsc --noEmit`、`eslint .` 通过；Vitest 83 个文件通过。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 4m 50s`。
  - `aapt2 dump badging`：`package: versionCode='70' versionName='2.20.0'`；`application-label:'ZeroTally'`；`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --print-certs`：退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，67,036,886 字节；SHA-256 `218221dcac0da7a59c773924ac39dfd2661d2bbfd9e31735715c077eec1fadf8`。
- **验证结论**：版本、类型、静态检查、单元测试与 Release 签名包通过。本轮没有在模拟器里逐页点开这四页。
- **已知限制**：柱图在超过 12 根时隐藏部分横轴文字，选中柱和首尾仍显示；每根柱的无障碍标签仍包含完整日期和金额。
