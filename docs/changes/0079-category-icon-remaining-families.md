# 0079 分类图标接线剩余七族内置图标库

- **状态**：已执行
- **影响范围**：`AppIcon` 图标族路由、分类图标目录、分类 JSON 导入校验
- **生效版本**：v2.7.0（Android `versionCode: 56`）
- **前置 / 关联文档**：
  - [docs/changes/0078-category-icon-multi-family-expansion.md](0078-category-icon-multi-family-expansion.md)（Feather / FA6 / Material Icons / Ant Design / Fontisto 五族接入）

## 背景

`@expo/vector-icons` 共内置 15 个字体族，但 `AppIcon` 此前只接线 8 个；Octicons、SimpleLineIcons、Entypo、EvilIcons、Foundation、FontAwesome 4、Zocial 七族虽已在依赖内、字体也在 APK 中，却无法被分类图标使用。本次把剩余七族接线并按主题补入图标，仍保持零新增依赖。

## 方案与实施

- `src/shared/ui/AppIcon.tsx`：
  - 新增 `oct:` / `sl:` / `ent:` / `evil:` / `found:` / `fa:` / `zoc:` 前缀常量；
  - `renderVectorIcon` 按前缀校验 glyphmap 并渲染对应字体组件，字号按族微调（EvilIcons 偏小取 1.05，其余 0.92–0.94）；
  - `isValidAppIconName` 同步支持七族；支持库注释由 8 大更新为 15 大。
- `src/features/categories/portability.ts`：`ICON_NAME_RE` 放行七个新前缀，避免分类 JSON 导入被判非法。
- `src/shared/ui/icon-catalog.ts`：
  - 12 个主题分组补入 91 枚图标，来源：Octicons 19、SimpleLineIcons 15、Entypo 17、EvilIcons 1、Foundation 16、FontAwesome 4 20、Zocial 1（按分组计入，实际以目录为准）；
  - 91 枚全部补 `GENERIC_ICON_LABELS` 中文名；
  - 目录总量 612 → 703，门禁 610+ → 700+。
- `src/shared/ui/icon-catalog.test.ts`：新增七族 glyphmap 导入与前缀校验分支。
- 未新增 npm 依赖，`bun.lock` 未变。

### 改动文件清单

- `src/shared/ui/AppIcon.tsx`
- `src/shared/ui/icon-catalog.ts`
- `src/shared/ui/icon-catalog.test.ts`
- `src/features/categories/portability.ts`
- `README.md`、`docs/architecture/overview.md`
- `package.json`、`app.json`（版本 2.7.0 / versionCode 56）
- `CHANGELOG.md`
- `docs/changes/0079-category-icon-remaining-families.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js。
- **验证命令与实际输出**：
  1. `bun run typecheck`：0 错误；
  2. `bun x vitest run src/shared/ui/icon-catalog.test.ts`：1 个文件 / 8 条用例全部通过（15 族 glyphmap 存在性、同组去重、品牌配对）；
  3. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 31s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`66,206,342` 字节 / 63.14 MB，较上一版 +0.29 MB，来自新引用的 7 个字体文件），SHA-256 `07eebd5bb478b507db2c8b3384796e61ee83e39252c44c20fdec0a2a6a05288d`；
  4. `aapt2 dump badging`：`versionCode='56'`、`versionName='2.7.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`，签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与既有正式签名一致）。
- **验证结论**：七族图标均为真实 glyph，前缀路由、有效性校验与 JSON 导入正则三处一致。
- **已知限制**：15 族混排后笔画与填充风格差异更明显；分类选择器仍按主题分组，未按图标族拆分视图。

## 后续验证建议

1. 在分类编辑浮窗分别选择 Octicons / Entypo / FontAwesome 4 图标，确认渲染与保存正常；
2. 导出分类 JSON 后重新导入，确认 `oct:` / `sl:` / `ent:` / `evil:` / `found:` / `fa:` / `zoc:` 图标不被校验拒绝；
3. 记账页与明细行确认新族图标正常显示。