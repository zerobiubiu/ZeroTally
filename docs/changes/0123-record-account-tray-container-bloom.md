# 记一笔账户选择重构为下拉托盘原地撑大（Container Bloom）

- **状态**：已执行
- **生效版本**：v2.24.0（Android versionCode 99）
- **影响范围**：记一笔、负债还款页、快捷模板编辑器共用的记账键盘账户选择交互；主题令牌；安装包与文档
- **前置 / 替代文档**：替代 `docs/changes/0111-record-account-3d-door-midframe-tuning.md` 至 `0122-wave-curve-conflict-fix.md` 的 3D 仓库门 / 动态置顶 / 海浪幕布方案

## 背景

原账户展开方案经过多轮微调仍保留「上滑 3D 仓库门 + 视口中心 3 张卡动态置顶 + 海浪羽化幕布 + 居中『选择账户』标题」的切页感与复杂几何；用户明确要求彻底重构为**原地展开**：上半分类区与备注金额栏锁定不动，仅浅灰圆角账户托盘以左上角为锚点，跟随向下拽开手势先宽后高生长覆盖键盘，顺次揭开固定 3 列账户网格。

## 方案

1. **彻底清理旧方案**
   - 删除 `RecordAccountExpandOverlay.tsx`、`RecordAccountWaveCurtain.tsx`、`RecordKeypadAccountStrip.tsx` 及 3D 门板、动态置顶、海浪幕布、标题栏淡入、旧上滑方向锁相关规则与单测。
   - `record-account-expand-rules.ts` 与单测整体改写为托盘几何、固定 3 列网格、行视差窗口、进度增量与吸附阈值纯函数。
2. **收起态托盘与卡片**
   - 托盘浅灰底 `accountPanelBg`（亮 `#EFF2F5` / 暗走主题次级表面）、`radius 14dp`、高 `62dp`、左 `12dp`、右停在「今天」左侧 `8dp`、内边距 `4dp`，右内壁 32dp 透明→托盘底色羽化渐变。
   - 收起横滑条与固定 3 列网格共用 `RecordAccountTrayCard` → `RecordKeypadAccountCard`：54dp 白卡、去硬灰框、紧凑左图右文（图标 24dp、间距 6dp、12sp 账户名 + 11sp 等宽余额），选中态薄荷绿底 + 墨绿 1.5dp 描边；展开网格 `12dp` 外边距、`8dp` 间距，单卡约 `120dp`，11–12 个账户 4 行一屏完整显示。
3. **状态机与手势**
   - `useRecordAccountGridExpansion` 维护统一进度 `p∈[0,1]` 与可打断动画；下拉阈值 `8dp`、松手速度 ±420、进度阈值 0.32，弹簧 `stiffness 300 / damping 30 / mass 0.9 / overshootClamping:true`，减弱动态效果退化为 120ms timing。
   - 收起态托盘向下拖：外层以左上角为锚点动画 `width`（`p∈[0,0.65]` easeOutCubic 先宽）与 `height`（随 `p` 下延），`TrayClipViewport` 裁切内部固定满尺寸网格，零缩放圆角畸变、零子树重排。
   - 展开态上推：保留 `settledOpen` 直到松手，避免拖拽开始瞬间禁用自身手势；仅在网格未滚动（`scrollY<=0` 或内容不需滚动）时接管反向回缩。
4. **分层编排**
   - 备注金额栏严格原位不动，仅在 `p∈[0,0.30]` 降透明度至 0.55；「今天」在 `p∈[0,0.22]` 原地缩放淡出，`p>0.05` 禁点。
   - 数字键盘在 `p∈[0,0.35]` 离屏合成景深微缩淡出（scale 1→0.96、translateY 0→6dp、opacity 1→0），保留 `needsOffscreenAlphaCompositing`、`renderToHardwareTextureAndroid` 与过渡期键帽 `elevation=0`，根治渐隐灰框透底。
   - 网格行 2/3/4+ 按 `[0.10,0.52]/[0.20,0.68]/[0.30,0.85]` 做 `-10dp→0` 微视差落位与淡入；行与网格层启用离屏合成，消除 Android 半透明层叠加卡片阴影产生的灰块。
   - 收起偏移 `scrollX<=2dp` 走首行像素级无缝交接；否则横滑条 `p∈[0,0.18]` 淡出、固定网格 `[0.08,0.32]` 淡入交叉衔接。
