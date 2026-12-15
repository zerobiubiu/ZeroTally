# 0088 全量升级：依赖与 CI、备份加密回滚、外部账单导入、对账、预算房贷现金流与资产洞察

- **状态**：已执行
- **影响范围**：依赖与 CI/发布工作流、备份保护与本机回滚、外部账单导入与批次撤销、账户对账、交易搜索、月度预算、周期账单与房贷分段利率、现金流与订阅预测、资产趋势洞察、云备份防回传、页面组件拆分、用户文档与版本
- **前置文档**：[0087-full-audit-remediation-and-modularization.md](0087-full-audit-remediation-and-modularization.md)
- **生效版本**：v2.15.0（Android `versionCode` 65；SQLite Schema 保持 v10，备份格式保持 v8）

## 背景

在 v2.14.1 完成全仓审计整改后，对当前项目做一次面向依赖、构建与用户使用流程的完整升级盘点：一方面将 Expo SDK 58 / React Native 0.88 / React 19 / Expo Router 58 等依赖与 CI 工作流对齐到最新兼容版本；另一方面补齐实际记账流程中仍有价值的缺口，包括外部账单导入、账户对账、备份加密与误覆盖回滚、二级预算与月度复盘、房贷分段利率、现金流与订阅预测，以及资产趋势的增长率/负债率/变化来源洞察。

## 方案

### 1. 依赖、工具链与 CI 升级

- 对齐 Expo SDK 58 兼容版本矩阵并刷新 `bun.lock`：Expo `~58.1.3`、React Native `0.88.2`、React `19.3`、Expo Router `~58.1.0`、`expo-file-system ~58.0.18`、`expo-notifications ~58.1.11`、`expo-secure-store ~58.0.4` 等；
- 新增本地备份/导入所需纯 JS 依赖：`fflate`（zip/gzip 流与解压）、`fast-xml-parser`（XLSX 工作表 XML）、`@kayahr/text-encoding`（GBK/GB18030 文本解码）；
- CI 与 Release 工作流继续固定第三方 Action Commit SHA、收紧权限并保持严格正式发布签名门禁。

### 2. 外部账单导入与撤销

- 新增 `src/features/statement-import/` 与 `app/statement-import.tsx`：基于文件魔数识别 ZIP/XLSX，解析共享字符串、内联字符串、日期序列与多工作表首表；CSV 支持 UTF-8 严格校验失败后回落 GB18030/GBK、RFC 4180 引号字段与分隔符自动识别；
- 支持微信支付、支付宝与银行常见表头；跳过退款/关闭/失败/不计收支交易并汇总原因；银行双列（收入/支出）与单金额列（方向词或正负号）均可识别；
- 生成分类推荐（精确分类名/同义词组/兜底分类）、疑似重复标记（文件内与既有账本同口径指纹）并默认不勾选重复项；提交时同一事务写入流水并保存批次；
- 撤销批次前校验流水未被编辑且未被退款、手续费、报销记录或周期账单引用，通过后逐笔删除并回滚余额、移除历史记录；历史与指纹随全量 JSON 备份白名单迁移。

### 3. 账户对账中心

- 新增 `src/features/accounts/reconciliation/` 与 `app/reconciliation.tsx`：实际余额带正负号录入，复用账户余额安全上限校验并重算差额；
- 历史记录存于 `reconciliation_history_v1`（本机/备份白名单配置，只读展示不直接改余额），按时间倒序最多 300 条；
- 合并当前账户最近 100 笔流水，按流水最后修改时间（`updatedAt`）与发生日期筛选上次对账后新增/修改的流水并展示对账面余额的增量，确保编辑旧日期流水造成的差额也能定位；界面提供「查看该账户流水」与「前往平账」入口。

### 4. 备份加密保护、回滚点与防回传

- 新增 `src/features/export/protection/` 与 `app/backup-protection.tsx`：
  - 独立备份密码经 PBKDF2-HMAC-SHA256（100,000 次）+ 随机盐派生 256 位密钥，明文 gzip 压缩后使用 AES-256-GCM（12 字节随机 nonce，AAD 绑定格式与压缩方式）封装为 `zerotally-encrypted-backup` JSON 信封；
  - 设备密钥以 base64 存于 `expo-secure-store`，密封 key-check 标记用于校验密码/设备密钥一致性；设备密钥缺失时导出直接失败关闭，不静默回退明文；修改或关闭保护前必须验证当前备份密码，历史加密备份仍可使用当时密码解锁；旧版明文备份保持兼容；
  - 实现统一 `AES-256-GCM` 后端抽象（原生 `expo-crypto` 与 Node `webcrypto` 测试注入），信封与字段严格校验并受 50 MiB 总上限约束。
