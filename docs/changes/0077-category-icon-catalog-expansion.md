# 0077 分类图标库扩容至 490+

- **状态**：已执行
- **影响范围**：分类新增/编辑浮窗的图标选择器（`src/shared/ui/icon-catalog.ts`、`src/shared/ui/icon-catalog.test.ts`）
- **生效版本**：v2.5.0（Android `versionCode: 54`）
- **前置 / 关联文档**：
  - [docs/changes/0054-icongo-dual-mode-icons-and-ui-fixes.md](0054-icongo-dual-mode-icons-and-ui-fixes.md)（分类 340+ / 账户双模式图标体系）
  - [docs/changes/0070-iconfont-domestic-bank-icons.md](0070-iconfont-domestic-bank-icons.md)（境内银行图标合集）

## 背景

用户反馈消费分类可选的图标不足，细分场景（如通勤方式、居家设施、医疗细分、宠物种类、学习科目、数码设备、金融凭证）缺少贴切图形，只能退而选择泛化图标。既有目录为 13 组 354 项线框图标，本次按主题补齐常用细分项。

## 方案与实施

- 在既有 12 个非品牌分组中各追加 9–14 枚 `MaterialCommunityIcons` 线框图标，共 140 枚；品牌分组（商业与App）保持既有真实矢量品牌图标不变。
- 选型约束：
  - 全部图标名先在 `@expo/vector-icons` 的 MCI glyphmap 中验证存在，避免运行时空字形；
  - 逐组去重且与既有条目无重复；
  - 仅使用线框风格，符合分类图标恒线框的既定规则。
- 为其中 136 枚新增中文展示名（4 枚外币/收益趋势图标已有展示名，直接复用），使图标选择器的中文关键词检索可直接命中。
- 规模门禁同步提高：`icon-catalog.test.ts` 中 `ALL_CATALOG_ICONS` 下限由 340 提高到 490，测试描述同步；目录头注释与 README、架构概览中的数量口径一并更新。
- 扩容后各分组规模：餐饮 48、购物 38、交通 39、居家 40、娱乐 38、运动 33、医疗 36、宠物育儿 31、学习办公 36、数码 36、金融 39、人情生活 34、商业与App 46，合计 494。

### 改动文件清单

- `src/shared/ui/icon-catalog.ts`
- `src/shared/ui/icon-catalog.test.ts`
- `README.md`、`docs/architecture/overview.md`（图标数量口径）
- `package.json`、`app.json`（版本 2.5.0 / versionCode 54）
- `CHANGELOG.md`
- `docs/changes/0077-category-icon-catalog-expansion.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js。
- **验证命令与实际输出**：
  1. `bun x vitest run src/shared/ui/icon-catalog.test.ts`：1 个文件 / 8 条用例全部通过（含 glyphmap 存在性、同组去重、全彩/线框配对与分组定位）；
  2. `bun run verify`：版本校验 v2.5.0 通过、`tsc --noEmit` 0 错误、`eslint .` 0 警告、Vitest 56 个文件 / 329 条用例全部通过；
  3. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 27s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`65,893,722` 字节 / 62.84 MB），SHA-256 `d449a89ae55ac2385a3f42ff79422a1371fa28516f8a15944b9e308fec7978c4`；
  4. `aapt2 dump badging`：`versionCode='54'`、`versionName='2.5.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`，签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与既有正式签名一致）。
- **验证结论**：新增图标全部为真实存在的 MCI 字形，目录结构、分组定位与既有品牌图标校验均未受影响。
- **已知限制**：图标视觉密度与主题配色需在真机图标选择器中目视确认；未逐枚截图核对。

## 后续验证建议

1. 打开分类新增/编辑浮窗，切到各分组确认新增图标可正常渲染、无空白格；
2. 用中文关键词（如「地铁」「浴缸」「处方药」「无人机」「转账」）搜索，确认命中对应图标；
3. 保存后确认分类行与记账页使用同一线框图标。