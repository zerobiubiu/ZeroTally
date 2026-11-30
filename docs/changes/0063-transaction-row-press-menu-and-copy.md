# 0063 - v2.2.0 明细行长按滑选动作菜单、左滑补复制与类型感知固定顺序

- **状态**：已执行
- **影响范围**：`src/features/transactions/row-actions-rules.ts`（新增）、`row-actions-rules.test.ts`（新增）、`components/TransactionRow.tsx`、`components/TransactionPressMenuOverlay.tsx`（新增）、`components/useTransactionListInteractions.tsx`、`components/TransactionDetailSheet.tsx`、`app/(tabs)/index.tsx`、`app/account-detail.tsx`、`app/search.tsx`、文档
- **生效版本**：v2.2.0（版本不递增，随本版本既有发布）
- **前置文档**：[0027-fix-longpress-gestures-floating-hud-and-settings-about.md](0027-fix-longpress-gestures-floating-hud-and-settings-about.md)、[0033-fix-expanded-bottom-sheet-swipe-down.md](0033-fix-expanded-bottom-sheet-swipe-down.md)

## 1. 背景

1. 明细单条账目此前仅支持「点按开详情浮窗」与「左滑出 退款/修改/删除 菜单」，缺少 iOS 式「按住滑到动作上松手即执行」的快捷通道。
2. 左滑菜单没有「复制」，而详情浮窗已有完整复制链路（`copyFromId` 跳记一笔页），两处能力不对齐。
3. 左滑菜单（退款→修改→删除）与详情按钮排（修改→退款→复制→删除）顺序不一致，且可用性判定散落在行组件与详情浮窗两处，存在口径漂移风险。

## 2. 方案

### 2.1 类型感知动作构建单点权威

新增纯函数模块 `src/features/transactions/row-actions-rules.ts`：

- 固定全序 **编辑 → 复制 → 删除 → 退款**（`ROW_ACTION_ORDER`），按类型过滤不可用项但保持相对顺序不变。
- 可用性矩阵（与详情浮窗既有 gating 完全一致）：

| 类型 | 编辑 | 复制 | 删除 | 退款 |
|---|---|---|---|---|
| expense | ✅ | ✅ | ✅ | ✅ |
| income | ✅ | ✅ | ✅ | ❌ |
| transfer | ✅ | ✅（双账户） | ✅ | ❌ |
| refund | ✅（退款编辑弹窗） | ❌ | ✅ | ❌ |
| repayment | ✅（还款页） | ❌ | ✅ | ❌ |

- `buildRowActions(item, handlers)` 同时按「类型可用性」与「回调是否提供」双重过滤；`rowActionColors` 收口四个动作的语义色（修改=actionSubtle、复制=chipInactive、删除=expense 实色、退款=warningSubtle）。
- 左滑菜单、长按浮层与详情浮窗底部按钮排共用同一全序：详情排渲染顺序调整为 修改 → 复制 → 删除 → 退款（各按钮 gating 不变，仅调顺序）。左滑渲染保持「数组末项贴行右缘最先露出」的 iOS 手风琴手感：expense 退款贴右缘，其余类型删除贴右缘。
- 配套确定性单测 `row-actions-rules.test.ts`：五种类型 key 序列、缺回调剔除、onPress 分发、浮层布局与命中几何。

### 2.2 长按滑选手势配方（套用 0027 教训）

行上新增 `longPressPanGesture`，与既有左滑 `panGesture` 以 `useCompetingGestures`（Race，无 requireToFail）组合：

| 参数 | 值 | 依据 |
|---|---|---|
| activateAfterLongPress | 300 | 照 fabRadialPanGesture |
| minDistance | 99999 | 0027：设 0 会被微抖提前激活抢单击 |
| activeOffsetX/Y、failOffsetY | 不设 | 300ms 内快速横划/纵划由原生 touchSlop 让位左滑（10px）与列表滚动 |
| disableReanimated / runOnJS | true / true | 全仓 Animated.Value 驱动惯例 |

- `onActivate`：置 `didLongPressRef`（`handleRowPress` 开头拦截长按后误触）、收起已展开左滑（`snapTo(0, false)`）、以 `event.absoluteX/Y` 为取消死区原点（RNGH v3 激活瞬间 translation 归零，0033）、`measureInWindow` 取行屏幕坐标交给 Hook 开浮层（`hapticMedium`）。
- `onUpdate`：按手指屏幕坐标 hit-test，选中变化才 `hapticSelection`。
- `onDeactivate`：提交选中动作（`hapticLight` 后执行；删除走既有确认弹窗，不直接删）；`onFinalize`：只取消不执行；两者均在 80ms 后复位 `didLongPressRef`（照 fab 的 suppressFabTap 模式）。
- 与外层互斥不加显式 require/simultaneous：长按激活后 RNGH Orchestrator 自动取消同视图左滑 pan；外层翻页（±14px）/月份头（±8px）/纵向滚动在长按未满时按既有阈值自然分流。

### 2.3 顶层浮层挂点与取消死区

