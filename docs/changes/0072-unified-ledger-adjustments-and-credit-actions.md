# 0072 单源总账、交互体验重构、多点云备份、深色配色优化与 JSON 导入修复

- **状态**：已执行
- **影响范围**：数据库（Schema v9）、备份导出（Schema v8 与 `expo-file-system@58` 文件选择）、账户与交易、图标体系与选择浮窗、明细长按菜单、多备份点云同步、按月单日财务分析、深色主题配色与全仓文档/教程
- **生效版本**：v2.4.0（Android `versionCode: 51`）
- **前置 / 关联文档**：
  - [docs/changes/0055-diagnostics-backup-export-and-entry-cleanup.md](0055-diagnostics-backup-export-and-entry-cleanup.md)（替代自动云备份开关与历史快照保留上限口径）
  - [docs/changes/0057-remove-global-icon-style.md](0057-remove-global-icon-style.md)（扩展为通用图标全彩/线框 1:1 及统一银行分组）
  - [docs/changes/0063-transaction-row-press-menu-and-copy.md](0063-transaction-row-press-menu-and-copy.md)（替代明细长按菜单为手指锚定竖向滑选/定格菜单）
  - [docs/changes/0071-full-audit-fixes-and-polish.md](0071-full-audit-fixes-and-polish.md)
  - [docs/troubleshooting/0002-json-import-undefined-is-not-a-function.md](../troubleshooting/0002-json-import-undefined-is-not-a-function.md)（根因修复已落地）

## 背景

`v2.4.0` 合并交付四组核心架构与体验升级：

1. **单源明细、期初/平账口径收敛与账户详情操作**：确保账户详情始终作为总明细的过滤视图，账户内发起的记一笔、还款、转账及勾选生成的平账记录均单源入总明细；同时收敛期初余额与默认平账口径——新建账户不生成期初明细记录（并自动隐藏历史遗留 `opening` 项），平账默认仅调整余额不写明细、勾选「生成平账记录（计入明细收支）」时才生成一条归类收支流水；信用账户底部悬浮按钮恒留「记一笔」，信用与普通资产吸顶小卡均以「记一笔」替代「平账」（信用有欠款时交换配色，突出主色「记一笔」与柔和「还款」）。
2. **高频交互与看板体验重构**：
   - 账户图标选择浮窗半屏/键盘态上下滚动受阻、左右滑切分组不跟手；通用账户图标缺少全彩版本且国内银行拆分为三级子组过于零碎；
   - 明细长按菜单为横向行上方胶囊且松手即消失，不符合手指就近竖向滑选/定格点选习惯；
   - 云备份仅限单一 WebDAV 与单一 Google Drive 且保留「自动云备份开关」和「历史快照保留上限」配置负担；
   - 财务分析按月视图「近 6 个月趋势」优先级低于「本月单日分析」。
3. **深色模式视觉配色优化**：原有深色模式底层灰阶带偏紫蓝雾感（`#11121f`/`#222435`/`#35394c`），`surfaceSunken`/`surfaceOverlay`/`chipInactive`/`border` 同色塌陷，支出呈刺眼荧光粉（`#ff75c1`），收入/操作/转账均偏电光青色相难区分，语义底色过重，且快捷记账轻提示在深色下出现暗底暗字不可读。
4. **本地 JSON 导入崩溃修复**：`expo-file-system@58` 的 `File.pickFileAsync({ mimeTypes })` 返回 `{ result, canceled }` 包装对象，旧代码按 `File` 直接调用 `.text()` 导致所有本地 JSON 导入（含取消选择）抛出 `undefined is not a function`，且页面层将读文件异常误报为「JSON 校验未通过」。

## 方案与实施

### 1. 单源明细、期初静默与按需平账（Schema v9 / 备份 Schema v8）

