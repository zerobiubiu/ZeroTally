# 0068 - 同步首启教程与手势技巧页、写入文档同步规则与文档一致性修复

- **状态**：已执行
- **影响范围**：`src/features/onboarding/`（rules、rules.test、FirstLaunchGuideSheet）、`AGENTS.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`（最小追加）、`CHANGELOG.md`
- **生效版本**：v2.2.0（并入未发布版本，版本号不递增）
- **前置文档**：[0049-onboarding-and-gestures-guide.md](0049-onboarding-and-gestures-guide.md)；口径来源 0056～0064、0066 各变更文档

## 1. 背景

v2.2.0 已落地大量用户可见新交互（横滑翻页震动、单日结余切换、行长按滑选与左滑类型感知菜单、资产拖拽排序与趋势页、常用推荐常驻化、批量记账重做、账户六模板/信用账期/分账期还款、图标分组横滑等），但首启教程仍停留在 0049 的 4 项旧手势、手势技巧页目录未覆盖新交互；同时缺少「用户可见变更必须同步用户向文案」的项目执行规则。测试 worker 审计另发现变更索引存在 0048～0052 缺「生效版本」列与空行断表问题，架构用例导航缺少本轮新用例行。

## 2. 方案

### A. 首启教程（保持 0049「极轻量」原则）

- 手势目录单一数据源 `onboarding/rules.ts` 的 `GESTURE_TIPS_CATALOG` 由 8 条扩至 16 条；首启精选（`highlightInFirstLaunch`）由 4 项调整为 5 项：快捷面板上滑、扇形极速记账、快捷卡长按微调、**明细行长按滑选**（0063）、**资产长按拖拽排序**（0062）。仅弹一次的已读标记机制不变。
- `FirstLaunchGuideSheet` 文案「4 个手势」→「5 个手势」（含文件头注释）；`rules.test.ts` 首启精选数断言 4→5。
- 既有条目文案随实现更新：横滑翻页补「翻页成功轻震确认」（0061）、左滑菜单更新为「修改 → 复制 → 删除 → 退款」类型感知全序（0063）、扇形补「模板优先、常用推荐补位」（0058）。

### B. 手势与快捷技巧页（数据源驱动，页面组件零改动）

`app/gestures-guide.tsx` 复用 `getGroupedGestureTips()` 自动呈现新目录，新增 8 条技巧：

| 分组 | 新增条目 | 口径来源 |
| --- | --- | --- |
| 导航与视图 | 资产长按拖拽排序（260ms 组内拖动、信用置顶） | 0062 |
| 导航与视图 | 资产变化趋势（净资产卡点按直达） | 0062 |
| 导航与视图 | 账户图标分组横滑（全彩/线框纯净分组） | 0057 |
| 极速与批量记账 | 常用推荐一键常驻（点行即记账/「常驻」固化） | 0058 |
| 极速与批量记账 | 批量连记复制与继承（复制/下一笔、原子入账） | 0066 |
| 极速与批量记账 | 信用卡分账期还款（出账日当天归下期、全额/按账期/提前+手续费） | 0064 |
| 明细与账户管理 | 单日结余点按切换（逐日独立、内存态） | 0056 |
| 明细与账户管理 | 明细行长按滑选（滑到动作松手即执行、原点取消） | 0063 |

分组标签「明细与高效录入」→「明细与账户管理」以匹配扩充后的内容；分组顺序与视觉语言（SurfaceCard/SectionHeader/InsetDivider）不变。

### C. 用户向说明与项目规则

