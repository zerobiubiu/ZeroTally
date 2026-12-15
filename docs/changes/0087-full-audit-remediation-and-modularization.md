# 0087 全仓问题审计整改、安全与账本加固及架构模块化拆分

- **状态**：已执行
- **影响范围**：全仓核心账本服务、安全与云备份、Android 原生插件与构建/CI 脚本、UI 隐私脱敏与手势稳定性、跨模块边界与超长页面/组件拆分、版本与文档
- **前置文档**：[0086-ledger-row-account-and-refund-states.md](0086-ledger-row-account-and-refund-states.md)
- **生效版本**：v2.14.1（Android `versionCode` 64）

## 背景

在 v2.14.0 完成后，对仓库开展覆盖四大维度（核心账本与 SQLite、隐私安全与云备份、Android 原生与 CI 工程、UI 一致性与模块架构）的全量静态与逻辑审计，梳理出 P0 / P1 / P2 三级问题清单。经与用户确认，本次一次性完成全部 P0 + P1 + P2 项整改，包括：

1. 将 `cloud_backup_config` 与 `privacy_security_config_v1` 移出跨设备导出范围（改为仅本机保留）；
2. 将 WebDAV `allowInsecureHttp` 严格限定为 RFC1918 私网 / `localhost` / `.local`，并新增 Android 安全加固 Config Plugin（`network_security_config.xml`、`allowBackup="false"`、权限收口）；
3. 为资产趋势页补齐右上角隐私脱敏眼睛切换按钮，并收口全仓 20+ 处金额脱敏漏点；
4. 收敛全部超 550 有效行的页面/组件/服务文件，扩展 ESLint `max-lines` 门禁覆盖 `app/**/*.tsx` 与 `src/shared/ui/*.tsx`，并收敛跨模块依赖边界。

## 方案

### 1. 安全、隐私锁与备份加固

- **应用锁与 PIN 密钥派生**：`src/features/security/pbkdf2.ts` 实现纯 TypeScript PBKDF2-HMAC-SHA256（高迭代 + 随机盐），保留对旧版单轮 SHA-256 哈希的向后兼容并在解锁通过时自动无感升级；新增连续输错指数退避与冷却计数持久化；调整 `app/_layout.tsx` 锁定顺序（未完成解锁前阻断主树渲染与后台隐私遮罩无缝联动）；`AppLockOverlay.tsx` 与 `app/security.tsx`（含 `PinSecuritySheets.tsx`）强化修改/关闭应用锁前二次身份验证。
- **敏感配置导出隔离**：`src/features/settings/repository.ts` 从 `EXPORTABLE_SETTING_KEYS` 移除 `cloud_backup_config` 与 `privacy_security_config_v1`，并在覆盖导入时保留本机设备级安全与云端凭据配置。
- **备份校验与原子 IO**：`src/shared/integrity/checksum.ts` 补齐真实 SHA-256 校验与单元测试；`src/features/export/native-io.ts` 限制导入文件上限并改为临时文件原子落盘；`src/features/export/formatter.ts` 与 `formatter-validate-entities.ts` 加强实体外键、金额整数与日期校验。
- **云备份与 OAuth 加固**：`src/features/cloud-backup/rules.ts` 将 WebDAV 明文 HTTP 严格限制在 RFC1918 私网 / `localhost` / `.local`；`webdav-provider.ts` 与 `google-drive-provider.ts` / `google-drive-oauth.ts` 补齐超时控制、401 令牌刷新与响应校验；按职责拆分 `src/features/cloud-backup/service/` 目录。
- **诊断日志脱敏**：抽离 `src/shared/diagnostics/sanitizer.ts`，在落盘前对 Authorization、Bearer Token、密码、PIN 与敏感路径参数执行递归脱敏。

### 2. 核心账本、事务与规则修复

