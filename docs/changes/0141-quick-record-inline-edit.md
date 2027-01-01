# 0141 · 快捷记账原地抖动编辑（拖拽排序 + 删除，v2.32.0）

- **状态**：已替代（触感、浮起物理、顶栏图标切换及批量记账入口已由 [0142-quick-record-hig-haptics-and-header.md](0142-quick-record-hig-haptics-and-header.md) 升级替代）
- **影响范围**：快捷记账面板、扇形菜单、批量记账快捷追加条
- **生效版本**：v2.32.0（Android `versionCode` 116）
- **替代文档**：替代 [0140 · 快捷记账卡片排序](0140-quick-record-card-order.md) 的二级列表排序交互（沿用其服务端 `reorderQuickTemplates` 事务排序契约）
- **前置文档**：[0058 · 推荐与常驻](0058-quick-record-recommendation-promotion.md)、[0129 · 推荐模板](0129-quick-record-starter-recommendations.md)

## 背景与方案

按用户要求，移除二级列表「卡片排序」页，改为类似 iOS 桌面编辑 App 的原地编辑模式：

- **入口变更**：有至少 1 张可用自定义或已常驻卡片时，快捷记账面板右上角显示「编辑」按钮（取代原「排序」）。点「编辑」后不跳页，直接在当前网格原位进入编辑态，标题切换为「编辑卡片」，右上角只留主色「完成」按钮。
- **抖动与隔离**：卡片以与普通网格完全一致的 `2×3` 尺寸与坐标交错微幅抖动（遵守系统减弱动态效果偏好，开启时改用静态描边）；外层负责槽位让位位移、内层负责旋转抖动，避免 RN 0.88 Fabric 混排 transform 错位。编辑态禁用整窗上下滑收起、抓手展开及推荐区点击，推荐区半透明占位避免高度跳动。
- **拖拽排序与跨页翻页**：单一 `useQuickGridDrag` 手势挂在静止网格视口上，起手命中右上角减号热区时不启动拖拽；命中卡片主体时浮起放大、停止抖动、其余卡片按顺序让位，停靠左右边缘 480ms 自动翻页（浮层卡独立于翻页轨道，始终跟手）；起手在空白处且多页时支持左右跟手翻页。松手立即乐观更新并调用 `reorderQuickTemplates` 原子落库，失败自动回滚并提示重试；保留 TalkBack `accessibilityActions`（前后移动与删除）。
- **红色横线减号删除**：每张卡片右上角挂红色圆形白色横线角标（热区通过 `hitSlop` 扩至 44dp 级别，且 `isQuickDeleteBadgeHit` 与组件共用常量）。点击后弹出共享 `ConfirmDialog`（`destructive`）确认删除，不影响已记录账目；删除第 2 页最后 1 张后自动把 `pageIndex` 归回有卡片的页，删空全部卡片后自动退出编辑态回到空态引导。

## 改动文件

