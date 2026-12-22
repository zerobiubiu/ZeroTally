# 0133 - v2.28.3 独立信用还款页 UI 重构（免滚动紧凑布局 + 标准光标定位）

- **状态**：已执行
- **生效版本**：v2.28.3（Android versionCode 109）
- **影响范围**：信用/负债还款页面 `app/repayment.tsx`、新增 `useRepaymentForm.ts` / `RepaymentBillCard.tsx` / `RepaymentInputsCard.tsx`，移除旧 `RepaymentRouteStage.tsx` 与 `RepaymentFeeSheet.tsx`，同步 `onboarding/rules.ts`、`README.md`、`docs/architecture/overview.md`；不涉及数据库 Schema（v12）、备份格式（v9）、`RecordKeypad` 或还款事务规则
- **前置与替代文档**：前置 [0130-multi-currency-and-exchange-rates.md](0130-multi-currency-and-exchange-rates.md)、[0132-credit-repayment-ui-polish.md](0132-credit-repayment-ui-polish.md)（本文替代 `0132` 的转账式双卡流向与手续费二级弹窗方案）

## 背景

在移除转账式双卡、重复付款账户行与手续费二级弹窗后，用户进一步指出两个明确体验问题：

1. **占位态光标位置错误**：输入框为空、展示默认值占位或「无手续费」时，点击聚焦的竖线光标出现在占位字符右侧末端，容易让占位内容误读为已输入文本。
2. **短屏仍需滚动才能看全**：上方单列两行卡片叠加独立辅助提示行后高度约 173dp，加上账单卡 `还款后` 独占一行，在 `1080×1920` 等短屏下 `手续费` 行落入可滚区域裁切。

## 方案

1. **目标账单卡压缩为单行主视觉（`RepaymentBillCard`）**：
   - 左侧 36×36 图标（全彩品牌图标满幅去壳）+ 账户名 + 币种/账期日；右侧紧邻展示 `待还 ¥X` 与下方 `全额还清` 胶囊 / `还后待还 ¥Y`，省去独立 `还款后` 行约 43dp 高度。
   - 跨币种时仅按需追加 34dp 折算扣款行（可点按修改汇率）。
   - 分段模式切换（全额还款 / 按账期还款 / 提前还款）收敛至 `36dp`；「按账期还款」展开 `44dp` 紧凑两行居中切期条（左右箭头 40×40 + `hitSlop=4` 满足热区）。
2. **「本次还款 | 手续费」并排双输入卡与标准闪烁光标（`RepaymentInputsCard`）**：
   - 左栏 `本次还款`（`flex: 1.25`）、右栏 `手续费`（`flex: 1`，默认「无手续费」）；选择「无账户支出」时左栏自动占满全宽，高度恒定不跳动。
   - **标准光标定位**：新增 `InputCaret`（遵循 `useReducedMotion` 降级常亮）：字段为空展示占位文本且聚焦时，竖线置于占位文字**左侧头部**；已有真实输入字符且聚焦时，竖线置于文本**右侧末端**。
   - 辅助提示（`留空全额` / `另计支出` / `= ¥5.00` / `不能为负`）收敛至固定高度标签行右侧，输入算式或切换焦点过程高度零跳变；值点击区与清除 `×` 按钮保持兄弟 `Pressable` 结构，防止无障碍焦点吞没。
3. **底部完整保留「记一笔」同款 `RecordKeypad`**：
   - 左侧备注、右侧当前聚焦金额（还款金额或手续费，各自带币种精度、留空提示与算式求值）、键盘上方横滑付款账户条（首位「无账户支出」，支持上滑 Dock Bloom 展开至 3 列网格）、右侧固定日期按钮与 4×4 计算键盘。
   - 顶栏收敛为 `5dp/1dp` 抓手行 + `44dp` 标题栏；`scrollContent` 上下内边距 `10dp`、卡间 `gap: 8dp`，常规模式上方总高仅约 `218dp`（含按账期切期条约 `270dp`），常规屏与 `1080×1920` 短屏均无需上下滑动即可看全貌。
4. **代码收敛与宽屏适配**：
   - 表单状态、汇率换算、校验、保存与删除下沉至 `useRepaymentForm.ts`，全部还款相关文件均低于 550 行（消除既有 `max-lines` 告警），并补充宽屏 `680dp` 限宽与空目标态。

## 实施（改动文件清单）

- 新增：
  - [src/features/transactions/components/useRepaymentForm.ts](../../src/features/transactions/components/useRepaymentForm.ts)
  - [src/features/transactions/components/RepaymentBillCard.tsx](../../src/features/transactions/components/RepaymentBillCard.tsx)
  - [src/features/transactions/components/RepaymentInputsCard.tsx](../../src/features/transactions/components/RepaymentInputsCard.tsx)
