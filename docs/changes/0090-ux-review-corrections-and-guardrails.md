# 设计评审修正：顶栏纯粹化、底栏动效与堆叠提示条

- **状态**：已执行
- **生效版本**：v2.16.0（Android versionCode 66）
- **影响范围**：`app/`、`src/features/navigation/`、`src/features/settings/`、`src/features/transactions/`、`src/features/accounts/`、`src/shared/ui/`、`src/theme/`、用户文档
- **前置文档**：`docs/changes/0089-modern-hci-ux-redesign.md`
- **设计护栏**：`docs/design/0002-ux-interaction-guardrails.md`
- **兼容性**：不修改 SQLite Schema、备份格式与路由契约；删除仅服务于已否决入口的 `quick-record-intent.ts` / `RecordQuickToolsSheet.tsx`

## 背景

`0089` 落地后，根据界面评审要求修正以下设计偏差：主 Tab 顶栏出现不必要的菜单/搜索/对账入口；账户详情右上角带文字「看板 + 更多」；底栏出现常驻微抓手；设置抽屉把外观选择下沉进分组且分组不合理；撤销提示条仅单条串行、无倒计时圆环与渐隐；卡片内部分隔线过淡；记一笔顶栏新增闪电入口导致转账页分类管理按钮消失、中间页签位置跳动；日小计被改为胶囊包裹。以上均按用户明确要求回退或重做，并沉淀为 `docs/design/0002-ux-interaction-guardrails.md`。

## 方案与实施

### 顶栏与页面入口

- 主 Tab 顶栏恢复纯粹统一：移除标题前 `☰` 图标、明细页搜索图标、资产页对账图标；保留点击标题/右滑打开设置抽屉、明细周期分段、资产「新增」按钮；搜索/分类/导入/对账集中在设置抽屉。
- 账户详情右上角仅保留一个绿色无文字看板图标（`bar-chart-outline`）；移除「更多」ActionSheet 及顶栏文字按钮。编辑/归档走「账户信息 ›」→ 编辑账户表单，对账走设置抽屉。
- 删除 `src/features/navigation/quick-record-intent.ts` 与 `src/features/transactions/components/RecordQuickToolsSheet.tsx`，同步移除 `app/(tabs)/_layout.tsx`、`app/record.tsx` 中的快捷/批量入口接线。

### 记一笔顶栏稳定性

- `RecordTopBar` 改为左/中/右三栏等宽布局：左侧关闭按钮固定 44dp，中间支出/收入/转账页签 `flex: 1` 居中，右侧在非编辑态所有类型（含转账）始终显示分类管理按钮；编辑态为等宽删除按钮，避免中间页签位移。
- 移除闪电快捷入口与关联面板，分类管理按钮不再因切换转账而消失。

### 设置抽屉分组与外观置顶

- 恢复外观切换（系统/浅色/深色）置顶卡片，使用全宽 `SlidingSegmentedControl`，不再作为「偏好与帮助」组的前置行。
- 四组重排为：
  - 账务工具：搜索账单 / 分类管理 / 账单导入 / 账户对账
  - 财务规划：预算管理 / 周期账单 / 现金流与订阅 / 报销追踪
  - 数据与安全：云备份 / 备份保护 / 隐私与安全 / 高级设置
  - 偏好与帮助：提醒与小组件 / 手势与快捷技巧
- 保留行右侧只读状态摘要与读屏拼接（含 `valueText` / `subtitle`）。

### 日小计样式恢复

- 明细页 `LedgerFlatRowItem` 与账户详情 `AccountDetailTransactionsSection` 的每日右侧「支 / 收 / 结余」恢复纯文本可点击切换样式，移除胶囊背景、边框、圆角与额外切换图标；恢复 `gap: 10`、左缩进 12、最小高度 32 的原样式。

### 底栏 UI/UX 与一次性箭头提示

- 移除常驻 24×3 微抓手与对应容器占位常量。
- 应用打开/底栏挂载时播放一次绿色主题向上箭头（`arrow-up`，`theme.colors.action`）上滑闪烁动画：两轮向上滑出并渐隐，动画完成后卸载；开启减弱动态效果时改为约 0.9 秒的淡入淡出。
- 底栏细节优化：活动 Tab 图标增加柔和 `actionSurface` 胶囊高亮；点击未选中 Tab 增加轻触震动；FAB 外环增加描边与底色区分；减弱动态效果下 FAB 按压改用透明度替代缩放。

### 全局提示条（Toast）堆叠与倒计时

- 重写 `toast-queue.ts` 纯状态机：
  - 活动提示最多 `MAX_ACTIVE_TOASTS = 3`，按进入顺序上下纵向罗列；
  - 第 4 条起进入 `pending` 等待队列（上限 6 条，超出丢弃最旧等待项）；
  - 活动提示渐隐移除后按 FIFO 递补等待项；未知 id 不改变状态。
