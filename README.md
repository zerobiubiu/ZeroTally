<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.png" />
  <img alt="ZeroTally 项目封面" src="docs/assets/banner-light.png" width="100%" />
</picture>

<br />

[![Release](https://img.shields.io/github/v/release/zerobiubiu/ZeroTally?style=flat-square&color=017853&label=Release)](https://github.com/zerobiubiu/ZeroTally/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/zerobiubiu/ZeroTally/ci.yml?style=flat-square&label=CI)](https://github.com/zerobiubiu/ZeroTally/actions/workflows/ci.yml)
[![Release APK](https://img.shields.io/github/actions/workflow/status/zerobiubiu/ZeroTally/release-apk.yml?style=flat-square&label=Release%20APK)](https://github.com/zerobiubiu/ZeroTally/actions/workflows/release-apk.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-0d9488?style=flat-square)](LICENSE)
[![Platform: Android](https://img.shields.io/badge/Platform-Android-3ddc84?style=flat-square&logo=android&logoColor=white)](https://github.com/zerobiubiu/ZeroTally/releases/latest)
[![Bun](https://img.shields.io/badge/Bun-1.2%2B-fbf0df?style=flat-square&logo=bun&logoColor=11121f)](bunfig.toml)

<p>
  <a href="#界面预览">界面预览</a> ·
  <a href="#核心能力">核心能力</a> ·
  <a href="#多货币与汇率">多货币</a> ·
  <a href="#下载安装">下载安装</a> ·
  <a href="#本地开发与构建">本地开发</a> ·
  <a href="#系统架构与数据流">系统架构</a> ·
  <a href="#数据备份格式">备份格式</a> ·
  <a href="#自动构建与发布">自动发包</a> ·
  <a href="#文档与开源协议">项目文档</a>
</p>

</div>

# ZeroTally

ZeroTally `v2.32.0` 是面向 Android 的本地离线个人记账与资产管理应用，基于 React Native（Expo SDK 58 + TypeScript + Expo Router + `expo-sqlite`）开发，采用 MIT 协议开源。

应用围绕十项工程与交互约束构建：

- **本地离线优先与主动授权多点云备份**：全部账目、账户、分类与设置存储在设备本地 SQLite 数据库（`src/db/`），零第三方统计埋点、无需注册账号；需要跨设备容灾时，可在设置中主动添加一个或多个 WebDAV / Google Drive 备份点，账本变动自动滚动同步单文件，手动备份并发创建快照至各启用备份区，敏感凭据由 `expo-secure-store` 硬件级隔离存储。
- **整数「分」与单源原子事务**：金额统一以各币种最小单位整数解析与计算（[src/shared/money/money.ts](src/shared/money/money.ts)、[src/shared/currency/currency.ts](src/shared/currency/currency.ts)）；支出、收入、转账、关联退款、负债还款、批量记账、勾选生成的平账记录与级联删户均在单一 SQLite 事务内原子写入总明细表并同步余额（[src/features/transactions/service.ts](src/features/transactions/service.ts)），账户详情始终为总明细的单源过滤视图；新建账户期初余额与未勾选的平账默认仅调余额不产生多余流水。
- **多货币账户与交易时汇率（v2.28.0）**：每个账户可设结算货币（16 种常用币种，JPY/KRW 无小数）；交易按账户原币记账并保存交易时汇率快照与折算基准币金额，跨币种转账/还款同步记录对端金额；记一笔与还款金额区可点按手动改汇率，交易详情可随时修改；统计、预算、资产趋势与现金流按基准币汇总，单账户详情/看板按账户原币展示，设置 › 货币与汇率可切换基准货币、刷新实时汇率与手动覆盖汇率。完整用法、计算示例与口径说明见[多货币与汇率](#多货币与汇率)。
- **高频记账与多向手势直达**：底栏采用扎实贴底通栏（`60dp` 双栏 + 宽屏内容居中限宽 `680dp`）：左右「明细 / 资产」取消臃肿色块，以顶边 `28×2.5dp` 玉青短指示条与双层交叉淡入淡出图标/文字随页面横滑 1:1 实时联动，再次点按当前 Tab 平滑滚回顶部；居中为 `52×52dp` 无外环纯「+」正圆按钮（无冗余文字、顶边略突出 `8dp`）；短按「+」进入完整记一笔（内置整数分计算键盘与分类账户记忆），长按唤出 5 项对称扇形极速记账，底栏上滑拉出快捷记账半屏窗（自定义模板 2×3 宽卡 + 近 30 天加权「常用推荐」/冷启动「推荐模板」常驻子区（近 7 天权重更高，无高频时给出固定起步模板），推荐点按即记账、「常驻」一键固化为模板，支持 3 秒圆环原地撤销与单卡长按调金额/切账户）；切 Tab 与横滑仅触发单次轻震；批量记账支持复制行/继承行与内置计算键盘；页面主体与底栏支持左右滑切 Tab（翻页轻震确认，明细页主体或底栏右滑均可跟手拉出左侧设置抽屉）、明细行长按在手指处弹出竖向动作菜单（`左上 > 右上 > 左下 > 右下` 自适应避边，支持按住滑选或松手定格点选）与左滑「修改/复制/删除/退款」类型感知菜单，点击共享顶栏标题或在明细页右滑展开左侧设置抽屉。
- **现代化人机交互与全人群可达（v2.16.0）**：顶栏保持纯粹统一（点标题或右滑打开设置抽屉，不额外增加菜单/搜索/对账图标）；设置抽屉将外观切换固定置顶，并按账务工具 / 财务规划 / 数据与安全 / 偏好与帮助四组展示只读状态摘要；全局提示同时只显示最新一条，在主界面底栏上方占一行，打开其他页面时由新页面盖住，用于账户/分类归档与常规单笔删除的撤销；记一笔新建保存与扇形极速入账不再弹出撤销条；账户详情右上角仅保留无文字看板图标；底栏移除常驻抓手，打开应用时短暂闪烁绿色向上箭头提示上滑快捷记账；明细行最小 60dp 且支持备注轻量回显，主明细页升级为虚拟化 `FlatList` 与首屏骨架；接入系统减弱动态效果、大字号自适应与 680dp/520dp 宽屏约束；记一笔支持历史备注胶囊与稳定的分类管理入口，账户表单低频信息默认折叠，账单导入提供三步进度与筛选胶囊，首启引导收敛为 3 张卡片并按情景展示一次性提示。
- **底栏与切页动效重构（v2.22.0）**：采用 `60dp` 扎实贴底通栏 + 顶边 `28×2.5dp` 玉青短指示条 + 居中 `52dp` 无外环纯圆「+」略突出 `8dp`（去掉下方「记一笔」文字与白环贴纸）；明细 ⇄ 资产切页接入 `scrollProgress` 1:1 跟手联动（指示条双端收拢/舒展交接、图标线框↔实心与文字双层交叉淡入淡出、减弱动态效果降级 120ms 缓出）并支持再点当前 Tab 平滑滚回顶部。
- **四页财务看板按各自任务排版（v2.20.0）**：账务分析把支出、收入、结余并列，用来对照一期结果，再按支出或收入下钻；资产变化趋势以当前净资产和月末柱图为主，选中月份同时给出净资产、总资产、总负债；单账户统计以当前余额为锚，累计流入、流出、净流水并列，下面是该账户自己的趋势和分类；账期详情按账单逐行列出消费、退款、净额、已还和剩余待还。统计口径和入口不变。
- **可扩展的零干扰进阶账务**：账户按六模板类型组织（信用 / 资金 / 投资理财 / 储值 / 欠款 / 借出，创建后锁定），资产页四分组信用置顶并支持组内长按拖拽排序；账户详情支持账户信息二级页、单账户统计看板、对账中心、上滑吸顶小卡、平账（默认仅调余额，可选生成记录）、归档与三重验证级联删除，欠款/借出按日计息并支持对方子账、固定存款整期计息与到期提前提醒；信用卡账期卡左右滑切期并可进入账期详情；净资产卡直达资产变化趋势页（含环比增长率、资产负债率与变化来源拆解）；可选月度预算支持二级分类预算、每日可用金额与近 6 月复盘；周期账单支持固定支出/弹性月薪/房贷分段利率与历史对照/信用卡账期，并提供未来 12 个月现金流预测与订阅管理；微信/支付宝/银行流水可在本地导入、查重并整批撤销。预算管理、周期账单、报销追踪、每日本地提醒、原生 Android 4x2 桌面小组件及隐私安全锁均在设置中按需开启，默认关闭，不干扰日常极速记账流程。
- **应用内更新（v2.31.0，默认零后台联网）**：可在「关于」页或「高级设置 › 应用更新」手动检查官方 GitHub Release（可选开启每日最多一次的启动静默检查，默认关闭）；用户点击「立即升级」后自动经应用层强制 HTTPS 下载 APK、流式核对 SHA-256、校验包名 / 严格递增 `versionCode` / 签名证书一致性并提交系统 `PackageInstaller` 安装，装完自动清理缓存、刷新桌面小组件并尽力重开新版本（受系统 BAL 限制且已授通知权限时发完成通知兜底）。
- **零锁定完整 JSON 备份与严格发布签名**：支持 Schema v9 完整 JSON 备份导入导出（附 `fnv1a-64-v1` 校验指纹，覆盖全部账本数据、账户币种、调账记录、外观与白名单应用设置，兼容导入 v1-v8 历史备份）及两级分类树独立 JSON 迁移；可选独立备份密码 AES-256-GCM 加密信封与覆盖前本机回滚点保护；本地与 CI 发布均启用严格正式签名门禁与 R8 压缩瘦身。

---

## 界面预览

### 核心功能与浅色模式

<p align="center">
  <img src="docs/assets/preview-screens.png" alt="ZeroTally v2.14.0 核心界面预览：共享顶栏与懒加载明细、固定 60dp 两行明细行与退款状态、账户 22px 品牌 logo 直选条、二级分类与计算键盘记账、700+ 线框分类图标与自定义分类色、多周期账务分析下钻、资产与负债管理" width="100%" />
</p>

### 深色模式、设置抽屉与 Schema v9 备份预览

<p align="center">
  <img src="docs/assets/preview-dark-export.png" alt="ZeroTally v2.14.0 深色模式、侧边设置抽屉、Schema v9 校验 JSON 备份、双通道云备份隐私安全、原生 4x2 桌面小组件、房贷还款计划与首页待入账快捷条预览" width="100%" />
</p>

> 界面示意图基于项目语义设计令牌（[src/theme/tokens.ts](src/theme/tokens.ts)）与布局结构绘制。全部 55 组浅色与深色前背景配对均通过自动化 WCAG 2.1 AA 4.5:1 对比度门禁校验，设计规范见 [src/theme/DESIGN.md](src/theme/DESIGN.md)。

---

## 核心能力

### 基础记账、搜索与资产管理

**退款处理**：打开「设置 › 数据与安全 › 高级设置 › 退款处理」。例如，11 月消费 100 元，12 月退回 30 元：

| 选项 | 11 月支出 | 12 月收入 |
| --- | ---: | ---: |
| 计入收入（默认） | 100 元 | 30 元 |
| 冲减原支出 | 70 元 | 0 元 |

切换后所有历史账单按新选择统计。冲减时按关联的原支出（`refundOfId`）逐单归集，只扣减该笔原账单；同日多笔支出互不混淆，不按日平均分摊，原账单日期、分类、付款账户及日小计同步显示扣减后的净额，多退部分记为负支出。退款流水仍保留真实到账日和收款账户，不改变账户余额、信用账期或对账记录。该选择随完整备份恢复。

| 模块 | 能力范围 | 关键业务口径与实现位置 |
| --- | --- | --- |
| 支出、收入与关联退款 | 二级分类网格（19 个一级预设：14 支出 + 5 收入，80 个二级预设，共 99 项）、内置整数分加减计算键盘（保存、再记直接按算式结果入账）与账户横滑条直选（收起态为 60dp 白卡 + `#E5E8EE` 1px 细描边 + 12dp 圆角与右侧「今天」按钮；在横滑条上滑触发双向 Dock Bloom · 方案 A 共享卡 FLIP：外层 ExpandDockShell 按统一进度向上/右/下原地撑满整个底部输入区（`#F0F2F6` 浅冷灰底、`#DCE1E8` 网格卡 1px 清晰描边），备注金额栏上移淡出、今天与数字键盘原地缩放淡出，固定 3 列网格（12dp 边距、8dp 列距、10dp 行距、14dp 上下内边距、60dp 卡高）中；视口交集 ≥25% 的 2–3 张共享卡从实时坐标线性飞入各自固定槽位，非共享卡按行错峰延迟上浮淡入，原横滑条立即隐身杜绝叠字鬼影；未换卡收起原路飞回原 scrollX 零瞬移，点选新卡前静默居中预滚并重算快照零跳动；展开态下滑/返回键/点分类区/点卡缝或底部空白区收起且禁用外层弹窗下拉手势）、聚焦备注时展示该分类近 30 天高频备注胶囊、四层分类账户记忆、单行手指处竖向长按菜单（按住滑选或松手定格点选）与左滑「修改/复制/删除/退款/追加退款」类型感知菜单（支持全额、部分、多次与超额退款）、单日小计点按切换「收支 / 结余」；明细行最小 60dp 两行 2×2（左下时间 / 备注摘要 / 补记 / 退款状态，右下动账账户，高级设置可关闭备注摘要） | 金额全程整数「分」存储；日小计与周期总览均按退款处理设置计算；删原支出同事务连带删退款并回滚余额；常规单笔删除直接执行，底栏上方让出一行撤销提示，打开其他页面时由新页面盖住；含关联退款/手续费/报销的记录保留二次确认（[src/features/transactions/](src/features/transactions/)） |
| 转账与负债还款 | 转账页采用 B2-c 舒展无框双卡布局：浅灰画布衬纯白无框双行路由卡（两行连通一体、右缘居中悬浮 `⇅` 互换、长账户名不截断、右侧齐整当前余额与转后/还清结果）+ 独立「本次变动预览」白卡（跨币种切换为并排「转出 \| 转入」双输入卡与参考汇率栏，复用标准左侧占位光标）；独立信用还款页采用免滚动紧凑布局：单行目标账单卡、紧凑模式/两行切期条与「本次还款 \| 手续费」并排双输入框（默认「无手续费」，空值聚焦时光标在占位文字左侧，点按直接复用底部计算键盘输入）；两者底部均完整复用原装 `RecordKeypad`（左备注右金额 + 横滑账户条支持上滑 Dock Bloom 展开 + 今天 + 4×4 计算键盘） | 转账与还款均原子联动关联账户余额，且不计入月度收支统计（[app/record.tsx](app/record.tsx)、[TransferRoutePanel.tsx](src/features/transactions/components/TransferRoutePanel.tsx)、[TransferCrossCurrencyCard.tsx](src/features/transactions/components/TransferCrossCurrencyCard.tsx)、[app/repayment.tsx](app/repayment.tsx)、[RepaymentBillCard.tsx](src/features/transactions/components/RepaymentBillCard.tsx)、[RepaymentInputsCard.tsx](src/features/transactions/components/RepaymentInputsCard.tsx)、[InputCaret.tsx](src/features/transactions/components/InputCaret.tsx)） |
| 多货币账户与汇率 | 设置 › 货币与汇率集中管理基准货币、刷新实时汇率与按币种手动覆盖；账户表单可选结算货币，交易详情展示并修改交易币种/汇率/折合基准币 | 基准币切换单事务原子换算历史交易折算额、汇率表与预算，不改账户原币余额；交易按原币保存金额与交易时汇率快照（[app/currency-settings.tsx](app/currency-settings.tsx)、[src/features/currency/](src/features/currency/)）；完整说明见[多货币与汇率](#多货币与汇率) |
| 多维搜索与懒加载分页 | 设置侧栏直达搜索页，支持关键词（备注/对方/分类/账户，备注命中显示上下文片段）、交易类型（含退款/调账）、分类（含二级）、账户、日期区间与金额区间组合筛选，按显示金额筛选，汇总统计收支并单列退款到账额，冲减时可对照原额；明细首页与账户详情均采用 90% 触底懒加载（40 条/页） | 搜索条件全量参数化绑定并对 `LIKE` 通配符转义；分页查询解除单账户千笔截断上限，周期汇总在 SQL 层直接聚合（[app/search.tsx](app/search.tsx)、[src/features/transactions/pagination-rules.ts](src/features/transactions/pagination-rules.ts)） |
| 外部账单导入与撤销 | 设置侧栏「账单导入」按三步完成（选择文件 → 核对分类 → 确认入账），本地解析微信支付（XLSX/CSV）、支付宝（CSV）与常见银行流水（CSV/XLSX），支持 UTF-8/GBK 自动解码、分类智能推荐、疑似重复标记、预览筛选胶囊（全部 / 疑似重复 / 需确认分类）、逐笔改方向/换分类/勾选，保存导入历史并支持整批安全撤销 | 文件仅在本机解析且限制 20 MiB / 20,000 行；重复项默认不勾选，批次内账目被编辑或关联退款、手续费、报销、周期账单时整体拒绝撤销（[app/statement-import.tsx](app/statement-import.tsx)、[src/features/statement-import/](src/features/statement-import/)） |
| 账户对账中心 | 设置侧栏「账务工具 › 账户对账」进入，录入户带符号实际余额/欠款，对照账面余额计算差额、列出上次对账后新增/修改流水并保留历史记录，可一键查看流水或前往账户详情平账 | 对账记录仅存本机配置不改余额；实际余额复用账户余额安全上限校验；历史最多 300 条且自动重算差额（[app/reconciliation.tsx](app/reconciliation.tsx)、[src/features/accounts/reconciliation/](src/features/accounts/reconciliation/)） |
| 资产与负债账户 | 六模板类型（信用/资金/投资理财/储值/欠款/借出，创建后锁定）四分组展示、信用置顶、组内长按拖拽排序；无描边分组式新增/编辑表单（账户信息全模板可填、名称智能默认、卡号 4 位分组、内嵌 10 组全彩/线框 1:1 图标面板、`计入总资产`/`计入净资产`/`记账时可选` 三开关层级）；账户详情大卡右上角「账户信息 ›」直达独立账户信息二级页（单行/整组一键复制）；信用卡账期卡支持左右滑动切期，点开进入「账期详情」二级页（含消费/退款/还款明细、「去还这一期」及逐卡「出账日当天消费」归属切换），支持分账期还款与手续费、欠款/借出利息与对方子账、固定存款与到期提醒；账户详情支持单账户统计看板、上滑吸顶小卡（信用有欠款柔和「还款」+ 主色「记一笔」、无欠款与普通资产主色「记一笔」，大卡保留「平账」且底部恒留「记一笔」）、平账（默认仅调余额，可选勾选「生成平账记录」经记一笔同款二级分类页选择并记忆分类）、归档与三重验证级联删除；净资产卡直达资产变化趋势页 | 负债欠款存为负净值；总资产按 `includeInTotalAssets` 统计非负余额，净资产与总负债按 `includeInNetWorth` 汇总（净资产 ⊆ 总资产），归档账户一律排除（[src/features/accounts/](src/features/accounts/)、[app/account-info.tsx](app/account-info.tsx)、[app/credit-cycle-detail.tsx](app/credit-cycle-detail.tsx)、[app/asset-trend.tsx](app/asset-trend.tsx)、[app/account-dashboard.tsx](app/account-dashboard.tsx)） |
| 快捷记账与批量记账 | 上滑底栏，顶栏左侧 `+` 新建、居中标题、右侧同位置编辑/完成对号图标过渡切换。轻点卡片入账并支持 3 秒原地撤销，长按可滑动调金额、切账户或松手编辑。进入抖动模式后，按下卡片即刻浮起并触发原生线性马达震动反馈，拖动排序（停靠左右边缘自动翻页，松手吸附落座保存），点右上角红色减号确认删除。长按 `+` 扇形菜单优先显示前 5 张；推荐按近 30 天加权计算，无高频时展示起步模板，点「常驻」后即可整理。批量记账入口位于设置侧栏「账务工具 › 批量记账」。 | 批量记账沿用快捷卡片顺序：单行横滑追加条、紧凑双行草稿行、零挤压 3 层编辑坞与 tonal 计算键盘（0 位小数禁小数点、待运算显「= 下一笔」），支持单行独立日期、错误自动定位标红、误删 4 秒撤销、一键清空与返回防丢失；先全量校验，再经 `createTransactionsBatch` 单事务全成功或全回滚提交（[src/features/quick-record/](src/features/quick-record/)、[app/batch-record.tsx](app/batch-record.tsx)） |
| 多周期财务分析 | 按月 / 按年 / 全部维度分析：按月视图主打「本月单日分析」全月柱图（含日均虚线、逐日点选明细与当日下钻），按年/全部展示可下钻月度/年度柱图，全周期提供环比/同比增幅、消费节奏洞察、可展开二级分类排行、大额单笔 Top 5 与账户分布 | 点击单日明细入口、分类、二级分类或账户均可直达 `/search` 查看对应原始流水；点击 Top 5 直接唤出交易详情浮窗（[app/analytics.tsx](app/analytics.tsx)、[src/features/analytics/](src/features/analytics/)） |
| 分类管理与多主题 UI | 分层式新增/编辑（主表单 + 独立图标页、模板快捷项）、13 组 700+ 项线框分类图标、8 组推荐色 + 任意 #RRGGBB 自定义分类色、10 组全彩/线框 1:1 账户矢量图标（共 333 项双模式 SVG，含 28 项通用与 221 家统一分组境内银行）、同级长按拖拽排序、停用沉底、删除时原子迁移历史账目、分类树独立 JSON 增量合并/覆盖导入导出；系统/浅色/深色主题持久化与全局崩溃恢复边界 | 停用分类仅在新增记账隐藏，不删除历史账务；根级 `AppErrorBoundary` 防止渲染异常白屏闪退并支持脱敏摘要复制（[app/categories.tsx](app/categories.tsx)、[src/shared/ui/](src/shared/ui/)） |

### 多货币与汇率

ZeroTally 自 v2.28.0 起支持多货币账户与交易时汇率快照：**账户结算货币决定消费/记账币种，账本基准货币决定汇总统计口径**。每个账户独立使用自己的结算货币，交易按发生时的汇率折算为基准货币并保存快照；后续实时汇率波动不会自动改写已有交易。

#### 核心概念

| 概念 | 含义 | 存放与展示位置 |
| --- | --- | --- |
| 基准货币 | 账本统一的统计、预算、分析与备份汇总币种，默认 CNY，可在「设置 › 财务规划 › 货币与汇率」切换 | `app_settings.base_currency`、备份根 `currency` |
| 账户结算货币 | 单个账户的记账与余额币种，决定该账户下金额输入、明细行展示、余额/限额/账期/对账口径 | `accounts.currency`、备份 `accounts[].currency` |
| 交易时汇率 | 保存交易时的折算快照，口径为 `1 交易币种 = X 基准货币`；自动汇率刷新不会改动已有交易 | `transactions.exchange_rate` |
| 折合基准币金额 | 按交易时汇率折算后的基准币最小单位金额，用于总览、搜索、分析、预算、趋势等汇总 | `transactions.base_amount_minor` |
| 跨币种对端金额 | `to_account_id` 对应账户的原币金额：跨币种转账为转入账户入账额，跨币种还款为付款账户扣款额 | `transactions.to_amount_minor` |

#### 支持币种

| 小数位 | 币种 |
| --- | --- |
| 2 位（最小单位为分/cent） | CNY 人民币 ¥、USD 美元 $、HKD 港币 HK$、EUR 欧元 €、GBP 英镑 £、AUD 澳元 A$、CAD 加元 C$、SGD 新加坡元 S$、MYR 马来西亚林吉特 RM、THB 泰铢 ฿、CHF 瑞士法郎 CHF、NZD 新西兰元 NZ$、TWD 新台币 NT$、MOP 澳门元 MOP$ |
| 0 位（无小数） | JPY 日元 JP¥、KRW 韩元 ₩ |

- 金额继续以各币种整数「最小单位」存储与运算；JPY/KRW 输入、展示与账单解析均为整数（四舍五入到该币种最小单位）。
- 切换账户币种或使用计算键盘的加减表达式时，会按目标币种精度截断每个操作数的小数位，避免无小数币种残留小数导致表达式无法求值。
- 旧版本账本与历史备份中的账户默认按 CNY 处理；未设置汇率的旧交易按汇率 1、`baseAmountMinor = amountCents` 迁移。

#### 使用步骤

1. **设置基准货币与汇率**：进入「设置 › 财务规划 › 货币与汇率」。
   - 页面提供「刷新实时汇率」、逐币种「改汇率 / 恢复自动」以及基准货币切换（带二次确认）。
   - 自动汇率来自公开免费接口 `open.er-api.com`，成功后写入本地缓存；缓存 10 分钟内视为有效，设置页手动刷新会强制请求。
   - 手动覆盖优先于自动汇率，可逐币种单独恢复自动；设置页与单账户记账的汇率提示按 `1 该币种 = X 基准货币` 展示（例如 `1 USD = 7.2 CNY`），跨币种转账/还款的汇率弹窗按双方币种对展示（如 `1 USD 兑换 CNY`）。
   - 切换基准货币时先确认目标币种具备可用汇率（缺失时尝试自动刷新）：在单事务内按当前有效交叉汇率等比重算历史交易的 `exchange_rate` / `base_amount_minor`、汇率表与各月预算金额；**不改账户原币余额、交易原币金额、跨币种对端金额或账务关联**。
2. **为账户选择结算货币**：新建或编辑账户时点按账户核心卡片中的「结算货币」摘要行，打开两列币种选择面板；未选择时默认 CNY。
   - 仅当账户余额为 0、无流水、无快捷模板且未被周期计划引用时允许修改结算货币；已有账务或引用后摘要行只读并显示具体锁定原因，请新建对应币种账户。
   - 资产页账户卡片与账户详情始终按账户原币显示余额、额度、账期、对账与平账信息。
3. **日常记账与修改汇率**：
   - 记一笔按所选账户的币种输入金额；金额区展示当前汇率提示，点按汇率提示可手动修改本笔交易汇率，保存后按所填汇率写入交易快照。
   - 跨币种转账按源账户币种输入金额，可切换编辑对端金额或点按汇率提示直接修改转账汇率；跨币种还款按负债账户币种输入还款金额，付款账户扣款金额与 `toAmountMinor` 按当前汇率自动换算并可在金额区手动改汇率；同币种转账/还款双方金额必须一致；还款手续费按付款账户币种处理。
   - 退款须与原支出同币种（可退至同币种的其他可选账户）；交易详情展示交易币种、交易汇率与折合基准币，点按汇率行可随时修改该笔交易的汇率。
   - 修改单笔汇率只重算该笔的折合基准币金额与相关统计，不改原币金额、账户余额、分类与关联关系。
4. **查看统计与模块口径**：

| 场景 | 统计/展示口径 | 说明 |
| --- | --- | --- |
| 明细列表与日汇总 | 行金额原币；月度/年度/日小计基准币 | 流水行显示原币金额（如 `-$10.00`），总览与小计按基准币折算（如 `¥72.00`）；退款处理设置只影响统计口径，不改原币流水与账户余额 |
| 交易详情 | 原币 + 交易时汇率 + 折合基准币 | 可修改单笔汇率；跨币种转账/还款同时展示对端账户金额 |
| 账户详情 / 单账户看板 / 信用账期 / 对账 / 对方子账 | 账户原币 | 同名对方跨账户合并时按当前有效汇率折算为当前账户币种；缺失汇率的币种暂不计入合并合计 |
| 资产页总览 / 资产变化趋势 | 基准币汇总，账户卡片原币 | 总资产、总负债、净资产与趋势按当前有效汇率把各账户原币余额折算为基准币；归档账户不参与展示汇总 |
| 月度/年度/全部总览、搜索汇总与金额区间、账务分析、预算、现金流预测、报销总览、桌面小组件 | 基准币 | 使用 `base_amount_minor`（退款冲减模式使用归集后的基准币口径）；搜索金额区间按基准币输入；桌面小组件按基准币符号与小数位展示并尊重金额隐藏 |
| 批量记账 | 行账户原币输入，底部合计基准币 | 每行独立选择账户，确认前按基准币展示折算合计 |
| 快捷记账 / 周期账单 / 订阅 / 房贷 / 报销标记 | 账户原币 | 模板与计划绑定账户币种，入账生成原币交易；报销核销账户须与原支出同币种 |
| 账单导入 | 入账账户原币 | 按所选账户币种精度解析金额、转换并与既有批次指纹查重；整批撤销逻辑不变 |
| JSON 备份与云备份 | 基准币 + 全量原币字段 | 备份 Schema v9 保存基准币、账户币种、交易汇率快照与对端金额；详见[数据备份格式](#数据备份格式) |

#### 计算示例

假设基准货币为 CNY，美元账户当前汇率为 `1 USD = 7.2 CNY`：

| 操作 | 原币金额 | 交易时汇率 | 折合基准币 | 账户余额 |
| --- | ---: | ---: | ---: | ---: |
| 美元账户支出 10 USD | -$10.00 | 7.2 | ¥72.00 | 减少 $10.00 |
| 在交易详情把该笔汇率改为 7.5 | -$10.00（不变） | 7.5 | ¥75.00 | 仍减少 $10.00 |
| 把基准货币从 CNY 切换为 USD（按有效汇率 1 CNY = 0.138889 USD） | 交易原币金额不变 | 历史快照按切换时交叉汇率重算 | 原 ¥72.00 支出折算为 $10.00 | 不变 |

- 自动刷新汇率不会改写已有交易的交易时汇率快照；新交易按新汇率记账，资产总览/趋势、现金流预测、报销待核销合计、跨币种对方子账合并等依赖当前有效汇率的视图会随有效汇率更新。
- 手动修改单笔汇率或切换基准货币，才会改变已有交易的折合基准币金额；前者只影响该笔，后者统一重算全部历史交易的基准折算额。

#### 汇率优先级与离线行为

| 项目 | 规则 |
| --- | --- |
| 有效汇率优先级 | 手动覆盖 > 自动汇率缓存；基准货币自身汇率恒为 1 |
| 自动刷新 | 应用加载账本时若缓存已超过 10 分钟会静默尝试刷新（失败不阻塞）；设置页「刷新实时汇率」强制请求并反馈结果 |
| 手动改汇率 | 在「货币与汇率」页逐币种输入 `1 外币 = X 基准币`（需大于 0、不超过 1,000,000、最多 8 位小数）；在记一笔/还款/交易详情中修改的则是单笔交易汇率快照 |
| 基准币切换 | 目标币种缺少汇率时先尝试自动刷新；仍缺失则拒绝切换并提示先刷新或手动设置；切换成功后已有手动覆盖随汇率表一起重基 |
| 离线 | 使用本机缓存或手动汇率；缺失所需汇率时保存交易/切换基准币会提示先刷新或手动设置汇率 |
| 网络请求 | 仅请求公开汇率接口的基准币汇率表，不上传任何账本数据、金额或个人信息 |

#### 数据与备份要点

- **SQLite Schema v12**：账户增加 `currency`；交易增加 `currency`、`exchange_rate`、`base_amount_minor`、`to_amount_minor`；`ledger_transactions` 统计视图的 `expense_cents` / `income_cents` / `refund_cents` 统一为基准币口径，同时保留原币 `refunded_cents` 与基准币 `refunded_base_minor`。退款冲减模式仍按 `refund_of_id` 精确归集到原支出，不按日分摊。
- **JSON 备份 v9**：根字段 `currency` 为导出时的基准货币，账户保存 `currency`，交易保存 `currency` / `exchangeRate` / `baseAmountMinor` / `toAmountMinor`；`settings.appSettings` 一并保存 `base_currency`、`fx_rates_v1`（自动汇率缓存）与 `fx_manual_rates_v1`（手动覆盖）。
- **导入兼容性**：导入时校验退款与原支出同币种、跨币种对端金额关系与账户币种一致性；Schema v1-v8 旧备份缺少多货币字段时按 CNY、汇率 1、`baseAmountMinor = amountCents` 回填。
- **加密备份与回滚点**：开启「备份保护」后导出的加密信封与云备份仍完整包含多货币字段；覆盖恢复/清空前的本机回滚点不进入导出白名单。

#### 注意事项

- 账户结算货币锁定后不能直接修改历史账户币种；如记录多币种消费，请提前新建对应币种的账户。
- 切换基准货币会改变历史交易的折合基准币金额与预算金额，以反映新的统计口径；原始交易金额、账户余额与退款关系均保持不变。
- 跨币种同名对方子账合并依赖当前有效汇率；某币种暂无可用汇率时，该币种账户会暂时跳过合并合计。
- 交易按保存时的汇率结算；之后自动刷新当前汇率不会追溯改写历史交易快照与基准折算额，只有手动改单笔汇率或切换基准币才会重算历史交易的基准折算额；依赖当前有效汇率的视图会随汇率更新（见上文计算示例）。

技术实现、模块边界与验证记录见 [docs/architecture/overview.md](docs/architecture/overview.md)（v2.28.0 多货币与汇率扩展）与 [docs/changes/0130-multi-currency-and-exchange-rates.md](docs/changes/0130-multi-currency-and-exchange-rates.md)。

### 隐私安全、备份与可选进阶模块

| 模块 | 能力范围 | 关键边界与实现位置 |
| --- | --- | --- |
| 个性化隐私与安全中心 | 独立组合配置应用启动锁、系统生物识别验证、4-6 位加盐 PBKDF2 PIN（含阶梯防爆破锁定）、后台超时重锁（`0/30/60/300` 秒）、防截屏与后台隐私遮罩、默认隐藏金额与总览/趋势页小眼睛开关 | 全部安全项默认关闭且仅存本机不随备份迁移；关闭锁或修改 PIN 前强制校验当前身份；PIN 经 PBKDF2-HMAC-SHA256 派生后存入 `expo-secure-store`，绝不落入 SQLite（[app/security.tsx](app/security.tsx)、[src/features/security/](src/features/security/)） |
| 本地备份与多点云备份 | 本地导出/校验预览/原子覆盖导入 Schema v9 JSON 备份、4 位验证码清空账本；可选「备份保护」使用独立备份密码将导出与云端备份封装为 AES-256-GCM + gzip 加密信封（旧明文备份兼容）；覆盖恢复或清空前自动保存仅存本机回滚点可一键恢复；云备份支持多 WebDAV（默认强制 HTTPS，HTTP 仅限局域网内网地址）与 Google Drive（OAuth 2.0 PKCE `S256` + `drive.file`）备份点并发备份与快照恢复 | 备份加密配置与设备密钥仅存本机不随 JSON 备份迁移，设备密钥缺失时失败关闭；导入/下载/解密统一 50 MiB 上限；恢复与清空通过代际令牌抑制自动回传防循环覆盖；备份点凭据按端点隔离于 `expo-secure-store`（[app/cloud-backup.tsx](app/cloud-backup.tsx)、[src/features/export/protection/](src/features/export/protection/)、[src/features/cloud-backup/](src/features/cloud-backup/)） |
| 可选月度预算 | 设置按需开启月总预算、预警阈值、一级/二级支出分类月预算与剩余每日可用金额，按自然月保存预算快照并提供近 6 月复盘；明细按月总览卡底部展示轻量进度条 | 默认关闭零干扰；按退款设置计算当月支出并判定安全/预警/超支，删除分类时同步清理/迁移预算与历史快照（[app/budgets.tsx](app/budgets.tsx)、[src/features/budgets/](src/features/budgets/)） |
| 周期账单与房贷中心 | 设置侧栏一级入口，支持固定周期自动/手动幂等入账（固定支出与房贷每项可独立配置「仅单账户」「按顺序」或「每次手动」：按顺序支持同币种排序、余额/信用可用额度不足自动整笔切换下一账户、全部不足跳过不入账；每次手动不预设账户并关闭自动入账，到期手动入账时再选本次扣款账户）、弹性月薪（提前/延时及扣款/补贴实发核算）、等额本息/等额本金房贷（完整剩余还款计划、分段利率调整与历史月供/总利息对照、月供撤回、入账前风险提醒、提前还款试算）及信用卡账单/还款日历；主界面总览下直达已到日未入账的固定支出/房贷快捷入账 | 计划存于 `app_settings` 零 Schema 侵入；周期键幂等防重，入账按到期月份解析分段利率并委托核心交易服务原子联动余额，撤回按入账快照恢复实际被扣账户与房贷本金/期数（[app/recurring.tsx](app/recurring.tsx)、[app/mortgage-schedule.tsx](app/mortgage-schedule.tsx)、[src/features/recurring/deduct-order-rules.ts](src/features/recurring/deduct-order-rules.ts)） |
| 现金流与订阅预测 | 设置侧栏「现金流与订阅」集中管理月度/季度/年度订阅（新增/编辑/暂停/删除），查看未来 12 个月预计收入、支出、结余、累计净现金流与每月明细，并汇总当前自然年固定支出构成（含订阅与房贷） | 订阅复用 `recurring_plans_v1`（`isSubscription` 标记）；预测跳过已入账周期并按房贷分段利率推算，年度汇总不将过期触发项补记到当前月（[app/cashflow.tsx](app/cashflow.tsx)、[src/features/recurring/forecast/](src/features/recurring/forecast/)） |
| 资产变化趋势洞察 | 净资产卡直达趋势页，支持近 6 月/近 12 月/全部柱图与逐月三项明细，并展示环比增长率、资产负债率与当月净资产变化来源拆解（收入/支出/退款/转账还款/调账/残差） | 以当前余额逆推流水回放，与资产页总览卡同一汇总口径；基期净资产非正不计算增长率、总资产为 0 不计算负债率（[app/asset-trend.tsx](app/asset-trend.tsx)、[src/features/analytics/asset-trend-rules.ts](src/features/analytics/asset-trend-rules.ts)） |
| 可选报销追踪 | 设置按需开启报销中心，挑选近期支出标记待报销，支持「关联退款」（按退款设置统计）或「独立报销收入」双口径核销入账；开启后在交易详情附单行报销入口 | 默认关闭零干扰；原支出被删除时自动清理失效报销索引（[app/reimbursements.tsx](app/reimbursements.tsx)、[src/features/reimbursement/](src/features/reimbursement/)） |
| 每日提醒与桌面小组件 | 设置按需开启本地每日定时记账提醒（自定义时段与文案，点击通知直达 `/record`）；配套原生 Kotlin Android 4x2 桌面小组件按退款设置展示当月支出、收入与 `+ 记一笔` 快捷入口 | 未开启提醒不索要系统通知权限；桌面小组件零三方依赖直读本地 SQLite，并尊重隐私隐藏金额设置（[app/reminders.tsx](app/reminders.tsx)、[plugins/with-android-quick-widget.js](plugins/with-android-quick-widget.js)） |
| 首启轻量引导与手势速查 | 首次启动展示 3 张核心卡片（本机数据与加密云备份、点击 `+` 开始记账、导入微信/支付宝账单），设置内置「手势与快捷技巧」完整速查页；记满 3 笔、账户数达到 3、单月记满 10 笔时按需出现一次性情景提示 | 共享单一数据源手势目录，首启与情景提示均持久化已读标记不再打扰（[app/gestures-guide.tsx](app/gestures-guide.tsx)、[src/features/onboarding/](src/features/onboarding/)） |

---

## 下载安装

前往 [GitHub Releases](https://github.com/zerobiubiu/ZeroTally/releases/latest) 下载正式签名的 Android 安装包与校验文件：

1. 下载最新 `ZeroTally-v<version>-android.apk`（默认包含 `arm64-v8a` 与 `x86_64` 双架构，开启 R8 压缩瘦身，体积约 `63.9 MB`）。
2. 可选：下载同目录下的 `.sha256` 文件核对安装包完整性：

```bash
sha256sum -c ZeroTally-v<version>-android.apk.sha256
```

3. 在 Android 设备上打开 APK 完成安装（首次侧载需在系统设置中允许安装未知来源应用）。

> 若设备此前安装的是早期 `v0.1.0` 调试签名版，请先在旧版「设置 -> 高级设置」中导出完整 JSON 备份，卸载旧版后再安装正式签名的 `v2.0.0` 并导入恢复。从 `v2.0.0` 起，后续所有正式版本均使用同一长期发布签名，支持直接原地覆盖升级。

---

## 本地开发与构建

### 技术栈与运行环境

| 类别 | 选型与要求 | 说明 |
| --- | --- | --- |
| 应用框架 | React Native `0.88.2` + Expo SDK `58` + Expo Router `58` + React `19.3` | 文件路由、手势导航与四项原生 Expo Config Plugin（[app.json](app.json)） |
| 语言与校验 | TypeScript `6` + ESLint `9` + Vitest `5` | 使用 Node 内置 `node:sqlite` 运行数据库、规则与服务层全量单测 |
| 本地存储与安全 | `expo-sqlite` + `expo-secure-store` + `expo-local-authentication` + `expo-screen-capture` + `expo-notifications` | 参数化 SQL 绑定、单一事务抽象与硬件加密凭据隔离（[src/db/types.ts](src/db/types.ts)） |
| 包管理器 | Bun `1.2+`（验证环境 `1.4.5`） | 通过 [bunfig.toml](bunfig.toml) 开启 `linker = "hoisted"` 适配 RN 与 CMake |
| 运行与构建环境 | Node.js `22+`（验证环境 `26`）；Android Studio / SDK + JDK `21` 或 `25` | 仅在本地打包 APK、生成 Keystore 或启动模拟器时需要 Android SDK 与 JDK |

### 安装、校验与正式签名打包

```bash
# 1. 安装依赖
bun install

# 2. 运行全量质量门禁（版本同步检查 + TypeScript + ESLint + Vitest 单测）
bun run verify

# 3. 启动 Expo 开发服务
bun run start

# 4. 首次在仓库外生成正式发布 Keystore（默认 ~/.zerotally-keys/，同步写入受忽略的 signing.local.json）
bun run keystore:init

# 5. 构建正式签名 Android Release APK（默认 arm64-v8a + x86_64，开启 R8 瘦身）
bun run build:apk

# 6. 仅构建主流真机 arm64-v8a 架构（包体更小）
bun run build:apk -- --abis arm64-v8a

# 7. 本机无正式 Keystore 时显式放行调试签名快速自测（严禁对外分发）
bun run build:apk -- --allow-debug-signing
```

本地构建完成后，APK 输出至 `android/app/build/outputs/apk/release/app-release.apk`。Windows 下解决 CMake / Ninja 路径长度限制的原生插件机制见 [plugins/with-windows-cmake-path-fix.js](plugins/with-windows-cmake-path-fix.js) 与排查记录 [docs/troubleshooting/0001-windows-android-apk-build.md](docs/troubleshooting/0001-windows-android-apk-build.md)。

---

## 系统架构与数据流

应用采用「按业务职责组织模块 + 薄路由入口 + 单一本地 SQLite 事务层」设计，使规则变更收敛在对应职责目录内。完整规则归属索引与用例导航见 [docs/architecture/overview.md](docs/architecture/overview.md)。

### 模块依赖边界

```mermaid
flowchart TD
  App["app/（Expo Router 路由壳）"] --> Core["核心业务：transactions / accounts / categories / quick-record"]
  App --> Insights["分析与备份：analytics / export / cloud-backup"]
  App --> Addons["可选扩展与系统：security / budgets / recurring / reimbursement / reminders / onboarding / settings"]
  App --> DbCtx["src/db/database-context"]

  Core --> Db["src/db/（SQLite Schema v12 与原子事务）"]
  Insights --> Core
  Insights --> Db
  Addons --> Core
  Addons --> Db

  Core --> Shared["src/shared/（金额分、日期、校验、原子 UI）"]
  Insights --> Shared
  Addons --> Shared
  Shared --> Theme["src/theme/（浅/深色语义令牌）"]
```

核心硬性约束：`accounts` 与 `categories` 互相独立且禁止反向依赖 `transactions`；`shared/` 禁止依赖 `features/` 或 `db/`；`app/` 路由文件禁止直连 SQL 或绕过服务层改余额。

### 记账原子事务数据流

```mermaid
sequenceDiagram
  participant User as 用户（app/record.tsx 或快捷/周期入口）
  participant Service as transactions/service.ts
  participant Rules as transactions/rules.ts
  participant SQLite as 本地 SQLite（withTransaction）
  participant Context as database-context

  User->>Service: 提交收支 / 转账 / 退款 / 还款 / 批量记账（金额为整数分）
  Service->>Rules: 校验参数并计算账户余额增量
  Service->>SQLite: 开启单一原子事务
  SQLite->>SQLite: 写入 / 更新 / 删除 transactions 记录
  SQLite->>SQLite: 原子更新关联账户 balance_cents
  SQLite-->>Service: 提交事务（任一步失败则整体回滚）
  Service-->>Context: notifyChange() 递增 revision
  Context-->>User: 明细、资产、分析页自动刷新并触发防抖云备份
```

### 目录结构速览

```text
ZeroTally/
├── app/                         # Expo Router 文件路由（主双 Tab 及 20+ 二级功能页）
├── src/
│   ├── db/                      # SqlExecutor 抽象、Schema v12 迁移、幂等种子与 Expo/Node 适配器
│   ├── features/
│   │   ├── transactions/        # 支出/收入/转账/退款/还款/调账/批量记账、分页懒加载与多维搜索
│   │   ├── accounts/            # 资产与负债账户管理、对账中心、净资产汇总、银行卡格式化与三重删除流
│   │   ├── statement-import/    # 微信/支付宝/银行账单本地解析、分类推荐、查重与批次撤销
│   │   ├── categories/          # 二级预设与自定义分类、拖拽排序、原子迁账与独立 JSON 迁移
│   │   ├── quick-record/        # 快捷半屏窗、扇形极速记账、长按微调与 3 秒圆环撤销
│   │   ├── analytics/           # 多周期分析、环比同比、消费洞察、分类展开与大额 Top 5
│   │   ├── currency/            # 基准货币、实时/手动汇率缓存与全局 CurrencyProvider
│   │   ├── export/              # Schema v9 JSON 备份、FNV-1a 校验、AES-256-GCM 备份保护与本机回滚点
│   │   ├── cloud-backup/        # WebDAV / Google Drive 多备份点并发快照、自动滚动同步与加密解锁
│   │   ├── security/            # 应用启动锁、生物识别、加盐 PIN、防截屏与金额隐私脱敏
│   │   ├── budgets/             # 设置可选月总/一级/二级预算、每日可用与跨月复盘
│   │   ├── recurring/           # 固定支出、弹性月薪、分段利率房贷、信用卡日历与现金流/订阅预测
│   │   ├── reimbursement/       # 设置可选待报销/已报销追踪与双口径核销
│   │   ├── reminders/           # 设置可选每日本地定时提醒调度与点击跳转
│   │   ├── onboarding/          # 首次启动轻量引导与手势快捷技巧目录
│   │   ├── settings/            # 侧边设置抽屉、复用设置面板、验证码清空弹窗与配置仓储
│   │   └── navigation/          # Expo Router 双页 Tab 规范化与共享顶栏抽屉上下文
│   ├── shared/                  # 金额分工具、日期工具、FNV-1a 校验、触觉反馈、原子 UI 与错误边界
│   └── theme/                   # 浅/深色语义令牌与 DESIGN.md 设计规范
├── assets/                      # 应用图标、Android 三层自适应图标与品牌矢量源图
├── plugins/                     # Expo Config Plugin（CMake 短路径、严格签名与 R8、原生 4x2 小组件、Android 安全加固）
├── scripts/                     # 版本一致性门禁、仓库外 Keystore 生成与本地 APK 构建脚本
├── .github/workflows/           # GitHub Actions CI 与严格签名 Release APK 自动发包流水线
└── docs/                        # 架构说明、技术决策、94 份演进变更记录、排查文档与预览资源
```

---

## 数据备份格式

备份导出由 [src/features/export/formatter.ts](src/features/export/formatter.ts) 实现，支持导出标准 2 空格缩进的完整 JSON 备份（Schema v9，含外观主题与白名单应用设置、账户六模板与账户信息（账期/利息/提醒等）、账户结算币种、三开关、二级分类、快捷模板、含退款/还款/手续费关联、对方字段、调账明细、交易币种/交易时汇率/折算基准币金额/跨币种对端金额的全量交易及 `fnv1a-64-v1` 校验指纹），支持跨版本兼容导入 Schema v1-v8，并额外支持分类树独立 JSON 导入导出（[src/features/categories/portability.ts](src/features/categories/portability.ts)）。多货币场景下，根字段 `currency` 表示导出时基准货币，`settings.appSettings` 同步保存 `base_currency`、`fx_rates_v1`、`fx_manual_rates_v1`；旧备份缺失币种时按 CNY、汇率 1、`baseAmountMinor = amountCents` 回填，导入校验退款同币种与跨币种对端金额关系。

开启「备份保护」后，导出与云端备份不再是明文 JSON，而是 `format: "zerotally-encrypted-backup"` 的紧凑加密信封（`version: 1`、`algorithm: "AES-256-GCM"`、`compression: "gzip"`、`kdf: PBKDF2-HMAC-SHA256` 100,000 次与随机盐、`nonce`、`ciphertext`、`tag`）；旧版明文 JSON 仍可直接导入。覆盖恢复与清空前会在本机保存回滚点，云备份在恢复/清空后自动抑制回传，避免旧数据或空账本覆盖历史备份。

<details>
<summary>展开查看完整账本 JSON（Schema v9）结构示例</summary>

文件默认命名为 `ZeroTally-YYYY-MM-DD.json`，每笔金额同时输出精确整数 `*Cents` 与两位小数展示字符串 `*Yuan`（导入恢复严格以 `*Cents` 为准）：

```json
{
  "schemaVersion": 9,
  "app": "ZeroTally",
  "kind": "full-backup",
  "currency": "CNY",
  "exportedAt": "2026-11-27T13:30:00.000Z",
  "integrity": {
    "algorithm": "fnv1a-64-v1",
    "checksum": "a1b2c3d4e5f60708"
  },
  "settings": {
    "themePreference": "system"
  },
  "summary": {
    "netWorthCents": 6485050,
    "netWorthYuan": "64850.50",
    "totalAssetsCents": 6720050,
    "totalAssetsYuan": "67200.50",
    "totalLiabilitiesCents": 235000,
    "totalLiabilitiesYuan": "2350.00",
    "accountCount": 5,
    "categoryCount": 82,
    "quickTemplateCount": 4,
    "transactionCount": 18
  },
  "accounts": [ ... ],
  "categories": [ ... ],
  "quickTemplates": [ ... ],
  "transactions": [
    {
      "id": "tx_01",
      "occurredOn": "2026-11-27",
      "type": "expense",
      "typeLabel": "支出",
      "amountCents": 3850,
      "amountYuan": "38.50",
      "currency": "CNY",
      "exchangeRate": 1,
      "baseAmountMinor": 3850,
      "toAmountMinor": null,
      "categoryId": "cat_exp_food",
      "categoryName": "餐饮美食",
      "parentCategoryName": null,
      "accountId": "acc_wechat",
      "accountName": "微信零钱",
      "toAccountId": null,
      "toAccountName": null,
      "refundOfId": null,
      "feeOfId": null,
      "cycleStatementDate": null,
      "counterparty": "",
      "adjustmentKind": null,
      "adjustmentDeltaCents": null,
      "balanceBeforeCents": null,
      "balanceAfterCents": null,
      "refundedCents": 0,
      "note": "午餐简餐",
      "createdAt": "2026-11-27T04:15:00.000Z",
      "updatedAt": "2026-11-27T04:15:00.000Z"
    }
  ]
}
```

> 示例节选；账户模板与账期等完整字段见 [docs/changes/0064-account-templates-billing-and-fees.md](docs/changes/0064-account-templates-billing-and-fees.md)。

</details>

---

## 自动构建与发布

仓库配置了两套最小权限 GitHub Actions 工作流：

- **持续校验（[.github/workflows/ci.yml](.github/workflows/ci.yml)）**：推送至 `main` 或发起 Pull Request 时运行 `bun install --frozen-lockfile` 与 `bun run verify`。
- **Release APK 自动发包（[.github/workflows/release-apk.yml](.github/workflows/release-apk.yml)）**：推送 `v*` 标签（如 `v2.16.0`）时，自动完成质量门禁、`expo prebuild`、严格正式签名门禁检查、R8 瘦身编译、`apksigner` 验签、生成 `.sha256` 校验文件，并按 [CHANGELOG.md](CHANGELOG.md) 对应版本节创建或更新 GitHub Release。

<details>
<summary>正式发布签名门禁配置（Tag 发布必需的 4 项 Actions Secrets）</summary>

`v*` 标签发版强制校验以下 4 项 Repository Secrets，缺失时主动拦截失败以杜绝误发调试签名包；仅在手动 `workflow_dispatch` 演练且显式勾选 `allow_debug_signing` 时才允许临时调试签名构建（不创建 Release）：

| Secret 名称 | 用途 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 正式 `.keystore` 文件的 Base64 编码内容（可由 `bun run keystore:init` 生成） |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore 仓库密码 |
| `ANDROID_KEY_ALIAS` | 签名密钥别名 |
| `ANDROID_KEY_PASSWORD` | 签名密钥密码 |

</details>

---

## 文档与开源协议

| 文档 | 内容说明 |
| --- | --- |
| [docs/README.md](docs/README.md) | 文档中心总索引与文档规范 |
| [docs/architecture/overview.md](docs/architecture/overview.md) | 系统架构、模块边界、核心规则权威归属与用例导航 |
| [src/theme/DESIGN.md](src/theme/DESIGN.md) | 色彩令牌、排版尺度与 WCAG 无障碍对比度规范 |
| [docs/troubleshooting/0001-windows-android-apk-build.md](docs/troubleshooting/0001-windows-android-apk-build.md) | Windows 本地构建 CMake / Ninja 路径限制排查记录 |
| [CHANGELOG.md](CHANGELOG.md) | 全量版本演进日志（`v0.1.0` 至今） |
| [AGENTS.md](AGENTS.md) | 仓库研发与版本发布规范 |

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue、提交 Pull Request 或基于源码自行二次构建。
