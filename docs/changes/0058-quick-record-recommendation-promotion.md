# 0058 - v2.2.0 快捷记账常用推荐常驻化：推荐不再被自定义模板屏蔽并支持一键转常驻

- **状态**：已执行
- **影响范围**：`src/features/quick-record/`（service、repository 注释、新增 recommendation-rules 纯规则与单测、QuickRecordSheet）、`app/(tabs)/_layout.tsx`（扇形预热补位）、`app/batch-record.tsx`（快捷追加条）、架构与索引文档
- **生效版本**：v2.2.0（未发布节内追加，版本不递增）
- **前置文档**：[0026-quick-record-radial-scrub-undo-ring.md](0026-quick-record-radial-scrub-undo-ring.md)、[0030-polish-segmented-alignment-and-quick-cards.md](0030-polish-segmented-alignment-and-quick-cards.md)

## 1. 背景

快捷记账面板的「常用推荐」此前与自定义模板互斥：`listQuickRecordButtons` 只要存在任一活跃自定义模板即返回 `mode:'custom'`，近 30 天高频推荐被整体隐藏。用户手动创建一两个模板后，系统再也无法把「经常出现的记账」推荐成常驻快捷项，推荐能力被浪费。本次改为推荐与自定义模板并存，并提供显式「常驻」操作把高频记账模式一键固化为常驻快捷模板。

## 2. 方案

### 2.1 新契约：custom 与 recommendations 同时返回

- `listQuickRecordButtons` 返回结构由 `{ mode, items }` 改为 `{ custom: QuickRecordButtonItem[]; recommendations: QuickRecordButtonItem[] }`（`mode` 字段删除），全部消费方一次性迁移：
  - `QuickRecordSheet`：主体网格渲染 `custom`，其下新增紧凑「常用推荐」区渲染 `recommendations`；
  - `app/(tabs)/_layout.tsx`：扇形长按预热缓存改为 `fillRadialQuickItems(custom, recommendations)`；
  - `app/batch-record.tsx`：快捷追加条改为 `[...custom, ...recommendations]`（模板在前、推荐在后，均可一键追加草稿行）。
- 推荐聚合仍复用 `findRecommendedQuickButtons` 既有 SQL（只读 `transactions` 表，按类型+分类+金额+账户频次聚合，近 30 天窗口、上限 8 条），未新增查询。

### 2.2 覆盖判定与去重（纯规则 + 单测）

- 新增 `src/features/quick-record/recommendation-rules.ts`：
  - `quickButtonSignature`：签名 = `type|categoryId|accountId|amountCents` 四元组，名称/备注等展示字段不参与；
  - `filterUncoveredRecommendations`：推荐与任一活跃模板同签名即视为「已覆盖」并剔除；推荐列表内部同签名去重（保留先出现者，即频次更高项），保持频次降序不重排；
  - `fillRadialQuickItems`：扇形补位——自定义模板优先，不足 5 项（`MAX_RADIAL_QUICK_ITEMS`）时用推荐补足，不改变扇形 UI 与容量。
- 服务层在返回前统一套用覆盖过滤，因此「转为常驻」后的推荐项在下次拉取时因签名被新模板覆盖而自动消失，无需任何手动移除逻辑。

### 2.3 推荐区交互（点按即记账 / 显式常驻）

- 推荐区仅在存在未覆盖推荐时渲染：细分隔线 + 小号弱化区头「常用推荐」+ 最多 2 行 40px 紧凑行（分类图标 + 名称 + 带符号金额 + 弱化账户名 + 「常驻」小胶囊按钮），视觉权重低于自定义模板 2×3 宽卡区。
- 行主体点按 = 立即记一笔：完整复用 `executeQuickRecord` + 既有 `undoCards`/撤销计时器通道，行内原地切换为小号 `CountdownRing` 撤销态（再点撤回，长震动），3 秒撤销窗口内暂缓网格与推荐重排的既有保护同样覆盖推荐行。
- 「常驻」小按钮点按 = `createQuickTemplate`（名称取分类名、`note:''`），成功后 `hapticSuccess` + 既有悬浮 toast「已常驻 · 名称」，该项随即因被覆盖退出推荐区；失败走既有错误胶囊，不弹系统 Alert。
- 面板高度预算：`computeQuickSheetHeight` 在原 420..64% 基础上加入推荐区固定占位 `RECOMMEND_SECTION_HEIGHT = 120`，整体上限收紧至 78% 屏高，保证网格卡片不因推荐区出现而缩水；该函数同时被底栏拉起手使用，几何自动保持一致。
- 移除头部旧「常用推荐」模式徽标（推荐已成为常驻子区，模式概念随 `mode` 字段一并删除）；无模板但有推荐时网格区显示一行弱化提示，不再展示整屏空态。

### 2.4 「时常分析历史数据」刷新口径

- 每次打开面板（挂载）与账本 `revision` 变化时重新拉取并聚合推荐（`QuickRecordSheet` 与扇形预热均挂 `[db, mounted/revision]` 依赖），沿用近 30 天窗口与现有 SQL 聚合；无后台定时器、无新增仓储查询。记一笔、撤销、转常驻、模板增删改都会触发 `notifyChange` → `revision` 变化 → 推荐即时重算。

### 2.5 Bug 修复：网格内「添加快捷」占位卡点击无效

