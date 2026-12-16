# 现代化人机交互与整体设计优化（M1-M4）实施记录

- **状态**：已执行
- **生效版本**：v2.16.0（Android versionCode 66）
- **影响范围**：`app/`、`src/theme/`、`src/shared/`、`src/features/navigation/`、`src/features/settings/`、`src/features/transactions/`、`src/features/accounts/`、`src/features/statement-import/`、`src/features/onboarding/`、`src/features/budget/`（预算文案）等
- **前置方案**：`docs/design/0001-modern-hci-ux-redesign-proposal.md`
- **兼容性**：零破坏性变更；SQLite Schema v10 与备份格式 v8 不变，既有路由、手势触发路径与 16 个 feature 公共门面兼容（`statement-import` 补齐 `index.ts` 公开门面）

## 背景

v2.15.0 在功能广度与色彩无障碍上已有扎实基座，但存在主界面入口与手势过度隐蔽、操作反馈缺少可撤销闭环、设置抽屉 14 项扁平堆叠、排版与圆角偏离规范、减弱动态效果与大字号支持缺失等体验债务。本任务按 `docs/design/0001-modern-hci-ux-redesign-proposal.md` 的 M1–M4 四个增量阶段完整落地，并保持数据契约、备份契约、既有路由与肌肉记忆零破坏。

## 方案与实施

### 基础能力与设计系统

- **主题令牌**（`src/theme/tokens.ts`、`src/theme/palette.ts`、`src/theme/design-tokens.json`、`src/theme/tokens.test.ts`）：
  - 新增 `toastBg / toastText / toastAction / skeleton / skeletonHighlight` 语义令牌，深浅色均纳入测试；token 对比度配对由 50 组扩展至 55 组并全部通过 WCAG 2.1 AA（>= 4.5:1）；
  - `SurfaceCard` 圆角统一为 `theme.radius.lg (16)`，并同步清理各页残留 14/18px 卡片圆角。
- **共享 UI 原子库**（`src/shared/ui/`）：
  - 新增 `ToastProvider` + `useToast`（队列防叠加、默认 4.5s/读屏带操作 8s、操作回调与关闭、liveRegion、宽屏 520dp 居中）与纯规则 `toast-queue.ts` + 单测；
  - 新增 `Skeleton`（`LedgerSkeleton` / `AssetsSkeleton`，遵循 Reduce Motion 退化为静态底块）；
  - 新增 `MoneyText`（等宽数字、隐私脱敏、语义色与完整中文读屏金额标签），配套纯规则 `shared/money/money-accessibility.ts` + 单测；
  - 新增 `StatusBadge`（六种语义胶囊，图标 + 文字双通道）与 `FormField`（统一标签、2px 聚焦描边、清除按钮、liveRegion 错误提示），已接入 `BackupPasswordDialog` 与「提醒与小组件」页真实表单，替代手写 `TextInput` 容器；
  - 抽取 `src/shared/privacy/mask.ts` 供共享组件与安全 feature 共用，消除 `shared → features` 反向依赖。
- **动效与响应布局**（`src/shared/motion/`、`src/shared/layout/`）：
  - `useReducedMotion` 订阅系统减弱动态效果，`presets.ts` 统一时长/弹簧参数；开启后 ConfirmDialog、BottomSheet、SettingsDrawer、QuickRecordSheet 降级为 120ms 淡入淡出，MonthlySummaryHeader 取消切期横移，AccountRow/记账键盘取消装饰缩放；
  - `computeContentLayout` / `useContentWidth` 在窗口宽度 >= 600dp 时为核心内容提供 680dp 居中约束、底部弹窗与快捷面板使用 520dp 居中上限；配套纯规则单测。

### M1 发现性与反馈闭环