- **SQLite 事务与对账一致性**：
  - `src/db/schema.ts` 加固迁移与索引一致性；
  - `src/features/transactions/service/{write,delete,settle,queries}.ts` 修复边界校验、删除/平账/还款联动与查询去重，并抽离 `repository-mutations.ts`；
  - `src/features/accounts/service.ts` 与 `rules/billing-cycle-rules.ts` 修复账户删除/归档与账期跨月/月末边界；
  - `src/features/categories/{service,delete-reconcile,portability,portability-export}.ts` 将删除迁移与对账逻辑收口为独立事务辅助模块；
  - `src/features/recurring/{rules,mortgage-rules}.ts` 与 `service/` 拆分并修复房贷试算与周期入账重复/边界判定；
  - `src/features/reimbursement/service.ts` 与 `use-recurring-posting.ts` 修复并发重入与状态回滚。
- **消除浮点元分混算**：清理前端组件与服务中的浮点金额换算残留，统一走 `src/shared/money/money.ts` 整数分解析与格式化。

### 3. Android 原生插件、构建与 CI 工程加固

- **新增 Android 安全加固插件**：`plugins/with-android-security-hardening.js` 并在 `app.json` 注册：
  - 强制 `android:allowBackup="false"`；
  - 写入 `res/xml/network_security_config.xml`（证书信任锚限定系统根证书，明文 HTTP 边界由应用层 RFC1918/局域网白名单强校验把关）；
  - 为 `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` 补齐 `android:maxSdkVersion="32"` 并移除 `SYSTEM_ALERT_WINDOW`。
- **桌面小组件与 Windows CMake 路径加固**：
  - `plugins/with-android-quick-widget.js` 显式标注 `ZeroTallyWidgetRefreshReceiver` 为 `android:exported="false"`；
  - `plugins/with-windows-cmake-path-fix.js` 限定仅 `win32` 生效，并在根 `android/build.gradle` 新增 `androidComponents.finalizeDsl` 为原生库子工程（如 `:react-native-reanimated`）重定向短 CMake staging 目录至 `.c/s<hash>`，彻底解决较长工作区路径下 Win32 `mkdir` 248 字符上限问题。
- **脚本与 CI 加固**：`scripts/build-android-apk.mjs` 新增 `--abis` 白名单校验与必填参数校验；`scripts/generate-release-keystore.mjs`、`scripts/check-version.mjs`、`.github/workflows/ci.yml` 与 `.github/workflows/release-apk.yml` 加固版本校验与发布安全门禁。

### 4. UI 隐私脱敏、手势稳定与跨模块架构收敛

- **全仓隐私脱敏闭环**：在 `app/asset-trend.tsx` 顶栏右上角新增眼睛切换按钮，并补齐账户看板、账户详情、周期账单、报销列表、房贷计划、预算、账期详情、平账/退款/快捷/转账卡片等 20+ 处 `amountsHidden` 遮罩。
- **手势与生命周期修复**：补齐 6 处 RNGH v3 `usePanGesture` 的 `onFinalize` 复位回调，消除手势中断导致的状态卡死；`AppErrorBoundary.tsx` 适配深色模式；抽离 `src/shared/clipboard/clipboard.ts` 与 `src/shared/version/app-version.ts`；修复多处异步请求与定时器的卸载竞态。
- **跨模块边界收敛**：
  - 消除 `transactions ↔ navigation` 循环依赖；
  - 删除 `src/features/accounts/` 下 8 个历史 re-export 兼容垫片并统一测试引用至 `rules/*`；
  - 解除 `SettleBalanceSheet` 对 `categories` 内部实现的直接耦合；
  - 为全部 15 个 feature 补齐 `index.ts` 公开门面，清理 `app/` 直接引用内部 `repository` 的路径。