- 新增 `src/features/export/rollback.ts`：覆盖导入、清空账本前在同一事务保存完整明文快照与元数据到仅存本机的 `ledger_rollback_v1` / 元信息（不进入导出白名单）；恢复前再把当前账本保存为新回滚点，支持来回切换；
 - 云备份代际与抑制：`suppressAutoCloudBackup` 与 `clearAutoBackupPending` 递增代际，导入/恢复/清空流程调用后旧定时任务携带旧代际直接失效；自动备份在等待概览、读取令牌或上传期间若代际变化，立即放弃且不清理新代际令牌；服务层增加导入/下载 50 MiB 流式读取与严格错误处理，避免恢复数据自动回传覆盖云端。

### 5. 预算、房贷、现金流与资产洞察

- **预算**：新增 `subCategoryBudgetsCents`、`monthlyPlans` 快照（最近 24 个月）、`computeDailyBudgetAllowance` 与二级分类预算列表；分类删除时同步清理预算与历史快照（一级预算可迁移合并）；
- **房贷**：新增按生效月匹配的分段利率 `MortgageRateAdjustment`、规范化与保存校验（最多 24 条、生效月唯一、0%~100%），`buildMortgageSchedule` / 房贷入账使用对应月份利率；新增 `updateMortgageRateAdjustments` 记录调整前计划摘要历史（最多 12 条），修改后使旧撤回快照失效；
- **现金流与订阅**：新增 `src/features/recurring/forecast/` 与 `app/cashflow.tsx`，复用周期计划（`isSubscription` 标记订阅）管理月度/季度/年度订阅；生成未来 12 个月预计收入/支出/结余/累计净现金流与可展开明细，并按当前自然年汇总固定支出与房贷构成；跳过已入账周期，年度汇总不将过期触发项补记到当前月；
- **资产趋势洞察**：`buildAssetTrendInsights` 计算环比变化、增长率（基期为非正不计算）、资产负债率（总资产为 0 不计算）与月度变化来源（收入/支出/退款/转账还款/调账/其他/口径残差），页面抽离 `AssetTrendInsightsCard` 展示。

### 6. 搜索增强、隐私与组件模块化

- 交易搜索支持 `refund` 类型、`totalRefundCents` 原始支出/净支出展示与 `findMatchedNoteSnippet` 备注命中上下文片段；
- 新增/修改页面统一遵循金额隐私遮罩（`amountsHidden`）与无障碍标签；
- 为控制 `max-lines` 550 有效行护栏并保持全仓 0 警告，将新增或扩展页面中的大块 UI 抽离为独立组件：`AssetTrendInsightsCard`、`BudgetTotalCard`、`BudgetCategoryBudgetList`、`BudgetMonthlyReview`、`CashflowForecastSections`、`CloudBackupOverviewCard`、`ReconciliationRecordsSection`、`StatementImportAuxCards`、`AdvancedBackupSection`、`AdvancedBackupActionSheets`、`BackupPasswordDialog`；
- 同步版本号 `2.15.0` / `versionCode 65`、CHANGELOG、README、架构说明、首启/手势技巧目录与关于页文案。

## 实施（关键改动清单）

