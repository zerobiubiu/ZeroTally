# 账户展开动效精修：方案 A 共享卡 FLIP、收起防瞬移与外层手势隔离

- **状态**：已执行
- **生效版本**：v2.26.0（Android versionCode 101）
- **影响范围**：记一笔、负债还款页、快捷模板编辑器共用的账户展开叠加层；宿主页面下拉关闭手势；卡片描边与展开底色主题令牌
- **前置 / 替代文档**：精修 `docs/changes/0124-record-account-bidirectional-dock-bloom.md`；动效参照 `C:\Users\root\Downloads\bidirectional_dock_bloom_a_vs_b.html` 的方案 A（`mode='planA'`），按本次明确规格对齐阈值/窗口/线性曲线

## 背景

v2.25.0 的双向 Dock Bloom 在横滑后展开时采用「滚动镜像淡出 + 固定首行淡入」交叉淡变，存在短暂双层叠字鬼影；收起结束的强制 `scrollTo` 滚入视野会造成收起后瞬移跳变；展开态下拉可能误触外层记账弹窗关闭；亮色底与卡片描边对比不足导致白卡融底。

## 方案

1. **移除旧冲突逻辑**
   - 删除 `RecordAccountDockMirror`、`RecordAccountDockGridRows` 及全部交叉淡变规则（`dockMirror*`、`dockRow1*`、`dockFirstRowThirdCard*`、`isHorizontalStart`）。
   - 移除 `revealRequest` 收起后滚入机制与关闭结束无条件 `scrollTo`；仅保留初始/横滑条布局时的最小可见性保障。
2. **快照抓取与共享卡判定**
   - 激活瞬间（`p` 离开 0）读取当前 `scrollX` 与各卡横滑 `onLayout` 坐标，抓取 `DockBloomSnapshot`：
     - `startX = 12 + layout.x - scrollX`、`startY = stripTop`、`startW = layout.width`、`startH = 60`；
     - 与横滑视口 `[12, 12 + collapsedWidth]` 横向交集占比 `>=25%` 判定为共享卡；`<25%` 边缘残片与视口外卡片均为非共享卡。
   - 激活后底层原横滑条立即 `opacity: 0` 且不响应触摸（`scrollEnabled={!active}`），叠加层卡片完全接管渲染，无任何双层同屏叠字。
3. **统一 DockRect 坐标系与固定槽位**
   - 网格槽位：`col=i%3, row=floor(i/3)`，`targetW=(dockWidth-24-16)/3`、`targetH=60`、`targetX=12+col*(targetW+8)`、`targetY=14+row*(70)`。
   - `ExpandDockShell` 仅动画 `top/left/width/height/borderRadius`（`pW=clamp(p/0.42)` 先宽后高、`radius 14→0`）；内层固定 `dockWidth × dockHeight`，`translateX/Y` 分别反向补偿 `shellLeft / shellTop`，使内层始终锁定在 DockRect 原点；`p=0` 时壳裁切矩形与收起横滑视口完全一致，半露第 3 卡绝不压盖「今天」。
   - 壳右缘保留 28dp 羽化遮罩（`p≤0.20` 不透明、`p∈[0.20,0.32]` 线性淡出），避免飞行卡在壳右缘出现文字硬切。
4. **共享卡 FLIP 与非共享卡错峰**
   - 共享卡 `zIndex 10`、`opacity 1`，沿 `p_flip=clamp(p/0.78)` 线性插值 `left/top/width/height` 从实时起点飞入固定槽位（`scrollX<=2` 自动退化为第 1 行纯上移，无特殊分支）。
   - 非共享卡停留固定槽位，按行错峰窗口浮现：Row0 `[0.16,0.50]`、Row1 `[0.22,0.58]`、Row2 `[0.28,0.68]`、Row3+ `[0.34,0.80]`；局部 `t` 线性驱动 `translateY 14→0`、`scale 0.96→1`、`opacity 0→1`。
5. **收起双路径防瞬移**
   - **未换卡收起**（下滑、返回键、点分类区、宿主遮罩）：快照 `scrollX` 与共享卡起点保持不变，沿当前快照反向驱动 `p:1→0`；到达 `p=0` 仅切换显隐恢复底层横滑条，不调用 `scrollTo`。
   - **点选新账户收起**：卡片点击立即应用选中态，70ms 视觉确认后在收起前计算 `nextScrollX = clamp(selectedCenter - viewportWidth/2, 0, maxScrollX)`；对仍被遮挡的底层横滑条执行 `scrollTo({x:nextScrollX, animated:false})`，并用 `nextScrollX` 重新抓取快照（选中卡及邻近卡成为新共享卡），随后启动弹簧收起，选中卡直接从网格槽位飞回新视口位置，落地零跳动。
