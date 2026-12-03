# 0074 修复底部弹窗输入框输入时画面反复闪烁

- **状态**：已执行
- **影响范围**：统一底部弹窗基座 `src/shared/ui/BottomSheet.tsx` 的软键盘避让逻辑；覆盖所有挂载于该基座且开启 `avoidKeyboard` 的 11 处弹窗、共 32 个输入框
- **生效版本**：v2.4.1（Android `versionCode: 52`）
- **前置 / 关联文档**：
  - [docs/changes/0071-full-audit-fixes-and-polish.md](0071-full-audit-fixes-and-polish.md)（v2.3.1 引入「按根容器实测高度动态切换 KeyboardAvoidingView behavior」的避让策略，即本次缺陷来源）
  - [docs/changes/0033-fix-expanded-bottom-sheet-swipe-down.md](0033-fix-expanded-bottom-sheet-swipe-down.md)（弹窗进场动画不依赖窗口高度的既有约定，本次沿用）

## 背景

用户反馈：在「记录退款」弹窗的退款金额输入框输入时画面反复闪烁；资产账户「修改图标」浮窗的搜索框输入时同样闪烁，并要求排查是否所有输入框都有此问题。

在 API 37（Android 17）模拟器上以现网 v2.4.0 Release 包复现：打开账户图标选择浮窗、聚焦搜索框并逐字输入，录屏拆帧（8 fps）后对浮窗顶缘上方固定区域做逐帧平均亮度统计，发现约 2.5 秒内亮度在「白色面板（≈232）」与「灰色遮罩（≈126）」之间**来回翻转 10 余次**才稳定——即浮窗在「全展开高度」与「键盘收缩高度」之间高频跳动，与用户描述的闪烁完全吻合。

### 根因

v2.3.1（0071）为兼容 Android `adjustResize` 引入了如下避让策略：

1. 在弹窗根容器上加 `onLayout` 实测高度 `rootHeight`；
2. 以 `osResizedDelta = windowHeight - rootHeight` 推断「系统是否已为键盘收缩窗口」；
3. 据此**动态切换** `KeyboardAvoidingView` 的 `behavior`（`effectiveKeyboardDelta > 0 ? 'padding' : undefined`）。

但 Android 15+（targetSdk 35+，本应用 targetSdk 36）强制边到边后，RN `Modal` 的 Dialog 窗口**本就不随软键盘收缩**（`adjustResize` 失效，键盘以 IME insets 覆盖）。此时 `rootHeight` 的变小并非系统收缩，而是 **KAV 自身 padding 挤压**所致。于是形成死循环：

```
加 padding → 根容器变矮 → osResizedDelta≈键盘高 → 误判系统已收缩
→ effectiveKeyboardDelta=0 → 撤 padding → 根容器变高 → 再加 padding → …
```

每两三帧一轮，浮窗高度与遮罩随之高频翻转，表现为「输入即闪烁」。该环存在于共享基座，故**所有**开启 `avoidKeyboard` 的弹窗输入框均受影响，而非个别输入框。

## 方案与实施

信号链单一化、消除反馈环（`src/shared/ui/BottomSheet.tsx`）：

1. **移除根容器 `onLayout` 实测高度**（`rootHeight` state 与 `content` 根 View 的 `onLayout`）及 `osResizedDelta` / `effectiveKeyboardDelta` 动态补偿——不再用「会被自身 padding 污染的容器高度」反推系统行为。
2. **`KeyboardAvoidingView` 恢复恒定 `behavior="padding"`**（iOS 原本即如此）。KAV 内部按「自身 frame 底边 − 键盘顶边」计算补高：窗口若真被系统收缩则自补 0，天然兼容新旧 Android，无需外部动态切换。
3. **键盘弹出时的面板夹紧高度改用「窗口高度 − 键盘高度」直接计算**：`keyboardSafeHeight = max(200, windowHeight - keyboardHeight - topInset - 18)`，与 KAV padding 后的可用空间精确吻合，单帧到位、无振荡。
4. 同步精简重挂载时的冗余键盘状态重置（关闭路径 `dismiss()` 与 `visible=false` 分支已负责清理）。

### 全量输入框排查结论

对全仓 37 处 `TextInput`、24 类宿主容器逐一归类：