- 新增：`src/features/quick-record/grid-rules.ts`、`src/features/quick-record/grid-rules.test.ts`、`src/features/quick-record/components/useQuickGridDrag.ts`、`src/features/quick-record/components/QuickRecordEditGrid.tsx`。
- 删除：`src/features/quick-record/components/QuickRecordOrderEditor.tsx`。
- 修改：`src/features/quick-record/components/QuickRecordTile.tsx`（抽出共用 `QuickRecordTileFace`）、`QuickRecordGridPager.tsx`（复用 `grid-rules.ts` 尺寸常量）、`QuickRecordSheetChrome.tsx`、`QuickRecordSheet.tsx`、`useQuickRecordSheetData.ts`、`useQuickRecordSheetGestures.ts`（修复 `springToPage` 被 `useEffect` 的 `setValue` 打断为硬切跳页的问题）、`src/features/onboarding/rules.ts`、`app/about.tsx`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0140-quick-record-card-order.md`。

## 执行验证记录

- **环境**：Windows x64，Android 17（API 37）只读无头静音完整镜像模拟器 `ZV_Review`（端口 5584，已静音），正式签名 Release APK。
- **全量门禁** `bun run verify`（不带路径参数）：
  - `check:version`：通过（`v2.32.0`，`versionCode=116`，README 已同步，SQLite Schema v12，备份格式 v9）。
  - `tsc --noEmit`：通过（0 错误）。
  - `eslint .`：0 错误、4 条既有未改文件 `max-lines` 警告（`app/record.tsx`、`app/reimbursements.tsx`、`RecurringEditorFields.tsx`、`RecurringEditorSheet.tsx`）。
  - `vitest run`：92 个测试文件、486 项测试全部通过（含新增 `grid-rules.test.ts` 几何、红杠热区、让位预览与边缘翻页测试）。
- **APK 构建与产物校验**（删除旧 APK 后 `expo prebuild --platform android --no-install && bun run build:apk`）：
  - `BUILD SUCCESSFUL in 7m 39s`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='116' versionName='2.32.0'`，ABI `arm64-v8a`、`x86_64`。
  - `apksigner verify --verbose --print-certs`：`Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`，证书 SHA-256 为 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与正式证书一致）。
  - 文件大小：`67281066` 字节（`64.16 MB`）；SHA-256：`965d95cfd3ffa09c26fcff01c8ab9da794c8a7cb2d0d4ce675de3533793e81f0`。
- **隔离模拟器实测**（`adb -s emulator-5584`，`screencap` + `uiautomator dump` + `input motionevent`）：
  - 空态无「编辑」按钮；1 张卡显示「编辑」按钮，底部提示「点右上角 − 删除卡片」，点击红色减号弹出确认弹窗，取消保留卡片，确认删除后自动退出编辑态并回到空态引导。
  - 连拍 3 帧抖动截图文件字节均不同（`137052 / 144738 / 144784`），证实 `Animated.loop` 抖动实时运动。
  - 7 张卡（2 页）：拖动第 1 张「堂食外卖」至第 4 格时中间帧浮起描边放大、其余卡片顺序让位，松手立即保存；拖动第 1 张「公交地铁」停靠右边缘 480ms 自动翻到第 2 页且浮层稳跟手指，落手后第 1 页与第 2 页顺序准确更新。
  - `am force-stop` 冷重启后两页顺序完整保留，批量记账 7 项追加条与扇形菜单前 5 项顺序一致。
  - 删除第 2 页「公交地铁」后，推荐模板自动补位，最终包点「完成」后稳停在第 1 页（6 张卡），修复了此前滞留空页的问题。
  - 翻页弹簧修复复测（`useQuickRecordSheetGestures.ts` 增加 `springTargetPageRef` 与 `lastSyncedWidthRef`，避免 `springToPage` 的 `setPageIndex` 触发 `useEffect` 执行 `setValue` 打断弹簧）：常规态与编辑态点第 2 页圆点 40ms 后截中间帧（`.temp/spring-mid.png` / `.temp/edit-spring-mid.png`）均实证第 1 页向左滑出、第 2 页从右滑入（字节差 `156191 vs 126451`、`184605 vs 103446`），恢复平滑弹簧过渡。
  - 深色模式 + `font_scale 1.3` + `840x1800` 窄屏下核验卡片、完成按钮、红杠角标与提示文案无溢出裁切；系统返回键退出编辑态并留在快捷面板；「关于」与「手势与快捷技巧」新文案已在控件树核对。已关闭模拟器。
- **验证结论与已知限制**：上述场景全部通过；未在实体真机或 TalkBack 开启状态下实测，也未实测系统开启「减弱动态效果」时的静态边框分支。扇形菜单沿用原布局，个别 4 字标签边缘会被相邻图标轻微遮挡。

## 后续验证建议

1. 在实体真机开启 TalkBack，验证编辑态卡片的 `movePrev` / `moveNext` / `delete` 动作与播报清晰度。
2. 在系统设置开启「减弱动态效果」后进入编辑态，确认卡片停止抖动且静态描边与红杠删除清晰可见。
