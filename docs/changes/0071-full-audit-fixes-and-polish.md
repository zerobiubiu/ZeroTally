# 0071 全量需求与代码健康度审计整改及体验精修

- **状态**：已执行
- **影响范围**：全仓核心业务、手势交互、图标与弹窗键盘避让、隐私脱敏、诊断日志、云备份、单测与用户向文档
- **前置文档**：`docs/changes/0069-ledger-integrity-logging-and-backup-fixes.md`、`docs/changes/0070-iconfont-domestic-bank-icons.md`
- **生效版本**：v2.3.1（`versionCode: 50`）

## 背景

针对 36 项历史需求（Q01–Q36）及全仓健康度执行专项深度审计，共识别出 12 项 P0 缺陷、21 项 P1 缺陷与若干 P2 细节缺口，并向用户确认了 5 项设计决策（全部采用 A 方案）：

1. **诊断日志入口隐藏**：连点版本号 5 次直接导航至 `/diagnostics`，不覆写 `unlocked` 开关；「在高级设置显示入口」默认保持关闭。
2. **记账账户条排序**：近 90 天使用过的账户排前、未使用排后，档内严格按资产页手动 `sortOrder` 升序；保留四层分类账户记忆默认选中机制。
3. **新建账户默认名与图标**：用户手动选过非默认图标后，再切账户类型/模板保留已选图标与对应占位名；再次点击当前默认图标不触发覆盖；`credit` 默认名收敛为「信用卡」。
4. **单日收支/结余切换**：支持隐私金额隐藏、结余带 `¥` 前缀、纯转账无收支日隐藏无效点击热区、扩大触控热区，并同步推广至 `account-detail.tsx`。
5. **整改范围**：P0 + P1 + P2 全量修复、补齐回归单测、同步教程与文档、递增版本至 `2.3.1`（`versionCode: 50`）并构建校验正式签名 Android Release APK。

## 方案与实施摘要

### 1. 数据层、领域规则、日志与云备份

- **信用账期与计息精算**：`billing-cycle-rules.ts` 修复最早消费位于未来时循环 1200 期问题；`interest-rules.ts` 升级为 `BigInt` 四舍五入精算并修正固定存款负余额误计息；`due-reminder-rules.ts` 与 `rules.ts` 新增固定存款到期日提前提醒（`kind: 'maturity'`）。
- **服务边界与事务安全**：`transactions/service.ts` 补齐编辑还款保留投资理财源并新增手续费拦截（P0-9）、`settleAccountBalance` 生成记录校验模板限制（P0-10）、放行未归档但关闭 `isSelectable` 的 `debt`/`lent` 结清转账（P0-8）、账户删除与平账日志统一归属 `accounts` 模块、补齐对手方余额快照与批量失败日志计数；`quick-record/service.ts` 与 `recurring/service.ts` 补齐模板交易限制校验；`transactions/search-rules.ts` 支持检索 `counterparty` 字段；`db/expo-client.ts` 将 `exec` 纳入写队列并在打开失败时清理缓存 Promise；`db/schema.ts` 增加每步迁移诊断日志与 v7 外键自检。
- **记账排序与分析看板**：`account-order-rules.ts` 落地两档常用度 + 档内手动序（Q28-A）；`usage-query.ts` 排除未来日期流水；`account-dashboard-rules.ts` 将退款正向计入流入避免冲负流出（P0-7）；`asset-trend-rules.ts` 锚点逆推前先回滚未来月份预记流水。
- **日志、导出与云备份**：`shared/diagnostics/logger.ts` 修复 `setDiagnosticRuntimeOptions` 不覆写 `unlocked`、关闭采集收紧清理规则后仍持久化瘦身、瞬时读盘失败不误置 `hydrated`；`export/formatter.ts` 强校验至少存在 1 个可记支出活跃账户；`export/service.ts` 覆盖导入前清空全部 `EXPORTABLE_SETTING_KEYS` 并记录恢复来源；`db/database-context.tsx`、`cloud-backup/service.ts` 与 `app/_layout.tsx` 接入 `skipAutoBackup`、`autoBackupRevision`、`clearAutoBackupPending` 与切后台跳过冷却刷盘；补齐 `security-context.tsx`、`recurring/service.ts`、`reimbursement/service.ts`、`reminders/native-reminder.ts`、`categories/portability.ts` 的单事件聚合诊断日志。

### 2. 图标、选择器与键盘避让

