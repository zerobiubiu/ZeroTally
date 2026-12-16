# 底栏与切页动效重构：60dp 扎实通栏 + 顶边指示条 + 无环纯圆略凸 8dp

- **状态**：已执行
- **生效版本**：v2.22.0（Android versionCode 72）
- **影响范围**：`src/features/navigation/`、`app/(tabs)/`、`src/features/onboarding/rules.ts`、`src/theme/DESIGN.md`、`docs/design/0002-ux-interaction-guardrails.md`、版本与项目文档
- **前置 / 替代文档**：替代 `docs/changes/0092-bottom-bar-ui-ux-optimization.md`、`docs/changes/0095-bottom-bar-selection.md`，修订 `docs/design/0002-ux-interaction-guardrails.md` 底栏条款

## 背景

此前三轮底栏微调（v2.16 / v2.18 / v2.21）停留在 `54dp` 贴底栏 + `62dp` 白环大圆 + 下方「记一笔」文字的旧骨架内，存在纵向挤压（48dp 选中色块仅剩 3dp 缝隙）、基线错位、`26dp` 夸张凸起切穿账单与切页动画生硬跳变等问题。经交互样例对比（含悬浮岛排除、6 套非悬浮扎实通栏与方案 2 四变体精调）后，用户最终选定 **变体 2A（60dp 扎实贴底通栏 + 顶边 28×2.5dp 短指示条 + 居中 52×52dp 无外环纯圆「+」略突出 8dp）**，并要求补齐明细页 ⇄ 资产页的跟手切页动效与交互 UX。

## 方案

### 1. 纯几何与回顶规则单一权威定义（`bottom-dock-rules.ts`）

- 新增 [bottom-dock-rules.ts](../../src/features/navigation/bottom-dock-rules.ts) 与单元测试 [bottom-dock-rules.test.ts](../../src/features/navigation/bottom-dock-rules.test.ts)：
  - `TAB_BAR_BODY_HEIGHT = 60dp`、`TAB_FAB_SIZE = 52dp`、`TAB_FAB_PROTRUSION = 8dp`、`TAB_CENTER_SLOT_WIDTH = 76dp`、`TAB_INDICATOR_WIDTH = 28dp`、`TAB_INDICATOR_HEIGHT = 2.5dp`；
  - `computeBottomBarMetrics(bottomInset)` 统一输出 `barTotalHeight`、`containerHeight`、`fabBottomOffset`（`16dp`）、长按扇形精确圆心 `radialOriginBottom` 与启动箭头高度 `swipeHintBottom`；
  - `shouldScrollTabToTop(scrollOffsetY)` 统一判定再次点按当前已选中 Tab 时是否触发回顶（阈值 `24dp`）。

### 2. 变体 2A 独立底栏组件与全链路跟手切页动效（`SwipeTabsBottomBar.tsx` / `useSwipeTabsGestures.ts`）

- 将底栏从 `SwipeTabsChrome.tsx` 拆分为单职责组件 [SwipeTabsBottomBar.tsx](../../src/features/navigation/components/SwipeTabsBottomBar.tsx)（`SwipeTabsChrome.tsx` 保持 re-export 零破坏，并消除 ESLint `max-lines` 告警）。
- **扎实贴底外观**：全宽 `surfaceRaised` 背景 + 顶部 `1px border` 分隔线，无漂浮悬浮感；窗口宽度 `>= 600dp` 时三栏内容继续沿用全站 `680dp` 居中限宽。
- **居中无环纯圆主按钮**：`52×52dp` 纯玉青正圆（`hitSlop={4}`），去掉外圈白环与下方「记一笔」文字，顶边略突出底栏 `8dp`（相比旧版 `26dp` 缩减近 70%），仅保留柔和 `floating` 投影，按压缩放 `0.94`（减弱动态效果下改透明度反馈）。
- **明细 ⇄ 资产 1:1 跟手切页动效**：
  - **顶边短指示条双端交接**：左右 `28×2.5dp` 玉青指示条由 `scrollProgress` 驱动双端同步 `scaleX` 收拢/舒展与透明度过渡（`[0, 0.52, 1]` 与 `[0, 0.48, 1]`），自然避开居中 `+` 圆钮、零穿帮；
  - **双层图标与文字连续交叉淡入淡出**：每个 Tab 叠放「未选中线框灰层」与「选中实心玉青 + 粗体正文层」，随 `scrollProgress` 实时平滑交叉过渡，选中图标附带 `0.92 → 1` 轻呼吸缩放；
  - **减弱动态效果闭环**：[useSwipeTabsGestures.ts](../../src/features/navigation/components/useSwipeTabsGestures.ts) 接入 `useReducedMotion()`，开启系统减弱动态效果时点按切页改用 `120ms` `Easing.out(Easing.cubic)` 平滑过渡替代弹簧，底栏同步停用缩放仅保留平滑透明度过渡。
