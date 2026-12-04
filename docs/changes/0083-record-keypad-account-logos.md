# 0083 记一笔账户卡增加紧凑 logo

- **状态**：已执行
- **影响范围**：`RecordKeypad` 横向账户条（记一笔、批量记账、快捷卡片等复用方）
- **生效版本**：v2.11.0（Android `versionCode: 60`）
- **前置 / 关联文档**：
  - [docs/changes/0081-category-editor-scheme-a.md](0081-category-editor-scheme-a.md)（同轮 UI 细化）

## 背景

记一笔的账户卡只有名称与余额，银行/支付 App 账户较多时靠文字辨认慢。用户选定「方案 1：22px 左标紧凑卡」：增加 logo，但不增加卡片高度。

## 方案与实施

- `RecordKeypad` 账户卡：
  - 全彩品牌图标（`isFullColorBrandIconName`）直接以 22px 渲染 `AppIcon`；
  - 线框/通用图标放入 22px 圆角方块，底色为账户颜色的 12% 透明，图标使用账户颜色；
  - 名称 + 余额仍在右侧两列，卡片高度保持 46；
  - 宽度 `minWidth 88→112`、`maxWidth 152→164`，选中态左右内边距 10/11→8/9；
  - 还款模式首位特殊项「无账户支出」同步改为 22px 中性图标 + 两行文本，避免横向 row 后 label/caption 并排错位。
  - 转账对端角标、选中高亮、自动滚入视野与边缘渐变遮罩逻辑不变。
- 该组件被记一笔、批量记账、快捷卡片、平账/周期账单等复用，全部同步生效。

### 改动文件清单

- `src/features/transactions/components/RecordKeypad.tsx`
- `package.json`、`app.json`（版本 2.11.0 / versionCode 60）
- `CHANGELOG.md`
- `docs/changes/0083-record-keypad-account-logos.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK、无头模拟器 `Medium_Phone_API_37.0`。
- **验证命令与实际输出**：
  1. `bun run typecheck`：0 错误；
  2. `bun run lint`：0 警告；
  3. `bun run verify`：版本校验 v2.11.0 通过、tsc 0 错误、eslint 0 警告、57 个文件 / 333 条用例全部通过；
  4. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 32s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`66,228,322` 字节 / 63.16 MB），SHA-256 `28a582cd22fa659bb061778ff1dc204ee0a1a83a361f6936ab700a9f6af1ce92`；
  5. 无头模拟器 `Medium_Phone_API_37.0` 实测：记一笔账户条「钱包 / 储蓄卡」均显示 22px logo，卡片高度保持 46，名称/余额两行，选中态与滚动正常；
  6. `aapt2 dump badging`：`versionCode='60'`、`versionName='2.11.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`。
- **验证结论**：方案 1 已落地，账户 logo 可见且未增加卡片高度；复用账户条的入口同步生效。
- **已知限制**：22px 下部分复杂银行徽标细节有限，但轮廓可辨；如需更清楚可选 30px 方案（高度 50）。

## 后续验证建议

1. 记一笔页确认账户卡 logo、名称、余额、选中态正常；
2. 横向滚动确认边缘渐变与自动滚入选中的账户；
3. 转账场景确认对端「转出/转入」角标仍显示。