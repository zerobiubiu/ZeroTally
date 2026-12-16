# 底栏 UI/UX 优化：统一热区、单次触感与宽屏对齐

- **状态**：已执行
- **生效版本**：v2.18.0（Android versionCode 68）
- **影响范围**：`src/features/navigation/`、`src/features/onboarding/`、用户文档与版本配置
- **前置文档**：`docs/changes/0090-ux-review-corrections-and-guardrails.md`、`docs/design/0002-ux-interaction-guardrails.md`

## 背景

底栏已具备双 Tab + 居中凸起「记一笔」主按钮与一次性上滑箭头提示，但走查现有真机界面（v2.17.0）发现三处具体体验问题：

1. **主操作文字不可点**：实测无障碍节点中「记一笔」文字位于 62×62dp 按钮触控区之外（文字中心约 y=2312，按钮外形止于 y≈2290），点按文字不触发记账，长按文字也不唤出扇形快捷菜单。
2. **Tab 点按双震**：`renderTabButton` 在非选中 Tab 点按时先触发 `hapticLight()`，随后 `navigateToIndex` 再触发 `hapticSelection()`，与既有「点按与横滑统一一次轻震」约定不符。
3. **宽屏导航离散**：底栏 `itemsRow` 始终铺满整屏宽度，窗口宽度 ≥ 600dp 时三项导航仍贴近屏幕两端，与全站 680dp 居中内容区不对齐。

## 方案

### 1. 「+」圆钮与「记一笔」文字合并为同一主操作热区

- 将 `Pressable` 改为 62×80dp 固定热区（`TAB_FAB_OUTER_SIZE × (TAB_FAB_OUTER_SIZE + TAB_FAB_LABEL_BLOCK_HEIGHT)`），把原本外置的「记一笔」文案收进同一按钮内，并使用函数子节点按按压态仅缩放/淡化圆钮本体，避免文字随按压缩放跳动。
- 圆钮、文字共用同一 `GestureDetector(fabRadialPanGesture)`：
  - 点按圆钮或文字：轻震并进入完整记一笔；
  - 长按圆钮或文字：轻震后绽放扇形快捷记账，松手即记并撤销；
  - 从文字或圆钮处上滑：仍由底栏外层上滑手势呼出快捷记账半屏窗。
- `TAB_FAB_LABEL_BLOCK_HEIGHT` 保持 18dp（文案 `lineHeight 14 + 上下 margin 2`），不改变 FAB 凸出高度、径向菜单圆心计算和底栏容器高度；保留减弱动态效果时的透明度按压态。

### 2. 单次触感与读屏提示

- 删除底栏 Tab `onPress` 中的前置 `hapticLight()`，统一由 `navigateToIndex` 在真正发生页面切换时触发一次 `hapticSelection()`；点按与底栏/页面横向滑动共用同一触感来源，已选中的当前 Tab 点按不再额外震动。
- 未选中 Tab 增加 `accessibilityHint="切换到明细页 / 切换到资产页"`，保留 `accessibilityRole="tab"` 与 `accessibilityState.selected`，使 TalkBack 能读清角色、选中态与切换目标。

### 3. 宽屏内容对齐

- `SwipeTabsBottomBar` 接入既有 `useContentWidth()` 与 `contentContainerLayoutStyle`：窗口宽度 ≥ 600dp 时，左右 Tab、居中主按钮三项的整体布局限宽 680dp 并居中；背景底色、顶部 1px 分隔线与底栏上滑手势区保持整屏宽。
- 既有 600dp 宽屏阈值不变，窄屏布局不变；左右安全区 inset 仍以内边距方式保留。

### 4. 保持红线不变

- 保留双 Tab + 居中凸起「+ 记一笔」结构、一次性绿色向上箭头提示、无常驻抓手/永久文字提示、减弱动态效果降级与原有上滑/长按/横滑手势。
- 不新增底栏入口、不新增设计令牌、不改变底栏高度、FAB 圆心计算与 Toast 避让区域。

## 改动文件清单

- `src/features/navigation/components/SwipeTabsChrome.tsx`：主操作热区合并、按压态作用于圆钮、单次震动、读屏提示、宽屏限宽布局。
- `src/features/onboarding/rules.ts`：手势速查同步「点按 + 或记一笔文字直接记账，长按 + 或文字展开扇形」。
- `package.json`、`app.json`：版本 v2.18.0（Android versionCode 68）。
- `CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0092-bottom-bar-ui-ux-optimization.md`。