5. **多路径收起与宿主联动**
   - 点选账户 70ms 后自动弹簧收起并平滑滚入视野；点备注栏收起后直接聚焦输入法；点顶部分类区仅拦截收起不切换分类；点托盘下方空白与 Android 返回键只收托盘。
   - 记一笔、还款页、快捷模板分别增加展开态宿主遮罩，覆盖上方可交互区并在点击时收起托盘。
6. **主题与文档**
   - 更新 `accountPanelBg` 并新增 `accountTrayBorder`，移除废弃 `accountPanelTitle/accountPanelDivider`，同步对比度门禁配对。
   - 同步更新首启手势攻略、README、架构概述、UI 交互红线与变更日志索引。

## 改动文件清单

- 新增：`src/features/transactions/components/RecordAccountTray.tsx`、`RecordAccountTrayCard.tsx`、`docs/changes/0123-record-account-tray-container-bloom.md`
- 重写：`src/features/transactions/components/record-account-expand-rules.ts`、`record-account-expand-rules.test.ts`、`useRecordAccountGridExpansion.ts`、`RecordKeypad.tsx`、`RecordKeypadAccountCard.tsx`、`RecordKeypadTodayCard.tsx`
- 更新：`src/features/transactions/components/RecordKeypadGrid.tsx`、`RecordKeypadInputBar.tsx`、`app/record.tsx`、`app/repayment.tsx`、`src/features/quick-record/components/QuickTemplateComposerContent.tsx`、`src/theme/tokens.ts`、`src/theme/tokens.test.ts`、`src/theme/design-tokens.json`、`src/features/onboarding/rules.ts`
- 删除：`src/features/transactions/components/RecordAccountExpandOverlay.tsx`、`RecordAccountWaveCurtain.tsx`、`RecordKeypadAccountStrip.tsx`
- 文档与版本：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`、`docs/design/0002-ux-interaction-guardrails.md`

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android 模拟器 AVD `ZeroTallyShot`（Android 37，1080×2400，420dpi，`-no-window -no-audio -read-only`）。
- **验证命令与结果**
  - `bun run typecheck`：通过。
  - `bun run lint`：通过（0 error / 0 warning）。
  - `bun run test`：85 个测试文件、435 条用例全部通过。
  - `bun run verify`：最终统一门禁通过（含版本校验 v2.24.0）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：Release APK 构建成功，产物校验见后续交付记录。
- **模拟器实机取证**（11 个账户，4 行网格）
  - 收起态：浅灰圆角托盘左 12dp、高 62dp、停在「今天」左侧 8dp，白卡圆角/选中薄荷绿清晰，右内壁羽化自然；横向拖动可滚动且不误触展开。
  - 下拉中间帧：外层托盘圆角正圆、先宽后高撑大；第 1 行稳居顶部，第 2–4 行按节奏淡入落位；备注与金额严格原位仅透明度降低；数字键盘均匀淡出无灰框透底；未曾出现「选择账户」标题。
  - 完整展开态：3 列 × 4 行全部 11 个账户一屏展示、文字与余额完整无省略号；底行不足 3 张保持干净留白。
  - 横滑后展开：交叉淡变衔接正常，固定网格顺序与选中态清晰。
  - 交互路径：点选账户自动收起并居中滚入视野；上推跟手回缩并可松手收起；点击备注栏收起并直接聚焦系统键盘；点击顶部分类区仅收起且分类未切换；点托盘下方空白收起；Android 返回键仅收托盘不退出页面；点「今天」仍正常打开日期选择。
- **验证结论**：托盘原地撑大方案替代旧 3D 方案后，编译、Lint、单测与模拟器实拍关键路径均通过。
- **已知限制**：还款页、快捷模板编辑器与记一笔共用 `RecordKeypad`，本次仅对记一笔做模拟器实拍，其余两页通过静态检查与共享组件复用保证；极多账户（13+）纵向滚动与欠滚动上推收起已由纯函数单测覆盖，未在模拟器构造 13+ 账户实拍。

## 后续验证建议

- 在真机指纹/高刷屏验证快速连续下拉与中途打断反向拖动的跟手连续性。
- 构造 13+ 账户验证展开态纵向 ScrollView 滚动与顶部上推收起的协作。
- 在还款页与快捷模板编辑器各做一次展开/收起与点备注聚焦冒烟。