- **超长文件模块化拆分与 ESLint 门禁扩展**：
  - `eslint.config.js` 将 `max-lines`（550 有效行）扩展覆盖至 `app/**/*.tsx` 与 `src/shared/ui/*.tsx`；
  - 将全部超限页面与组件按单一职责拆分，包括 `app/account-form.tsx`、`app/analytics.tsx`、`app/account-detail.tsx`、`app/batch-record.tsx`、`app/record.tsx`、`app/repayment.tsx`、`app/categories.tsx`、`app/cloud-backup.tsx`、`app/search.tsx`、`app/(tabs)/_layout.tsx`、`app/account-info.tsx`、`app/credit-cycle-detail.tsx`、`app/recurring.tsx`、`app/diagnostics.tsx`、`app/reimbursements.tsx`、`app/account-dashboard.tsx`，以及 `CategoryEditorDialog`、`CategoryManageRows`、`AccountIconPickerSheet`、`SettleBalanceSheet`、`QuickRecordSheet`、`QuickTemplateComposer`、`RecordKeypad`、`TransactionDetailSheet`、`RefundSheet`、`DatePickerSheet`、`TransactionRow`、`WebDavConfigSheet`、`RecurringEditorSheet`、`BottomSheet` 等。

## 实施（关键改动清单）

