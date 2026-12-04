# 0078 分类图标接入五个新图标族，目录扩至 610+

- **状态**：已执行
- **影响范围**：分类新增/编辑浮窗的图标选择器（`src/shared/ui/icon-catalog.ts`、`src/shared/ui/icon-catalog.test.ts`）
- **生效版本**：v2.6.0（Android `versionCode: 55`）
- **前置 / 关联文档**：
  - [docs/changes/0077-category-icon-catalog-expansion.md](0077-category-icon-catalog-expansion.md)（MCI 单族扩容至 494 项）

## 背景

用户希望不止沿用 MaterialCommunityIcons 单一家族，而是把更多可用图标包接进分类图标选择器。调研后确认：项目依赖的 `@expo/vector-icons` 已随包内置 Feather、FontAwesome 6 Free、Material Icons、Ant Design、Fontisto 五族字体与 glyphmap，且 `AppIcon` 早已支持 `feather:` / `fa6:` / `mi:` / `ant:` / `fi:` 前缀，只是分类目录此前基本未使用。因此可在**零新增依赖、零新增字体资源**的前提下引入五个图标族。

外部独立 SVG 图标库的调研结果（本次未安装）：

| 图标库 | 许可 | 规模 | npm 未压缩体积 | 说明 |
|---|---|---|---|---|
| lucide-react-native | ISC | 1,800+ 轮廓 | ≈27 MB | 2px 描边、风格统一，需新增依赖并逐枚静态注册 |
| @tabler/icons-react-native | MIT | 6,100+ 轮廓 | ≈19 MB | 规模最大，需新增依赖 |
| phosphor-react-native | MIT | 9,000+（多字重） | ≈24 MB | 字重体系复杂，需新增依赖 |
| react-native-heroicons | MIT | 316/风格 | ≈3 MB | 规模小，收益有限 |

## 方案与实施

- 在 12 个非品牌主题分组中补入 118 枚图标，来源族与数量：
  - Feather 25 枚（纯线条，风格最接近现有选型）；
  - FontAwesome 6 Free 31 枚（实心符号）；
  - Material Icons 25 枚（实心符号）；
  - Ant Design 21 枚（混合）；
  - Fontisto 16 枚（细线/品牌混合）。
- 每枚图标先校验 `glyphmap` 存在、与既有目录无重复，再写入对应主题分组；`AppIcon` 已有前缀路由，无需改渲染层。
- 为 118 枚新图标全部补 `GENERIC_ICON_LABELS` 中文展示名，保证中文搜索与无障碍朗读可用。
- 目录规模：13 组共 612 项；门禁由 490+ 提升至 610+，头注释、README 与架构概览同步。
- 未新增 npm 依赖、未修改 `bun.lock`、未新增字体资产；五族字体本就随 `@expo/vector-icons` 打进 APK。

### 改动文件清单

- `src/shared/ui/icon-catalog.ts`
- `src/shared/ui/icon-catalog.test.ts`
- `README.md`、`docs/architecture/overview.md`（图标数量口径）
- `package.json`、`app.json`（版本 2.6.0 / versionCode 55）
- `CHANGELOG.md`
- `docs/changes/0078-category-icon-multi-family-expansion.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js。
- **验证命令与实际输出**：
  1. `bun x vitest run src/shared/ui/icon-catalog.test.ts`：1 个文件 / 8 条用例全部通过（七族 glyphmap 存在性、同组去重、品牌配对与分组定位）；
  2. `bun run verify`：版本校验 v2.6.0 通过、`tsc --noEmit` 0 错误、`eslint .` 0 警告、Vitest 56 个文件 / 329 条用例全部通过；
  3. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 27s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`65,900,770` 字节 / 62.85 MB），SHA-256 `68fe76f5993aa0b87642f75d3d40a6002121c0bb30c4dfba5e02ff46943ce5c2`；
  4. `aapt2 dump badging`：`versionCode='55'`、`versionName='2.6.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`，签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与既有正式签名一致）。
- **验证结论**：五个新族的 118 枚图标均为真实 glyph，目录结构、分组定位与既有品牌图标校验未受影响；无依赖变更。
- **已知限制**：不同图标族的笔画粗细与填充风格存在差异，混排后视觉一致性弱于单一 MCI 族；如更看重统一风格，可在后续版本按族筛选。

## 后续验证建议

1. 打开分类新增/编辑浮窗，分别在各主题分组确认 Feather/FA6/MI/Ant/Fontisto 图标正常渲染；
2. 用中文关键词（如「咖啡」「购物车」「医生」「安卓」「存钱罐」）搜索，确认命中新族图标；
3. 保存分类后确认分类行与记账页图标一致。