- **数据库与备份向下兼容（`src/db/schema.ts`、`src/features/export/`）**：数据库保持 Schema v9（支持 `adjustment` 结构化调账列与 `CHECK` 约束），全量 JSON 备份保持 Schema v8（兼容 v1–v7 导入与历史 `adjustment` 往返），确保已升级设备与历史备份无损兼容。
- **期初余额不生成且遗留项隐藏（`app/account-form.tsx`、`src/features/transactions/repository.ts`、`service.ts`、`src/features/analytics/service.ts`）**：
  - 新建账户直接调用 `accounts/service.ts#createAccount` 写入初始余额，不再生成 `opening` 流水；
  - 列表/分页/搜索/分析/单账户看板统一过滤 `NOT (type = 'adjustment' AND adjustment_kind = 'opening')`，自动隐藏任何历史遗留期初记录（底层 `findAllTransactions` 仍保留以维持导出与级联删户完整性）。
- **平账默认仅调余额、勾选后生成平账记录（`src/features/transactions/service.ts`、`src/features/accounts/components/SettleBalanceSheet.tsx`）**：
  - 平账弹窗默认不勾选，开关文案为「生成平账记录（计入明细收支）」（投资理财负差额时禁用并提示仅调整余额）；
  - `settleAccountBalance` 未勾选时仅更新账户余额（`interestPosting` 模式同事务顺延起息日）且返回 `record: null` 不写入流水；勾选且差额非零时在同事务内写入归类 `income`/`expense` 流水，在总明细与账户详情同步可见并支持删账回滚；历史遗留 `adjustment(settle/interest)` 仍支持只读查看与删账回滚。
- **看板与趋势口径说明**：
  - `app/asset-trend.tsx` 与 `app/account-dashboard.tsx` 底部口径注释同步注明期初余额与未生成记录的平账不产生流水条目；`src/features/accounts/usage-query.ts` 90 天常用度自动排除历史 `adjustment`。

### 2. 信用账户与普通资产账户详情操作优化

- `app/account-detail.tsx`：
  - 信用账户底部悬浮按钮恒为「记一笔」（不被「还款」占用）；存在欠款时，大卡动作行以高权重实色主按钮显示「还款」，「平账」为次级按钮居右；无欠款仅保留「平账」。
  - 信用账户与普通资产账户（资金 / 投资理财 / 储值，未归档且记账时可选）上滑后的吸顶小卡统一将「平账」替换为「记一笔」：信用有欠款时「还款」采用柔和次按钮配色（`actionSubtle` / `actionTextOnSubtle`）、「记一笔」采用实色主按钮配色（`action` / `onAction`），无欠款与普通资产呈实色主按钮「记一笔」；并在吸顶小卡显示「记一笔」时自动抑制底部悬浮按钮避免双按钮重复，大卡动作行仍保留「平账」。

### 3. 账户图标 1:1 双模式体系与选择器手势重构

- `scripts/extract-icongo-vectors.mjs`、`src/shared/ui/icongo-vectors.ts`、`brand-icons.ts`、`icon-catalog.ts`：
  - 新增 28 枚手工绘制 24×24 双模式通用账户矢量（全彩 + 同构线框），实现全量 5 类共 10 个纯净账户图标分组（`通用` / `支付与 App` / `银行` / `国际卡与跨境` / `专户与理财`，全彩与线框严格 1:1，总计 333 项双模式矢量）；保留历史通用图标名称别名兼容；
  - 将 221 家境内银行收口合并为「银行 · 全彩」与「银行 · 线框」两个统一分组。
- `src/shared/ui/BottomSheet.tsx`、`src/features/accounts/components/AccountIconPickerSheet.tsx`：
  - 账户图标浮窗切换为 `BottomSheet` `dragHandleOnly` 模式（收紧把手 `failOffsetX`），主体改用 RNGH `usePanGesture` 跟手横向切组轨道 + 常开滚动的 RNGH `FlatList` + RNGH 分组条，修复半屏/键盘态无法滚动与左右滑切组卡顿，切组附选择震动。