- **现象**：快捷面板网格中与模板卡并列的「添加快捷」虚线卡点按无反应，不能进入新建快捷模板；面板右上角加号入口正常（用户真机报告）。
- **根因**（`QuickRecordSheet.tsx` 占位卡分支，改造前约 L1007-1058）：占位卡是网格内**唯一没有本地手势检测器包裹**的 RN `Pressable`。每张模板卡都自带 `scrubPanGesture` 的 `GestureDetector` 子检测器，本地原生处理器在手势仲裁中优先接管触摸，JS 单击得以存活；占位卡的触摸则直接落入祖先链上的横向分页 `horizontalPagerGesture` 与整窗 `gridVerticalPanGesture` 两个 RNGH v3 Pan 检测器（`display: contents` 宿主视图），RN Pressability 走 JS Responder 体系，单击在 RNGH 原生仲裁下被取消——与 0027「Pan 手势吃掉 Pressable 单击」同族机制，只是这次抢占方是祖先分页/整窗 Pan 而非卡片自身长按。右上角加号位于两个网格 Pan 检测器之外（仅整窗 Pan 祖先），故一直正常。
- **修复**：占位卡改用 RNGH 自带 `Pressable`（`GesturePressable`，原生 Tap/Native 判定，与面板 Pan 同一仲裁体系），并以 `requireToFail={[gridVerticalPanGesture, horizontalPagerGesture]}` 显式挂接两个面板 Pan：静止单击在 Pan 失败后稳定触发 `onPress`，真实拖动则 Pan 激活并取消 Tap，分页/收起手势不受影响；占位卡不挂长按。`onPress` 与右上角加号**共用同一 `handleOpenAddComposer`**，进入同一全屏 composer。
- **同类加固**：本次新增的推荐行主体（点按记账/撤销）与「常驻」小按钮同样位于整窗 Pan 检测器内，一并改用 `GesturePressable` + `requireToFail={gridVerticalPanGesture}`，杜绝同族单击被取消问题。

## 3. 实施（改动文件清单）

- 新增文件：
  - [src/features/quick-record/recommendation-rules.ts](../../src/features/quick-record/recommendation-rules.ts)、[src/features/quick-record/recommendation-rules.test.ts](../../src/features/quick-record/recommendation-rules.test.ts)
- 修改文件：
  - [src/features/quick-record/service.ts](../../src/features/quick-record/service.ts)（新契约 + 覆盖过滤）
  - [src/features/quick-record/repository.ts](../../src/features/quick-record/repository.ts)（仅更新聚合查询注释口径，SQL 未变）
  - [src/features/quick-record/service.test.ts](../../src/features/quick-record/service.test.ts)（迁移断言 + 新增「有模板仍返回推荐且剔除已覆盖」「转常驻后推荐消失」两用例）
  - [src/features/quick-record/components/QuickRecordSheet.tsx](../../src/features/quick-record/components/QuickRecordSheet.tsx)（推荐区、常驻按钮、高度预算、移除模式徽标；「添加快捷」占位卡与推荐行点按改用 RNGH 原生 Tap 判定修复单击失效）
  - [app/(tabs)/_layout.tsx](../../app/(tabs)/_layout.tsx)（扇形预热改用补位规则，最小修改）
  - [app/batch-record.tsx](../../app/batch-record.tsx)（追加条消费新契约）
  - [docs/architecture/overview.md](../architecture/overview.md)、[CHANGELOG.md](../../CHANGELOG.md)、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)

## 4. 执行验证记录

- **执行环境**：Windows 11，Bun，Node.js（vitest 5.1.1 / tsc 6.0.3 / eslint 9）
- **定向验证**：
  - `bun x vitest run src/features/quick-record`：**4 passed (4)，19 passed (19)**（156ms；含新增 recommendation-rules 7 用例与 service 新增 2 用例）
  - `bun x tsc --noEmit`：修复落地后全仓 0 错误（中途他人并行在改的 `AccountIconPickerSheet.tsx` 报错已由其自行修复）
  - `bun x eslint src/features/quick-record app/batch-record.tsx "app/(tabs)/_layout.tsx"`：0 错误 0 警告
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**（最终全量重跑）：
  - `node scripts/check-version.mjs`：`版本校验通过：v2.2.0`
  - `tsc --noEmit`：0 错误
  - `eslint .`：0 错误 0 警告
  - `vitest run`：**40 passed (40)，169 passed (169)**（995ms；含本任务新增 recommendation-rules 7 用例、service 新增 2 用例）
- **验证结论**：通过。
- **已知限制**：按任务约束不构建 APK、不执行 prebuild；占位卡/推荐行单击修复基于 RNGH v3 原生仲裁语义（`requireToFail` 挂接面板 Pan），需真机安装后确认单击与拖动互不误触；推荐区两行紧凑布局与 78% 高度上限在小屏机型的观感需真机确认。

## 5. 后续验证建议

1. 先手动创建 1~2 个自定义快捷模板，再上滑打开快捷面板：确认模板网格下方出现「常用推荐」紧凑区，且与模板同类型/分类/账户/金额的高频项不再出现在推荐里。
2. 点按推荐行验证轻震动一秒入账、行内小圆环 3 秒撤销与再点撤回长震动；点按「常驻」验证成功震动 + 「已常驻」toast、该项从推荐区消失且模板网格尾部新增同名卡片。
3. 长按底栏「+」验证扇形：模板不足 5 项时推荐补位、模板已满 5 项时全部为模板；松手记账与滑回取消行为不变。
4. 进入快捷批量记账页，确认追加条模板在前、推荐在后，点按均可追加草稿行。
5. 删除某模板后重开面板，确认其对应高频流水重新出现在推荐区（覆盖关系随模板动态变化）。
6. 单击网格内「添加快捷」虚线卡，确认与右上角加号一致进入全屏新建快捷模板页；在卡片上左右拖动仍能正常分页、向下拖动仍能收起面板（单击与手势互不抢占）。