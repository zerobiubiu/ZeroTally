# 展开网格卡片显式高度约束（防选中卡门板裁切）

- **状态**：已执行
- **生效版本**：v2.23.14（Android versionCode 94）
- **影响范围**：展开层门板卡片与锚定首行卡片高度样式；其余布局、状态机与卡片视觉不变
- **前置 / 替代文档**：补充 `docs/changes/0117-unify-expanded-grid-card-style.md`

## 背景

v2.23.13 统一卡片样式时移除了展开层卡片的显式高度覆盖，让卡片按固有高度布局。但收起态选中卡因 2dp 选中描边与 4dp 内边距，实测高度约 `125px ≈ 47.6dp`（未选中 `121px ≈ 46.1dp`），高于网格固定行槽 `46dp`；门板容器设置 `overflow: 'hidden'`，处于门板最后一行且为选中态的卡片存在底边被裁切的风险。

## 方案

- 门板卡片 `renderCard` 样式恢复显式 `height: card.target.height`（46dp），保证卡片严格落在门板行槽与 `doorHeight` 之内，不被门板裁切。
- 锚定首行卡片样式显式 `height: '100%'`，跟随外层 `Animated.View` 的 `height: hop(card.source.height, card.target.height)` 插值高度，在收起起点保持实测原高、展开终点收敛到 46dp。
- 不改动 `ACCOUNT_CARD_HEIGHT = 46`、门板铰链公式与状态机；卡片仍复用 `RecordKeypadAccountCard` 与 `getAccountChipColors`。

## 实施（改动文件清单）

- `src/features/transactions/components/RecordAccountExpandOverlay.tsx`：门板卡与锚定卡显式高度约束。
- `package.json`、`app.json`、`README.md`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`：版本 v2.23.14 / versionCode 94 与说明同步。

## 执行验证记录

- **执行环境**：Windows 10.0.26300 x64；Bun 1.4.5。
- **验证命令与实际输出**
  - `bun run verify`：`版本校验通过：v2.23.14（versionCode=94；README 已同步；SQLite Schema v11，备份格式 v8）`；`tsc --noEmit`、`eslint .` 0 错误；Vitest `85` 文件 / `433` 用例全部通过。
  - `rm -f android/app/build/outputs/apk/release/app-release.apk && bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 53s`；`app-release.apk` 63.95 MB（`67061306` 字节）。
  - 产物校验：`aapt2 dump badging` → `package: name='com.keepaccounts.app' versionCode='94' versionName='2.23.14'`、`minSdkVersion:'24'`、`targetSdkVersion:'36'`、`application-label:'ZeroTally'`；`apksigner.jar verify` → `Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`、`V2 Signer: certificate SHA-256 digest: 2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`；SHA-256 `126bd1a4696d0c906f89411727db7e3c99ad7fc8a14467535d6d00c295ff9909`。
  - 模拟器实装冒烟（`Agent_ATD_37`，端口 5584，只读无头静音；4 个测试账户）：上滑展开后标题「选择账户」`[466,1476][614,1523]`；网格卡片 `钱包 [32,1544][357,1665]`、`BankA [378,1544][703,1665]`、`BankB [724,1544][1049,1665]`、`BankC [32,1686][357,1807]`，全部高 `121px ≈ 46.1dp`，处于行槽与门板高度范围内，布局无回归。
- **已知限制**：`Agent_ATD_37` 无头模拟器 `screencap` 全黑，裁切修复以尺寸约束与实际 UI 边界取证为准。