- **顶栏与底栏**（`src/features/navigation/components/SwipeTabsChrome.tsx`、`app/(tabs)/_layout.tsx`）：标题前补回「☰」菜单图标并共用触控热区；明细页增加 44×44 搜索直达按钮；资产页增加对账图标入口；底栏上缘新增 24×3 微抓手上滑提示；底栏与周期分段限制字号放大上限 1.25。
- **设置抽屉四区重构**（`src/features/settings/components/SettingsPanel.tsx`、`useSettingsStatusSummaries.ts`）：按「账务工具 / 财务规划 / 备份与安全 / 偏好与帮助」分组，外观切换下沉至偏好区，顶部保留 48dp 级「i」关于入口；状态摘要全部经各 feature 公开只读门面聚合（`getLatestStatementBatch`、`getReconciliationStatusSummary`、`getBudgetConfig`、`getPendingRecurringCount`、`getReimbursementStatusSummary`、`getCloudBackupStatusSummary`、`isBackupEncryptionEnabled`、`getDailyReminderConfig`、`useSecurity`），不直连内部仓储。
- **全局撤销反馈**：
  - 记一笔保存（单笔新建立即可撤销删除、继续记下一笔与编辑保存轻提示），逻辑抽至 `record-save-feedback.ts`；
  - 底栏长按 `+` 扇形极速入账改为全局撤销提示条；
  - 账户归档（编辑页/详情页/删除引导流）与分类归档接入撤销（`restoreAccount` / `restoreCategory`），移除归档阻断确认弹窗；
  - 常规单笔删除（无退款、无手续费、非还款/退款/调账，且未被原支出或核销流水报销记录引用）直接删除并弹出 5 秒撤销，通过 `restoreTransaction` 保留原 ID 重放余额增量原样恢复；含关联退款、手续费、还款、退款、调账或被 `getReimbursementReferenceForTransaction` 命中的交易仍保留二次确认，避免报销关联被静默清理；
  - 新增 `src/features/navigation/quick-record-intent.ts`，支持从记一笔页显性回到快捷面板。
- **账户详情顶栏**（`app/account-detail.tsx`、`AccountDetailStyles.ts`）：收口为「看板 + 更多」，编辑、账户对账、账户信息、归档/恢复收进统一 ActionSheet。

### M2 无障碍底线与明细体验

- **列表与明细行**（`TransactionRow.tsx`、`transaction-row-presentation.ts`、`AccountRow.tsx`、`AccountDetailTransactionsSection.tsx`）：
  - TransactionRow 改为 `minHeight: 60` + `paddingVertical: 10`，AccountRow 改为 `minHeight: 72`，容器行高随大字号延展；行内分割统一改为 `InsetDivider` 缩进细线；
  - 下行左槽在常规时间态轻量回显「时间 · 备注摘要」，退款状态优先；新增「明细行显示备注摘要」开关（默认开启）并接入明细页、搜索页、账户详情与账期详情；
  - 账户拖拽按组内实测行高动态计算步距（`resolveGroupRowStride`），常态仍保持 72dp 基准；
  - 明细页由 `ScrollView` 升级为扁平化 `FlatList`，保留 90% 触底懒加载、下拉刷新与横滑切页协同；冷启动/切期未就绪时渲染 `LedgerSkeleton`；资产页渲染 `AssetsSkeleton` 并延后净资产卡首帧；空态提供主按钮「记第一笔」与次级入口「导入微信/支付宝账单」。
- **无障碍与适配**：
  - 关键表单错误、确认弹窗错误、提示条接入 `accessibilityLiveRegion="polite"`；补齐开关、可展开分类、选中胶囊、加载按钮等 `accessibilityState`；
  - 总览卡在 `fontScale >= 1.4` 时双列指标切换上下堆叠（`layout-rules.ts` + 单测）；底栏标签、周期分段、记账键盘键帽限制 1.25 倍；
  - 收紧独立图标按钮触控热区（总览切期/眼睛、抽屉关于、首启更多入口、账户详情顶栏、搜索/对账入口、快捷面板头部等）。
  - `SettingLinkRow` 读屏标签改为拼接标题、状态摘要 `valueText` 与副标题，避免抽屉状态摘要被显式标签覆盖而不可朗读。
- **排版与组件收敛**：
  - 全仓清零固定数字字号 `9 / 10 / 11 / 13 / 15 / 22` 与离尺字号 17，统一落在 `12 / 14 / 16 / 18 / 20 / 24 / 30 / 36` 尺度；
  - 全仓清零非标字重 `'500'` / `'700'`，统一 `400 / 600`；
  - `StatementPreviewRow` 采用 `StatusBadge` + `MoneyText`；`NetWorthCard`、`AccountRow` 采用 `MoneyText`。

### M3 核心记账与复杂流程人性化

- **记一笔**（`app/record.tsx`、`RecordKeypadInputBar.tsx`、`RecordKeypadGrid.tsx`、`RecordTopBar.tsx`、`service/queries.ts`）：
  - 新增 `getFrequentCategoryNotes` 查询当前分类近 30 天高频备注，聚焦备注时在输入栏上方浮出最多 4 条历史备注胶囊，点按填入并收起键盘；
  - 数字/运算符/退格/次要与主保存键按压态升级为 `scale 0.97` + `chipInactive` 轻染（减弱动效开启时仅背景变色），键帽字号上限 1.25；
  - 顶栏右侧新增「快捷与批量记账」闪电入口，通过 ActionSheet 显式进入快捷记账面板或批量记账；
  - 交互处理拆分为 `useRecordFormHandlers`、备注加载拆分为 `useRecordNoteSuggestions`，保持页面文件在 ESLint 550 行护栏内。