- 新组件 `TransactionPressMenuOverlay`：`pointerEvents="none"` 全透传（触摸全程由行上长按 pan 托管），`zIndex: 120 / elevation: 28`（照 QuickScrubOverlay 先例），挂载于 `interactions.overlays`——三个消费页根部均已渲染，路由无关；行/日卡片/搜索 itemShell 三层 `overflow: 'hidden'` 决定行内浮层必被裁剪，故不走行内展开条。
- 浮层状态（actions/layout/origin/activeIndex）存于 Hook 而非行内，搜索页 FlatList 回收不影响。
- 布局纯函数 `computePressMenuLayout`：优先行上方（间距 16px），顶部放不下翻到行下方；水平以行中心对齐并钳位到屏幕 12px 安全边距。胶囊 64×52、间隙 6、内边距 10/8，选中项放大 1.12 + 描边高亮。
- 命中纯函数 `hitTestPressMenuOption`：距长按原点 < 42px（取消死区，照 radial-menu-rules）或滑出命中带（垂直容差 12px）返回 null；带内按 stride 取索引并钳位，间隙宽容命中相邻项。
- 菜单打开期间列表开始滚动（三页既有 `onScrollBeginDrag → closeAllSwipes`）即关闭浮层（`closeAllSwipes` 已并入清空 pressMenu）。
- 浮层仅渲染动作图标（create/copy/trash/return-down-back），不渲染分类图标；行组件分类图标的 `toCategoryLineIcon` 恒线框映射原样保留。

### 2.4 复制链路接线

`useTransactionListInteractions` 将既有 `handleCopy`（`/record?copyFromId=`，refund/repayment 直接拒绝）暴露进 interface 与 return；三个消费页行渲染补 `onCopy={interactions.handleCopy}` 与 `pressMenuControls={interactions.pressMenuControls}`。转账复制带双账户、日期取今天，由记一笔页既有逻辑承接，零新增跳转代码。

## 3. 实施（改动文件清单）

- 新增文件：
  - [src/features/transactions/row-actions-rules.ts](../../src/features/transactions/row-actions-rules.ts)、[row-actions-rules.test.ts](../../src/features/transactions/row-actions-rules.test.ts)
  - [src/features/transactions/components/TransactionPressMenuOverlay.tsx](../../src/features/transactions/components/TransactionPressMenuOverlay.tsx)
- 修改文件：
  - [src/features/transactions/components/TransactionRow.tsx](../../src/features/transactions/components/TransactionRow.tsx)（actions 改用 buildRowActions、新增 onCopy/pressMenuControls props、长按 pan 与 Race 组合、行容器 ref 测量）
  - [src/features/transactions/components/useTransactionListInteractions.tsx](../../src/features/transactions/components/useTransactionListInteractions.tsx)（暴露 handleCopy、pressMenu 状态与 open/update/finish 控制通道、overlays 挂浮层、closeAllSwipes 并关菜单）
  - [src/features/transactions/components/TransactionDetailSheet.tsx](../../src/features/transactions/components/TransactionDetailSheet.tsx)（底部按钮排调整为 修改→复制→删除→退款，gating 不变）
  - [app/(tabs)/index.tsx](../../app/(tabs)/index.tsx)、[app/account-detail.tsx](../../app/account-detail.tsx)、[app/search.tsx](../../app/search.tsx)（仅补 onCopy 与 pressMenuControls 接线）
  - [CHANGELOG.md](../../CHANGELOG.md)、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)

## 4. 执行验证记录

- **执行环境**：Windows 11，Bun，react-native-gesture-handler ~3.3.0（v3 hooks API）
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：
  - `node scripts/check-version.mjs`：`版本校验通过：v2.2.0`
  - 本任务全部文件 `tsc --noEmit` 0 错误、`eslint` 0 错误 0 警告（首轮两处本任务类型错误——RN 新类型下 View ref 须 `ComponentRef<typeof View>`、`StyleSheet.absoluteFill` 替代 absoluteFillObject——已修复）
  - `vitest run src/features/transactions/row-actions-rules.test.ts`：**11 passed (11)**；`vitest run src/features/transactions`：**7 文件 / 55 用例全绿**
  - 全量 `bun run verify` 已按协调约定复跑一次：typecheck 剩余错误全部位于他人并行改动文件（`src/features/accounts/**`、`app/(tabs)/assets.tsx` 的 `onPressTrend`、`app/account-form.tsx`、`src/features/export/formatter.test.ts`、`src/features/analytics/asset-trend-rules.ts` 的 `BalanceDelta` 引用及 `app/account-detail.tsx:30` 对 accounts/rules `supportsCardInfo` 的既有 import）；lint 0 错误（2 条警告均在他人文件 `app/account-form.tsx`）；vitest 全量 **43 文件通过 / 4 文件失败（211 用例通过 / 5 失败）**，失败全部位于 `accounts` 与 `export` 他人改动面，本任务 transactions 面 7 文件 55 用例全绿。
- **验证结论**：本任务范围内通过（本任务文件 tsc/eslint 零问题、专项与 transactions 全量单测全绿）；全量门禁待他人 accounts/export 改动落地后由主 Agent 复跑判定。
- **已知限制**：长按滑选手感（300ms 阈值、42px 死区、胶囊命中容差）需 Android 真机体验确认；未打 APK。

## 5. 后续验证建议

1. 明细/账户详情/搜索三页：单击行仍开详情浮窗、快速左滑仍出菜单（新增「复制」且顺序为 修改｜复制｜删除｜退款，expense 退款贴右缘最先露出）、快速纵划仍正常滚动列表。
2. 按住行约 0.3s 触发中震动后浮层绽放：滑到「删除」松手应弹既有删除确认而非直接删；滑到「复制」松手跳记一笔页且转账带双账户；按住不动或微动（<42px）松手应无任何动作。
3. refund/repayment 行菜单仅「修改｜删除」；修改分别进退款编辑弹窗与还款页。
4. 浮层打开时开始滚动列表应立即关闭浮层；系统取消（来电等）不得执行任何动作。
5. 分类图标在行内仍恒线框（toCategoryLineIcon 映射未被重构丢失）。