- **全彩去壳与矢量修正**：`scripts/extract-icongo-vectors.mjs` 剥离 `bank-if-15746235` 异常外框并重生成 `icongo-vectors.ts`（305 项）；`AppIcon.tsx` 校准浅色底板反色阈值（145）且去除全彩图标额外外框；补齐 7 处分类图标 `toCategoryLineIcon` 强制线框映射。
- **选择器与弹窗基座**：`BottomSheet.tsx` 新增 `customScrollBody` 与 `BottomSheetHandle.reportScrollOffset`（规避 React Compiler Ref 渲染警告），修复单段键盘裁切与 Android `adjustResize` 重复扣减；`AccountIconPickerSheet.tsx` 改用显式页宽横向分页 + 虚拟化 `FlatList` 解决 P0-4 横滑失效、卡顿与搜索键盘错位；同步加固 `SalaryPostSheet`、`ClearLedgerDialog` 与 `app/reimbursements.tsx` 键盘避让。

### 3. 手势交互、账本页与批量记账

- **快捷记账（P0-1）**：移除 `QuickRecordSheet.tsx` 中 `GesturePressable` 的 `requireToFail`（回归 RNGH v3 原生 `PressableWithTouchable`），修复「添加快捷」占位卡与推荐行单击失效；按模板限制与常用度过滤排序账户并动态计算面板高度；修复 `QuickTemplateComposer.tsx` 图标与默认名截断。
- **长按菜单（P0-2）与底栏手势（Q12）**：`TransactionPressMenuOverlay.tsx` 改用容器相对偏移修正 `measureInWindow` 坐标系误差，主 Tab 经 `drawer-context.tsx` 托管至根布局覆盖底栏上方并遵守 `safeInsets`；`app/(tabs)/_layout.tsx` 新增独立底栏横滑手势仅切换「明细 / 资产」且不误拉设置侧栏，拖拽资产期间自动禁翻页。
- **批量记账与明细**：`app/batch-record.tsx` 监听系统键盘收起自动恢复内置计算键盘，持久挂载分类浮窗支持一级无子类一键确认，同步按模板限制与常用度选户；`TransactionDetailSheet.tsx` 展示对方、账期与手续费；`app/(tabs)/index.tsx` 与 `app/account-detail.tsx` 落地 Q11-A 单日收支/结余切换。

### 4. 资产拖拽、看板趋势与页面一致性

- **资产页与表单**：`app/(tabs)/assets.tsx` 改为四分组全局切片原子替换 + 串行序号提交消除竞态（P0-3）；`AccountRow.tsx` 消除拖拽描边抖动；`NetWorthCard.tsx` 整卡可点且小眼睛阻止冒泡（P0-5）；`app/asset-trend.tsx` 支持负净资产零基线显示与稠密区间自动定位最新月；`app/account-dashboard.tsx` 全量隐私脱敏（P0-6）、适配 `debt`/`lent` 视角与可点趋势柱；`app/account-detail.tsx` 与 `SettleBalanceSheet.tsx` 落实 P0-8 / P0-10 并移除重复入口；`app/account-form.tsx` 落地 Q26-A、日期一键清除与定期到期提前提醒 UI；`app/repayment.tsx` 切无账户自动清空手续费（P0-12）；`app/about.tsx`、`SettingsPanel.tsx`、`app/diagnostics.tsx`、`app/advanced-settings.tsx`、`app/cloud-backup.tsx`、`app/recurring.tsx`、`RecurringEditorSheet.tsx`、`app/security.tsx` 与 `app/privacy.tsx` 完成口径统一。

### 5. 回归测试、Lint、文档与版本

