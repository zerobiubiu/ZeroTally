# 0142 · 快捷记账按下即浮起、原生触感升级与对称顶栏重构（v2.32.0）

- **状态**：已执行
- **影响范围**：全应用触感反馈（Android）、快捷记账面板顶栏与编辑态、设置侧栏「账务工具」
- **生效版本**：v2.32.0（Android `versionCode` 116）
- **替代文档**：升级替代 [0141 · 快捷记账原地抖动编辑](0141-quick-record-inline-edit.md) 的触感、浮起物理、顶栏布局与批量记账入口

## 背景与方案

根据用户反馈与 Apple HIG（`playing-haptics.md`、`motion.md`、`drag-and-drop.md`、`collections.md`、`buttons.md`）：

1. **Android 原生线性马达触感升级（`src/shared/haptics/haptics.ts`）**：
   - 原 `expo-haptics` 的 `selectionAsync()` / `impactAsync()` 在 Android 上使用老式 `Vibrator.createWaveform(50ms, amp=30)`，触感软弱发黏。
   - 改为官方推荐的 `performAndroidHapticsAsync` 链式回退（`Drag_Start` / `Long_Press` / `Context_Click`、`Segment_Tick` / `Clock_Tick`、`Gesture_End` / `Virtual_Key_Release`、`Toggle_On` / `Toggle_Off`、`Confirm` / `Reject` 等），并新增 `hapticPickup()`、`hapticDrop()`、`hapticToggle(on)` 分层触感语义，继续受全局「触感反馈」开关控制。
2. **按下即浮起与物理吸附落座（`useQuickGridDrag.ts` + `QuickRecordEditGrid.tsx`）**：
   - 原先必须拖动超过 `minDistance: 6` 才触发浮起与震动。改为 `onBegin` 命中卡片主体（排除红色减号热区）时**立即**停抖、隐藏角标、挂载独立浮层并播放 `lift: 0 → 1` 弹性放大（`1.06`）与深阴影抬升，同时触发 `hapticPickup()`；`curCount === 1` 时也支持按下轻浮起体验。
   - 拖动跨槽位与停靠左右边缘自动翻页时触发清脆 `hapticSelection()`；松手换位时触发 `hapticDrop()` 并阻尼吸附到目标槽位再无缝交回静止卡；按住未拖动直接抬手由 `onFinalize` 平滑回落复原，不写入排序。
   - 抖动升级为按索引确定性错落的旋转（`±1.2°~1.62°`）+ 细微 XY 呼吸微颤 + 不同周期与启动延迟（严格尊重 `useReducedMotion()`，分层 `Animated.View` 避免 Fabric 混排 transform 错位）。
3. **三栏对称图标顶栏与同位置过渡动画（`QuickRecordSheetChrome.tsx` + `QuickRecordSheet.tsx`）**：
   - 最左侧放置新建「`+`」圆形图标按钮（编辑态平滑淡出缩至 `0.78` 并禁用，占位不变保持居中）；居中标题（常规「快捷记账」/ 编辑「编辑卡片」交叉淡入淡出）。
   - 最右侧同一位置放置「编辑（`create-outline`）⇄ 完成对号（`checkmark`）」圆形图标按钮：纯 `useNativeDriver: true` 驱动主色圆底淡入与双图标旋转缩放交叉过渡（减弱动态效果下改 120ms 纯淡入淡出），切换时触发 `hapticToggle`。
4. **批量记账移入设置侧栏（`SettingsPanel.tsx`）**：
   - 移除快捷记账顶栏的批量记账图标按钮（同步清理 `QuickRecordSheet.tsx` 未使用的 `useRouter` 与回调）；在设置侧栏「账务工具」分组紧跟「搜索账单」新增「批量记账」（复用 `layers-outline` 图标）。

## 改动文件

