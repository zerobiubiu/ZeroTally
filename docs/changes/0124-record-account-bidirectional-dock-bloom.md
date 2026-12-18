# 记一笔账户选择重构为双向 Dock Bloom（上滑抬升 · 双向原地撑满全输入区）

- **状态**：已执行
- **生效版本**：v2.25.0（Android versionCode 100）
- **影响范围**：记一笔、负债还款页、快捷模板编辑器共用的账户选择交互与主题令牌
- **前置 / 替代文档**：替代 `docs/changes/0123-record-account-tray-container-bloom.md` 的下拉局部托盘方案；交互与动效参数以 `C:\Users\root\Downloads\bidirectional_dock_bloom.html` 为参照

## 背景

上一版「下拉拽开 · 局部托盘撑大」只能覆盖键盘区，备注金额栏仅微降透明度，收起态带浅灰托盘且采用先宽后高的局部生长；本次要求彻底切换为**上滑抬升 · 双向原地撑满全输入区（Bidirectional Dock Bloom）**：收起态直接是白卡横滑条，展开容器从横滑条矩形向上、右、下三向撑满整个底部输入区（顶边贴分类区下方 1px 分割线，底边到安全区，圆角 14→0），并按参考原型 1:1 对齐弹簧、手势阈值、退场区间、行错峰与配色层次。

## 方案

1. **彻底清理旧方案**
   - 删除 `RecordAccountTray.tsx`、`RecordAccountTrayCard.tsx` 及旧 `ACCOUNT_TRAY_*` 常量、`easeOutCubic` 过渡、下拉局部托盘逻辑、3D 仓库门/动态首行/海浪幕布/标题栏残留。
   - 重写 `record-account-expand-rules.ts`、单测、`useRecordAccountGridExpansion.ts` 与叠加层组件；保留紧凑左图右文零截断卡片与 Android 键盘离屏防灰框机制。
2. **原型参数 1:1**
   - 弹簧 `stiffness 190 / damping 25 / mass 1 / overshootClamping`；方向锁 8dp、拖拽行程 175dp、松手速度 ±420、进度阈值 0.32、减弱动态效果 140ms timing；松手带入 `clamp(-vy/175,-6,6)` 初始速度。
   - 全部过渡进度采用线性 clamp（不再叠加 easeOutCubic），由手势/弹簧提供物理缓动。
   - 收起态上滑 ≥8dp 锁定展开（横向 8dp 交还横向 ScrollView）；展开态向下拖动 ≥8dp 跟手回缩，网格已滚动时交还原生 ScrollView。
3. **ExpandDockShell 双向几何**
   - 单一进度 `p∈[0,1]`：`pW=clamp(p/0.45)`；`top=stripTop*(1-p)`、`left=12*(1-pW)`、`width=collapsedW+(dockW-collapsedW)*pW`、`height=60+(dockH-60)*p`、`radius=14*(1-p)`；底色 `p≤0.25` 线性显影。
   - 外层 `ExpandDockShell` 显式 `collapsable={false}` + `overflow:'hidden'`，仅动画上述布局属性；内层 `ExpandInnerFixed` 固定 `dockWidth/dockHeight`，用 `translateX=-left` 抵消左移，内部 3 列网格全程零换行重排。
4. **第 1 行衔接与行错峰**
   - 收起横滑 `scrollX<=2dp`：叠加层直接以固定顺序首行原位承接，第 3 张卡 `p∈[0.08,0.35]` 从 0.65 柔和显影到 1。
   - `scrollX>2dp`：按快照偏移渲染镜像层，`p∈[0,0.22]` 线性淡出并上移 -6dp；固定首行 `p∈[0.10,0.38]` 线性淡入。
   - 第 2/3/4+ 行窗口 `[0.12,0.56] / [0.24,0.72] / [0.36,0.90]`：`translateY +16→0`、`scale 0.96→1`、`opacity 0→1`；网格顶部内边距 `0→14dp` 随 p 增长。
   - ExpandDockShell 内叠加右缘 28dp 羽化遮罩（gradient `transparent→surface`，`p≤0.20` 保持不透明，`p∈[0.20,0.32]` 线性淡出到 0）：与收起态右内壁无缝衔接，柔化第 3 张卡在壳右缘的裁切并消除文字硬切帧，横滑交叉淡变的镜像层同样受遮罩保护。
5. **下层退场与视觉分离**
   - 备注/金额：`p∈[0,0.26]` 线性 `translateY 0→-10dp`、`opacity 1→0`；「今天」`p∈[0,0.22]` 线性 `scale 1→0.90` 淡出；数字键盘 `p∈[0,0.32]` 线性 `scale 1→0.96` 淡出，包装容器开启 `needsOffscreenAlphaCompositing`、过渡期 `renderToHardwareTextureAndroid` 与键帽 `elevation=0`。
   - 卡片 60dp 高、12dp 圆角、1px 清晰描边 + 纯白底（暗色主题抬升底），选中态薄荷绿底 + 1.5px 墨绿描边与绿色金额；网格 12dp 水平边距、8dp 列距、10dp 行距、14dp 上下内边距；390dp 屏宽下卡宽约 116.7dp，5 字名称与 7 位余额零截断。
   - 「今天」按钮更新为 64×60dp 圆角 12dp，使用独立主题底色/描边令牌。