- `eslint.config.js` 增加 `.c/**` 与 `.test-artifacts/**` 忽略规则，全仓 ESLint 达到 0 error / 0 warning。
- 补充 10 组 P0/P1 核心回归单测，总计 54 个测试文件 / 307 项用例。
- 同步更新 `src/features/onboarding/rules.ts`、`FirstLaunchGuideSheet.tsx`、`app/privacy.tsx`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md` 与 `CHANGELOG.md`，递增版本至 `2.3.1`（`versionCode: 50`）。

## 改动文件清单

- **版本与工程配置**：`package.json`、`app.json`、`CHANGELOG.md`、`eslint.config.js`、`scripts/extract-icongo-vectors.mjs`
- **数据库与基础层**：`src/db/expo-client.ts`、`src/db/database-context.tsx`、`src/db/schema.ts`、`src/shared/diagnostics/logger.ts`、`src/shared/ui/AppIcon.tsx`、`src/shared/ui/BottomSheet.tsx`、`src/shared/ui/brand-icons.ts`、`src/shared/ui/icongo-vectors.ts`
- **领域规则与服务层**：`src/features/accounts/{account-order-rules,billing-cycle-rules,due-reminder-rules,interest-rules,rules,service,usage-query}.ts`、`src/features/analytics/{account-dashboard-rules,asset-trend-rules}.ts`、`src/features/transactions/{repository,row-actions-rules,rules,search-rules,service}.ts`、`src/features/quick-record/{repository,service}.ts`、`src/features/export/{formatter,service}.ts`、`src/features/cloud-backup/service.ts`、`src/features/recurring/service.ts`、`src/features/reimbursement/{repository,service}.ts`、`src/features/reminders/native-reminder.ts`、`src/features/security/security-context.tsx`、`src/features/categories/{portability,service}.ts`、`src/features/navigation/drawer-context.tsx`、`src/features/onboarding/rules.ts`
- **组件与页面**：`app/(tabs)/{_layout,assets,index}.tsx`、`app/{_layout,about,account-dashboard,account-detail,account-form,advanced-settings,asset-trend,batch-record,categories,cloud-backup,diagnostics,privacy,record,recurring,reimbursements,repayment,security}.tsx`、`src/features/accounts/components/{AccountIconPickerSheet,AccountRow,NetWorthCard,SettleBalanceSheet}.tsx`、`src/features/categories/components/{CategoryDeleteDialog,CategoryEditorDialog}.tsx`、`src/features/cloud-backup/components/CloudSnapshotsSheet.tsx`、`src/features/onboarding/components/FirstLaunchGuideSheet.tsx`、`src/features/quick-record/components/{QuickRadialOverlay,QuickRecordSheet,QuickScrubOverlay,QuickTemplateComposer}.tsx`、`src/features/recurring/components/{RecurringEditorSheet,SalaryPostSheet}.tsx`、`src/features/settings/components/{ClearLedgerDialog,SettingsPanel}.tsx`、`src/features/transactions/components/{DeleteTransactionDialog,RecordKeypad,TransactionDetailSheet,TransactionPressMenuOverlay,TransactionRow,useTransactionListInteractions}.tsx`
- **测试与文档**：`src/features/accounts/{billing-cycle-rules,due-reminder-rules,interest-rules}.test.ts`、`src/features/analytics/asset-trend-rules.test.ts`、`src/features/export/{formatter,service}.test.ts`、`src/features/quick-record/service.test.ts`、`src/features/recurring/service.test.ts`、`src/features/transactions/{row-actions-rules,service}.test.ts`、`src/shared/diagnostics/logger.test.ts`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0071-full-audit-fixes-and-polish.md`

## 执行验证记录

- **执行环境**：Windows 11、Bun、Node.js（`node:sqlite`）、Android Studio JBR、Android SDK Build-Tools `37.0.0`（`signing.local.json` 正式发布签名）
- **验证命令与实际输出**：
  1. `bun run verify`：退出码 `0`
     - `check:version`：`版本校验通过：v2.3.1`
     - `tsc --noEmit`：0 错误
     - `eslint .`：0 错误、0 警告
     - `vitest run`：`Test Files 54 passed (54)`，`Tests 307 passed (307)`（耗时 3.01s）
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：退出码 `0`，`BUILD SUCCESSFUL in 5m 50s`，输出 `android/app/build/outputs/apk/release/app-release.apk`（`65,792,314` 字节 / `62.74 MB`，ABI `arm64-v8a,x86_64`，R8 开启）
  3. 产物校验：
     - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='50' versionName='2.3.1'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`
     - `apksigner verify --verbose --print-certs`：`Verifies`、`Verified using v2 scheme: true`、证书 `CN=ZeroTally, OU=Personal, O=ZeroTally`、证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`
     - APK SHA-256：`8641E2C10D19DCAB24F6D103287445C5BB05A8665851398F8A420F8E3B79178D`
- **验证结论**：全量质量门禁与正式签名 Release APK 构建校验通过，可交付真机安装测试。
- **已知限制**：手势物理手感（快捷面板占位卡点按、长按滑选动作浮层、资产拖拽、图标选择器横滑与输入法避让）及真机系统通知推送需在 Android 实体机上实测复核。

## 后续真机验证建议

1. **快捷记账与手势**：在底栏上滑拉出快捷面板，实测点击网格内「添加快捷」卡、推荐行一键入账与「常驻」按钮；在明细页分别测试页面主体横滑、底栏横滑（不误拉侧栏）、顶部日期行横滑、明细行左滑与长按滑选动作浮层（重点验证首行与贴底行不越界）。
2. **账户图标与键盘**：打开账户图标选择器，横向滑动 9 个分组，输入关键词（如「招行 / 微信」）唤起输入法，验证标题/搜索框不被顶出屏幕且搜索流畅无卡顿。
3. **资产拖拽与统计**：在资产页四分组中长按拖拽排序，退出重进验证顺序持久化；点击净资产卡（及右上角小眼睛）进入资产趋势页；打开信用/欠款/借出/投资理财账户详情与右上角看板，验证隐私隐藏、分账期还款、手续费清空与固定存款到期提醒。
4. **日志与云备份**：连续点击设置/关于页版本号 5 次验证直达 `/diagnostics` 且高级设置入口保持关闭；验证导入/云端恢复后不再触发自动云备份覆盖远端快照。
