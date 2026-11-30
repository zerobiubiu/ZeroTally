# 0061 - 主界面横滑翻页补震动反馈

- **状态**：已执行
- **影响范围**：`app/(tabs)/_layout.tsx`（仅震动反馈调用点）、CHANGELOG 与文档索引
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0012-swipeable-main-tabs.md](0012-swipeable-main-tabs.md)、[0023-unified-header-and-swipe-drawer.md](0023-unified-header-and-swipe-drawer.md)

## 1. 背景

主界面「明细 / 资产」双页横滑切换（根级 `pagerPanGesture`）自 0012 / 0023 起已可用，且底栏（快捷记账上滑触发区）横滑时事件会穿透到同一根级翻页手势——即底栏与页面主体横滑翻页均已生效。但该路径全程无震动：`hapticSelection()` 此前仅在底栏 Tab 点按时触发，横滑翻页成功不震。用户要求横滑翻页（含底栏触发区）与 Tab 点按保持一致的震动反馈。

## 2. 方案

- **单点收口**：在 [app/(tabs)/_layout.tsx](../../app/(tabs)/_layout.tsx) 的 `navigateToIndex`（翻页唯一出口，`springToIndex` 弹簧动画 + `actions.navigate`）中，`targetIndex !== activeIndexRef.current` 成功切换分支内加 `hapticSelection()`（文件既有导入）。
- **行为对称**：页面主体横滑与底栏横滑走同一根级手势 → 同一 `navigateToIndex`，两处自然同时获得震动；弹簧回弹（未换页）不震。
- **去重**：移除底栏 Tab 点按 `onPress` 中原有的 `hapticSelection()` 调用（该路径随后即调 `navigateToIndex`），避免点按双震；点按震感种类不变。
- **零手势改动**：不改任何手势参数（`activeOffsetX` / `failOffsetY` / `failOffsetX` 等）、不新增手势、不动 UI；右滑设置抽屉（`hapticLight`）、上滑快捷面板、长按扇形等既有反馈不受影响。

## 3. 实施（改动文件清单）

- 修改文件：
  - [app/(tabs)/_layout.tsx](../../app/(tabs)/_layout.tsx)：`navigateToIndex` 成功切换分支新增 `hapticSelection()`（现 L261）；删除 `renderTabButton` `onPress` 内原 `hapticSelection()` 一行（原 L514，防点按双震）。
  - [CHANGELOG.md](../../CHANGELOG.md)：`[2.2.0]` 节「新增与优化」补一条。
  - [docs/README.md](../README.md)、[docs/changes/README.md](README.md)：索引各补一行 0061。
- 未改动：任何手势定义参数、`src/shared/haptics/haptics.ts`、`QuickRecordSheet.tsx`、`SettingsDrawer.tsx` 及其他文件。

## 4. 执行验证记录

- **执行环境**：Windows 11（10.0.26300），Bun
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：
  - `node scripts/check-version.mjs`：`版本校验通过：v2.2.0`
  - `tsc --noEmit`：0 错误
  - `eslint .`：0 错误 0 警告
  - `vitest run`：**Test Files 40 passed (40)，Tests 168 passed (168)**（1.24s）
- **验证结论**：通过。首跑因并行开发中的 quick-record 服务/测试文件类型报错失败（非本改动文件），等待后重跑一次全绿；本改动无既有断言需更新，纯震动调用点不新增琐碎测试。

## 5. 后续验证建议

1. 真机在页面主体左/右横滑换页：确认换页成功伴随一次选择震动，未过阈值回弹不震。
2. 在底栏（含快捷面板上滑触发区）横滑换页：确认同样震动一次，且上滑呼出快捷面板、明细页右滑拉抽屉行为不变。
3. 点按底栏「明细 / 资产」Tab：确认仅震动一次（无双震），震感与横滑一致。
4. 回归：长按「+」扇形、快捷面板内横向分页、账目行左滑菜单各自震动与手势不受影响。