- **账户表单**（`AccountFormBankInfoCard.tsx`、`app/account-form.tsx`）：新建态将卡号/开户行/开户日/对方折叠为单行「补充卡号与开户信息（选填）」，编辑态已有内容自动展开；折叠按钮带 `accessibilityState={{ expanded }}`。
- **账单导入**（`app/statement-import.tsx`、`StatementImportStepper.tsx`、`StatementPreviewFilters.tsx`、`StatementImportFileCard.tsx`、`StatementImportAuxCards.tsx`）：
  - 顶部 3 步进度指示（选择文件 → 核对分类 → 确认入账）；
  - 预览区筛选胶囊：全部 / 疑似重复（N）/ 需确认分类（N），筛选状态按原始行索引更新草稿；
  - 导入按钮明确呈现「导入已选 N 笔至账户名」，解析失败统一可行动中文提示。
- **触感反馈总开关**（`InteractivePreferencesSection.tsx`、`shared/haptics/haptics.ts`、`settings/repository.ts`）：高级设置新增「交互偏好」区，包含明细行备注摘要与触感反馈开关；`haptics.ts` 全部震动函数受全局开关门控，启动时由根布局从 SQLite 同步偏好。

### M4 情景引导与宽屏适配

- **首启与情景提示**（`onboarding/rules.ts`、`FirstLaunchGuideSheet.tsx`、`ContextualTipBanner.tsx`、`app/(tabs)/index.tsx`、`app/(tabs)/assets.tsx`）：
  - 首启弹层收敛为 3 张认知卡片（本机数据与加密云备份、点击 `+` 开始记账、导入微信/支付宝账单）；
  - 新增 `ContextualTipBanner`：记满 3 笔提示快捷面板手势、账户数 ≥ 3 提示组内长按拖拽、单月记满 10 笔提示点击总览卡进入分析；已读集合持久化于 `contextual_tips_seen_v1` 并兼容对象/数组解析，每条全局仅展示一次。
- **用户文档同步**：更新 `README.md`、`src/theme/DESIGN.md`、`app/gestures-guide.tsx`（经 onboarding 目录单一数据源自动同步）与 `docs/architecture/overview.md`；版本升至 `2.16.0`，Android `versionCode 66`。

## 改动文件清单

