# 底栏选中态与主操作分开

- **状态**：已执行
- **生效版本**：v2.21.0（Android versionCode 71）
- **影响范围**：主界面底栏（明细 / 资产 / 记一笔）
- **前置文档**：`docs/design/0002-ux-interaction-guardrails.md`、`docs/changes/0092-bottom-bar-ui-ux-optimization.md`

## 背景

底栏同时用饱和绿色表示两件不同的事：当前所在的 Tab，以及居中的「记一笔」。选中标记只是图标后面一块 48×28 的短胶囊，文字落在胶囊外面，而且和主按钮共用 `action` 色。主按钮外圈还有一圈 1px 描边，和绿色圆钮自己的投影叠在一起。

底栏高度、双 Tab、凸起主按钮、一次性上滑箭头，以及点按 / 长按 / 上滑 / 横滑都已在护栏里固定，这次不改这些结构。

## 方案

- 选中 Tab 的浅色块同时包住图标和文字。文字用正文色并加粗，图标改为实心并保留主色。未选中仍是线框图标加弱化文字。这样「当前在哪一页」不靠和主按钮一样的绿字来认。
- 「+」和「记一笔」继续使用饱和绿色，作为这一屏唯一的主操作。
- 去掉主按钮外圈的发丝描边。外圈仍用与底栏相同的表面色，用来把圆钮从页面内容里托出来；投影只留在绿色圆钮上。
- 不改变 `TAB_BAR_BODY_HEIGHT`、主按钮尺寸、`TAB_FAB_PROTRUSION`、径向菜单热区和一次性箭头动画。

## 实施

- `src/features/navigation/components/SwipeTabsChrome.tsx`
- `package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`

手势说明未改：点按、长按、上滑、横滑的动作和文案都没有变。

## 执行验证记录

- **执行环境**：Windows，bun，Android SDK build-tools 37.0.0，Android Studio JBR。
- **验证命令与实际输出**：
  - `bun run verify`：版本校验通过 v2.21.0（versionCode=71；SQLite Schema v11，备份格式 v8）；`tsc --noEmit`、`eslint .` 通过；Vitest 83 个文件、415 项测试通过。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 5m 34s`。
  - `aapt2 dump badging`：`package: versionCode='71' versionName='2.21.0'`；`application-label:'ZeroTally'`；`native-code: 'arm64-v8a' 'x86_64'`。
  - `apksigner verify --print-certs`：退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`，67,036,914 字节；SHA-256 `251ab95d3d278d8e09cc0a0c08d5a2e68acf149c558bd49d4123eff8b778f878`。
- **验证结论**：版本、类型、静态检查、单元测试与 Release 签名包通过。本轮没有在模拟器里点按底栏确认选中块的视觉效果。
- **已知限制**：系统字体放到 1.25 倍时，Tab 文字行高固定 16，仍限制在 54dp 的底栏高度内。
