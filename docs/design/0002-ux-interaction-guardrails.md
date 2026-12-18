# ZeroTally UI 交互稳定性红线与设计护栏

- **状态**：生效参考（后续 UI 调整前必读）
- **基准版本**：v2.26.1（底栏条款于 v2.22.0 经用户拍板定型为「变体 2A」贴底通栏 + 顶边指示条 + 无环纯圆略凸 8dp；v2.22.1 起记一笔新建与扇形入账不再弹出撤销条；v2.22.4 起撤销提示占在底栏上方，打开新页面时由新页面盖住；v2.26.1 记一笔账户选择定型为上滑抬升 · 双向撑满 + 方案 A 共享卡 FLIP）
- **关联文档**：`docs/design/0001-modern-hci-ux-redesign-proposal.md`（已按本文修订交互条款）、`docs/changes/0090-ux-review-corrections-and-guardrails.md`、`docs/changes/0096-grounded-bottom-bar-and-tab-transitions.md`、`docs/changes/0097-remove-record-undo-snackbar.md`、`docs/changes/0098-transient-toast-placement.md`、`docs/changes/0100-toast-above-bottom-bar.md`、`docs/changes/0123-record-account-tray-container-bloom.md`、`docs/changes/0124-record-account-bidirectional-dock-bloom.md`、`docs/changes/0125-record-account-plan-a-flip-polish.md`、`docs/changes/0126-blank-tap-close-and-content-height.md`
- **目的**：沉淀用户明确要求保留、禁止再次改动的界面约定，避免后续「优化」再次引入已否决入口、结构跳动或视觉噪声。

## 硬性约束

