# 变更记录索引

本目录按目录内局部编号保存每次源码改动的不可变变更记录与验证证据。

## 文档清单

| 文档 | 类型 | 状态 | 生效版本 | 概览 |
| --- | --- | --- | --- | --- |
| [0001-initial-mvp.md](0001-initial-mvp.md) | 变更记录 | 已执行 | v0.1.0 | 首版基础支出、收入、转账与资产管理实现与验证 |
| [0002-local-android-apk-build.md](0002-local-android-apk-build.md) | 变更记录 | 已执行 | v0.1.0 | 打通 Windows 本地 Android 原生 Release APK 打包流程与验证 |
| [0003-redesign-app-logo.md](0003-redesign-app-logo.md) | 变更记录 | 已执行 | v0.1.0 | 重新设计深玉青极简账本 + ¥ 矢量 Logo 与 Android 三层自适应图标并重打 APK |
| [0004-switch-package-manager-to-bun.md](0004-switch-package-manager-to-bun.md) | 变更记录 | 已执行 | v0.1.0 | 将包管理器由 pnpm 迁移至 Bun（`bunfig.toml` + `bun.lock`） |
| [0005-refine-bottom-nav-and-settings-entry.md](0005-refine-bottom-nav-and-settings-entry.md) | 变更记录 | 已执行 | v0.1.0 | 底栏改版为半高双栏（明细 / 资产）+ 居中凸起「+」记一笔，设置移至右上角 |
| [0006-ui-cutout-copy-analytics-export.md](0006-ui-cutout-copy-analytics-export.md) | 变更记录 | 已执行 | v0.1.0 | 异形屏安全区适配、全页布局与文案精修、新增账务分析页及 JSON/CSV 结构化导出 |
| [0007-open-source-zerotally-and-github-actions.md](0007-open-source-zerotally-and-github-actions.md) | 变更记录 | 已执行 | v0.1.0 | 以 MIT 协议开源发布至 GitHub（ZeroTally）并配置 Actions 自动构建发布 APK |
| [0008-two-level-categories-and-custom-keypad.md](0008-two-level-categories-and-custom-keypad.md) | 变更记录 | 已执行 | v0.2.0 | 记一笔页面重构为上方二级分类 + 下方输入栏与自制数字计算键盘，配套底部选择面板与一级汇总分析 |
| [0009-ledger-swipe-detail-sheet-and-refund.md](0009-ledger-swipe-detail-sheet-and-refund.md) | 变更记录 | 已执行 | v0.3.0 | 明细与账户流水支持左滑二级菜单、下半屏浮出详情窗及关联抵扣式退款（Schema v3） |
| [0010-ios-style-swipe-action-animation.md](0010-ios-style-swipe-action-animation.md) | 变更记录 | 已执行 | v0.3.1 | 明细左滑重构为 iOS 风格按钮随行自右缘等比平推带出与阻尼橡皮筋回弹动效 |
| [0011-compact-record-category-grid.md](0011-compact-record-category-grid.md) | 变更记录 | 已执行 | v0.3.2 | 记一笔页面一级与二级分类图标尺寸调小，单行显示由 4 列提升至 5 列 |
| [0012-swipeable-main-tabs.md](0012-swipeable-main-tabs.md) | 变更记录 | 已执行 | v0.4.0 | 主界面支持左右跟手滑动平滑切换「明细」与「资产」，并与单行左滑菜单隔离 |
| [0013-direct-account-strip-calendar-drilldown-and-multi-period.md](0013-direct-account-strip-calendar-drilldown-and-multi-period.md) | 变更记录 | 已执行 | v0.5.0 | 记一笔融合横向直选账户卡片、三层钻取滑动日历/周期弹窗、明细按月按年与分析按月按年全部 |
| [0014-fix-tabs-structure-and-record-keypad-order.md](0014-fix-tabs-structure-and-record-keypad-order.md) | 变更记录 | 已执行 | v0.5.1 | 修复主界面缺失资产 Tab 与底栏偏移、5 处常驻 Modal 及布局细节，调换记一笔账户/日期位置 |
| [0015-keyboard-avoidance-delete-dialog-all-ledger-and-swipe-tabs.md](0015-keyboard-avoidance-delete-dialog-all-ledger-and-swipe-tabs.md) | 变更记录 | 已执行 | v0.6.0 | 修复备注软键盘遮挡、美化删除账目确认弹窗、精简周期单按钮、补齐明细全部模式并打通双页滑动手势协同 |
| [0016-rename-app-to-zerotally.md](0016-rename-app-to-zerotally.md) | 变更记录 | 已执行 | v0.6.1 | 弃用中文名「简记」，应用名称与全仓现状文档统一更名为 ZeroTally |
| [0017-full-ui-consistency-audit-and-app-name-cleanup.md](0017-full-ui-consistency-audit-and-app-name-cleanup.md) | 变更记录 | 已执行 | v0.6.2 | 全量 UI 一致性审计修复（清零 12 处原生 Alert、统一表单/弹窗/按压态）与导出/版本品牌名统一为 ZeroTally |
| [0018-side-drawer-hamburger-settings-menu.md](0018-side-drawer-hamburger-settings-menu.md) | 变更记录 | 已执行 | v0.7.0 | 新增左上角汉堡菜单与可手势关闭的左侧设置抽屉，取消明细与资产页右上角设置按钮 |
| [0019-redesign-transfer-route-panel.md](0019-redesign-transfer-route-panel.md) | 变更记录 | 已执行 | v0.7.1 | 优化转账界面：并排聚焦双卡 + 悬浮互换、转后余额/欠款实时预览、2 列内联直选网格与底部路径融合条 |
| [0020-category-account-memory.md](0020-category-account-memory.md) | 变更记录 | 已执行 | v0.8.0 | 收支记账新增分类记忆上次使用账户（零 Schema 派生 + 四层回退 + 单次手动锁定 + 账户条自动滚入视野） |
| [0021-account-strip-edge-fade-mask.md](0021-account-strip-edge-fade-mask.md) | 变更记录 | 已执行 | v0.8.1 | 记账页横向账户条移除生硬分隔竖线，改用 RN 原生动态左右缓动渐变遮罩柔和过渡 |
| [0022-draggable-bottom-sheet.md](0022-draggable-bottom-sheet.md) | 变更记录 | 已执行 | v0.9.0 | 统一重构全应用 6 个底部半屏弹窗为真实可拖拽 BottomSheet（支持下滑关闭与账目详情半屏/全屏两段展开） |
| [0023-unified-header-and-swipe-drawer.md](0023-unified-header-and-swipe-drawer.md) | 变更记录 | 已执行 | v0.9.1 | 重构主界面为全局固定共享极简顶栏（移除汉堡图标、双页点击标题及明细页跟手右滑拉出设置抽屉） |
| [0024-v1-settings-categories-portability-and-quick-record.md](0024-v1-settings-categories-portability-and-quick-record.md) | 变更记录 | 已执行 | v1.0.0 | 设置重构与完整 JSON 校验导入导出、验证码清空账本、分类管理全面升级、快捷记账半屏窗、明细手势与全应用震动反馈 |
| [0025-unified-segmented-control-and-ui-polish.md](0025-unified-segmented-control-and-ui-polish.md) | 变更记录 | 已执行 | v1.0.1 | 全仓 7 处分段切换统一为滑动分段组件、设置「关于」置底与 database 图标、分类管理圆润卡片重构、清空账本二次确认与快捷记账全区上下滑/横向分页 |
| [0026-quick-record-radial-scrub-undo-ring.md](0026-quick-record-radial-scrub-undo-ring.md) | 变更记录 | 已执行 | v1.1.0 | 底栏长按 `+` 扇形极速记账、快捷卡片原地 3 秒圆环倒计时撤销与轻/长震动区分、单卡长按调金额/切账户、内嵌复用记一笔 UI 编辑及顶栏精简 |
| [0027-fix-longpress-gestures-floating-hud-and-settings-about.md](0027-fix-longpress-gestures-floating-hud-and-settings-about.md) | 变更记录 | 已执行 | v1.1.1 | 修复全仓 `activateAfterLongPress + minDistance: 0` 导致单击被长按手势误拦截问题、加固 3 秒原地撤销稳定性、微调 HUD 重构为顶层半透明悬浮卡片及设置顶栏右上角改置纯 `i` 关于图标 |
| [0028-fullscreen-quick-template-composer.md](0028-fullscreen-quick-template-composer.md) | 变更记录 | 已执行 | v1.1.2 | 快捷卡片新增/编辑页升级为全屏「记一笔」同款页面（去转账/日期、备注改卡片名），支持跟手下滑收起仅返回快捷记账面板 |
| [0029-fix-quick-composer-account-strip.md](0029-fix-quick-composer-account-strip.md) | 变更记录 | 已执行 | v1.1.3 | 修复 `RecordKeypad` 隐藏日期按钮后横向账户选择条因 `flex: 1` 高度塌陷为 0 导致快捷卡片新增/编辑无法选择账户的问题 |
| [0030-polish-segmented-alignment-and-quick-cards.md](0030-polish-segmented-alignment-and-quick-cards.md) | 变更记录 | 已执行 | v1.1.4 | 修复全应用 `SlidingSegmentedControl` 选中滑块偏下不对称问题，并将快捷记账面板升级为舒展 2×3 宽卡排布 |
| [0031-ledger-daily-totals-and-all-mode-year.md](0031-ledger-daily-totals-and-all-mode-year.md) | 变更记录 | 已执行 | v1.1.5 | 明细单日收支仅保留「支 / 收」并将当日退款归入收入（其余逻辑不变），同时在「全部」模式日分组标题中显示完整年份 |
| [0032-refund-input-and-unified-bottom-sheet.md](0032-refund-input-and-unified-bottom-sheet.md) | 变更记录 | 已执行 | v1.2.0 | 退款金额改占位默认、自动两位截断/规整并放开金额上限；升级统一可手势拖拽 BottomSheet 基座并收口全仓 6 处弹窗 |
| [0033-fix-expanded-bottom-sheet-swipe-down.md](0033-fix-expanded-bottom-sheet-swipe-down.md) | 变更记录 | 已执行 | v1.2.1 | 修复 RNGH v3 `onActivate` 位移归零导致底部手势卡片上滑展开后与单段滚动区下滑收起失效的问题 |
| [0034-quick-card-sizing-and-velocity-scrub-steps.md](0034-quick-card-sizing-and-velocity-scrub-steps.md) | 变更记录 | 已执行 | v1.3.0 | 统一快捷卡片与「添加快捷」卡片等宽等高对齐，并将长按上下滑调金额升级为 0.01~1 元五档速度自适应步进 |
| [0035-account-model-overhaul-archive-settle-delete.md](0035-account-model-overhaul-archive-settle-delete.md) | 变更记录 | 已执行 | v1.4.0 | 账户类型驱动性质、三独立统计开关与银行卡信息（Schema v5）、停用改归档并移出资产一级页、平账可选生成记录、删除账户三重确认与级联清除 |
| [0036-cloud-backup-webdav-and-google-drive.md](0036-cloud-backup-webdav-and-google-drive.md) | 变更记录 | 已执行 | v1.5.0 | 设置侧栏接入双通道云备份（WebDAV 与 Google Drive OAuth PKCE）、硬件加密凭据隔离、多版本历史快照恢复与防抖自动云备份 |
| [0037-liability-repayment.md](0037-liability-repayment.md) | 变更记录 | 已执行 | v1.6.0 | 负债账户新增还款功能（Schema v6 / 备份 v5），支持资产转入与无账户直接还款、详情编辑与删除回滚且不计入月度收支 |
| [0038-account-detail-floating-cta-and-keypad-repayment.md](0038-account-detail-floating-cta-and-keypad-repayment.md) | 变更记录 | 已执行 | v1.7.0 | 账户详情统一底部动态悬浮「记一笔」主按钮与上滑吸顶紧凑小卡片，负债还款升级为「记一笔」同款全屏内置计算键盘页 |
| [0039-account-form-ui-refactor.md](0039-account-form-ui-refactor.md) | 变更记录 | 已执行 | v1.7.1 | 重构新增/编辑账户页视觉层级与紧凑交互体验：无描边浅灰画布分层、顶栏快捷保存、单行横向账户类型栏、核心卡内嵌可换图标与大号聚焦初始余额、双列压缩卡面信息与每 4 位空格卡号、单行平铺属性胶囊 |
| [0040-transaction-search-and-filters.md](0040-transaction-search-and-filters.md) | 变更记录 | 已执行 | v1.8.0 | 新增账单搜索与多维筛选页（关键词、类型、账户、一二级分类、日期与金额区间，严格参数化 SQL 与 FlatList 分页懒加载） |
| [0041-lazy-pagination-ledger-and-account-detail.md](0041-lazy-pagination-ledger-and-account-detail.md) | 变更记录 | 已执行 | v1.8.1 | 明细与账户详情页接入 90% 滚动触底懒加载分页（SQL 实时聚合汇总 + 40 条/页增量读取，移除 `limit = 1000` 截断） |
| [0042-error-boundary-and-privacy-consistency.md](0042-error-boundary-and-privacy-consistency.md) | 变更记录 | 已执行 | v1.8.2 | 新增根级崩溃兜底边界 AppErrorBoundary，修正关于页云备份表述并新增独立隐私说明页 |
| [0043-privacy-and-security-center.md](0043-privacy-and-security-center.md) | 变更记录 | 已执行 | v1.8.3 | 新增设置内个性化「隐私与安全」中心（可选应用启动锁、指纹/面容生物识别、加盐 PIN、后台防截屏遮罩与敏感金额隐藏） |
| [0044-strict-release-signing-and-r8-shrink.md](0044-strict-release-signing-and-r8-shrink.md) | 变更记录 | 已执行 | v1.8.4 | 锁死 Android 正式发布签名链路（Gradle/本地脚本/CI 拒绝隐式 debug 回退）、提供仓库外 Keystore 生成脚本、开启 R8 资源压缩并完成 P0 阶段 APK 验证 |
| [0045-optional-budget-management.md](0045-optional-budget-management.md) | 变更记录 | 已执行 | v1.9.0 | 新增设置内可选「预算管理」（默认关闭零打扰，支持月度总预算、分类预算、预警阈值及明细月度卡底部轻量进度条） |
| [0046-recurring-bills-salary-mortgage-and-credit-cycle.md](0046-recurring-bills-salary-mortgage-and-credit-cycle.md) | 变更记录 | 已执行 | v1.9.1 | 新增设置侧栏一级入口「周期账单」：固定支出自动/手动入账、弹性月薪（提前/延时/扣款补贴）、双模式房贷与提前还款试算执行、信用卡账单/还款日追踪 |
| [0047-quick-batch-recording.md](0047-quick-batch-recording.md) | 变更记录 | 已执行 | v1.9.2 | 新增快捷批量记账页（由快捷面板进入，支持模板一键追加多行与单事务原子批量入账） |
| [0048-analytics-drilldown-and-comparison.md](0048-analytics-drilldown-and-comparison.md) | 变更记录 | 已执行 | v1.9.3 | 财务分析深度增强：环比/同比增幅、二级分类展开、大额单笔 Top 5 与全链路明细下钻 |
| [0049-onboarding-and-gestures-guide.md](0049-onboarding-and-gestures-guide.md) | 变更记录 | 已执行 | v1.9.4 | 新增首次启动极轻量手势提示与设置「手势与快捷技巧」页，完成 P1 阶段 APK 构建校验 |
| [0050-optional-reimbursement-tracking.md](0050-optional-reimbursement-tracking.md) | 变更记录 | 已执行 | v1.10.0 | 新增设置可选「报销追踪」模块（默认关闭零干扰，支持退款抵扣与收入双口径核销） |
| [0051-android-widget-and-daily-reminder.md](0051-android-widget-and-daily-reminder.md) | 变更记录 | 已执行 | v1.10.1 | 新增设置可选每日记账本地提醒与零三方依赖 Android 桌面小组件 |
| [0052-v2-ui-unification-and-release.md](0052-v2-ui-unification-and-release.md) | 变更记录 | 已执行 | v2.0.0 | 抽离原子化共享 UI 组件、统一全仓设置与次级页视觉语言并完成 v2.0.0 终版 APK 构建校验 |
| [0053-categories-overhaul-icons-and-diagnostics.md](0053-categories-overhaul-icons-and-diagnostics.md) | 变更记录 | 已执行 | v2.1.0 | 分类合并列表与拖拽追随滚动、一级↔二级互转、键盘错位与默认分类重置修复、商业/银行图标扩展包及隐藏诊断日志 |
| [0054-icongo-dual-mode-icons-and-ui-fixes.md](0054-icongo-dual-mode-icons-and-ui-fixes.md) | 变更记录 | 已执行 | v2.2.0 | 修复账户图标浮窗展开留白、接入 icongo 双模式矢量图标、分类新建/编辑分离、转账与还款统一上下双卡/横条手势重构及平账内置键盘 |
| [0055-diagnostics-backup-export-and-entry-cleanup.md](0055-diagnostics-backup-export-and-entry-cleanup.md) | 变更记录 | 已执行 | v2.2.0 | 诊断日志全量插桩与三条自动清理、自动云备份默认开启并固定单文件滚动、全量设置随备份导出（Schema v6）及搜索/保存入口收敛 |
| [0056-ledger-daily-balance-toggle.md](0056-ledger-daily-balance-toggle.md) | 变更记录 | 已执行 | v2.2.0 | 明细页单日汇总点按切换「收支 / 结余」显示：逐日独立、默认收支模式、仅内存态不持久化 |
| [0057-remove-global-icon-style.md](0057-remove-global-icon-style.md) | 变更记录 | 已执行 | v2.2.0 | 移除全局图标风格偏好（导出 settings 去字段、旧备份宽容忽略）；分类恒线框（存量 brand: 仅渲染映射）；账户选择器全彩/线框纯净分组罗列 + 横滑切组；全彩图标满幅去壳；浮窗键盘避让高度夹紧修复 |
| [0058-quick-record-recommendation-promotion.md](0058-quick-record-recommendation-promotion.md) | 变更记录 | 已执行 | v2.2.0 | 快捷记账常用推荐不再被自定义模板屏蔽：四元组覆盖判定与去重、推荐点按即记账/「常驻」一键固化、扇形模板优先推荐补位 |
| [0059-detailed-operation-state-logging.md](0059-detailed-operation-state-logging.md) | 变更记录 | 已执行 | v2.2.0 | 诊断日志升级为单事件聚合操作流水：before/after 状态 + steps 步骤链 + 耗时一条终态、失败 error 终态、模块枚举 × 级别组合筛选、steps 截断放宽 50 项与默认 5 MiB；隐私口径替代 0055「不含金额」 |
| [0060-account-name-smart-default.md](0060-account-name-smart-default.md) | 变更记录 | 已执行 | v2.2.0 | 新增账户名称智能默认：占位「账户名称：xx」跟随类型 / 手动切换图标显示名，空输入保存直接落默认名，编辑态不变 |
| [0061-ledger-swipe-page-haptic.md](0061-ledger-swipe-page-haptic.md) | 变更记录 | 已执行 | v2.2.0 | 主界面页面主体与底栏横滑翻页成功时补选择震动，收口 `navigateToIndex` 并去除 Tab 点按双震 |
| [0062-assets-drag-sort-and-recording-order.md](0062-assets-drag-sort-and-recording-order.md) | 变更记录 | 已执行 | v2.2.0 | 资产页组内长按拖拽排序（照分类配方）、四分组信用置顶、记账账户条近 90 天常用度+手动排序双口径（默认选中机制不动）、净资产卡直达新增资产变化趋势分析页（锚点逆推按月回放） |
| [0063-transaction-row-press-menu-and-copy.md](0063-transaction-row-press-menu-and-copy.md) | 变更记录 | 已执行 | v2.2.0 | 明细行长按滑选动作菜单（照 0027 配方 minDistance 99999、顶层胶囊浮层、42px 取消死区）、左滑菜单补复制、三处菜单统一类型感知固定全序「修改→复制→删除→退款」 |
| [0064-account-templates-billing-and-fees.md](0064-account-templates-billing-and-fees.md) | 变更记录 | 已执行 | v2.2.0 | 账户六模板类型（创建后锁定）与四分组权威映射、账户信息全模板扩展、信用账期（出账日当天归下期）与分账期还款、还款手续费同事务独立流水、欠款/借出虚拟账户交易限制与按日单利、投资理财固定存款整期计息、到期提前提醒、三开关层级（净资产⊆总资产）、schema v7 迁移 |
| [0065-account-dashboard.md](0065-account-dashboard.md) | 变更记录 | 已执行 | v2.2.0 | 新增单账户统计看板（身份卡 + 累计流入流出净流水 KPI + 近 30 天/近 12 月双柱趋势 + 支出分类 Top 5 占比 + 近 6 月收支对照，账户视角口径纯规则 + 只读聚合）；账户详情标题栏右上角「看板 / 编辑」双按钮，页内次级编辑位改「查看看板」 |
| [0066-batch-record-redesign.md](0066-batch-record-redesign.md) | 变更记录 | 已执行 | v2.2.0 | 快捷批量记账重做：收支与分类融合弹选（记一笔同款层级浮窗）、复制行/下一笔继承、内置 4×4 计算键盘、实时合计与单事务原子入账 |
| [0067-module-state-logging.md](0067-module-state-logging.md) | 变更记录 | 已执行 | v2.2.0 | 其余模块诊断日志补齐单事件聚合前后状态：settings 按键摘要、导出/覆盖导入、快捷模板、云备份通道状态与五类配置写入按模块归属，批量写入静默防重复 |
| [0068-docs-tutorial-and-rules-sync.md](0068-docs-tutorial-and-rules-sync.md) | 变更记录 | 已执行 | v2.2.0 | 同步首启教程与手势技巧页至 v2.2.0 交互（5 项首启精选 + 16 条分组技巧）、AGENTS 写入用户向文案同步规则、修复变更索引缺列断表并补齐用例导航与 README 亮点 |
| [0069-ledger-integrity-logging-and-backup-fixes.md](0069-ledger-integrity-logging-and-backup-fixes.md) | 变更记录 | 已执行 | v2.3.0 | 修复账期归属与还款抵扣、重复计息与重复入账、日志丢失与截断、自动备份漏传、真机外键失效、到期提醒；新增还款归属账期与对方子账 |
| [0070-iconfont-domestic-bank-icons.md](0070-iconfont-domestic-bank-icons.md) | 变更记录 | 已执行 | v2.3.0 | 境内银行改用 iconfont 合集 23316 全彩 logo（219 家），选择器按页按需渲染 |
| [0071-full-audit-fixes-and-polish.md](0071-full-audit-fixes-and-polish.md) | 变更记录 | 已执行 | v2.3.1 | 全量 36 项历史需求与代码健康度审计整改：修复快捷卡片点击/长按菜单坐标/拖拽竞态/图标分页/看板隐私/边界校验等 P0-P2 缺陷，补齐回归测试并同步教程文档 |
| [0072-unified-ledger-adjustments-and-credit-actions.md](0072-unified-ledger-adjustments-and-credit-actions.md) | 变更记录 | 已执行 | v2.4.0 | 单源明细与按需平账/期初静默（Schema v9 / 备份 v8）、账户详情主次按钮重构（含信用小卡配色互换）、通用全彩图标与图标浮窗滚动/横滑修复、手指锚定竖向定格长按菜单、多备份点云备份、按月单日财务分析看板、深色模式配色重构与 WCAG AA 门禁及 JSON 导入契约修复 |
| [0073-global-picker-overhaul-account-info-and-credit-cycle.md](0073-global-picker-overhaul-account-info-and-credit-cycle.md) | 变更记录 | 已执行 | v2.4.0 | 全局消除 10 处非必要横向滑动选择（平账改记一笔同款二级分类网格并记忆分类，其余改为弹窗二级视图或折行布局）、账户详情右上角「账户信息 ›」独立二级页、信用账期卡滑切与独立「账期详情」二级页（迁入「去还这一期」及逐卡出账日当天消费归属规则，Schema v10） |
| [0074-fix-bottom-sheet-keyboard-flicker.md](0074-fix-bottom-sheet-keyboard-flicker.md) | 变更记录 | 已执行 | v2.4.1 | 修复底部弹窗输入框输入时画面反复闪烁：移除 v2.3.1 按根容器实测高度动态切换 KAV behavior 的反馈环（Android 15+ 边到边下被自身 padding 污染致逐帧振荡），恢复恒定 padding 并以「窗口高−键盘高」直接夹紧面板高度，覆盖 11 弹窗 32 输入框 |
| [0075-reminders-keyboard-avoidance.md](0075-reminders-keyboard-avoidance.md) | 变更记录 | 已执行 | v2.4.1 | 提醒页「提醒文案」输入框补键盘避让（与账户表单/批量记账同构的恒定 padding + 原生标题栏偏移），修复 Android 15+ 边到边下输入框被键盘遮挡的既有缺口 |
| [0076-category-delete-migration-hierarchy-picker.md](0076-category-delete-migration-hierarchy-picker.md) | 变更记录 | 已执行 | v2.4.2 | 分类删除的「迁移账务至」由一二级混排平铺改为按 sortOrder 分层分组、二级缩进的选择列表，并核对全程序分类选择入口 |
| [0077-category-icon-catalog-expansion.md](0077-category-icon-catalog-expansion.md) | 变更记录 | 已执行 | v2.5.0 | 分类图标库新增 140 枚 MCI 线框图标（餐饮/购物/交通/居家/娱乐/运动/医疗/宠物育儿/学习/数码/金融/人情），补齐中文展示名，13 组总量 494 项 |
| [0078-category-icon-multi-family-expansion.md](0078-category-icon-multi-family-expansion.md) | 变更记录 | 已执行 | v2.6.0 | 分类图标启用 Feather / FontAwesome 6 / Material Icons / Ant Design / Fontisto 五族 118 枚图标并补中文名，13 组总量 612 项，零新增依赖 |
| [0079-category-icon-remaining-families.md](0079-category-icon-remaining-families.md) | 变更记录 | 已执行 | v2.7.0 | AppIcon 接线剩余 Octicons / SimpleLineIcons / Entypo / EvilIcons / Foundation / FontAwesome 4 / Zocial 七族，补 91 枚分类图标，15 族总量 703 项 |
| [0080-fix-fa6-icons-and-icon-search.md](0080-fix-fa6-icons-and-icon-search.md) | 变更记录 | 已执行 | v2.8.0 | 修复 FA6 多字重组件 glyphMap 读取导致的圆圈回退，并增强图标搜索（分组同义词/别名/评分/子序列模糊） |
| [0081-category-editor-scheme-a.md](0081-category-editor-scheme-a.md) | 变更记录 | 已执行 | v2.9.0 | 分类新建/编辑弹窗改为方案 A：主表单 + 独立图标选择页、支出/收入模板、二级隐藏颜色、归属就地切换、编辑使用量提示 |
| [0082-category-custom-color-and-picker-color.md](0082-category-custom-color-and-picker-color.md) | 变更记录 | 已执行 | v2.10.0 | 分类支持自定义颜色（8 色仅推荐），非预设色正确回显；分类选择器一级/二级图标复用分类色 |
| [0083-record-keypad-account-logos.md](0083-record-keypad-account-logos.md) | 变更记录 | 已执行 | v2.11.0 | 记一笔横向账户卡增加 22px logo，名称/余额两行不变、卡片高度 46；批量记账/快捷卡片同步 |
| [0084-default-category-presets-v2.md](0084-default-category-presets-v2.md) | 变更记录 | 已执行 | v2.12.0 | 默认分类改为整理版：14 支出一级 + 5 收入一级、80 二级；保留稳定 ID，新增预设完整性测试 |
| [0085-recurring-mortgage-schedule-undo-and-quick-post.md](0085-recurring-mortgage-schedule-undo-and-quick-post.md) | 变更记录 | 已执行 | v2.13.0 | 房贷完整还款计划查看、月供撤回（删除流水并恢复本金/期数）、入账前三类提醒（同月重复/逾期/已有同类支出）与主界面待入账快捷条 |
| [0086-ledger-row-account-and-refund-states.md](0086-ledger-row-account-and-refund-states.md) | 变更记录 | 已执行 | v2.14.0 | 明细行重做为固定 60dp 两行 2×2，左下时间/补记/退款状态、右下动账账户，备注移入详情浮窗，含超额退款与追加退款动作 |
| [0087-full-audit-remediation-and-modularization.md](0087-full-audit-remediation-and-modularization.md) | 变更记录 | 已执行 | v2.14.1 | 全仓问题审计整改：应用锁/PIN PBKDF2 与身份校验、备份隔离与云同步加固、Android 原生安全插件、SQLite 事务与对账修复、全仓隐私脱敏、架构边界收敛及超限页面组件拆分 |
| [0088-full-upgrade-backup-import-reconciliation-insights.md](0088-full-upgrade-backup-import-reconciliation-insights.md) | 变更记录 | 已执行 | v2.15.0 | 依赖与 CI 升级；新增外部账单导入/撤销、账户对账、备份 AES-256-GCM 加密保护与回滚点、预算二级分类/每日可用/复盘、房贷分段利率与历史、资产趋势洞察、现金流与订阅预测及页面组件拆分 |
| [0089-modern-hci-ux-redesign.md](0089-modern-hci-ux-redesign.md) | 变更记录 | 已执行 | v2.16.0 | 现代化人机交互整体设计优化 M1–M4：显性入口与抽屉状态摘要、全局撤销提示条、共享 UI 与令牌扩展、Reduce Motion/大字号/宽屏适配、记一笔历史备注、导入分步与情景引导 |
| [0090-ux-review-corrections-and-guardrails.md](0090-ux-review-corrections-and-guardrails.md) | 变更记录 | 已执行 | v2.16.0 | 设计评审修正：顶栏纯粹化、账户详情仅看板图标、设置抽屉外观置顶与分组调整、日小计纯文本、底栏一次性箭头提示与 UI 优化、Toast 纵向堆叠/溢出堆叠/倒计时圆环/渐隐、分隔线增强与设计护栏文档 |
| [0091-refund-accounting-mode.md](0091-refund-accounting-mode.md) | 变更记录 | 已执行 | v2.17.0 | 退款可选计入收入或冲减原支出，历史收支、搜索、预算与分析同步重算 |
| [0092-bottom-bar-ui-ux-optimization.md](0092-bottom-bar-ui-ux-optimization.md) | 变更记录 | 已执行 | v2.18.0 | 底栏优化：记一笔按钮文字同热区（点按/长按/上滑）、移除 Tab 点按双震并补读屏提示、宽屏三项居中限宽 680dp |
| [0093-finance-board-hierarchy.md](0093-finance-board-hierarchy.md) | 变更记录 | 已执行 | v2.19.0 | 四页财务看板统一阅读层级：每页一个主数字，时间范围跟在它所改变的图表旁，其余指标降一级，宽屏限宽 680dp |
| [0094-separate-finance-board-layouts.md](0094-separate-finance-board-layouts.md) | 变更记录 | 已执行 | v2.20.0 | 四页财务看板按各自任务分开排版：分析对照、净资产趋势、单账户余额与流水、信用卡账单行 |
| [0095-bottom-bar-selection.md](0095-bottom-bar-selection.md) | 变更记录 | 已执行 | v2.21.0 | 底栏选中标记包住图标和文字，正文色与主按钮绿色分开，去掉主按钮外圈发丝描边（由 0096 替代） |
| [0096-grounded-bottom-bar-and-tab-transitions.md](0096-grounded-bottom-bar-and-tab-transitions.md) | 变更记录 | 已执行 | v2.22.0 | 底栏与切页动效重构：60dp 扎实通栏、顶边 28×2.5dp 跟手短指示条、无环纯圆「+」略凸 8dp、双层图标/文字交叉过渡与二次点按回顶 |
| [0097-remove-record-undo-snackbar.md](0097-remove-record-undo-snackbar.md) | 变更记录 | 已执行 | v2.22.1 | 记一笔新建保存与扇形极速入账后不再弹出撤销提示条 |
| [0098-transient-toast-placement.md](0098-transient-toast-placement.md) | 变更记录 | 已执行 | v2.22.2 | 全局提示改为只留最新一条，浮在顶栏下方并在数秒内收起，条外点击不再被挡住 |
| [0099-save-evaluates-keypad-expression.md](0099-save-evaluates-keypad-expression.md) | 变更记录 | 已执行 | v2.22.3 | 计算键盘保存、下一笔与确认直接按算式结果入账，不再先把主键变成等号 |
| [0100-toast-above-bottom-bar.md](0100-toast-above-bottom-bar.md) | 变更记录 | 已执行 | v2.22.4 | 撤销提示改为占在底栏上方，与页面同一层，打开新页面时由新页面盖住 |
| [0101-restore-delete-undo-toast.md](0101-restore-delete-undo-toast.md) | 变更记录 | 已执行 | v2.22.5 | 修复明细删除后撤销提示被页面归属滤掉、底栏上方不显示的问题 |
| [0102-toast-not-covered-by-tab-bar.md](0102-toast-not-covered-by-tab-bar.md) | 变更记录 | 已执行 | v2.22.6 | 撤销提示改到绝对定位底栏的正上方，避免整条被底栏盖住 |
| [0103-quiet-toast.md](0103-quiet-toast.md) | 变更记录 | 已执行 | v2.22.7 | 提示改成底栏上方的圆角短条，去掉通栏、倒计时圆环和关闭图标 |
| [0104-record-account-strip-expand.md](0104-record-account-strip-expand.md) | 变更记录 | 已执行 | v2.23.0 | 记一笔/还款/快捷卡片账户条在账户超出可视宽度时显示「展开」按钮，打开可上拉展开的完整账户列表；账户较少时保持原布局 |
| [0105-record-account-grid-swipe-expand.md](0105-record-account-grid-swipe-expand.md) | 变更记录 | 已执行 | v2.23.1 | 移除生硬的展开按钮，账户条上滑展开方块账户网格（复用横向小卡片显示图标、名称与余额），选完自动关闭；替代 0104 的按钮与单行列表交互 |
| [0106-record-account-grid-in-place-morph.md](0106-record-account-grid-in-place-morph.md) | 变更记录 | 已执行 | v2.23.2 | 账户条上滑后在键盘停靠区原地变形展开方块账户网格（无底部弹窗与遮罩），复用横向小卡片，选完自动收起；替代 0105 的底部弹窗交互 |
| [0107-record-account-grid-review-fixes.md](0107-record-account-grid-review-fixes.md) | 变更记录 | 已执行 | v2.23.3 | 原地展开网格顶部对齐、动画底层保持可见与落定后无障碍隐藏修正 |
| [0108-record-account-drawer-overlay.md](0108-record-account-drawer-overlay.md) | 变更记录 | 已执行 | v2.23.4 | 账户选择改为无标题栏/无关闭叉号的抽屉动画覆盖键盘，内容随抽屉露出，点击上方空白或选完自动收起 |
| [0109-record-account-grid-gesture-morph.md](0109-record-account-grid-gesture-morph.md) | 变更记录 | 已执行 | v2.23.5 | 账户网格改为从账户条原地展开、拖动跟手由手势连续驱动、松手弹簧吸附、可中断从当前进度反向收起；替代 0108 的底部上滑抽屉 |
| [0110-record-account-3d-door-morph.md](0110-record-account-3d-door-morph.md) | 变更记录 | 已执行 | v2.23.6 | 账户条上滑改为当前视口中心 3 卡锚定首行 + 其余卡片 3D 仓库门垂落展开、周边控件上下分流褪去、8dp 方向锁与顶栏静止区收起；替代 0109 的整面板缩放变形 |
| [0111-record-account-3d-door-midframe-tuning.md](0111-record-account-3d-door-midframe-tuning.md) | 变更记录 | 已执行 | v2.23.7 | 3D 门板铰链实时跟随首行底边消除叠压、备注金额栏独立提速至 p≤0.24 上移 36dp、门板角度改线性并调整松手弹簧阻尼 |
| [0112-record-account-today-exit-and-door-lead.md](0112-record-account-today-exit-and-door-lead.md) | 变更记录 | 已执行 | v2.23.8 | 「今天」按钮同步提速至 p≤0.24 右移 64dp 消除与第三卡叠字；门板进场提前至 p=0.12、淡入提速至 p_door/0.14 |
| [0113-record-account-selector-ui-refactor.md](0113-record-account-selector-ui-refactor.md) | 变更记录 | 已执行 | v2.23.9 | 账户选择区与横滑卡片 UI 重构：平直分割线+居中「选择账户」标题、12dp 边距 3 列网格、紧凑左图右文白卡去灰框、薄荷绿选中态与主题令牌 |
| [0114-record-account-badge-and-390dp.md](0114-record-account-badge-and-390dp.md) | 变更记录 | 已执行 | v2.23.10 | 转账对端角标移至图标底部角部不占文字区、新增 11sp caption 字号令牌、门板高度边界补全与 390dp/转账页零截断实机验收 |
| [0115-restore-pre-expand-keypad-ui.md](0115-restore-pre-expand-keypad-ui.md) | 变更记录 | 已执行 | v2.23.11 | 恢复展开前键盘停靠区/横滑条/46dp 卡片/日期按钮原样式与语义选中色；仅保留展开层新设计，新增 46→54dp 铰链高度插值 |
| [0116-restore-history-accurate-tone-colors.md](0116-restore-history-accurate-tone-colors.md) | 变更记录 | 已执行 | v2.23.12 | 按 Git 历史原文校正收起态选中高亮为 action/transfer 两档（actionSubtle 浅底）与日期按钮 1px 边框写法 |
| [0117-unify-expanded-grid-card-style.md](0117-unify-expanded-grid-card-style.md) | 变更记录 | 已执行 | v2.23.13 | 展开网格与横滑条统一复用同一套 46dp 白卡灰描边卡片、action/transfer 选中态与行内角标，删除独立卡片样式与重复文件 |
| [0118-expanded-grid-card-height-clamp.md](0118-expanded-grid-card-height-clamp.md) | 变更记录 | 已执行 | v2.23.14 | 门板卡片显式 height 46dp、锚定卡 height 100% 跟随插值，防止选中卡固有 48dp 高度在门板最后一行被裁切 |
| [0119-record-exit-wave-animation.md](0119-record-exit-wave-animation.md) | 变更记录 | 已执行 | v2.23.15 | 备注/金额原地淡出、键盘缩放淡出、横滑条与今天按钮海浪渐变擦除、面板灰底延迟淡入修复下滑颜色发灰 |
| [0120-keypad-elevation-during-transition.md](0120-keypad-elevation-during-transition.md) | 变更记录 | 已执行 | v2.23.16 | 展开/收起过渡期关闭键帽 elevation，消除父级缩放图层阴影重影，静止态键盘样式不变 |
| [0121-exact-exit-and-wavefront-curtain.md](0121-exact-exit-and-wavefront-curtain.md) | 变更记录 | 已执行 | v2.23.17 | 备注 p≤0.22 严格原位淡出、键盘 p≤0.30 离屏合成景深微缩、移除首行硬裁切并以 32dp 羽化波前幕布+透明 Today 同速右移揭开第 3 卡 |
| [0122-wave-curve-conflict-fix.md](0122-wave-curve-conflict-fix.md) | 变更记录 | 已执行 | v2.23.18 | 波前推进曲线由 easeOutCubic 改为 easeInQuad，解决 p≈0.12 时 Today 已出屏/羽化带越过第 3 卡的验收冲突 |
| [0123-record-account-tray-container-bloom.md](0123-record-account-tray-container-bloom.md) | 变更记录 | 已执行 | v2.24.0 | 清理 3D 仓库门/动态置顶/海浪幕布，重构为下拉拽开浅灰圆角托盘原地先宽后高撑大、固定 3 列网格、备注原位微降透明度与键盘离屏景深淡出 |
| [0124-record-account-bidirectional-dock-bloom.md](0124-record-account-bidirectional-dock-bloom.md) | 变更记录 | 已执行 | v2.25.0 | 上滑抬升 · 双向原地撑满全输入区：原型弹簧/阈值/曲线 1:1、ExpandDockShell 三向撑满、60dp 白卡 1px 描边、首行无缝/交叉淡变、行 2~4 错峰上浮、备注/今天/键盘线性退场 |
| [0125-record-account-plan-a-flip-polish.md](0125-record-account-plan-a-flip-polish.md) | 变更记录 | 已执行 | v2.26.0 | 方案 A 共享卡各归各位 FLIP（≥25% 判定、p_flip=p/.78、非共享错峰）、收起双路径零瞬移、外层弹窗下拉手势隔离与 #F0F2F6/#DCE1E8 卡片对比提升 |
| [0126-blank-tap-close-and-content-height.md](0126-blank-tap-close-and-content-height.md) | 变更记录 | 已执行 | v2.26.1 | 展开层空白区点击收起与 1–3 账户共享卡起始内容高度 max(gridContentHeight, expandedHeight, stripTop+60) 修复 |
| [0127-render-memoization-and-checksum-perf.md](0127-render-memoization-and-checksum-perf.md) | 变更记录 | 已执行 | v2.26.2 | 明细列表行 memo 化与备份校验 FNV-1a 双字优化 |
| [0128-quick-record-recommendation-model.md](0128-quick-record-recommendation-model.md) | 变更记录 | 已执行 | v2.26.3 | 快捷记账常用推荐计算模型优化：近 30 天时间分档加权（近 7 天 3 / 8–14 天 2 / 15–30 天 1，至少 2 次）、截止今日与 occurred_on 口径、纯规则统一排名 |
| [0129-quick-record-starter-recommendations.md](0129-quick-record-starter-recommendations.md) | 变更记录 | 已执行 | v2.27.0 | 快捷记账冷启动推荐模板：高频推荐为空时回退 5 个默认日常支出模板，按可用分类/账户生成并受模板覆盖过滤，常驻后自动补位 |
| [0130-multi-currency-and-exchange-rates.md](0130-multi-currency-and-exchange-rates.md) | 变更记录 | 已执行 | v2.28.0 | 多货币账户、交易时汇率快照、手动改汇率、跨币种转账/还款、基准币切换与货币与汇率设置页；Schema v12、备份 v9 |
| [0131-account-form-ui-polish.md](0131-account-form-ui-polish.md) | 变更记录 | 已执行 | v2.28.1 | 账户新建/编辑表单 UI 优化：结算货币单行摘要 + 两列选择面板、锁定原因提示、编辑态分类只读摘要、新建态 3×2 模板网格与 44dp 触控高度 |
| [0132-credit-repayment-ui-polish.md](0132-credit-repayment-ui-polish.md) | 变更记录 | 已执行 | v2.28.2 | 信用还款页 UI 优化：可滚动紧凑流向双卡、按账期信息条、模式胶囊触控尺寸、付款账户卡内手续费弹窗与顶栏下滑关闭（UI 布局由 0133 替代） |
| [0133-dedicated-credit-repayment-ui.md](0133-dedicated-credit-repayment-ui.md) | 变更记录 | 已执行 | v2.28.3 | 独立信用还款页 UI 重构：免滚动紧凑单行账单卡 + 并排双输入与标准左侧占位光标，保留记一笔同款 `RecordKeypad` |
| [0134-compact-transfer-route-ui.md](0134-compact-transfer-route-ui.md) | 变更记录 | 已执行 | v2.28.4 | 转账页免滚动紧凑 UI 重构：单卡流向 + 内嵌互换 + 跨币种并排双输入与共享 `InputCaret`（流向选择由 0135 替代） |
| [0135-transfer-dual-horizontal-strips.md](0135-transfer-dual-horizontal-strips.md) | 变更记录 | 已执行 | v2.28.5 | 转账页改为上下独立双横滑紧凑账户条并移除键盘上方账户条，左侧按需展示参考汇率或对方摘要（UI 由 0136 替代） |
| [0136-transfer-b2c-dual-card-ui.md](0136-transfer-b2c-dual-card-ui.md) | 变更记录 | 已执行 | v2.28.6 | 转账页 B2-c 舒展无框双卡重构（右缘悬浮 ⇅ + 独立变动预览/跨币种双输汇率卡）并回归原装 `RecordKeypad` |
| [0137-account-panel-bidirectional-grouped.md](0137-account-panel-bidirectional-grouped.md) | 变更记录 | 已执行 | v2.29.0 | 账户横滑条改为上下双向滑展开、展开态不因滑动收起，并升级方案 A 紧凑抬头与分组 3 列白卡 |
| [0138-recurring-ordered-deduction.md](0138-recurring-ordered-deduction.md) | 变更记录 | 已执行 | v2.30.0 | 周期账单新增「仅单账户 / 按顺序 / 每次手动」三种扣款模式（余额/额度不足整笔切换、全部不足跳过不入账、手动不绑户现选并关自动） |
| [0140-quick-record-card-order.md](0140-quick-record-card-order.md) | 变更记录 | 已替代 | v2.32.0 | 快捷记账卡片二级列表排序（交互已由 0141 原地抖动编辑替代） |
| [0141-quick-record-inline-edit.md](0141-quick-record-inline-edit.md) | 变更记录 | 已替代 | v2.32.0 | 快捷记账原地抖动编辑初版（触感、浮起与顶栏布局已由 0142 升级） |
| [0142-quick-record-hig-haptics-and-header.md](0142-quick-record-hig-haptics-and-header.md) | 变更记录 | 已执行 | v2.32.0 | 快捷记账按下即浮起、Android 原生线性马达触感升级、对称图标顶栏过渡与批量记账移入设置侧栏 |
| [0143-batch-record-ui-and-features.md](0143-batch-record-ui-and-features.md) | 变更记录 | 已执行 | v2.32.0 | 批量记账 UI 重构与功能补齐：横滑追加条、紧凑双行草稿、零挤压编辑坞、单行独立日期、错误高亮滚动、误删 4 秒撤销、清空与返回防丢失 |