- `src/shared/haptics/haptics.ts`
- `src/features/quick-record/components/useQuickGridDrag.ts`、`QuickRecordEditGrid.tsx`、`QuickRecordSheetChrome.tsx`（非当前态标题与编辑态隐藏的新建 `+` 同步加 `accessibilityElementsHidden` / `importantForAccessibility`）、`QuickRecordSheet.tsx`、`useQuickRecordSheetData.ts`（移除 `handleSaveOrder` 落库成功后的重复 `hapticSuccess()`，保留落座 `hapticDrop()` 与失败回滚 `hapticWarning()`）
- `src/features/settings/components/SettingsPanel.tsx`
- `app/batch-record.tsx`、`app/about.tsx`、`src/features/onboarding/rules.ts`
- `CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0141-quick-record-inline-edit.md` 与本记录

## 执行验证记录

- **环境**：Windows x64，Android 17（API 37）只读无头静音完整镜像模拟器 `ZV_Review`（端口 5584，已静音），正式签名 Release APK。
- **全量门禁** `bun run verify`（不带路径参数）：
  - `check:version`：通过（`v2.32.0`，`versionCode=116`，README 已同步，SQLite Schema v12，备份格式 v9）。
  - `tsc --noEmit`：0 错误。
  - `eslint .`：0 错误、4 条既有未改文件 `max-lines` 警告。
  - `vitest run`：92 个测试文件、486 项测试全部通过。
- **APK 构建与产物校验**（删除旧包后 `expo prebuild --platform android --no-install && bun run build:apk`）：
  - `BUILD SUCCESSFUL in 7m 31s`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='116' versionName='2.32.0'`，ABI `arm64-v8a`、`x86_64`。
  - `apksigner verify --verbose --print-certs`：`Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`，证书 SHA-256 为 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 文件大小：`67287370` 字节（`64.17 MB`）；SHA-256：`d7f8f2ab3a1a62bee456e5402b41e70ccf339a9638261b6309994a81e6eb48f5`。
- **隔离模拟器实测**（`adb -s emulator-5584`）：
  - 顶栏对称性：空态仅左侧 `+`（`[42,862][147,967]`）与居中「快捷记账」；有卡态右侧出现编辑图标（`[933,1177][1038,1282]`），无批量记账按钮。
  - 编辑态切换：右侧同位置变为玉青实心圆白色对号，左侧 `+` 隐藏，标题切为「编辑卡片」。
  - **按下即浮起**（`.temp/0142-press-lift.png`）：纯 `DOWN 285 1453` 零位移 `250ms` 即截到「堂食外卖」浮起放大、带投影与主色描边、红杠隐藏；抬手 `850ms` 后完全回落并恢复红杠抖动（未误写排序）。
  - 拖拽排序与红杠删除：从第 1 格拖至第 4 格后点右侧同位置对号退出，顺序精确更新为 `公交地铁|水果零饮|日用百货|堂食外卖|食材调料|餐饮饮食`；红杠减号正常弹出删除确认弹窗并可取消。
  - 设置侧栏：截 `.temp/0142-drawer-batch.png` 核验「账务工具 › 批量记账」紧跟「搜索账单」，点入后追加条 7 项顺序与拖拽结果一致。
  - 反馈修复复测（单震收敛 + 隐藏标题无障碍隔离）：`uiautomator dump` 确认常规态仅暴露「快捷记账」、不暴露「编辑卡片」（`快捷记账: true / 编辑卡片: false`），拖动换位并点右侧对号退出后顺序精确更新为 `公交地铁|堂食外卖`。
  - 深色模式 + `font_scale 1.3` + `840x1800` 窄屏下常规态与编辑态顶栏图标均清晰无裁切；「关于」与「手势与快捷技巧」新文案已核对。已关闭模拟器。
- **已知限制**：无头模拟器无物理线性马达，触感强度/清脆度需在实体 Android 真机实测确认；未在开启系统减弱动态效果或 TalkBack 下实测。

## 后续验证建议

1. 在实体 Android 14+ 与 Android 11–13 手机上逐一体验按下浮起（`Drag_Start`）、跨槽位（`Segment_Tick`）、松手落座（`Gesture_End`）与编辑切换（`Toggle_On` / `Toggle_Off`）的震感强度与时机，并在设置关闭「触感反馈」确认全静默。
2. 在真机上快速连点右侧「编辑 ⇄ 完成对号」图标，确认 60/120Hz 旋转缩放过渡丝滑无闪烁。