6. **外层弹窗手势隔离**
   - `useRecordDismissGestures`、`useSheetDismissGesture`、`useQuickTemplateDismissGestures` 增加 `enabled` 参数；记一笔、还款页、快捷模板编辑器在 `keypadExpanded=true` 时禁用顶栏/分类区/浮层下拉关闭，收起回到 closed 后恢复。
   - 展开态向下拖动 Pan 包裹整个 `ExpandDockShell` 内容区的纵向 `ScrollView`（覆盖卡缝、内边距、底部空白），仅在 `canScroll` 且内部 `scrollY > 0.5` 时让位于内部列表滚动。
7. **卡片边界与主题**
   - 亮色：`accountPanelBg #F0F2F6`、`accountCardBg #FFFFFF`、网格描边 `#DCE1E8`、收起横滑条描边 `#E5E8EE`、选中 `#ECF7F1 / #2B6E4F`、今天 `#F7F8FA / #E5E8EE`。
   - 深色：`accountPanelBg #161920`、`accountCardBg #22262F`、描边 `#333946`、今天 `#1B1F28 / #2C3240`、选中 `#243636 / #3FA374 / #4CC38A`，保证亮度阶差与低饱和描边；同步 design-tokens 与运行时 WCAG AA 门禁。

## 改动文件清单

- 重写：`src/features/transactions/components/record-account-expand-rules.ts`、`record-account-expand-rules.test.ts`、`RecordAccountDockBloom.tsx`
- 新增：`src/features/transactions/components/RecordAccountDockFlipCards.tsx`、`docs/changes/0125-record-account-plan-a-flip-polish.md`
- 删除：`RecordAccountDockMirror.tsx`、`RecordAccountDockGridRows.tsx`
- 更新：`RecordKeypad.tsx`、`RecordAccountDockCard.tsx`、`RecordKeypadAccountCard.tsx`、`src/theme/tokens.ts`、`src/theme/design-tokens.json`、`useRecordDismissGestures.ts`、`src/shared/ui/use-sheet-dismiss-gesture.ts`（沿用既有 `enabled`）、`useQuickTemplateDismissGestures.ts`、`app/record.tsx`、`app/repayment.tsx`、`src/features/quick-record/components/QuickTemplateComposerContent.tsx`、`src/features/onboarding/rules.ts`
- 版本与文档：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`、`docs/design/0002-ux-interaction-guardrails.md`

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android 模拟器 AVD `ZeroTallyShot`（Android 37，1080×2400，420dpi，`-no-window -no-audio -read-only`）。
- **验证命令与结果**
  - `bun run verify`：通过（v2.26.0 版本校验、tsc、eslint 0 错 0 警、Vitest 85 文件 / 439 用例全绿）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：Release APK 构建成功，aapt2/apksigner/SHA-256 校验通过（终验记录见交付）。
- **模拟器实拍取证**（11 个账户 4 行网格）
  - 横滑视口微调使 BankA(≥25%)/BankB/BankC 为共享卡后慢拖上滑：3 张共享卡从实时横滑坐标分别飞向 row0 col1、row0 col2、row1 col0 固定槽位，原横滑条立即隐身；过程中卡片为不透明实体卡片、无双层叠字鬼影；`p=0` 时壳严格裁切在「今天」左侧，无压盖。
  - 未换卡收起（返回键）后横向滚动位置与展开前完全一致（BankA/BankC/BankD 可见边界逐像素相同），无收起末尾 `scrollTo` 瞬移。
  - 展开态点选深卡 BankJ → 70ms 后收起：底层静默预滚到末尾视口，BankJ 顺滑飞入横滑条右侧可见位置并保持薄荷绿选中态，落地无二次跳动。
  - 展开态从卡片间缝隙（row0/row1 10dp 间隙）向下拖动与从底部空白区快速下滑：两者均只收起账户网格，记一笔顶栏与页面纹丝不动。
  - 展开静态图：`#F0F2F6` 浅冷灰底与纯白卡 `#DCE1E8` 1px 描边界限清晰；选中态薄荷绿 + 墨绿描边清晰；11 个账户 3 列 4 行完整显示无截断，无标题/抓手/叉号/添加占位卡。
  - 规则单测覆盖：`scrollX=0` 共享卡判定；横滑中段 3 共享卡；`<25%` 边缘残片过滤；非共享卡四档错峰窗口；共享卡 FLIP 线性坐标/尺寸插值；点选新卡 `nextScrollX` 居中与反向回落快照重算；未换卡收起保持快照。
- **验证结论**：方案 A FLIP 衔接、双路径收起防瞬移、外层弹窗手势拦截与卡片边界对比度全部通过实拍与单测门禁。
- **已知限制**：还款页与快捷模板编辑器共用 `RecordKeypad` 与同一套手势/规则，本次通过静态检查及共享组件保证，未在模拟器逐页实拍；超过一屏账户的纵向滚动尚未构造 13+ 账户实拍。

## 后续验证建议

- 真机高刷屏录制中段横滑慢拖与选卡飞回过程，确认 60fps 跟手与弹簧收尾。
- 针对 13+ 账户验证内部纵向滚动后再下滑收起的手势归属。
- 在还款页与快捷模板编辑器各做一次上滑展开 + 外层顶栏下拉隔离冒烟。
