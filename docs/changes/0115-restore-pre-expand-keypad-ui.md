# 恢复展开前键盘 UI 原样式

- **状态**：已执行
- **生效版本**：v2.23.11（Android versionCode 91）
- **影响范围**：收起态记一笔键盘停靠区、横向账户条、账户卡片、日期按钮；展开层继续保留 v2.23.9-v2.23.10 的新设计
- **前置 / 替代文档**：部分替代 `docs/changes/0113-record-account-selector-ui-refactor.md` 与 `docs/changes/0114-record-account-badge-and-390dp.md` 中涉及「展开前键盘区域外观」的改动；展开层网格、标题、3D 仓库门与展开态角标保留

## 背景

v2.23.9-v2.23.10 在重构展开层的同时，把展开前的整个键盘区域外观也一并改了：`RecordKeypad` 停靠区灰底、横滑条灰底、日期按钮白卡无描边、横滑条卡片变成 54dp 无描边白卡并移除语义选中色。

用户验收后明确指出：**展开前的键盘 UI 样式不应被改变，需要恢复原样**。因此撤销所有展开前键盘外观改动，只保留展开后的账户选择区新设计。

## 方案

1. **停靠区与横滑条恢复**
   - `RecordKeypad` 停靠区恢复 `theme.colors.surface` 底色与 `theme.colors.border` 顶部分割线。
   - `RecordKeypadAccountStrip` 恢复 `theme.colors.surfaceRaised` 白底、`theme.colors.border` 底分割线、`surfaceRaised` 边缘渐变遮罩、`theme.spacing.md/sm` 间距。
   - 日期按钮恢复 `minHeight: 46`、`surface` 底色 + 1dp `border` 描边 + 圆角，无阴影；账户条最小高度恢复 46dp。
2. **横滑条卡片恢复原始视觉**
   - 新增 `RecordKeypadStripAccountCard.tsx`：46dp 高、白底 + 1dp 灰描边、选中态 2dp 语义色描边、22px 图标容器（全彩直出 / 线框保留着色底框）、12sp 双行文字、名称行内联「转入/转出」角标、首位特殊选项卡片。
   - 恢复 `accountHighlightTone` 属性与 `expense / income / transfer / action` 选中高亮配色；`RecordKeypad` 内部按 `txType` 自动推导默认值，`app/record.tsx` 传入当前类型。
3. **展开层保持新设计**
   - 展开后的 3 列网格继续使用 `RecordKeypadAccountCard`：12dp 边距、54dp 高、白卡去硬边框、薄荷绿选中态、图标角部紧凑转账角标、居中「选择账户」标题与灰底容器。
4. **兼容 46dp → 54dp 的高度变化**
   - 新增纯函数 `anchorHeightAt(progress, sourceHeight, targetHeight)`，锚定首行高度随 `anchorProgress` 由收起态快照高度（46dp）插值到网格行高（54dp）。
   - `doorPanelTopAt` 增加可选 `anchorSourceHeight` 参数（默认等于 `rowHeight`，保持既有 5 参调用与测试兼容），门板顶边按 `currentAnchorY + anchorCurrentHeight + gap` 实时贴合锚定行底边。
   - `RecordAccountExpandOverlay` 锚定卡容器高度使用 `hop(card.source.height, card.target.height)`，卡片内部 `height: '100%'` 跟随；`contentHeight` 取源/目标底边的较大值计算门板最大高度。

## 实施（改动文件清单）

- `src/features/transactions/components/RecordKeypadStripAccountCard.tsx`（新增）：收起态旧版卡片与首位特殊选项卡片。
- `src/features/transactions/components/RecordKeypadAccountStrip.tsx`：恢复原背景/边框/日期按钮/46dp 高度与 `accountHighlightTone` 语义高亮。
- `src/features/transactions/components/RecordKeypad.tsx`：恢复停靠区原背景与边框，新增可选 `accountHighlightTone` 并传入横滑条。
- `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：锚定行高度插值、门板 6 参铰链调用、内容高度边界适配。
- `src/features/transactions/components/record-account-expand-rules.ts` / `record-account-expand-rules.test.ts`：新增 `anchorHeightAt`、门板顶边兼容收起/展开高度差与对应单测。
- `app/record.tsx`：传入当前交易类型作为收起态高亮色调。
- `README.md`、`CHANGELOG.md`、`package.json`、`app.json`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.11 / versionCode 91 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5；Android 模拟器 `Agent_ATD_37`（x86_64 android-37 google_atd，1080×2400，420dpi，无头静音只读模式，端口 5584，不触碰实体机）
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.11（versionCode=91；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例通过（含新增 46→54dp 铰链高度单测）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 59s`；`app-release.apk` 63.96 MB（`67069526` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='91' versionName='2.23.11'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `4baf66f23c7d7eaffb4c36305a5e65bd13da7b45007159e3943ab56db22bf452`。
  - 模拟器实装复验（4 个测试账户：钱包 / BankA / BankB / BankC）：
    - 收起态 `uiautomator dump`：账户卡 bounds `钱包 [32,1623][326,1748]`、`BankA [347,1625][641,1746]`、`BankB [662,1625][870,1746]`（未选中高 121px ≈ 46.1dp，已选中 125px ≈ 47.6dp），日期按钮 `[881,1625][1049,1746]`（高 121px ≈ 46.1dp），恢复原键盘布局与尺寸。
    - 上滑后：标题「选择账户」`[466,1476][614,1523]`；3 列网格 `钱包 [32,1544][357,1686]`、`BankA [378,1544][703,1686]`、`BankB [724,1544][1049,1686]`、`BankC [32,1707][357,1849]`，单卡宽 325px ≈ 123.8dp、高 142px ≈ 54.1dp，3D 门板与 54dp 网格保持正常。
    - 点按 BankA 后收起，账户条恢复原 bounds，选中态切换正常。
- **验证结论**：展开前键盘 UI 已恢复至 v2.23.8 原样式；展开层新设计、状态机与 3D 铰链保持可用；全部自动化门禁通过。
- **已知限制**：`Agent_ATD_37` 无头模式下 `screencap` 输出全黑，视觉核验以源码原样恢复 + `uiautomator` 布局/尺寸取证为准；旧版物理像素配色未通过截图直接比对。