- **受本缺陷影响、由本次基座修复统一覆盖（11 弹窗 / 32 输入框）**：退款弹窗（金额+备注 2）、账户图标搜索（1）、账单多维搜索（2）、预算管理（1）、隐私安全中心 PIN（2）、WebDAV 配置（5）、Google Drive 配置（3）、房贷提前还款（2）、周期账单编辑（10）、工资入账（3）、报销核销（1）。
- **本就无反馈环、不受影响**：自带独立避让且「测量点与加 padding 为同一 View」的分类编辑弹窗（2）；页面级固定 `keyboardVerticalOffset` 的恒定 padding 避让——账户表单（14）、记一笔（对方/备注 2）、还款（1）、批量记账（1）、快捷模板编辑、删除账户确认（1）、清空账本确认（1）。
- **页面级无避让但无反馈环**：提醒文案（1）、账单搜索主页关键词（1）——不存在 KAV+实测高度的组合，不会振荡（键盘遮挡属另一议题，不在本次范围）。

### 改动文件清单

- `src/shared/ui/BottomSheet.tsx`
- `package.json`、`app.json`（版本 2.4.0→2.4.1、versionCode 51→52）
- `CHANGELOG.md`
- `docs/changes/0074-fix-bottom-sheet-keyboard-flicker.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK Build-Tools 37.0.0、Android Studio JBR、`signing.local.json`（Alias `zerotally-release`）；验证设备为 API 37（Android 17）x86_64 模拟器 `Medium_Phone_API_37.0`（1080×2400），与用户真机 HONOR BRT-AN00（Android 17）同 API 级别；全程仅操作模拟器，未触碰真机。
- **验证命令与实际输出**：
  1. `bun run verify`：
     - `check:version`：通过（`v2.4.1`）
     - `tsc --noEmit`：0 错误
     - `eslint .`：0 错误、0 警告
     - `vitest run`：**56 个测试文件、329 项单元测试全部通过**
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：
     - `BUILD SUCCESSFUL in 4m 47s`（R8 压缩与资源瘦身生效）
     - 产物：`android/app/build/outputs/apk/release/app-release.apk`，`65,892,886` 字节（62.84 MB）
     - SHA-256：`1e22a35d1b000d90b11bf6ff1d9d2988a520a8636da7c2d8705e77907cc52542`
  3. `aapt2 dump badging`：`package='com.keepaccounts.app'`、`versionCode='52'`、`versionName='2.4.1'`、`application-label='ZeroTally'`、`targetSdkVersion='36'`、`native-code='arm64-v8a' 'x86_64'`
  4. `apksigner verify --verbose --print-certs`：`Verifies`（APK Signature Scheme v2 = `true`，1 个正式签名者 `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，RSA 2048，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`）
  5. **闪烁量化对比（模拟器录屏 → ffmpeg 8 fps 拆帧 → 浮窗顶缘上方固定区域逐帧平均亮度，相邻帧跳变 >40 记一次翻转）**：
     - 修复前 v2.4.0：输入搜索词期间翻转 **10+ 次**（亮度 232↔126 高频交替，约 2.5 秒）
     - 修复后 v2.4.1：同路径同操作翻转 **0 次**（亮度仅随搜索结果增减平滑变化），浮窗稳定停于键盘上方
- **验证结论**：静态门禁、329 项单测、正式签名 Release APK 打包与签名校验全部通过；共享基座修复后代表性受影响弹窗（账户图标搜索，expandable + avoidKeyboard）输入过程零振荡，闪烁消除。
- **已知限制**：退款弹窗与图标搜索共用同一基座同一段被修复代码，根因分析确认其振荡机制一致；但模拟器经 adb 注入对「可滚动主体内 TextInput」（退款金额框）的聚焦不稳定，未能在模拟器上单独录到退款框输入画面，建议用户在真机安装 v2.4.1 后重点复核退款金额输入。

## 后续验证建议

1. 真机安装 `app-release.apk`（v2.4.1），打开任意支出明细 → 退款，在退款金额框连续输入/删除数字，确认画面不再闪烁、浮窗稳定停于键盘上方；
2. 资产 → 编辑账户 → 更换图标，在搜索框连续输入银行/App 名，确认无闪烁且搜索结果正常刷新；
3. 抽查账单搜索筛选、预算编辑、安全中心 PIN、WebDAV/Google Drive 配置、周期账单编辑等其余开启键盘避让的弹窗输入，确认均无闪烁。