- `AGENTS.md`「语言与文档」节追加执行规则：凡变更涉及用户可见交互、手势或功能，交付前必须同步更新首启教程（`src/features/onboarding/`）与「手势与快捷技巧」页（`app/gestures-guide.tsx`）及相关用户向说明（README、关于页），保持文案与实现一致。
- `README.md` 同步本轮功能亮点：工程约束两条（手势直达/进阶账务）、核心能力表四行（流水行手势与单日结余、账户六模板/账期/拖拽/趋势、快捷推荐常驻与批量重做、首启 5 项）、CHANGELOG 覆盖范围与演进记录份数等过时表述；下载节仍指向已发布的 v2.0.0 不动。
- `app/about.tsx` 特性清单核对：三条均为恒真原则性描述（本地优先/整数分/开放格式），无过时表述，零改动。
- `docs/architecture/overview.md` 用例导航最小追加：UC-10 标题补「常用推荐常驻化」；新增 UC-12 批量重做、UC-13 资产拖拽/分组/常用度排序、UC-14 资产趋势、UC-15 行手势与单日结余、UC-16 信用账期分账期还款、UC-17 首启引导与技巧页；职责边界结论未改。

### D. 文档一致性修复

- `docs/changes/README.md`：0048/0049/0050/0051/0052 五行补回「生效版本」独立列（v1.9.3/v1.9.4/v1.10.0/v1.10.1/v2.0.0，概览尾部版本号移除）；删除 0045↔0046、0046↔0047 之间两处断表空行，表格恢复连续。
- 两索引核对：0056～0064、0066 在两索引各恰一行、CHANGELOG [2.2.0] 均已覆盖（0059 由日志 worker 落稿且索引/CHANGELOG 齐全，无丢号）；0065（单账户看板）文档在本任务收尾时仍不存在，由其 worker 落稿后自补索引。
- `CHANGELOG.md` [2.2.0]「新增与优化」追加本文档同步条目；两索引各补 0068 一行。
- 收尾追加（主 agent 授权）：修正 `docs/architecture/overview.md` 两处 0057 前陈旧表述（export 职责行改为 `settings` 含 `themePreference` + `appSettings` 白名单、`iconStylePreference` 已移除且旧备份宽容忽略；theme 职责行改为主题偏好 system/light/dark、图标逐图标选择、分类恒线框、无全局风格开关）；0067（模块日志）文档落稿后按其内容补齐 CHANGELOG 诊断日志条目下子 bullet 与两索引各一行。

## 3. 实施（改动文件清单）

- 修改文件：
  - `src/features/onboarding/rules.ts`：目录 8→16 条、首启精选 4→5 项、分组标签与注释更新。
  - `src/features/onboarding/rules.test.ts`：首启精选数断言 4→5。
  - `src/features/onboarding/components/FirstLaunchGuideSheet.tsx`：副标题与头注释「4」→「5」。
  - `AGENTS.md`：「语言与文档」节追加用户向文案同步规则一条。
  - `README.md`：功能亮点与核心能力表同步（L39/40/69/72/73/87/126/225/328）。
  - `docs/architecture/overview.md`：用例导航 UC-10 标题微调 + 新增 UC-12～UC-17 六行。
  - `docs/changes/README.md`：缺列/断表修复 + 0068 索引行。
  - `docs/README.md`：0068 索引行。
  - `CHANGELOG.md`：[2.2.0] 追加文档同步条目。
- 未改动：`app/gestures-guide.tsx`（数据源驱动无需改）、`app/about.tsx`（核对无过时）、任何业务源码逻辑、并行 worker 所有的看板/日志文件。

## 4. 执行验证记录

- **执行环境**：Windows 11（10.0.26300），Bun（hoisted linker）
- **定向验证**：`bun x vitest run src/features/onboarding/rules.test.ts` → 1 个测试文件 2 条单测通过（首启 5 项精选、分组目录完整性）。
- **质量门禁命令**：`bun run verify`
- **质量门禁输出**：`node scripts/check-version.mjs` 版本校验通过（v2.2.0）；`tsc --noEmit` 0 错误；`eslint .` 0 错误 0 警告；`vitest run` **Test Files 50 passed (50)，Tests 257 passed (257)**（1.83s）。
- **验证结论**：通过。本次为文案与文档改动，未打 APK、未 git 提交（按任务约束）。

## 5. 后续验证建议

1. 真机全新安装确认首启弹层 5 行排版单屏可容纳、「开始记账」后不再弹出。
2. 设置 →「手势与快捷技巧」逐条核对 16 条文案与真机行为一致（尤其账期还款与批量复制/继承的口径）。