- 重写 `ToastProvider`：
  - 每条提示常态透明度 0.9，减少对主界面的抢占；
  - 左侧 `CountdownRing` 倒计时圆环（32dp）内显示剩余秒数，与自动收起同步；
  - 进入淡入 + 轻微上移，结束或点击操作后 200ms 渐隐退出（减弱动态效果 120ms）；
  - 等待队列非空时在活动列表上方显示两层堆叠条与「还有 N 条提示排队」胶囊；
  - 读屏带操作提示延长至 8 秒，`accessibilityLiveRegion="polite"` 保留。
- 更新 `toast-queue.test.ts` 覆盖活动上限、纵向罗列顺序、FIFO 递补、未知 id 幂等与等待队列溢出丢弃。

### 分隔线可见度

- `divider` 语义令牌：浅色由 `#f0f1f3` 调整为 `PALETTE.neutral[200]`（`#d3dee4`），深色由 `rgba(237, 242, 247, 0.07)` 调整为 `DARK_PALETTE.neutral[750]`（`#28303d`）。
- `InsetDivider` 高度由 `StyleSheet.hairlineWidth` 改为 `1`，保证多条卡片数据分隔清晰。

### 文案与文档同步

- 更新 `src/features/onboarding/rules.ts`、`app/(tabs)/index.tsx` 情景提示、`app/account-dashboard.tsx` 注释、`README.md`、`docs/architecture/overview.md`、`src/theme/DESIGN.md`。
- 新增 `docs/design/0002-ux-interaction-guardrails.md` 固定交互红线与修改前检查清单；在 `docs/design/0001` 头部标注修订关系；更新 `docs/README.md`、`docs/design/README.md`、`docs/changes/README.md`。

## 改动文件清单

- **顶栏/底栏/导航**：`src/features/navigation/components/SwipeTabsChrome.tsx`、`app/(tabs)/_layout.tsx`、删除 `src/features/navigation/quick-record-intent.ts`。
- **账户详情/日小计**：`app/account-detail.tsx`、`src/features/accounts/components/AccountDetailStyles.ts`、`src/features/accounts/components/AccountDetailTransactionsSection.tsx`、`src/features/transactions/components/LedgerFlatRowItem.tsx`、`app/account-dashboard.tsx`。
- **记一笔**：`src/features/transactions/components/RecordTopBar.tsx`、`app/record.tsx`、删除 `src/features/transactions/components/RecordQuickToolsSheet.tsx`。
- **设置抽屉**：`src/features/settings/components/SettingsPanel.tsx`。
- **Toast 与共享 UI**：`src/shared/ui/toast-queue.ts`、`src/shared/ui/toast-queue.test.ts`、`src/shared/ui/ToastProvider.tsx`、`src/shared/ui/InsetDivider.tsx`。
- **主题/文案/引导**：`src/theme/tokens.ts`、`src/theme/DESIGN.md`、`src/features/onboarding/rules.ts`、`app/(tabs)/index.tsx`。
- **文档**：`README.md`、`docs/architecture/overview.md`、`docs/design/0001-modern-hci-ux-redesign-proposal.md`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/design/README.md`、`docs/README.md`、`docs/changes/README.md`、本文件。

## 执行验证记录

- **执行环境**：Windows x64，Bun 1.4.5，Expo SDK 58 / React Native 0.88.2 / TypeScript 6 / Vitest 5.1.2。
- **验证命令**：
  - `bun run verify`（`check:version` + `tsc --noEmit` + `eslint .` + `vitest run`）
  - 测试输出：`Test Files 81 passed (81)`、`Tests 403 passed (403)`；静态检查 0 错误 0 警告。
  - APK：执行 `bun x expo prebuild --platform android --no-install && bun run build:apk` 构建成功（`BUILD SUCCESSFUL in 5m 38s`），产物 `android/app/build/outputs/apk/release/app-release.apk`（67,028,094 字节 / 63.92 MB）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='66' versionName='2.16.0'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`compileSdkVersion:'37'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`；V2 签名通过，证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`375a30af0c5b38e571da1d1bd5516018cfb06eeec0e4444e4a2eed5d7e45d795`。
- **已知限制**：无连接真机/模拟器，动画观感与大字号/减弱动态效果下的实际观感仍待真机走查。

## 后续建议

1. 后续任何涉及顶栏、底栏、记一笔顶栏、Toast、分隔线或设置分组的改动，先对照 `docs/design/0002-ux-interaction-guardrails.md` 的红线表。
2. 真机验证打开应用时绿色向上箭头仅播放一次且结束后不占位、不遮挡点击；多操作并发时最多 3 条 Toast 纵向罗列、溢出堆叠与渐隐递补正常。