- **版本与文档**：`package.json`（`2.14.1`）、`app.json`（`version: 2.14.1`、`versionCode: 64`、注册安全插件）、`CHANGELOG.md`、`README.md`、`src/features/onboarding/rules.ts`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0087-full-audit-remediation-and-modularization.md`、`eslint.config.js`。
- **原生插件、脚本与 CI**：新增 `plugins/with-android-security-hardening.js`；修改 `plugins/with-android-quick-widget.js`、`plugins/with-windows-cmake-path-fix.js`、`scripts/build-android-apk.mjs`、`scripts/check-version.mjs`、`scripts/generate-release-keystore.mjs`、`.github/workflows/ci.yml`、`.github/workflows/release-apk.yml`。
- **共享层与数据库**：`src/db/schema.ts`、`src/shared/clipboard/clipboard.ts`、`src/shared/version/app-version.ts`、`src/shared/diagnostics/{logger.ts,sanitizer.ts,DiagnosticLogTimeline.tsx}`、`src/shared/integrity/{checksum.ts,checksum.test.ts}`、`src/shared/ui/{BottomSheet.tsx,use-bottom-sheet-controller.ts,use-sheet-dismiss-gesture.ts,AppErrorBoundary.tsx}`。
- **业务模块（15 个 feature 门面与拆分）**：
  - `accounts`：删除 8 个根目录 `*-rules.ts` 垫片；新增 `index.ts` 及 `AccountDetail*`、`AccountForm*`、`AccountIcon*`、`AccountInfoSections`、`CreditCycleSummaryCard`、`SettleBalance*`、`useAccountDetail`、`useAccountForm`、`useAccountManageActions`；
  - `analytics`：新增 `index.ts` 及 `AccountDashboardSections`、`Analytics*` 组件；
  - `categories`：新增 `index.ts`、`delete-reconcile.ts`、`portability-export.ts` 及 `CategoryEditor*`、`CategoryManage*`、`CategoryChildRow`、`CategoryRootSwipeActions`、`CategoryPortabilityOverlays`、`use-category-drag-sort`；
  - `cloud-backup`：新增 `index.ts`、`google-drive-oauth.ts`、`service/` 目录、`service-google.test.ts`、`CloudBackupModals`、`CloudEndpointCard`、`WebDavConfigFields`；
  - `export`：新增 `index.ts`、`formatter-validate-entities.ts`；
  - `navigation`：新增 `components/{SwipeTabsChrome,useSwipeTabsGestures}`；
  - `quick-record`：新增 `index.ts` 及 `QuickRecord*`、`QuickTemplateComposer*`、`useQuick*`；
  - `recurring`：新增 `index.ts`、`service/` 目录及 `RecurringEditorFields`、`RecurringPlanCard`；
  - `reimbursement`：新增 `index.ts` 及 `components/ReimbursementSheets`；
  - `security`：新增 `index.ts`、`pbkdf2.ts`、`components/PinSecuritySheets`；
  - `transactions`：新增 `repository-mutations.ts` 及 `Batch*`、`DatePickerGrids`、`RecordKeypad*`、`RecordStageBody`、`RecordTopBar`、`RefundSheetForm`、`RepaymentRouteStage`、`Search*`、`TransactionDetail*`、`repayment-bootstrap`、`transaction-row-presentation`、`useBatchRecord`、`useRecordBootstrap`、`useRecordDismissGestures`；
  - `budgets` / `onboarding` / `reminders` / `settings`：补齐 `index.ts` 门面与边界收口。
- **路由页面**：精简全部超限 `app/*.tsx` 与 `app/(tabs)/*.tsx` 为纯页面壳装配并补齐隐私脱敏。

## 执行验证记录

- **执行环境**：Windows 11 + Bun + Node.js + Android Studio JBR（`C:\Program Files\Android\Android Studio\jbr`）+ Android SDK Build-Tools `37.0.0`（Gradle 9.4.1 / AGP / compileSdk 37 / targetSdk 36）。
- **验证命令与实际输出**：
  1. `bun run verify`（含 `check:version`、`tsc --noEmit`、`eslint .`、`vitest run`）：
     - `版本校验通过：v2.14.1（versionCode=64；README 已同步；SQLite Schema v10，备份格式 v8）`
     - `tsc --noEmit`：0 错误
     - `eslint .`：0 错误、0 警告（全仓所有 `app/**/*.tsx`、`src/features/**/components/*.tsx`、`src/features/**/service*.ts`、`src/shared/ui/*.tsx` 均满足 `max-lines ≤ 550`）
     - `vitest run`：**66 test files passed (66)，356 tests passed (356)**（Duration 3.80s）
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：
     - 预构建成功，`AndroidManifest.xml` 与 `network_security_config.xml` 注入生效；
     - 正式签名配置已加载（`signing.local.json`，Alias `zerotally-release`）；
     - `BUILD SUCCESSFUL in 5m 49s`（616 actionable tasks），产物：`android/app/build/outputs/apk/release/app-release.apk`（`66,387,414` 字节 / `63.31 MB`）。
  3. APK 产物安全与签名校验：
     - **SHA-256**：`5CB2EE46D9BFA3605940E9C30FFD52FE3D4E7ABAB418FF92E90F8933D718D2FE`
     - **`aapt2 dump badging`**：`package: name='com.keepaccounts.app' versionCode='64' versionName='2.14.1'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`；`READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` 均已加 `maxSdkVersion='32'`，无 `SYSTEM_ALERT_WINDOW`。
     - **`aapt2 dump xmltree AndroidManifest.xml`**：确认 `android:allowBackup=false`、`android:networkSecurityConfig=@0x7f140006`、`com.keepaccounts.app.ZeroTallyWidgetRefreshReceiver` 的 `android:exported=false`。
     - **`apksigner verify --verbose --print-certs`**：`Verifies`（APK Signature Scheme v2: `true`，1 signer，`CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，RSA 2048，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`）。
- **验证结论**：全部静态检查、类型检查、单元测试与 Android Release APK 打包、安全属性与正式签名校验均已通过。
- **已知限制**：本次仅完成静态/单测/构建产物与 Manifest/签名验证，未连接真机执行 UI 交互与生物识别/WebDAV/Google Drive 真机端到端回归。

## 后续验证建议

1. 真机安装 `app-release.apk` 回归以下核心链路：
   - 开启应用锁与 PIN 校验，验证旧 PIN 自动升级 PBKDF2、连续输错冷却与后台切回防截屏遮罩；
   - 在资产趋势页点击右上角眼睛切换隐私隐藏，并检查账户详情、看板、周期账单、报销列表与各类弹窗的金额遮罩；
   - 验证记一笔、批量记账、信用还款、账户新增/编辑、账务分析与分类拖拽排序的完整交互与手势取消复位；
   - 验证导出 JSON 不包含云备份与隐私锁配置，覆盖导入时保留本机云备份与锁配置，以及 WebDAV 公网 HTTP 拦截与局域网 HTTP 放行。