- **二次点按回顶 UX**：在 [drawer-context.tsx](../../src/features/navigation/drawer-context.tsx) 新增 `registerTabScrollTopHandler` / `triggerTabScrollTop`，[index.tsx](../../app/(tabs)/index.tsx) 与 [assets.tsx](../../app/(tabs)/assets.tsx) 注册回顶处理器；在页面滚离顶部 `> 24dp` 后再次点按当前已选中 Tab 时平滑滚回顶部并触发 `hapticLight()` 轻震确认，已在顶部时安静无干扰。
- **既有手势与底栏右滑侧栏打通**：底栏横向手势与页面主体共用同一份横向拖拽与抽屉拉出逻辑——明细页底栏向右滑动同样支持 1:1 跟手拉出左侧设置侧栏；底栏上滑快捷记账、横滑切页单次轻震、长按 `+` 5 项对称扇形极速入账（圆心精确对齐）与启动一次性绿色向上箭头均完整保留。

### 3. 护栏、教程与文档同步

- 修订 [0002-ux-interaction-guardrails.md](../design/0002-ux-interaction-guardrails.md) 底栏条款，同步 [rules.ts](../../src/features/onboarding/rules.ts)、[DESIGN.md](../../src/theme/DESIGN.md)、[overview.md](../architecture/overview.md)、`README.md`、`CHANGELOG.md`、`package.json`、`app.json` 与索引文档。

## 实施（改动文件清单）

- 新增：`src/features/navigation/bottom-dock-rules.ts`、`src/features/navigation/bottom-dock-rules.test.ts`、`src/features/navigation/components/SwipeTabsBottomBar.tsx`、`docs/changes/0096-grounded-bottom-bar-and-tab-transitions.md`
- 修改：`src/features/navigation/components/SwipeTabsChrome.tsx`、`src/features/navigation/components/useSwipeTabsGestures.ts`、`src/features/navigation/drawer-context.tsx`、`app/(tabs)/_layout.tsx`、`app/(tabs)/index.tsx`、`app/(tabs)/assets.tsx`、`src/features/onboarding/rules.ts`、`src/theme/DESIGN.md`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`README.md`、`CHANGELOG.md`、`package.json`、`app.json`

## 执行验证记录

- **执行环境**：Windows x64；Bun 1.4.5；Android SDK build-tools `37.0.0`；Android Studio JBR。
- **静态检查与单元测试**：`bun run verify`
  - 版本校验：`版本校验通过：v2.22.0（versionCode=72；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：0 错误、0 警告。
  - Vitest：`Test Files 84 passed (84)`、`Tests 419 passed (419)`（含 `bottom-dock-rules.test.ts` 4 项单测）。
- **Android Release APK 构建与产物校验**：
  - 构建命令：`bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL in 6m 30s`。
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`，大小 `67,036,098` 字节（63.93 MB）。
  - APK SHA-256：`e4e260ea0cdb77ae2772246168b1e958b016fa03c442d594a775db94997b3f20`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='72' versionName='2.22.0'`、`targetSdkVersion:'36'`、`compileSdkVersion:'37'`、`application-label:'ZeroTally'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：退出码 0，`Verifies`（V2 正式签名），证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：版本门禁、静态类型、ESLint（零告警）、全量 419 项单测与 Release 正式签名 APK 校验全部通过。
- **已知限制**：本轮未在实体手机或模拟器上实机运行录制；切页跟手交叉动画流畅度、8dp 略凸投影观感与二次点按回顶手感建议在真机安装最新 APK 走查确认。

## 后续验证建议

- 真机安装最新 APK 后，在浅色与深色模式下重点验证：
  1. 慢速左右跟手拖曳明细 ⇄ 资产页时，顶边 `28×2.5dp` 指示条双端收拢/舒展交接、图标线框↔实心与文字粗细的同步淡入淡出效果；
  2. 在明细页和资产页向下滚动后，再次点按当前已选中 Tab 能否平滑回顶并轻震确认（在顶部时无打扰）；
  3. 居中 `52dp` 无环圆钮点按记一笔、长按 5 项对称扇形（圆心精确对齐）与底栏上滑快捷记账半屏窗的手感。