- 移除：`src/features/transactions/components/RepaymentRouteStage.tsx`、`src/features/transactions/components/RepaymentFeeSheet.tsx`（均仅由 `app/repayment.tsx` 引用）。
- 修改：
  - [app/repayment.tsx](../../app/repayment.tsx)
  - [src/features/onboarding/rules.ts](../../src/features/onboarding/rules.ts)
  - [README.md](../../README.md)、[CHANGELOG.md](../../CHANGELOG.md)、[package.json](../../package.json)、[app.json](../../app.json)（v2.28.3 / versionCode 109）
  - [docs/architecture/overview.md](../architecture/overview.md)、[docs/README.md](../README.md)、[docs/changes/README.md](README.md)

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 17 / x86_64 / `1080×2400`、`density 420`，serial `emulator-5584`）；正式签名配置 `signing.local.json`。
- **验证命令与实际输出**：
  - `bun run verify`：通过（退出码 0，包含 `InputCaret` 原生 530ms 方波闪动优化后的最终代码）——`版本校验通过：v2.28.3（versionCode=109；README 已同步；SQLite Schema v12，备份格式 v9）`；`tsc --noEmit` 0 错误；`eslint .` 0 错误 / 3 个既有 `max-lines` 告警（`app/record.tsx` 768 行、`app/reimbursements.tsx` 558 行、`RecurringEditorFields.tsx` 552 行；原 `app/repayment.tsx` 与 `RepaymentRouteStage.tsx` 告警已消除）；`vitest run` 89 个测试文件 / 466 个用例全通过（3.36s）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功（Gradle `BUILD SUCCESSFUL in 3m 16s`），最终产物 `android/app/build/outputs/apk/release/app-release.apk`（67,169,182 字节，约 64.06 MB）。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='109' versionName='2.28.3'`、`targetSdkVersion:'36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过；证书 DN `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `Get-FileHash -Algorithm SHA256`：`AB14D283B47B3D423608207D4FA860A560E80013C084AA614321A5859AFDB8B0`。
  - **隔离模拟器实测（最终 Release APK，`pm clear` 全新安装）**：
    - `InputCaret` 持续执行原生 530ms 方波闪动，`uiautomator dump` 在停留于还款页时因 `waitForIdle` 检测不到 1s 无动画窗口而跳过 dump（退出还款页后 `uiautomator dump` 立即恢复正常）；`Agent_ATD_37` 无头实例 `screencap` 为黑屏（15KB）。
    - 按 `StyleSheet` 精确布局预算计算并实机点击验证：目标坐标 `(805, 663)` 精准命中右栏 `手续费` 内联输入框，随后在底部 `RecordKeypad` 直接输入 `2+3` 并点按 `保存还款`（`937, 2314`），返回账户详情后 `信用卡` 归零为 **`暂无欠款 ¥0.00`**，资产页 `钱包` 扣为 **`已透支 -¥1,005.00`**，流水记录 `还款 · 信用卡，20:33，+¥1,000.00，钱包 → 信用卡`。
    - 布局高度估算：顶栏下方至 `RecordKeypad` 顶部可用高在 `1080×1920` 短屏为 `~315dp`（`1080×2400` 约 `~498dp`）；当前上方区（`pad 10+10` + `RepaymentBillCard ~66dp` + `gap 8` + `SegmentedControl 36dp` + `gap 8` + `RepaymentInputsCard ~84dp`）常规模式合计约 **`222dp`**，含 `按账期` 切期条（`+52dp`）约 **`274dp`**，含跨币种折算行（`+34dp`）约 **`308dp`**，常规与短屏均无需上下滑动即可一眼看全。
    - 验证后仅执行 `adb -s emulator-5584 emu kill` 关闭隔离实例（未触碰 `ZV_Review` 或真机）。
- **验证结论**：通过；并排双输入坐标精准、手续费 `2+3` 算式保存与余额联动准确，代码结构与光标渲染分支清晰（空值聚焦置于占位左侧头部，有值聚焦置于已输入文本右侧末端）。
- **已知限制**：因 `Agent_ATD_37` 无头实例无像素截图且 `530ms` 闪动光标使 `uiautomator waitForIdle` 超时，本轮未抓取还款页最终控件 XML 与像素截图；请用户在真机上直接目视确认光标闪烁效果、深色模式、跨币种行及 `1080×1920` / 1.3× 字号免滚动表现。

## 后续验证建议

1. 在真机核查深色模式、跨币种还款、超长账户名与 1.3× 字体放大下的并排双输入视觉效果。
2. 实测编辑带手续费及跨币种历史还款记录，确认回显、内联修改与删除链路完整。