- **配置与文档**：`package.json`（2.15.0）、`app.json`（2.15.0 / versionCode 65）、`bun.lock`、`.github/workflows/{ci,release-apk}.yml`、`.gitignore`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`、`src/features/onboarding/rules.ts`、`app/about.tsx`。
- **导出与备份**：`src/features/export/{limits.ts,rollback.ts,snapshot.ts,service.ts,types.ts,index.ts,native-io.ts,service.test.ts}`、`src/features/export/protection/{envelope.ts,index.ts,runtime.ts,protection.test.ts}`、`src/features/export/components/BackupPasswordDialog.tsx`、`src/features/export/backup-safety.test.ts`、`app/backup-protection.tsx`、`app/advanced-settings.tsx`。
- **账单导入**：`src/features/statement-import/{csv.ts,xlsx.ts,parse.ts,rules.ts,io.ts,service.ts,types.ts,text-encoding.d.ts,statement-import.test.ts}`、`components/{StatementImportAuxCards.tsx,StatementPreviewRow.tsx,StatementCategoryPicker.tsx}`、`app/statement-import.tsx`。
- **账户对账**：`src/features/accounts/reconciliation/{rules.ts,service.ts,types.ts,index.ts,components/ReconciliationRecordsSection.tsx,reconciliation.test.ts}`、`app/reconciliation.tsx`、`app/account-detail.tsx`、`src/features/accounts/index.ts`。
- **预算**：`src/features/budgets/{rules.ts,repository.ts,types.ts,index.ts,rules.test.ts,repository-extra.test.ts}`、`components/{BudgetTotalCard.tsx,BudgetCategoryBudgetList.tsx,BudgetMonthlyReview.tsx}`、`app/budgets.tsx`。
- **周期/房贷/现金流**：`src/features/recurring/{mortgage-rules.ts,types.ts,service.ts,service/mortgage-rate.ts,service/posting.ts,mortgage-rate.test.ts}`、`components/{MortgageRatePanel.tsx,RecurringEditorSheet.tsx}`、`forecast/{rules.ts,service.ts,types.ts,index.ts,forecast.test.ts,components/CashflowForecastSections.tsx,components/SubscriptionEditorSheet.tsx}`、`app/{mortgage-schedule.tsx,recurring.tsx,cashflow.tsx}`。
- **分析与搜索/云备份**：`src/features/analytics/{asset-trend-rules.ts,service.ts,asset-trend-insights.test.ts,components/AssetTrendInsightsCard.tsx}`、`src/features/transactions/{search-rules.ts,types.ts,service/batch.ts}`、`src/features/cloud-backup/{rules.ts,service.ts,service/auto-backup.ts,service/pending-state.ts,service/sync.ts,webdav-provider.ts,google-drive-provider.ts,components/CloudBackupOverviewCard.tsx}`、`src/features/settings/{repository.ts,repository.test.ts,components/SettingsPanel.tsx,components/AdvancedBackupSection.tsx,components/AdvancedBackupActionSheets.tsx}`、`app/{asset-trend.tsx,cloud-backup.tsx,search.tsx,_layout.tsx}`。

## 执行验证记录

- **执行环境**：Windows 11 + Bun + Node.js + Android SDK Build-Tools 37.0.0（Expo SDK 58 / React Native 0.88.2 / Gradle 9.4.1 / compileSdk 37）。
- **验证命令与结果**：
  1. `bun run verify`：
     - `版本校验通过：v2.15.0（versionCode=65；README 已同步；SQLite Schema v10，备份格式 v8）`
     - `tsc --noEmit`：0 错误
     - `eslint .`：0 错误、0 警告（新增/修改页面与组件均满足 max-lines ≤ 550）
     - `vitest run`：**74 test files passed（74），385 tests passed（385）**；新增备份保护/语句导入/对账/预算扩展/房贷分段利率/资产洞察/现金流预测/回滚与自动备份代际竞争测试全部通过。
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：
     - 预构建成功（`Finished prebuild`，Android 原生工程重新生成）；
     - 首次直接执行 Gradle 构建时，Maven Central 重定向至 `repo.reactnative.dev` 下载 `react-android:0.88.2` AAR 超时失败；随后使用本机代理环境变量 `JAVA_TOOL_OPTIONS="-Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=7890 -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=7890"` 重跑 `bun run build:apk` 成功（最终包含全部修复的增量重构建 `BUILD SUCCESSFUL in 3m 39s`，579 actionable tasks），这是本地网络下载问题而非代码/配置缺陷；
     - 产物：`android/app/build/outputs/apk/release/app-release.apk`，大小 `66,960,374` 字节（63.86 MB）。
  3. APK 产物签名与安全属性校验：
     - **SHA-256**：`0efe425e6836648e9c8b63744d46572edacd995d49e9d17d7ae71047f52457a5`
     - **`aapt2 dump badging`**：`package: name='com.keepaccounts.app' versionCode='65' versionName='2.15.0'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`；`READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` 均带 `maxSdkVersion='32'`，未包含 `SYSTEM_ALERT_WINDOW`。
     - **`aapt2 dump xmltree AndroidManifest.xml`**：确认 `android:allowBackup=false`、`android:networkSecurityConfig=@0x7f140006`、`com.keepaccounts.app.ZeroTallyWidgetRefreshReceiver` 的 `android:exported=false`。
     - **`apksigner verify --verbose --print-certs`**：`Verifies`，APK Signature Scheme v2 `true`，1 个签名者，`CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，RSA 2048，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与既有正式发布证书一致）。
- **验证结论**：版本校验、类型检查、ESLint（0 错误 0 警告）、384 项 Vitest 单测/集成测试、Android 预构建、Release APK 正式签名构建与产物属性校验全部通过。
- **已知限制**：本次验证覆盖静态检查、单测/集成测试、Android 构建及 APK 产物签名/Manifest 校验；未在真机或模拟器上执行新页面的端到端 UI 手势、系统生物识别、云端 WebDAV/Google Drive 实网同步与不可逆文件选择交互回归。

## 后续验证建议

1. 在 Android 真机或模拟器安装 Release APK，人工回归：备份保护开启/修改/关闭与错误密码解锁、覆盖导入回滚点的来回恢复、云端加密快照恢复、账单文件选择（含 GBK CSV 与 XLSX）、对账记录与差额定位、现金流展开与订阅编辑、房贷分段利率保存/历史对照、二级预算与月度复盘。
2. 观察真实设备上 50 MiB 级备份的导出/解密耗时与内存占用，确认大文件场景的界面反馈与安全限制符合预期。
3. 检查云端恢复后自动备份恢复窗口（默认 20 秒）内不会立即将恢复后的数据或空账本回传覆盖历史快照。