| 区域 | 固定约定（必须保持） | 明确禁止（不得再次引入） | 代码落点 |
| --- | --- | --- | --- |
| **主 Tab 顶栏** | 保持纯粹统一：左侧仅标题（明细 `ZeroTally` / 资产 `资产`），右侧仅当前页必要操作（明细：按月/按年/全部分段；资产：新增账户按钮）；设置抽屉通过点击标题或页面右滑打开，搜索/分类/导入/对账集中在设置抽屉 | 禁止在标题前加 `☰` 汉堡图标；禁止在明细顶栏加搜索图标；禁止在资产顶栏加对账图标 | `src/features/navigation/components/SwipeTabsChrome.tsx` |
| **账户详情顶栏** | 右上角仅保留一个无文字图标：`bar-chart-outline` 看板入口，颜色使用 `theme.colors.action` | 禁止显示「看板」文字；禁止增加「更多」菜单或恢复对账/编辑等额外顶栏图标 | `app/account-detail.tsx`、`src/features/accounts/components/AccountDetailStyles.ts` |
| **账户详情其他入口** | 账户信息走大卡「账户信息 ›」；编辑/归档/删除走账户信息 → 编辑账户表单；对账走设置抽屉「账户对账」 | 不在顶栏堆叠操作按钮 | `app/account-info.tsx`、`app/account-form.tsx` |
| **记一笔顶栏** | 左关闭、中间「支出/收入/转账」、右侧「分类管理/删除」三栏等宽布局；中间页签始终居中；非编辑态任何类型（含转账）右上角都稳定显示分类管理按钮；编辑态右侧为等宽删除按钮 | 禁止加入闪电/快捷批量入口；禁止因切换到转账页隐藏分类管理按钮导致中间页签或右侧结构跳动 | `src/features/transactions/components/RecordTopBar.tsx`、`app/record.tsx` |
| **记一笔账户选择（Dock Bloom · 方案 A）** | 收起态 60dp 白卡横滑条（亮色 #E5E8EE 1px 细描边、12dp 圆角、28dp 右羽化）+ 64×60dp「今天」按钮；上滑 ≥8dp 锁定展开、松手弹簧 stiffness190/damping25/mass1，ExpandDockShell 仅动画 top/left/width/height/borderRadius 三向撑满底部输入区（pW=clamp(p/0.42)、radius14→0、亮色 #F0F2F6 底色、壳右缘 28dp 羽化 p≤0.20 保持并在 p∈[0.20,0.32] 淡出）；内层固定 dockWidth×dockHeight 反向补偿 shellLeft/Top 锁定 DockRect 原点；激活瞬间按 scrollX 抓取实时矩形，视口交集 ≥25% 的共享卡沿 p_flip=clamp(p/0.78) 线性飞入固定 3 列槽位（60dp 卡高、8dp 列距、10dp 行距、12dp 水平边距、14dp 上下内边距、亮色 #DCE1E8 1px 描边、薄荷绿选中态），非共享卡按 Row0[.16,.50]/Row1[.22,.58]/Row2[.28,.68]/Row3+[.34,.80] +14dp→0/scale.96→1 淡入；原横滑条立即隐身；未换卡收起保持快照零 scrollTo，点选新卡 70ms 后静默居中预滚并重算快照零跳动；展开态宿主禁用外层下拉手势，下滑/返回键/点分类区/点卡缝或底部空白区收起；1–3 账户内容高度至少覆盖 `stripTop+60` | 禁止叠字鬼影与双层横滑条同时可见；禁止收起结束无条件 scrollTo 重置横滑位置；禁止展开态误触外层弹窗/浮层下拉关闭；禁止用 scaleX/scaleY 拉伸外壳或触发网格换行重排；禁止恢复 3D 仓库门、动态首行置顶、海浪幕布、「选择账户」标题、抓手条、关闭叉号或「添加账户」占位卡；禁止亮/暗色硬编码串色；禁止键盘渐隐灰框透底 | `src/features/transactions/components/RecordKeypad.tsx`、`RecordAccountDockBloom.tsx`、`RecordAccountDockFlipCards.tsx`、`RecordAccountDockCard.tsx`、`record-account-expand-rules.ts`、`useRecordDismissGestures.ts` |
| **底栏** | 采用扎实贴底通栏（高 `60dp` + 顶部 `1px` 分隔线，宽屏内容居中限宽 `680dp`）：左右「明细 / 资产」无色块贴片，以顶部 `28×2.5dp` 玉青短指示条 + 双层交叉淡入淡出图标/文字随 `scrollProgress` 1:1 跟手过渡，再点当前已选中 Tab 平滑滚回顶部；居中 `52×52dp` 无外环纯「+」正圆按钮（无下方文字、顶边略突出 `8dp`）；保留启动一次性绿色向上箭头脉冲动画并卸载、底栏上滑快捷记账、横滑切页与长按 `+` 对称扇形极速入账 | 禁止做成漂浮悬浮岛；禁止恢复白环贴纸或 `26dp` 夸张凸起；禁止在 `+` 下方恢复「记一笔」文字；禁止在 Tab 上堆砌臃肿色块方块；禁止常驻微抓手/指示条或永久文字提示；减弱动态效果开启时禁用缩放与弹簧，降级为短时淡入淡出/120ms 缓出 | `src/features/navigation/bottom-dock-rules.ts`、`src/features/navigation/components/SwipeTabsBottomBar.tsx` |
| **每日小计** | 明细页与账户详情日头右侧「支 / 收 / 结余」使用纯文本可点击切换，默认支+收、点按切结余，颜色使用文字语义色 | 禁止用胶囊背景、边框、圆角容器或额外切换图标包裹；避免产生“标签块”视觉噪声 | `src/features/transactions/components/LedgerFlatRowItem.tsx`、`src/features/accounts/components/AccountDetailTransactionsSection.tsx` |
| **全局提示条（Toast）** | 同时只显示最新一条；主界面是底栏正上方的一条紧凑圆角提示（一句说明，需要时右侧一个「撤销」），不铺满屏宽、不放倒计时圆环和关闭图标；普通提示约 2.2 秒、带撤销约 3.2 秒后自行收起；打开新页面时新页面盖住它。读屏且带操作时至少 8 秒。记一笔新建保存后直接返回明细，扇形松手入账只保留轻震与列表刷新 | 禁止在记一笔新建保存或扇形极速入账后弹出撤销条；禁止把提示做成铺满屏宽的深色通栏；禁止倒计时圆环、关闭图标抢在正文前面；禁止多条同时铺开；禁止无动画突兀消失 | `src/shared/ui/ToastProvider.tsx`、`src/shared/ui/toast-queue.ts`、`app/(tabs)/_layout.tsx`、`app/_layout.tsx` |
| **卡片内部分隔线** | 统一使用 `InsetDivider` 的左右缩进 1px 实线，颜色取可见性明确更高的 `divider` 语义令牌（浅色/深色均清晰可辨） | 禁止回到几乎不可见的极浅线或半像素发丝线，避免多条数据糊成一块 | `src/shared/ui/InsetDivider.tsx`、`src/theme/tokens.ts` |
| **设置抽屉** | 外观切换固定在滚动区最上方（系统/浅色/深色分段选择）；下方保持四组：**账务工具**（搜索账单、分类管理、账单导入、账户对账）/ **财务规划**（预算管理、周期账单、现金流与订阅、报销追踪）/ **数据与安全**（云备份、备份保护、隐私与安全、高级设置）/ **偏好与帮助**（提醒与小组件、手势与快捷技巧）；行右侧显示只读状态摘要 | 禁止把外观切换下沉进功能分组；禁止把高级设置塞进偏好与帮助导致数据管理入口割裂；禁止在抽屉内直连其他 feature 内部仓储 | `src/features/settings/components/SettingsPanel.tsx`、`src/features/settings/components/useSettingsStatusSummaries.ts` |

## 修改前检查清单

1. 先阅读本文与 `src/theme/DESIGN.md`，确认没有触碰上表「明确禁止」项。
2. 顶栏与记一笔类改动：检查三栏布局是否固定，切换明细/资产或支出/收入/转账时是否出现结构位移。
3. 提示条改动：确认「新提示替换当前条、渐隐后释放」有纯函数单测，且提示占在底栏上方的布局层，而不是盖住列表的浮层。
4. 文案与引导联动：涉及手势或入口变化时，同步 `src/features/onboarding/rules.ts`、主页情景提示、README 与变更记录。
5. 交付前执行 `bun run verify`，并按项目规则重新打包校验 Android Release APK。