### 4. 明细行长按手指锚定竖向菜单与松手定格

- `src/features/transactions/row-actions-rules.ts`、`TransactionPressMenuOverlay.tsx`、`useTransactionListInteractions.tsx`、`TransactionRow.tsx`：
  - 菜单改为竖向浮层并同步锚定手指按下的窗口坐标，按 **`左上 > 右上 > 左下 > 右下`** 严格顺序自动避让安全区边界；
  - 支持按住直接滑选并在松手时执行；若长按弹出后未滑动即松手，菜单自动进入 `pinned` 定格态保持展示供直接点选（点击空白遮罩或按返回键关闭）；滑入选项后再滑离至空白松手则平滑取消。

### 5. 多备份点云备份架构升级

- `src/features/cloud-backup/`（`types.ts`、`rules.ts`、`config-repository.ts`、`credentials.ts`、`native-runtime.ts`、`google-drive-provider.ts`、`service.ts`、3 个配置/快照浮窗）、`app/cloud-backup.tsx`、`src/features/settings/repository.ts`：
  - 配置模型升级为 `endpoints: CloudBackupEndpoint[]`，支持自由新增、自定义名称、独立启停与删除多个 WebDAV / Google Drive 备份点，各端点凭据按 ID 独立存入系统 `SecureStore`；
  - 移除「账本变动自动云备份」独立开关与「历史快照保存上限」配置项及自动裁剪逻辑：账本变动始终自动滚动同步单文件 `ZeroTally-auto.json`，手动备份复用单份导出产物并发向全部启用备份点生成时间戳快照（单点失败不阻塞其他端点，快照由用户自主管理）；
  - 无缝兼容自动迁移旧版单通道配置与历史凭据键。

### 6. 财务分析「本月单日分析」看板

- `src/features/analytics/`（`types.ts`、`rules.ts`、`service.ts`）、`app/analytics.tsx`：
  - 按月视图将原「近 6 个月趋势」替换为「本月单日分析」（`trendGranularity: 'day'`），完整展示当月 `1..末日` 柱状图（含支出日均参考虚线、稀疏防重叠刻度与峰日快跳），支持点击任意日期查看当日收支/结余/笔数明细并一键下钻 `/search` 查看当日原始流水；顶部收支切换同步驱动柱图与分类占比，全量遵循隐私脱敏。

### 7. 深色模式配色重构与自动化对比度门禁

- `src/theme/palette.ts`、`tokens.ts`、`design-tokens.json`、`DESIGN.md`、`tokens.test.ts`：
  - 新增 `DARK_PALETTE` 驱动 `DARK_COLORS`：冷炭灰严格递增表面层级（`#0F1216` 画布 → `#181C23` 卡片 → `#202630` 槽位 → `#222832` 悬浮层 → `#242B35` 胶囊，禁用纯黑），防眩光柔白三档文字（`#EDF2F7` / `#A8B4C4` / `#8B99AD`），静谧午夜玉青总览卡（`#102C29` + `#86E8DC`），四类财务语义色相清晰拉开且适度降饱和（支出柔珊红 `#FB7185`、收入翠绿 `#4ADE80`、转账晴蓝 `#60A5FA`、警示琥珀 `#FBBF24`），配套暗调轻染胶囊底色；
  - 新增 `src/theme/tokens.test.ts` 自动化校验 `design-tokens.json` 与运行时全量 50 组浅/深色配对均达 WCAG 2.1 AA（≥ 4.5:1）且表面明度阶梯严格递增；
  - 修复 `QuickRecordSheet.tsx` 深色模式下轻提示胶囊暗底暗字不可读问题，同步打磨 `QuickScrubOverlay.tsx`、`ConfirmDialog.tsx`、`BottomSheet.tsx`、`NetWorthCard.tsx`、`MonthlySummaryHeader.tsx`、`SlidingSegmentedControl.tsx`、`app/about.tsx` 与 `app/(tabs)/_layout.tsx` 深色细轮廓与悬浮层级。