6. **多路径收起与宿主联动**
   - 点选账户 70ms 后自动弹簧收起并滚回横滑条视野；点顶部分类区仅拦截收起不切分类；Android 返回键仅收起不退出页面；宿主页（记一笔、还款页、快捷模板）保留展开态顶区遮罩。
   - 清理旧 0123 文档的并行残留：`RecordAccountDockBloom`、`RecordAccountDockGridRows`、`RecordAccountDockMirror`、`RecordAccountDockCard` 拆分文件；同步首启手势攻略、README、架构概述、设计护栏与索引。

## 改动文件清单

- 新增：`src/features/transactions/components/RecordAccountDockBloom.tsx`、`RecordAccountDockGridRows.tsx`、`RecordAccountDockMirror.tsx`、`RecordAccountDockCard.tsx`、`docs/changes/0124-record-account-bidirectional-dock-bloom.md`
- 重写：`record-account-expand-rules.ts`、`record-account-expand-rules.test.ts`、`useRecordAccountGridExpansion.ts`、`RecordKeypad.tsx`
- 更新：`RecordKeypadAccountCard.tsx`、`RecordKeypadTodayCard.tsx`、`src/theme/tokens.ts`、`src/theme/tokens.test.ts`、`src/theme/design-tokens.json`、`src/features/onboarding/rules.ts`
- 删除：`RecordAccountTray.tsx`、`RecordAccountTrayCard.tsx`
- 版本与文档：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/architecture/overview.md`、`docs/design/0002-ux-interaction-guardrails.md`

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android 模拟器 AVD `ZeroTallyShot`（Android 37，1080×2400，420dpi，`-no-window -no-audio -read-only`）。
- **验证命令与结果**
  - `bun run verify`：通过（v2.25.0 版本校验、tsc、eslint 0 错 0 警、Vitest 85 文件 / 437 用例全绿）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：Release APK 构建成功，aapt2/apksigner/SHA-256 校验通过（终验记录见交付）。
- **模拟器实拍取证**（11 个账户 4 行网格）
  - 收起态：60dp 白卡 + 1px 清晰描边 + 12dp 圆角，选中态薄荷绿，右内壁 28dp 羽化渐变，右侧 64×60dp「今天」按钮；横向拖动正常滚动且不误触展开。
  - 上滑慢拖中间帧：底层备注/金额栏上移淡出、今天与数字键盘原地缩放淡出且无灰框透底；ExpandDockShell 顶/右/下三向撑大、圆角渐平；首行上移衔接、第 2~4 行错峰微上浮淡入；壳右缘 28dp 羽化遮罩与收起态右内壁衔接，第 3 卡文字/边缘柔和过渡无垂直硬切。
  - 展开稳态：100% 覆盖整个底部输入区至安全区，顶边贴平直 1px 分割线；浅冷灰 `#F2F4F7` 底色 + 白卡 + `#E4E8EE` 描边层次清晰；11 个账户 3 列 4 行全部完整展示、无省略号、无标题/抓手/叉号/添加占位卡。
  - 横滑后展开：原偏移镜像与固定首行交叉淡变正常，顺序固定不重排。
  - 下滑回缩：向下拖动跟手回缩并可松手收起，不触发页面/弹窗下滑关闭。
  - 点选账户：点击 BankJ 后 70ms 自动收起且选中项滚入横滑条右侧可见视野。
  - 其他路径：展开态点击顶部分类区仅收起且 堂食外卖 仍为选中分类；返回键仅收起保留记一笔；「今天」按钮正常打开日期选择；深色模式收起态/展开态配色与描边层次正常无串色。
- **验证结论**：双向 Dock Bloom 重构替代上一版局部托盘后，编译、Lint、单测、浅/深色实拍与关键交互路径全部通过。
- **已知限制**：还款页与快捷模板编辑器共用 `RecordKeypad` 与同一套规则，本次通过静态检查与共享组件复用保证，未在模拟器逐页实拍；极长账户列表（超过一屏）纵向滚动的手势归属由纯规则与代码路径覆盖，未构造 13+ 账户实拍。

## 后续验证建议

- 在真机高刷屏录制慢速上滑/中途打断反向拖动，核对弹簧手感与参考原型一致。
- 构造 13+ 账户验证展开态内部纵向滚动与顶部下滑收起的衔接。
- 在还款页与快捷模板编辑器各做一次上滑展开/下滑收起与选卡滚入视野冒烟。