## 执行验证记录

- **环境**：Windows 10.0.26300 x64；Bun 1.4.5；Node v26.15.0；Android Build-Tools 37.0.0；隔离无头静音模拟器 `Medium_Phone_API_37.0`（`emulator-5584`，1080×2400 @420dpi，`-read-only -no-snapshot -no-window -no-audio`，未触碰真机）。
- **静态与单元验证**：`bun run verify`
  - 版本校验：`版本校验通过：v2.18.0（versionCode=68；README 已同步；SQLite Schema v11，备份格式 v8）`
  - `tsc --noEmit`、`eslint .`：通过（0 error、0 warning）。
  - Vitest：82 个测试文件、411 项测试全部通过。
- **构建与产物校验**：
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：先删除旧 APK 后重建，`BUILD SUCCESSFUL in 6m 30s`。
  - `aapt2 dump badging`：`package: versionCode='68' versionName='2.18.0'`；`application-label:'ZeroTally'`；`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --print-certs`：退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，67,036,558 字节；SHA-256 `6925713f120cdd3d1ff2fb1c1972ca3f3d1531a977d6420b8eb72c745dea73a7`。
- **模拟器实机验证（v2.18.0 APK）**：
  - 改造前 v2.17.0：`记一笔` 按钮节点为 `[459,2127][621,2290]`，文案节点为 `[492,2294][588,2331]`，落在触控热区之外。
  - 改造后 v2.18.0：`记一笔` 可点击节点扩为 `[459,2127][621,2337]`，文案子节点 `[492,2295][588,2332]` 完整包含其中。点按文案中心 `(540,2312)` 成功打开「记一笔」；点按圆钮 `(540,2220)` 同样打开完整记账。
  - 长按文案中心 2.5 秒成功绽放径向快捷菜单并显示「滑向选项松手即入账 · 回原点取消」；在文案处向上滑动成功拉出「快捷记账」半屏窗。
  - 底栏点按切页：点按资产 `(873,2266)` 后 UI 树中 `资产 selected=true / 明细 selected=false`，点按明细 `(207,2266)` 后反向恢复；`accessibilityHint` 已在代码中为未选中 Tab 注入切换目标。单次触感为静态核对：点按回调不再触发 `hapticLight()`，仅 `navigateToIndex` 在索引变化时触发一次 `hapticSelection()`（模拟器无法计量物理震感）。
  - 宽屏：`wm size 1920x2560`（731dp 宽）下底栏三项节点 bounds 为 `明细 [68,2334][834,2476]`、`记一笔 [880,2266][1042,2476]`、`资产 [1087,2334][1854,2476]`，三点整体宽 1786px ≈ 680dp 且左右留白对称（68px），底栏背景仍全宽；已 `wm size reset` 恢复 1080×2400。
  - 大字号：`font_scale=1.3` 重启后底栏三项 bounds 保持 `54dp` 高度与 `80dp` 主按钮热区，文案未截断；已恢复 `font_scale=1.0`。
  - 深色模式：`cmd uimode night yes` 下表面、选中胶囊、分隔线与 FAB 外环层级清晰，文字对比度与浅色一致；已恢复 `cmd uimode night no`。
  - 截图留证（忽略目录 `.temp/`）：`refund-v217-bottombar-v218-home.png`、`refund-v217-assets-tab.png`、`refund-v217-fab-tap.png`、`bottombar-v218-longpress.png`、`bottombar-v218-quicksheet.png`、`bottombar-v218-wide.png`、`bottombar-v218-font13.png`、`bottombar-v218-dark.png`。
- **清理**：测试结束已关闭隔离模拟器；未新增依赖、未提交或推送；`android/` 构建产物未纳入版本库。

## 后续建议

- 真机/平板横向宽屏下继续观察 680dp 内容约束与底部手势条、安全区边距的视觉关系；本次在隔离模拟器以 1920×2560 窄屏变体验证宽屏分支。
- 物理设备震感（尤其长按径向菜单与 Tab 切页的单次轻震）需在真机走查；模拟器仅核对触发路径与 UI 反馈。
- 后续若调整底栏高度、FAB 凸出尺寸或文字大小，须同步更新 `TAB_FAB_PROTRUSION`、径向菜单圆心与教程说明，避免触控热区与视觉外形再次脱节。
