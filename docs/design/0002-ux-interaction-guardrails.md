# ZeroTally UI 交互稳定性红线与设计护栏

- **状态**：生效参考（后续 UI 调整前必读）
- **基准版本**：v2.22.0（底栏条款于 v2.22.0 经用户拍板定型为「变体 2A」贴底通栏 + 顶边指示条 + 无环纯圆略凸 8dp）
- **关联文档**：`docs/design/0001-modern-hci-ux-redesign-proposal.md`（已按本文修订交互条款）、`docs/changes/0090-ux-review-corrections-and-guardrails.md`、`docs/changes/0096-grounded-bottom-bar-and-tab-transitions.md`
- **目的**：沉淀用户明确要求保留、禁止再次改动的界面约定，避免后续「优化」再次引入已否决入口、结构跳动或视觉噪声。

## 硬性约束

| 区域 | 固定约定（必须保持） | 明确禁止（不得再次引入） | 代码落点 |
| --- | --- | --- | --- |
| **主 Tab 顶栏** | 保持纯粹统一：左侧仅标题（明细 `ZeroTally` / 资产 `资产`），右侧仅当前页必要操作（明细：按月/按年/全部分段；资产：新增账户按钮）；设置抽屉通过点击标题或页面右滑打开，搜索/分类/导入/对账集中在设置抽屉 | 禁止在标题前加 `☰` 汉堡图标；禁止在明细顶栏加搜索图标；禁止在资产顶栏加对账图标 | `src/features/navigation/components/SwipeTabsChrome.tsx` |
| **账户详情顶栏** | 右上角仅保留一个无文字图标：`bar-chart-outline` 看板入口，颜色使用 `theme.colors.action` | 禁止显示「看板」文字；禁止增加「更多」菜单或恢复对账/编辑等额外顶栏图标 | `app/account-detail.tsx`、`src/features/accounts/components/AccountDetailStyles.ts` |
| **账户详情其他入口** | 账户信息走大卡「账户信息 ›」；编辑/归档/删除走账户信息 → 编辑账户表单；对账走设置抽屉「账户对账」 | 不在顶栏堆叠操作按钮 | `app/account-info.tsx`、`app/account-form.tsx` |
| **记一笔顶栏** | 左关闭、中间「支出/收入/转账」、右侧「分类管理/删除」三栏等宽布局；中间页签始终居中；非编辑态任何类型（含转账）右上角都稳定显示分类管理按钮；编辑态右侧为等宽删除按钮 | 禁止加入闪电/快捷批量入口；禁止因切换到转账页隐藏分类管理按钮导致中间页签或右侧结构跳动 | `src/features/transactions/components/RecordTopBar.tsx`、`app/record.tsx` |
| **底栏** | 采用扎实贴底通栏（高 `60dp` + 顶部 `1px` 分隔线，宽屏内容居中限宽 `680dp`）：左右「明细 / 资产」无色块贴片，以顶部 `28×2.5dp` 玉青短指示条 + 双层交叉淡入淡出图标/文字随 `scrollProgress` 1:1 跟手过渡，再点当前已选中 Tab 平滑滚回顶部；居中 `52×52dp` 无外环纯「+」正圆按钮（无下方文字、顶边略突出 `8dp`）；保留启动一次性绿色向上箭头脉冲动画并卸载、底栏上滑快捷记账、横滑切页与长按 `+` 对称扇形极速入账 | 禁止做成漂浮悬浮岛；禁止恢复白环贴纸或 `26dp` 夸张凸起；禁止在 `+` 下方恢复「记一笔」文字；禁止在 Tab 上堆砌臃肿色块方块；禁止常驻微抓手/指示条或永久文字提示；减弱动态效果开启时禁用缩放与弹簧，降级为短时淡入淡出/120ms 缓出 | `src/features/navigation/bottom-dock-rules.ts`、`src/features/navigation/components/SwipeTabsBottomBar.tsx` |
| **每日小计** | 明细页与账户详情日头右侧「支 / 收 / 结余」使用纯文本可点击切换，默认支+收、点按切结余，颜色使用文字语义色 | 禁止用胶囊背景、边框、圆角容器或额外切换图标包裹；避免产生“标签块”视觉噪声 | `src/features/transactions/components/LedgerFlatRowItem.tsx`、`src/features/accounts/components/AccountDetailTransactionsSection.tsx` |
| **全局提示条（Toast）** | 常态约 0.9 透明度、不抢主界面焦点；最多 3 条活动提示上下纵向罗列；超出进入等待队列并在上方以堆叠层 + 排队数提示；每条带倒计时圆环（环内显示剩余秒数）并在结束/操作后渐隐退出；支持「撤销」操作；带操作提示在读屏下延长至 8 秒 | 禁止只串行显示单条；禁止多条重叠盖在一起；禁止无动画突兀消失；禁止完全不透明的大色块 | `src/shared/ui/ToastProvider.tsx`、`src/shared/ui/toast-queue.ts` |
| **卡片内部分隔线** | 统一使用 `InsetDivider` 的左右缩进 1px 实线，颜色取可见性明确更高的 `divider` 语义令牌（浅色/深色均清晰可辨） | 禁止回到几乎不可见的极浅线或半像素发丝线，避免多条数据糊成一块 | `src/shared/ui/InsetDivider.tsx`、`src/theme/tokens.ts` |
| **设置抽屉** | 外观切换固定在滚动区最上方（系统/浅色/深色分段选择）；下方保持四组：**账务工具**（搜索账单、分类管理、账单导入、账户对账）/ **财务规划**（预算管理、周期账单、现金流与订阅、报销追踪）/ **数据与安全**（云备份、备份保护、隐私与安全、高级设置）/ **偏好与帮助**（提醒与小组件、手势与快捷技巧）；行右侧显示只读状态摘要 | 禁止把外观切换下沉进功能分组；禁止把高级设置塞进偏好与帮助导致数据管理入口割裂；禁止在抽屉内直连其他 feature 内部仓储 | `src/features/settings/components/SettingsPanel.tsx`、`src/features/settings/components/useSettingsStatusSummaries.ts` |

## 修改前检查清单

1. 先阅读本文与 `src/theme/DESIGN.md`，确认没有触碰上表「明确禁止」项。
2. 顶栏与记一笔类改动：检查三栏布局是否固定，切换明细/资产或支出/收入/转账时是否出现结构位移。
3. 提示条改动：确认队列状态机（活动/等待/溢出）有纯函数单测，渐隐结束后释放槽位且不会重复移除。
4. 文案与引导联动：涉及手势或入口变化时，同步 `src/features/onboarding/rules.ts`、主页情景提示、README 与变更记录。
5. 交付前执行 `bun run verify`，并按项目规则重新打包校验 Android Release APK。