### 8. 修复本地 JSON 导入崩溃与错误归因

- `src/features/export/native-io.ts`、`native-io.test.ts`、`app/categories.tsx`、`app/advanced-settings.tsx`：
  - 按 `expo-file-system@58` `PickSingleFileResult`（`{ result, canceled }`）契约重构 `pickJsonFileText()`，消除 `Array.isArray` 造成的 `any` 污染与运行时 `undefined is not a function` 崩溃，补充异常 URI 解码容错；
  - 拆分分类导入与全量备份导入的文件读取 `try/catch` 与 JSON 校验 `try/catch`，读取失败明确提示「读取文件失败」并记录独立诊断事件；同步修正全量导出提示文案为动态 `v8` 格式；
  - 新增 `src/features/export/native-io.test.ts` 5 项单元测试并回写 `docs/troubleshooting/0002-json-import-undefined-is-not-a-function.md`。

## 改动文件清单

- **版本与清单**：`package.json`、`app.json`、`CHANGELOG.md`、`.gitignore`
- **数据库与单源总账**：`src/db/schema.ts`、`src/db/schema.test.ts`、`src/features/transactions/types.ts`、`rules.ts`、`rules.test.ts`、`repository.ts`、`service.ts`、`service.test.ts`、`search-rules.ts`、`search-rules.test.ts`、`pagination-rules.test.ts`、`src/features/transactions/components/DeleteTransactionDialog.tsx`、`RecordKeypad.tsx`、`TransactionDetailSheet.tsx`、`TransactionRow.tsx`、`src/features/accounts/service.ts`、`usage-query.ts`、`usage-query.test.ts`、`src/features/accounts/components/SettleBalanceSheet.tsx`、`src/shared/money/money.ts`、`money.test.ts`、`app/account-form.tsx`、`app/account-detail.tsx`、`app/record.tsx`、`app/search.tsx`
- **图标体系与浮窗滚动**：`scripts/extract-icongo-vectors.mjs`、`src/shared/ui/icongo-vectors.ts`、`brand-icons.ts`、`icon-catalog.ts`、`icon-catalog.test.ts`、`BottomSheet.tsx`、`src/features/accounts/components/AccountIconPickerSheet.tsx`
- **长按竖向定格菜单**：`src/features/transactions/row-actions-rules.ts`、`row-actions-rules.test.ts`、`src/features/transactions/components/TransactionPressMenuOverlay.tsx`、`useTransactionListInteractions.tsx`、`TransactionRow.tsx`
- **多备份点云备份**：`src/features/cloud-backup/types.ts`、`rules.ts`、`rules.test.ts`、`config-repository.ts`、`credentials.ts`、`native-runtime.ts`、`google-drive-provider.ts`、`service.ts`、`service.test.ts`、`components/WebDavConfigSheet.tsx`、`GoogleDriveConfigSheet.tsx`、`CloudSnapshotsSheet.tsx`、`app/cloud-backup.tsx`、`src/features/settings/repository.ts`、`components/SettingsPanel.tsx`
- **财务分析与看板**：`src/features/analytics/types.ts`、`rules.ts`、`rules.test.ts`、`service.ts`、`service.test.ts`、`asset-trend-rules.ts`、`asset-trend-rules.test.ts`、`account-dashboard-rules.ts`、`account-dashboard-rules.test.ts`、`app/analytics.tsx`、`app/asset-trend.tsx`、`app/account-dashboard.tsx`
- **本地导入导出修复**：`src/features/export/types.ts`、`formatter.ts`、`formatter.test.ts`、`service.ts`、`service.test.ts`、`native-io.ts`、`native-io.test.ts`、`app/categories.tsx`、`app/advanced-settings.tsx`、`app/diagnostics.tsx`
- **深色主题配色与组件打磨**：`src/theme/palette.ts`、`tokens.ts`、`design-tokens.json`、`DESIGN.md`、`tokens.test.ts`、`src/features/quick-record/components/QuickRecordSheet.tsx`、`QuickScrubOverlay.tsx`、`src/shared/ui/ConfirmDialog.tsx`、`BottomSheet.tsx`、`SlidingSegmentedControl.tsx`、`src/features/accounts/components/NetWorthCard.tsx`、`src/features/transactions/components/MonthlySummaryHeader.tsx`、`app/(tabs)/_layout.tsx`、`app/about.tsx`
- **用户向教程与项目文档**：`src/features/onboarding/rules.ts`、`app/privacy.tsx`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0072-unified-ledger-adjustments-and-credit-actions.md`、`docs/troubleshooting/README.md`、`docs/troubleshooting/0002-json-import-undefined-is-not-a-function.md`

## 执行验证记录

- **执行环境**：Windows 11 + Bun + Node.js + Android SDK Build-Tools `37.0.0` + Android Studio JBR + Gradle `9.4.1`（正式签名 Keystore `zerotally-release`）
- **验证命令 1**：`bun run verify`
  - **实际输出**：
    - `node scripts/check-version.mjs`：`版本校验通过：v2.4.0`
    - `tsc --noEmit`：0 错误
    - `eslint .`：0 错误、0 警告
    - `vitest run`：`56 passed (56)`，`325 passed (325)`（含新增 `src/features/export/native-io.test.ts` 5 项、`src/theme/tokens.test.ts` 3 项及更新后的单源调账/图标/菜单/多点云备份/按月单日分析全量测试）
  - **结论**：通过
- **验证命令 2**：`bun x expo prebuild --platform android --no-install && bun run build:apk`
  - **实际输出**：`BUILD SUCCESSFUL in 3m`，输出 `android/app/build/outputs/apk/release/app-release.apk`（`65,845,618` 字节 / `62.80 MB`）
  - **结论**：通过
- **验证命令 3**：`aapt2 dump badging`、`apksigner verify --verbose --print-certs` 与 `Get-FileHash -Algorithm SHA256`
  - **实际输出**：
    - 包名与版本：`package: name='com.keepaccounts.app' versionCode='51' versionName='2.4.0'`，`targetSdkVersion:'36'`，`compileSdkVersion='37'`，`native-code: 'arm64-v8a' 'x86_64'`
    - 签名校验：`Verifies`（APK Signature Scheme v2，1 signer，`CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，RSA 2048，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`）
    - APK SHA-256：`19C8F26169F8ECD1B2CA3B11D63376D4986955B2345FDFE7245B0A80D725F7C6`
  - **结论**：通过
- **已知限制**：Node 自动化测试与静态编译无法替代 Android 实体机触摸手感、系统文件选择器 SAF 交互、真机 OLED 深色观感与实际 WebDAV/Google Drive 远端网络请求，需实机复测确认。

## 后续验证建议

1. **本地 JSON 导入实机复测**：在分类管理与高级设置分别导出 JSON 再立即重新导入，同时验证「选择文件 → 校验预览 → 确认导入」与「在系统文件选择器中按返回取消」两条路径无报错。
2. **深色模式实机观感复核**：切换至深色模式，重点检查明细总览卡、账目收支/转账/警示色区分、底部弹窗与确认框层次、快捷记账微调轻提示及财务分析「本月单日分析」柱图与日均虚线。
3. **手势与交互实机复测**：验证账户图标选择器半屏/展开/键盘态上下流畅滚动与跟手左右滑切分组；验证明细行长按在四角边缘自适应弹出竖向菜单、不松手滑选执行及未滑动直接松手定格点选；验证信用账户与普通资产账户详情页吸顶小卡及底部按钮交互。
4. **多备份点云同步复测**：配置 2 个以上备份点（含旧版本升级覆盖场景），验证账本变动自动滚动同步与手动备份并发创建快照互不阻塞。
