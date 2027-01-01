# 文档中心

本目录存放「ZeroTally（keep-accounts）」的架构说明、关键决策、变更记录与问题排查文档。代码规范与 Agent 执行要求见根目录 [AGENTS.md](../AGENTS.md)。

## 目录索引

| 分类目录 | 用途 | 入口文档 |
| --- | --- | --- |
| `architecture/` | 系统架构、模块边界、核心规则与变更局部性说明（现状文档） | [architecture/README.md](architecture/README.md) |
| `design/` | UI/UX 设计优化方案、人机交互规范演进提案与可用性审计 | [design/README.md](design/README.md) |
| `decisions/` | 关键技术与结构决策记录（不可变历史文档） | [decisions/README.md](decisions/README.md) |
| `changes/` | 源码改动随行变更记录与验证报告（不可变历史文档） | [changes/README.md](changes/README.md) |
| `troubleshooting/` | 长期、可复现问题的排查与解决方案 | [troubleshooting/README.md](troubleshooting/README.md) |
| `assets/` | README 品牌封面图与界面预览图等文档视觉资源 | [../README.md](../README.md) |

## 文档清单

| 路径 | 类型 | 状态 | 概览 |
| --- | --- | --- | --- |
| [architecture/overview.md](architecture/overview.md) | 参考说明 | 参考 | 模块职责边界、用例与规则索引、依赖方向、变更场景模拟 |
| [design/0001-modern-hci-ux-redesign-proposal.md](design/0001-modern-hci-ux-redesign-proposal.md) | 设计方案 | 已执行（部分交互条款由 0002 修订） | 基于人机交互指南与代码实证的零破坏整体 UI/UX 现代化优化方案与四阶段路线图（基准 v2.15.0，v2.16.0 已落地） |
| [design/0002-ux-interaction-guardrails.md](design/0002-ux-interaction-guardrails.md) | 设计护栏 | 生效参考 | 用户明确要求的 UI 交互稳定性红线与禁止项清单（修改顶栏/底栏/记一笔/Toast/设置抽屉前必读，基准 v2.22.4） |
| [decisions/0001-tech-stack-and-architecture.md](decisions/0001-tech-stack-and-architecture.md) | 架构决策 | 已执行 | 技术栈选型、金额分存储、负债净值符号约定与 SQLite 抽象决策（包管理器部分由 0002 替代） |
| [decisions/0002-switch-package-manager-to-bun.md](decisions/0002-switch-package-manager-to-bun.md) | 架构决策 | 已执行 | 将包管理器更换为 Bun 并显式启用 hoisted 扁平布局 |
| [changes/0001-initial-mvp.md](changes/0001-initial-mvp.md) | 变更记录 | 已执行 | v0.1.0 首版功能实现清单与验证记录 |
| [changes/0002-local-android-apk-build.md](changes/0002-local-android-apk-build.md) | 变更记录 | 已执行 | 打通 Windows 本地 Android 原生 Release APK 打包与产物校验 |
| [changes/0003-redesign-app-logo.md](changes/0003-redesign-app-logo.md) | 变更记录 | 已执行 | 重新设计品牌矢量 Logo、Android 三层自适应图标与启动页并重打 APK |
| [changes/0004-switch-package-manager-to-bun.md](changes/0004-switch-package-manager-to-bun.md) | 变更记录 | 已执行 | 将包管理器由 pnpm 迁移至 Bun 并完成全量验证 |
| [changes/0005-refine-bottom-nav-and-settings-entry.md](changes/0005-refine-bottom-nav-and-settings-entry.md) | 变更记录 | 已执行 | 重构底栏为半高双栏加居中凸起「+」记一笔主按钮，并将设置迁至顶栏右上角 |
| [changes/0006-ui-cutout-copy-analytics-export.md](changes/0006-ui-cutout-copy-analytics-export.md) | 变更记录 | 已执行 | 异形屏安全区适配、全页布局与文案精修、新增账务分析页及 JSON/CSV 结构化导出 |
| [changes/0007-open-source-zerotally-and-github-actions.md](changes/0007-open-source-zerotally-and-github-actions.md) | 变更记录 | 已执行 | 以 MIT 协议开源至 GitHub（ZeroTally）并配置 Actions 自动打包发布 APK |
| [changes/0008-two-level-categories-and-custom-keypad.md](changes/0008-two-level-categories-and-custom-keypad.md) | 变更记录 | 已执行 | 记一笔重构为上方二级分类与下方自制数字计算键盘，全链路适配两级分类（v0.2.0） |
| [changes/0009-ledger-swipe-detail-sheet-and-refund.md](changes/0009-ledger-swipe-detail-sheet-and-refund.md) | 变更记录 | 已执行 | 明细与账户流水支持左滑二级菜单、下半屏详情浮窗与关联抵扣式退款（v0.3.0） |
| [changes/0010-ios-style-swipe-action-animation.md](changes/0010-ios-style-swipe-action-animation.md) | 变更记录 | 已执行 | 明细左滑重构为 iOS 风格按钮自右缘联动带出与阻尼橡皮筋回弹动效（v0.3.1） |
| [changes/0011-compact-record-category-grid.md](changes/0011-compact-record-category-grid.md) | 变更记录 | 已执行 | 记一笔分类网格调小图标尺寸并调整为每行 5 列展示（v0.3.2） |
| [changes/0012-swipeable-main-tabs.md](changes/0012-swipeable-main-tabs.md) | 变更记录 | 已执行 | 主界面支持左右跟手滑动平滑切换「明细」与「资产」（v0.4.0） |
| [changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md](changes/0013-direct-account-strip-calendar-drilldown-and-multi-period.md) | 变更记录 | 已执行 | 记一笔直选账户条、三层钻取滑动日历与多周期明细/账务分析（v0.5.0） |
| [changes/0014-fix-tabs-structure-and-record-keypad-order.md](changes/0014-fix-tabs-structure-and-record-keypad-order.md) | 变更记录 | 已执行 | 修复主界面双 Tab 与底栏结构缺陷、多处 UI bug 及调换记一笔账户/日期位置（v0.5.1） |
| [changes/0015-keyboard-avoidance-delete-dialog-all-ledger-and-swipe-tabs.md](changes/0015-keyboard-avoidance-delete-dialog-all-ledger-and-swipe-tabs.md) | 变更记录 | 已执行 | 修复备注软键盘遮挡、美化删除确认弹窗、精简周期单按钮、明细全部模式与双页滑动协同（v0.6.0） |
| [changes/0016-rename-app-to-zerotally.md](changes/0016-rename-app-to-zerotally.md) | 变更记录 | 已执行 | 弃用中文名「简记」，应用与全仓现状文档统一更名为 ZeroTally（v0.6.1） |
| [changes/0017-full-ui-consistency-audit-and-app-name-cleanup.md](changes/0017-full-ui-consistency-audit-and-app-name-cleanup.md) | 变更记录 | 已执行 | 全量 UI 状态一致性审计修复（清零原生 Alert）与导出/品牌名统一为 ZeroTally（v0.6.2） |
| [changes/0018-side-drawer-hamburger-settings-menu.md](changes/0018-side-drawer-hamburger-settings-menu.md) | 变更记录 | 已执行 | 新增左上角汉堡菜单与左侧设置抽屉并取消右上角设置按钮（v0.7.0） |
| [changes/0019-redesign-transfer-route-panel.md](changes/0019-redesign-transfer-route-panel.md) | 变更记录 | 已执行 | 优化转账界面：并排双卡、转后余额/欠款预览、内联直选网格与键盘路径融合条（v0.7.1） |
| [changes/0020-category-account-memory.md](changes/0020-category-account-memory.md) | 变更记录 | 已执行 | 收支记账新增分类账户记忆、四层回退、单次手动锁定与账户条自动滚入视野（v0.8.0） |
| [changes/0021-account-strip-edge-fade-mask.md](changes/0021-account-strip-edge-fade-mask.md) | 变更记录 | 已执行 | 记账页横向账户条边缘改用动态缓动渐变遮罩柔和过渡（v0.8.1） |
| [changes/0022-draggable-bottom-sheet.md](changes/0022-draggable-bottom-sheet.md) | 变更记录 | 已执行 | 全应用底部半屏弹窗统一重构为可跟手下拉关闭与详情两段展开的 BottomSheet（v0.9.0） |
| [changes/0023-unified-header-and-swipe-drawer.md](changes/0023-unified-header-and-swipe-drawer.md) | 变更记录 | 已执行 | 主界面顶栏上提为全局固定共享极简壳层，移除汉堡图标并支持点击标题与明细页右滑拉出设置抽屉（v0.9.1） |
| [changes/0024-v1-settings-categories-portability-and-quick-record.md](changes/0024-v1-settings-categories-portability-and-quick-record.md) | 变更记录 | 已执行 | 设置抽屉极简重构、完整与分类 JSON 校验导入导出、备份警示+验证码清空、分类拖拽迁移、快捷记账半屏窗与明细手势增强（v1.0.0） |
| [changes/0025-unified-segmented-control-and-ui-polish.md](changes/0025-unified-segmented-control-and-ui-polish.md) | 变更记录 | 已执行 | 全仓 7 处分段切换统一为滑动分段组件、设置「关于」置底与 database 图标、分类圆润卡片化、清空二次确认菜单及快捷记账全区上下滑与左右分页（v1.0.1） |
| [changes/0026-quick-record-radial-scrub-undo-ring.md](changes/0026-quick-record-radial-scrub-undo-ring.md) | 变更记录 | 已执行 | 底栏长按 `+` 扇形极速记账、快捷卡片原地 3 秒圆环倒计时撤销与轻/长震动区分、单卡长按调金额/切账户、内嵌复用记一笔 UI 编辑及顶栏精简（v1.1.0） |
| [changes/0027-fix-longpress-gestures-floating-hud-and-settings-about.md](changes/0027-fix-longpress-gestures-floating-hud-and-settings-about.md) | 变更记录 | 已执行 | 修复长按手势误拦截单击、加固快捷卡 3 秒原地撤销、微调升级为顶层半透明悬浮 HUD 及设置顶栏纯 `i` 关于图标（v1.1.1） |
| [changes/0028-fullscreen-quick-template-composer.md](changes/0028-fullscreen-quick-template-composer.md) | 变更记录 | 已执行 | 快捷卡片新增/编辑页升级为全屏「记一笔」同款页面并支持跟手下滑退回快捷面板（v1.1.2） |
| [changes/0029-fix-quick-composer-account-strip.md](changes/0029-fix-quick-composer-account-strip.md) | 变更记录 | 已执行 | 修复快捷卡片新增/编辑页隐藏日期后横向账户选择条高度塌陷无法选账户的问题（v1.1.3） |
| [changes/0030-polish-segmented-alignment-and-quick-cards.md](changes/0030-polish-segmented-alignment-and-quick-cards.md) | 变更记录 | 已执行 | 修复全应用分段滑块选中框偏下对齐问题并重构快捷记账卡片为舒展 2×3 宽卡排版（v1.1.4） |
| [changes/0031-ledger-daily-totals-and-all-mode-year.md](changes/0031-ledger-daily-totals-and-all-mode-year.md) | 变更记录 | 已执行 | 明细单日收支仅保留「支 / 收」并将退款归入收入，同时「全部」模式日分组标题附带年份（v1.1.5） |
| [changes/0032-refund-input-and-unified-bottom-sheet.md](changes/0032-refund-input-and-unified-bottom-sheet.md) | 变更记录 | 已执行 | 退款金额占位默认、两位截断规整与放开上限，并升级统一手势 BottomSheet 基座收口全仓 6 处底部弹窗（v1.2.0） |
| [changes/0033-fix-expanded-bottom-sheet-swipe-down.md](changes/0033-fix-expanded-bottom-sheet-swipe-down.md) | 变更记录 | 已执行 | 修复 RNGH v3 `onActivate` 位移归零导致底部手势卡片上滑展开后与单段滚动区下滑收起失效的问题（v1.2.1） |
| [changes/0034-quick-card-sizing-and-velocity-scrub-steps.md](changes/0034-quick-card-sizing-and-velocity-scrub-steps.md) | 变更记录 | 已执行 | 统一快捷卡片与添加快捷尺寸对齐，并将长按调金额升级为 0.01~1 元五档速度自适应步进（v1.3.0） |
| [changes/0035-account-model-overhaul-archive-settle-delete.md](changes/0035-account-model-overhaul-archive-settle-delete.md) | 变更记录 | 已执行 | 账户体系重构：类型驱动性质、三独立开关、银行卡信息、归档/平账/删除升级（v1.4.0） |
| [changes/0036-cloud-backup-webdav-and-google-drive.md](changes/0036-cloud-backup-webdav-and-google-drive.md) | 变更记录 | 已执行 | 设置侧栏接入双通道云备份（WebDAV 与 Google Drive OAuth PKCE）、多版本快照恢复与自动备份（v1.5.0） |
| [changes/0037-liability-repayment.md](changes/0037-liability-repayment.md) | 变更记录 | 已执行 | 负债账户新增还款功能（资产转入与无账户直接还款、Schema v6、备份 v5 与全链路明细编辑删除，v1.6.0） |
| [changes/0038-account-detail-floating-cta-and-keypad-repayment.md](changes/0038-account-detail-floating-cta-and-keypad-repayment.md) | 变更记录 | 已执行 | 账户详情统一底部悬浮「记一笔」与上滑吸顶紧凑小卡，负债还款升级为内置 4×4 计算键盘全屏页（v1.7.0） |
| [changes/0039-account-form-ui-refactor.md](changes/0039-account-form-ui-refactor.md) | 变更记录 | 已执行 | 重构新增/编辑账户页 UI 视觉层级与紧凑交互：去描边分层、顶栏保存、横向类型栏、内嵌可换图标、突出余额、双列卡面与单行属性胶囊（v1.7.1） |
| [changes/0040-transaction-search-and-filters.md](changes/0040-transaction-search-and-filters.md) | 变更记录 | 已执行 | 新增账单搜索与多维筛选页（关键词、类型、分类、账户、日期与金额区间组合查询及分页懒加载，v1.8.0） |
| [changes/0041-lazy-pagination-ledger-and-account-detail.md](changes/0041-lazy-pagination-ledger-and-account-detail.md) | 变更记录 | 已执行 | 明细与账户详情页全面接入 90% 触底懒加载分页，SQL 聚合周期汇总并解除 1000 笔截断上限（v1.8.1） |
| [changes/0042-error-boundary-and-privacy-consistency.md](changes/0042-error-boundary-and-privacy-consistency.md) | 变更记录 | 已执行 | 新增全局崩溃兜底 AppErrorBoundary，修正关于页云备份表述并新增独立隐私说明页（v1.8.2） |
| [changes/0043-privacy-and-security-center.md](changes/0043-privacy-and-security-center.md) | 变更记录 | 已执行 | 新增个性化隐私与安全中心（可选应用启动锁、生物识别、独立 PIN、防截屏遮罩与金额隐藏，v1.8.3） |
| [changes/0044-strict-release-signing-and-r8-shrink.md](changes/0044-strict-release-signing-and-r8-shrink.md) | 变更记录 | 已执行 | 锁死正式发布签名链路（拒绝隐式 debug 回退）、新增仓库外 Keystore 生成脚本、开启 R8 瘦身并完成 P0 阶段 APK 校验（v1.8.4） |
| [changes/0045-optional-budget-management.md](changes/0045-optional-budget-management.md) | 变更记录 | 已执行 | 新增设置可选「预算管理」模块（默认关闭零干扰，支持月度总预算、分类预算与按月轻量进度条，v1.9.0） |
| [changes/0046-recurring-bills-salary-mortgage-and-credit-cycle.md](changes/0046-recurring-bills-salary-mortgage-and-credit-cycle.md) | 变更记录 | 已执行 | 新增设置侧栏「周期账单」中心：覆盖固定支出、弹性月薪、等额本息/等额本金房贷与提前还款、信用卡账单/还款日（v1.9.1） |
| [changes/0047-quick-batch-recording.md](changes/0047-quick-batch-recording.md) | 变更记录 | 已执行 | 新增快捷批量记账页与单事务原子批量入账服务（v1.9.2） |
| [changes/0048-analytics-drilldown-and-comparison.md](changes/0048-analytics-drilldown-and-comparison.md) | 变更记录 | 已执行 | 财务分析深度增强：环比/同比增幅、二级分类展开、大额单笔 Top 5 与全链路明细下钻（v1.9.3） |
| [changes/0049-onboarding-and-gestures-guide.md](changes/0049-onboarding-and-gestures-guide.md) | 变更记录 | 已执行 | 新增首次启动极轻量手势提示与设置「手势与快捷技巧」页，完成 P1 阶段 APK 构建校验（v1.9.4） |
| [changes/0050-optional-reimbursement-tracking.md](changes/0050-optional-reimbursement-tracking.md) | 变更记录 | 已执行 | 新增设置可选「报销追踪」模块（默认关闭零干扰，支持退款抵扣与收入双口径核销，v1.10.0） |
| [changes/0051-android-widget-and-daily-reminder.md](changes/0051-android-widget-and-daily-reminder.md) | 变更记录 | 已执行 | 新增设置可选每日记账本地提醒与零三方依赖 Android 桌面小组件（v1.10.1） |
| [changes/0052-v2-ui-unification-and-release.md](changes/0052-v2-ui-unification-and-release.md) | 变更记录 | 已执行 | 抽离原子化共享 UI 组件、统一全仓设置与次级页视觉语言并完成 v2.0.0 终版 APK 构建校验（v2.0.0） |
| [changes/0053-categories-overhaul-icons-and-diagnostics.md](changes/0053-categories-overhaul-icons-and-diagnostics.md) | 变更记录 | 已执行 | 分类合并列表与拖拽追随滚动、一级↔二级互转、键盘错位与默认分类重置修复、商业/银行图标扩展包及隐藏诊断日志（v2.1.0） |
| [changes/0054-icongo-dual-mode-icons-and-ui-fixes.md](changes/0054-icongo-dual-mode-icons-and-ui-fixes.md) | 变更记录 | 已执行 | 修复账户图标浮窗展开留白、接入 icongo 双模式矢量图标、分类新建/编辑分离、转账与还款统一上下双卡/横条手势重构及平账内置键盘（v2.2.0） |
| [changes/0055-diagnostics-backup-export-and-entry-cleanup.md](changes/0055-diagnostics-backup-export-and-entry-cleanup.md) | 变更记录 | 已执行 | 诊断日志全量插桩与三条自动清理、自动云备份默认开启并固定单文件滚动、全量设置随备份导出（Schema v6）及搜索/保存入口收敛（v2.2.0） |
| [changes/0056-ledger-daily-balance-toggle.md](changes/0056-ledger-daily-balance-toggle.md) | 变更记录 | 已执行 | 明细页单日汇总点按切换「收支 / 结余」显示：逐日独立、默认收支模式、仅内存态不持久化（v2.2.0） |
| [changes/0057-remove-global-icon-style.md](changes/0057-remove-global-icon-style.md) | 变更记录 | 已执行 | 移除全局图标风格偏好（备份宽容忽略旧字段）；分类恒线框、账户选择器全彩/线框分组罗列并横滑切组；全彩图标满幅去壳与浮窗键盘避让修复（v2.2.0） |
| [changes/0058-quick-record-recommendation-promotion.md](changes/0058-quick-record-recommendation-promotion.md) | 变更记录 | 已执行 | 快捷记账常用推荐与自定义模板并存：四元组签名覆盖过滤、推荐行点按即记账与「常驻」一键固化、扇形模板优先推荐补位（v2.2.0） |
| [changes/0059-detailed-operation-state-logging.md](changes/0059-detailed-operation-state-logging.md) | 变更记录 | 已执行 | 诊断日志单事件聚合操作流水：before/after + steps + 耗时、失败 error 终态、模块 × 级别筛选、默认 5 MiB；隐私口径替代 0055「不含金额」（v2.2.0） |
| [changes/0060-account-name-smart-default.md](changes/0060-account-name-smart-default.md) | 变更记录 | 已执行 | 新增账户名称智能默认：占位「账户名称：xx」跟随类型 / 手动切换图标显示名，空输入保存直接落默认名，编辑态不变（v2.2.0） |
| [changes/0061-ledger-swipe-page-haptic.md](changes/0061-ledger-swipe-page-haptic.md) | 变更记录 | 已执行 | 主界面页面主体与底栏横滑翻页成功时补选择震动，收口 `navigateToIndex` 并去除 Tab 点按双震（v2.2.0） |
| [changes/0062-assets-drag-sort-and-recording-order.md](changes/0062-assets-drag-sort-and-recording-order.md) | 变更记录 | 已执行 | 资产页组内长按拖拽排序、四分组信用置顶、记账条常用度+手动排序双口径、新增资产变化趋势分析页（v2.2.0） |
| [changes/0063-transaction-row-press-menu-and-copy.md](changes/0063-transaction-row-press-menu-and-copy.md) | 变更记录 | 已执行 | 明细行长按滑选动作菜单（顶层胶囊浮层 + 42px 取消死区）、左滑菜单补复制、左滑/长按/详情统一类型感知固定全序「修改→复制→删除→退款」（v2.2.0） |
| [changes/0064-account-templates-billing-and-fees.md](changes/0064-account-templates-billing-and-fees.md) | 变更记录 | 已执行 | 账户六模板类型与分类锁定、账户信息扩展、信用账期与分账期还款、还款手续费、欠款/借出虚拟账户与利息、固定存款、到期提醒、三开关层级、schema v7（v2.2.0） |
| [changes/0065-account-dashboard.md](changes/0065-account-dashboard.md) | 变更记录 | 已执行 | 新增单账户统计看板（账户视角累计收支 / 30 天与 12 月趋势 / 分类构成 / 月度对照）与账户详情标题栏「看板 / 编辑」双按钮（v2.2.0） |
| [changes/0066-batch-record-redesign.md](changes/0066-batch-record-redesign.md) | 变更记录 | 已执行 | 快捷批量记账重做：类型分类融合弹选、复制/继承行、内置计算键盘、实时合计与原子入账（v2.2.0） |
| [changes/0067-module-state-logging.md](changes/0067-module-state-logging.md) | 变更记录 | 已执行 | 其余模块诊断日志单事件聚合前后状态：settings/export/quick-record/cloud-backup 与预算/周期/报销/提醒/安全配置写入，批量导入静默防重复（v2.2.0） |
| [changes/0068-docs-tutorial-and-rules-sync.md](changes/0068-docs-tutorial-and-rules-sync.md) | 变更记录 | 已执行 | 同步首启教程与手势技巧页至 v2.2.0 交互、AGENTS 写入用户向文案同步规则、修复变更索引缺列断表并补齐用例导航与 README 亮点（v2.2.0） |
| [changes/0069-ledger-integrity-logging-and-backup-fixes.md](changes/0069-ledger-integrity-logging-and-backup-fixes.md) | 变更记录 | 已执行 | 修复账期归属与还款抵扣、重复计息与重复入账、日志丢失与截断、自动备份漏传、真机外键失效、到期提醒；新增还款归属账期与对方子账（v2.3.0） |
| [changes/0070-iconfont-domestic-bank-icons.md](changes/0070-iconfont-domestic-bank-icons.md) | 变更记录 | 已执行 | 境内银行改用 iconfont 合集 23316 全彩 logo（219 家），选择器按页按需渲染（v2.3.0） |
| [changes/0071-full-audit-fixes-and-polish.md](changes/0071-full-audit-fixes-and-polish.md) | 变更记录 | 已执行 | 全量 36 项历史需求与代码健康度审计整改：修复快捷卡片点击/长按菜单坐标/拖拽竞态/图标分页/看板隐私等 P0-P2 缺陷并同步教程文档（v2.3.1） |
| [changes/0072-unified-ledger-adjustments-and-credit-actions.md](changes/0072-unified-ledger-adjustments-and-credit-actions.md) | 变更记录 | 已执行 | 单源明细与按需平账/期初静默（Schema v9 / 备份 v8）、账户详情主次按钮与小卡配色、通用全彩图标与浮窗手势重构、竖向定格长按菜单、多备份点云备份、本月单日财务分析、深色模式配色重构与 JSON 导入修复（v2.4.0） |
| [changes/0073-global-picker-overhaul-account-info-and-credit-cycle.md](changes/0073-global-picker-overhaul-account-info-and-credit-cycle.md) | 变更记录 | 已执行 | 全局消除 10 处非必要横向滑动选择（平账改二级分类网格并记忆分类）、账户详情「账户信息 ›」独立二级页、信用账期卡滑切与「账期详情」二级页及逐卡出账日规则 Schema v10（v2.4.0） |
| [changes/0074-fix-bottom-sheet-keyboard-flicker.md](changes/0074-fix-bottom-sheet-keyboard-flicker.md) | 变更记录 | 已执行 | 修复底部弹窗输入框输入时画面反复闪烁（退款金额、图标搜索等 11 弹窗 32 输入框）：消除 v2.3.1 动态 KAV behavior 反馈环，恢复恒定 padding 与「窗口高−键盘高」夹紧（v2.4.1） |
| [changes/0075-reminders-keyboard-avoidance.md](changes/0075-reminders-keyboard-avoidance.md) | 变更记录 | 已执行 | 提醒页「提醒文案」输入框补键盘避让，修复 Android 15+ 边到边下被键盘遮挡的既有缺口（v2.4.1） |
| [changes/0076-category-delete-migration-hierarchy-picker.md](changes/0076-category-delete-migration-hierarchy-picker.md) | 变更记录 | 已执行 | 分类删除的「迁移账务至」由一二级混排平铺改为按 sortOrder 分层分组、二级缩进的选择列表，并核对全程序分类选择入口（v2.4.2） |
| [changes/0077-category-icon-catalog-expansion.md](changes/0077-category-icon-catalog-expansion.md) | 变更记录 | 已执行 | 分类图标库新增 140 枚线框图标并补齐中文展示名，13 组总量 494 项，规模门禁提升至 490+（v2.5.0） |
| [changes/0078-category-icon-multi-family-expansion.md](changes/0078-category-icon-multi-family-expansion.md) | 变更记录 | 已执行 | 分类图标启用 Feather / FontAwesome 6 / Material Icons / Ant Design / Fontisto 五族 118 枚图标并补中文名，13 组总量 612 项，零新增依赖（v2.6.0） |
| [changes/0079-category-icon-remaining-families.md](changes/0079-category-icon-remaining-families.md) | 变更记录 | 已执行 | AppIcon 接线剩余 Octicons / SimpleLineIcons / Entypo / EvilIcons / Foundation / FontAwesome 4 / Zocial 七族，补 91 枚分类图标，15 族总量 703 项（v2.7.0） |
| [changes/0080-fix-fa6-icons-and-icon-search.md](changes/0080-fix-fa6-icons-and-icon-search.md) | 变更记录 | 已执行 | 修复 FontAwesome 6 图标全部回退为圆圈（多字重组件无静态 glyphMap），并增强图标搜索：分组同义词、80+ 图标别名、评分排序与字符子序列模糊匹配（v2.8.0） |
| [changes/0081-category-editor-scheme-a.md](changes/0081-category-editor-scheme-a.md) | 变更记录 | 已执行 | 分类新建/编辑弹窗重构为主表单 + 独立图标页：模板快捷项、名称计数、外观卡、归属就地切换、编辑使用量提示（v2.9.0） |
| [changes/0082-category-custom-color-and-picker-color.md](changes/0082-category-custom-color-and-picker-color.md) | 变更记录 | 已执行 | 分类颜色支持自定义 #RRGGBB（8 色改为推荐），并让记一笔等分类选择器复用分类色（v2.10.0） |
| [changes/0083-record-keypad-account-logos.md](changes/0083-record-keypad-account-logos.md) | 变更记录 | 已执行 | 记一笔账户条增加 22px 紧凑 logo（全彩品牌直显 / 线框用账户色），高度保持 46（v2.11.0） |
| [changes/0084-default-category-presets-v2.md](changes/0084-default-category-presets-v2.md) | 变更记录 | 已执行 | 默认分类预设切换为用户整理版：支出 14 + 收入 5 一级、80 二级，共 99 项（v2.12.0） |
| [changes/0085-recurring-mortgage-schedule-undo-and-quick-post.md](changes/0085-recurring-mortgage-schedule-undo-and-quick-post.md) | 变更记录 | 已执行 | 房贷完整还款计划、月供撤回（流水+本金/期数还原）、入账前提醒与主界面待入账快捷条（v2.13.0） |
| [changes/0086-ledger-row-account-and-refund-states.md](changes/0086-ledger-row-account-and-refund-states.md) | 变更记录 | 已执行 | 明细行重做为「账户压在金额下方、标题下方不留空、退款状态整行显示」，备注从行内移出；含超额退款与追加退款动作（v2.14.0） |
| [changes/0087-full-audit-remediation-and-modularization.md](changes/0087-full-audit-remediation-and-modularization.md) | 变更记录 | 已执行 | 全仓系统性问题审计整改：应用锁与安全加固、云备份与原生安全收口、账务事务一致性修复、全页面隐私遮罩、架构边界收敛与超限页面组件模块化拆分（v2.14.1） |
| [changes/0088-full-upgrade-backup-import-reconciliation-insights.md](changes/0088-full-upgrade-backup-import-reconciliation-insights.md) | 变更记录 | 已执行 | 全量升级：外部账单导入与对账、备份加密保护与回滚点、预算/房贷/现金流/资产洞察增强、依赖与 CI 升级、页面组件模块化（v2.15.0） |
| [changes/0089-modern-hci-ux-redesign.md](changes/0089-modern-hci-ux-redesign.md) | 变更记录 | 已执行 | 现代化人机交互整体设计优化 M1–M4：顶栏/抽屉显性化与状态摘要、全局撤销提示条、共享 UI 与令牌扩展、Reduce Motion/大字号/宽屏适配、记一笔历史备注、导入分步与情景引导（v2.16.0） |
| [changes/0090-ux-review-corrections-and-guardrails.md](changes/0090-ux-review-corrections-and-guardrails.md) | 变更记录 | 已执行 | 设计评审修正：顶栏纯粹化、账户详情仅看板图标、设置抽屉外观置顶与分组调整、日小计纯文本、底栏一次性箭头提示与 UI 优化、Toast 纵向堆叠/溢出堆叠/倒计时圆环/渐隐、分隔线增强与设计护栏文档 |
| [changes/0091-refund-accounting-mode.md](changes/0091-refund-accounting-mode.md) | 变更记录 | 已执行 | 退款处理可选计入收入或冲减原支出，统一跨期收支、分析、预算和小组件，保留真实资金流（v2.17.0） |
| [changes/0092-bottom-bar-ui-ux-optimization.md](changes/0092-bottom-bar-ui-ux-optimization.md) | 变更记录 | 已执行 | 底栏优化：记一笔圆钮与文字统一热区、移除 Tab 重复震动、宽屏内容限宽 680dp 与读屏切换提示（v2.18.0） |
| [changes/0093-finance-board-hierarchy.md](changes/0093-finance-board-hierarchy.md) | 变更记录 | 已执行 | 四页财务看板统一阅读层级：每页一个主数字，范围开关跟随图表，宽屏限宽 680dp（v2.19.0） |
| [changes/0094-separate-finance-board-layouts.md](changes/0094-separate-finance-board-layouts.md) | 变更记录 | 已执行 | 四页财务看板按各自任务分开排版，不再共用同一个主数字模板（v2.20.0） |
| [changes/0095-bottom-bar-selection.md](changes/0095-bottom-bar-selection.md) | 变更记录 | 已执行 | 底栏选中标记包住图标和文字，绿色只留给记一笔主按钮（v2.21.0，由 0096 替代） |
| [changes/0096-grounded-bottom-bar-and-tab-transitions.md](changes/0096-grounded-bottom-bar-and-tab-transitions.md) | 变更记录 | 已执行 | 底栏与切页动效重构：60dp 扎实通栏 + 顶边短指示条 + 无环纯圆略凸 8dp + 跟手交叉过渡与二次回顶（v2.22.0） |
| [changes/0097-remove-record-undo-snackbar.md](changes/0097-remove-record-undo-snackbar.md) | 变更记录 | 已执行 | 记一笔新建保存与扇形极速入账后不再弹出撤销提示条（v2.22.1） |
| [changes/0098-transient-toast-placement.md](changes/0098-transient-toast-placement.md) | 变更记录 | 已执行 | 全局提示只留最新一条，改到顶栏下方短暂显示，条外点击不再被挡住（v2.22.2） |
| [changes/0099-save-evaluates-keypad-expression.md](changes/0099-save-evaluates-keypad-expression.md) | 变更记录 | 已执行 | 计算键盘保存、下一笔与确认直接按算式结果入账（v2.22.3） |
| [changes/0100-toast-above-bottom-bar.md](changes/0100-toast-above-bottom-bar.md) | 变更记录 | 已执行 | 撤销提示占在底栏上方，与页面同一层，打开新页面时由新页面盖住（v2.22.4） |
| [changes/0101-restore-delete-undo-toast.md](changes/0101-restore-delete-undo-toast.md) | 变更记录 | 已执行 | 修复明细删除后撤销提示不出现在底栏上方（v2.22.5） |
| [changes/0102-toast-not-covered-by-tab-bar.md](changes/0102-toast-not-covered-by-tab-bar.md) | 变更记录 | 已执行 | 撤销提示抬到绝对定位底栏的正上方，不再被底栏盖住（v2.22.6） |
| [changes/0103-quiet-toast.md](changes/0103-quiet-toast.md) | 变更记录 | 已执行 | 提示改成底栏上方的圆角短条（v2.22.7） |
| [changes/0104-record-account-strip-expand.md](changes/0104-record-account-strip-expand.md) | 变更记录 | 已执行 | 记一笔/还款/快捷卡片账户条在账户超出可视宽度时显示「展开」按钮，打开可上拉展开的完整账户列表（v2.23.0） |
| [changes/0105-record-account-grid-swipe-expand.md](changes/0105-record-account-grid-swipe-expand.md) | 变更记录 | 已执行 | 记一笔等账户条改为上滑展开方块账户网格，复用横向小卡片显示图标、名称与余额，点选自动收起（v2.23.1） |
| [changes/0106-record-account-grid-in-place-morph.md](changes/0106-record-account-grid-in-place-morph.md) | 变更记录 | 已执行 | 记一笔等账户条改为在键盘区原地变形展开方块账户网格（无底部弹窗），复用横向小卡片，选完自动收起（v2.23.2） |
| [changes/0107-record-account-grid-review-fixes.md](changes/0107-record-account-grid-review-fixes.md) | 变更记录 | 已执行 | 原地展开网格改为顶部对齐，动画期间保留底层键盘可见、落定后再隐藏并移出无障碍树（v2.23.3） |
| [changes/0108-record-account-drawer-overlay.md](changes/0108-record-account-drawer-overlay.md) | 变更记录 | 已执行 | 账户选择改为无标题栏/无叉号的抽屉动画覆盖键盘，网格随抽屉露出，点击上方空白或选完自动收起（v2.23.4） |
| [changes/0109-record-account-grid-gesture-morph.md](changes/0109-record-account-grid-gesture-morph.md) | 变更记录 | 已执行 | 账户网格改为从账户条原地由手势连续驱动、弹簧吸附且可中断反向的展开动画（v2.23.5） |
| [changes/0110-record-account-3d-door-morph.md](changes/0110-record-account-3d-door-morph.md) | 变更记录 | 已执行 | 账户条上滑改为锚定当前视口 3 卡为首行、其余卡片由 3D 仓库门垂落展开、周边控件分流褪去与顶栏静止区收起（v2.23.6） |
| [changes/0111-record-account-3d-door-midframe-tuning.md](changes/0111-record-account-3d-door-midframe-tuning.md) | 变更记录 | 已执行 | 账户 3D 仓库门中间帧微调：门板铰链跟随首行底边、备注金额栏独立提速退场、门板线性垂落与更润的松手弹簧（v2.23.7） |
| [changes/0112-record-account-today-exit-and-door-lead.md](changes/0112-record-account-today-exit-and-door-lead.md) | 变更记录 | 已执行 | 「今天」按钮同步提速退场消除与第三卡叠字；门板进场提前至 p=0.12 并提速淡入填补慢拖空白（v2.23.8） |
| [changes/0113-record-account-selector-ui-refactor.md](changes/0113-record-account-selector-ui-refactor.md) | 变更记录 | 已执行 | 账户选择区与横滑卡片 UI 重构：灰底平直顶栏+居中标题、12dp 边距 3 列零截断卡片、白卡去灰框与薄荷绿选中态（v2.23.9） |
| [changes/0114-record-account-badge-and-390dp.md](changes/0114-record-account-badge-and-390dp.md) | 变更记录 | 已执行 | 转账对端角标移至图标角部释放名称宽度、11sp caption 字号令牌与 390dp 展开/转账零截断验收（v2.23.10） |
| [changes/0115-restore-pre-expand-keypad-ui.md](changes/0115-restore-pre-expand-keypad-ui.md) | 变更记录 | 已执行 | 恢复展开前键盘停靠区/横滑条/46dp 卡片/日期按钮原样式与语义选中色，仅保留展开层新设计并兼容 46→54dp 铰链高度（v2.23.11） |
| [changes/0116-restore-history-accurate-tone-colors.md](changes/0116-restore-history-accurate-tone-colors.md) | 变更记录 | 已执行 | 按 Git 历史原文校正收起态选中高亮仅 action/transfer 两档（actionSubtle 浅底）与日期按钮边框写法（v2.23.12） |
| [changes/0117-unify-expanded-grid-card-style.md](changes/0117-unify-expanded-grid-card-style.md) | 变更记录 | 已执行 | 展开网格与横滑条统一复用同一套 46dp 白卡灰描边卡片、action/transfer 选中态与行内角标，展开后不再切换样式（v2.23.13） |
| [changes/0118-expanded-grid-card-height-clamp.md](changes/0118-expanded-grid-card-height-clamp.md) | 变更记录 | 已执行 | 门板卡片显式 46dp 高度、锚定卡 height 100% 跟随插值，防止选中卡溢出被门板裁切（v2.23.14） |
| [changes/0119-record-exit-wave-animation.md](changes/0119-record-exit-wave-animation.md) | 变更记录 | 已执行 | 备注/金额原地淡出、键盘缩放淡出、横滑条与今天按钮海浪渐变擦除、面板灰底延迟淡入修复下滑颜色异常（v2.23.15） |
| [changes/0120-keypad-elevation-during-transition.md](changes/0120-keypad-elevation-during-transition.md) | 变更记录 | 已执行 | 展开/收起过渡期关闭键帽 elevation 消除父级缩放阴影重影，收起静止态键盘样式不变（v2.23.16） |
| [changes/0121-exact-exit-and-wavefront-curtain.md](changes/0121-exact-exit-and-wavefront-curtain.md) | 变更记录 | 已执行 | 备注严格原位 p≤0.22 淡出、键盘 p≤0.30 离屏合成景深微缩、32dp 羽化波前幕布与透明 Today 同速右移无硬裁切（v2.23.17） |
| [changes/0122-wave-curve-conflict-fix.md](changes/0122-wave-curve-conflict-fix.md) | 变更记录 | 已执行 | 波前推进曲线改为 easeInQuad，p≈0.12–0.20 仍见第 3 卡柔和渐变边与同步右撤 Today（v2.23.18） |
| [changes/0123-record-account-tray-container-bloom.md](changes/0123-record-account-tray-container-bloom.md) | 变更记录 | 已执行 | 记一笔账户选择重构为下拉托盘原地撑大、固定 3 列网格、备注原位微降透明度与键盘离屏景深淡出，清理旧 3D/海浪方案（v2.24.0） |
| [changes/0124-record-account-bidirectional-dock-bloom.md](changes/0124-record-account-bidirectional-dock-bloom.md) | 变更记录 | 已执行 | 上滑抬升 · 双向原地撑满全输入区 Dock Bloom：原型弹簧与曲线 1:1、ExpandDockShell 三向撑满、60dp 白卡 1px 描边、首行无缝/交叉淡变与行错峰上浮（v2.25.0） |
| [changes/0125-record-account-plan-a-flip-polish.md](changes/0125-record-account-plan-a-flip-polish.md) | 变更记录 | 已执行 | 方案 A 共享卡 FLIP 各归各位衔接、收起双路径防瞬移、外层弹窗手势隔离与卡片边界对比提升（v2.26.0） |
| [changes/0126-blank-tap-close-and-content-height.md](changes/0126-blank-tap-close-and-content-height.md) | 变更记录 | 已执行 | 补齐展开层卡缝/底部空白点击收起与 1–3 账户共享卡起始内容高度边界（v2.26.1） |
| [changes/0127-render-memoization-and-checksum-perf.md](changes/0127-render-memoization-and-checksum-perf.md) | 变更记录 | 已执行 | 明细列表行 memo 化与备份校验 FNV-1a 双字优化（v2.26.2） |
| [changes/0128-quick-record-recommendation-model.md](changes/0128-quick-record-recommendation-model.md) | 变更记录 | 已执行 | 快捷记账常用推荐改为近 30 天时间分档加权模型（近 7 天 3 / 8–14 天 2 / 15–30 天 1，至少 2 次），排除未来日期并按 occurred_on 计权（v2.26.3） |
| [changes/0129-quick-record-starter-recommendations.md](changes/0129-quick-record-starter-recommendations.md) | 变更记录 | 已执行 | 快捷记账常用推荐为空时展示冷启动推荐模板（5 个默认日常支出预设，按可用分类与首个可选支出账户生成、受模板覆盖过滤，常驻后自动补位）（v2.27.0） |
| [changes/0130-multi-currency-and-exchange-rates.md](changes/0130-multi-currency-and-exchange-rates.md) | 变更记录 | 已执行 | 多货币账户、交易时汇率快照与手动改汇率、跨币种转账/还款、基准币切换与货币汇率设置页（v2.28.0，Schema v12，备份 v9） |
| [changes/0131-account-form-ui-polish.md](changes/0131-account-form-ui-polish.md) | 变更记录 | 已执行 | 账户新建/编辑表单 UI 优化：结算货币单行摘要与选择面板、锁定原因提示、编辑态分类只读摘要与新建态 3×2 模板网格（v2.28.1） |
| [changes/0132-credit-repayment-ui-polish.md](changes/0132-credit-repayment-ui-polish.md) | 变更记录 | 已执行 | 信用还款页 UI 优化：可滚动紧凑流向卡片、账期信息条与模式胶囊、付款账户卡片内手续费弹窗与顶栏下滑关闭（v2.28.2，UI 布局由 0133 替代） |
| [changes/0133-dedicated-credit-repayment-ui.md](changes/0133-dedicated-credit-repayment-ui.md) | 变更记录 | 已执行 | 独立信用还款页 UI 重构：免滚动单行账单卡 + 并排双输入与标准左侧占位光标，保留记一笔同款 `RecordKeypad`（v2.28.3） |
| [changes/0134-compact-transfer-route-ui.md](changes/0134-compact-transfer-route-ui.md) | 变更记录 | 已执行 | 转账页免滚动紧凑 UI 重构：单卡流向 + 内嵌互换 + 跨币种并排双输入与共享 `InputCaret`（v2.28.4，流向选择交互由 0135 替代） |
| [changes/0135-transfer-dual-horizontal-strips.md](changes/0135-transfer-dual-horizontal-strips.md) | 变更记录 | 已执行 | 转账页改为上下独立双横滑紧凑账户条并移除键盘上方账户条，左侧按需展示参考汇率或对方摘要（v2.28.5，UI 已由 0136 替代） |
| [changes/0136-transfer-b2c-dual-card-ui.md](changes/0136-transfer-b2c-dual-card-ui.md) | 变更记录 | 已执行 | 转账页 B2-c 舒展无框双卡重构（右缘悬浮 ⇅ + 独立变动预览/跨币种双输汇率卡）并回归原装 `RecordKeypad`（v2.28.6） |
| [changes/0137-account-panel-bidirectional-grouped.md](changes/0137-account-panel-bidirectional-grouped.md) | 变更记录 | 已执行 | 账户横滑条改为上下双向滑展开、展开态不因滑动收起，并升级方案 A 紧凑抬头与分组 3 列白卡（v2.29.0） |
| [changes/0138-recurring-ordered-deduction.md](changes/0138-recurring-ordered-deduction.md) | 变更记录 | 已执行 | 周期账单新增「仅单账户 / 按顺序 / 每次手动」三种扣款模式（余额/额度不足整笔切换、全部不足跳过不入账、手动不绑户现选并关自动）（v2.30.0） |
| [changes/0139-in-app-android-update.md](changes/0139-in-app-android-update.md) | 变更记录 | 已执行 | 新增 Android 应用内升级能力（原生 `PackageInstaller` 插件、应用层强制 HTTPS 与官方域名白名单、流式 SHA-256 / 包名 / 严格 `versionCode` 防降级 / 签名校验、装完清理缓存/刷新小组件/尽力重开与通知兜底、CI `versionCode` 递增门禁，v2.31.0） |
| [changes/0140-quick-record-card-order.md](changes/0140-quick-record-card-order.md) | 变更记录 | 已替代 | 快捷记账卡片二级列表排序（已由 0141 原地抖动编辑替代，v2.32.0） |
| [changes/0141-quick-record-inline-edit.md](changes/0141-quick-record-inline-edit.md) | 变更记录 | 已替代 | 快捷记账原地抖动编辑初版（触感、浮起与顶栏布局已由 0142 升级，v2.32.0） |
| [changes/0142-quick-record-hig-haptics-and-header.md](changes/0142-quick-record-hig-haptics-and-header.md) | 变更记录 | 已执行 | 快捷记账按下即浮起、Android 原生线性马达触感升级、对称图标顶栏过渡与批量记账移入设置侧栏（v2.32.0） |
| [changes/0143-batch-record-ui-and-features.md](changes/0143-batch-record-ui-and-features.md) | 变更记录 | 已执行 | 批量记账 UI 重构与功能补齐：横滑追加条、紧凑双行草稿、零挤压编辑坞、单行独立日期、错误高亮滚动、误删 4 秒撤销、清空与返回防丢失（v2.32.0） |
| [troubleshooting/0001-windows-android-apk-build.md](troubleshooting/0001-windows-android-apk-build.md) | 部署运维 | 参考 | Windows 下扁平依赖 hoisting 与 CMake/Ninja 路径长度问题排查方案 |
| [troubleshooting/0002-json-import-undefined-is-not-a-function.md](troubleshooting/0002-json-import-undefined-is-not-a-function.md) | 参考说明 | 参考（已修复） | JSON 导入报「undefined is not a function」：`File.pickFileAsync` 返回值契约过期与错误归因分析（已于 v2.4.0 修复） |

## 文档规范

1. 文档一律使用简体中文，存放在 `docs/` 对应分类子目录下，不存放业务代码。
2. 现状文档（如 `architecture/overview.md`）随系统演进同步更新；不可变文档（`decisions/` 与 `changes/` 中状态为「已执行」的编号文档）定稿后不重写，后续变更另建编号文档并注明替代关系。
3. 编号文档在各自子目录内从 `0001` 局部递增，头部须包含元数据（状态、影响范围、生效版本、前置或替代文档）。
4. 每次源码变更在交付前须同步在 `changes/` 记录背景、方案、改动文件清单、执行验证记录与后续建议，并回到本文件更新索引。