- **共享与主题**：`src/theme/tokens.ts`、`src/theme/design-tokens.json`、`src/theme/tokens.test.ts`、`src/theme/DESIGN.md`；`src/shared/ui/{ToastProvider,Skeleton,MoneyText,StatusBadge,FormField,EmptyState,SurfaceCard,SettingRow,ConfirmDialog,BottomSheet,Button,SlidingSegmentedControl,toast-queue}.tsx/.ts` 及测试；`src/shared/motion/*`、`src/shared/layout/*`、`src/shared/privacy/mask.ts`、`src/shared/money/money-accessibility.ts`、`src/shared/haptics/haptics.ts`、`src/shared/ui/use-bottom-sheet-controller.ts`。
- **导航与设置**：`app/_layout.tsx`、`app/(tabs)/_layout.tsx`、`app/(tabs)/index.tsx`、`app/(tabs)/assets.tsx`、`src/features/navigation/components/SwipeTabsChrome.tsx`、`src/features/navigation/quick-record-intent.ts`、`src/features/settings/{index,repository}.ts`、`src/features/settings/use-ledger-row-note-setting.ts`、`src/features/settings/components/{SettingsPanel,SettingsDrawer,useSettingsStatusSummaries,InteractivePreferencesSection}.tsx`、`app/advanced-settings.tsx`。
- **明细与账户**：`app/record.tsx`、`app/(tabs)/index.tsx`、`app/account-detail.tsx`、`app/account-form.tsx`、`app/categories.tsx`、`app/statement-import.tsx`、`app/search.tsx`、`app/credit-cycle-detail.tsx`、`app/analytics.tsx`、`app/budgets.tsx`；`src/features/transactions/{delete-undo-rules,layout-rules,repository}.ts`、`src/features/transactions/service/{delete,queries}.ts`、`src/features/transactions/components/{TransactionRow,transaction-row-presentation,MonthlySummaryHeader,RecordTopBar,RecordKeypad,RecordKeypadGrid,RecordKeypadInputBar,RecordStageBody,RecordQuickToolsSheet,LedgerFlatRowItem,useTransactionListInteractions,useRecordFormHandlers,useRecordNoteSuggestions,record-save-feedback}.tsx/.ts`；`src/features/accounts/components/{AccountRow,AccountDetailStyles,AccountDetailTransactionsSection,AccountFormBankInfoCard,AccountFormStyles,AccountFormFooterAndManage,AccountDeleteFlow,useAccountManageActions,useAccountForm,NetWorthCard}.tsx/.ts`、`src/features/accounts/rules/drag-sort-rules.ts`、`src/features/accounts/reconciliation/{rules,service}.ts`。
- **其它 feature 与页面**：`src/features/statement-import/{index,service}.ts`、`src/features/statement-import/components/{StatementImportStepper,StatementPreviewFilters,StatementImportFileCard,StatementImportAuxCards,StatementPreviewRow}.tsx`、`src/features/onboarding/{rules,repository,index}.ts`、`src/features/onboarding/components/{FirstLaunchGuideSheet,ContextualTipBanner}.tsx`、`src/features/recurring/service/{store,service}.ts`、`src/features/reimbursement/service.ts`、`src/features/cloud-backup/service/{status,service}.ts`、`src/features/quick-record/components/{QuickRecordSheet,QuickRecordSheetChrome,useQuickRecordSheetGestures}.ts`、`src/features/budgets/components/BudgetTotalCard.tsx`、`src/features/transactions/components/DeleteTransactionDialog.tsx`、`app/cashflow.tsx`、`app/recurring.tsx`、`app/backup-protection.tsx` 等；另含全仓字号/字重/圆角收敛涉及的相关文件。
- **文档与版本**：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/architecture/overview.md`、`docs/design/0001-modern-hci-ux-redesign-proposal.md`、`docs/design/README.md`、`docs/changes/README.md`、本文件。

## 执行验证记录

- **执行环境**：Windows x64，Bun 1.4.5，Node，Expo SDK 58 / React Native 0.88.2 / TypeScript 6 / Vitest 5.1.2。
- **验证命令**：
  - `bun run verify`（`check:version` + `tsc --noEmit` + `eslint .` + `vitest run`）
  - 测试输出：`Test Files 81 passed (81)`、`Tests 403 passed (403)`（含新增 toast 队列、金额读屏标签、情景提示规则、大字号堆叠阈值、宽屏布局规则、拖拽实测步距、删除资格规则、`restoreTransaction` 与分类高频备注查询测试）。
  - 静态门禁：版本校验通过（v2.16.0 / versionCode=66 / SQLite Schema v10 / 备份格式 v8）；TypeScript 0 错误；ESLint 0 错误 0 警告（含全部 550 行 `max-lines` 护栏）。
  - 排版扫描：全仓固定数字字号仅剩 `12 / 14 / 16 / 18 / 20 / 24 / 30`，非标字重 `'500'/'700'` 为 0；卡片圆角 14/18 为 0。
  - APK：执行 `bun x expo prebuild --platform android --no-install && bun run build:apk` 构建成功（`BUILD SUCCESSFUL in 5m 15s`），产物 `android/app/build/outputs/apk/release/app-release.apk`（67,030,514 字节 / 63.93 MB）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='66' versionName='2.16.0'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion:'37'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`；v2 签名方案通过（v1/v3 false），签名者证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`5f982cd3f8f8906ff9641ebf6507eb0fbb7825041aa9404c25c22732324c47c9`。
- **已知限制**：Android 真机/模拟器上的系统减弱动态效果、150%/200% 大字号与 TalkBack 人工走查受本机无可用设备限制未执行；已通过纯规则单测、源码接线检查与 ESLint/TypeScript 门禁覆盖静态与逻辑层。APK 在本机构建后仍建议在真机完成浅/深色、大字号、减弱动效与 TalkBack 走查。

## 后续建议

1. 在 Android 真机验证 `fontScale 150% / 200%` 与系统「移除动画」开启时各页实际排版和手势回归。
2. 后续可继续把 `FormField` 推广到其余手写表单（预算编辑、还款表单等），进一步收敛同类输入容器。
3. 云备份状态摘要目前基于本地配置与待备份令牌推断，后续可在同步完成后持久化最近成功时间与错误摘要以展示更精确的相对时间。
