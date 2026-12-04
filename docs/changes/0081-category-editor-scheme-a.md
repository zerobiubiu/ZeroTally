# 0081 分类新建/编辑弹窗改为方案 A

- **状态**：已执行
- **影响范围**：分类管理 → 新建/编辑分类弹窗（`src/features/categories/components/CategoryEditorDialog.tsx`、`app/categories.tsx`）
- **生效版本**：v2.9.0（Android `versionCode: 58`）
- **前置 / 关联文档**：
  - [docs/changes/0024-v1-settings-categories-portability-and-quick-record.md](0024-v1-settings-categories-portability-and-quick-record.md)（分类编辑弹窗初版）
  - [docs/changes/0076-category-delete-migration-hierarchy-picker.md](0076-category-delete-migration-hierarchy-picker.md)（迁移目标分层选择）

## 背景

原弹窗把名称、8 个颜色、13 个主题 chips、700+ 图标网格和编辑态层级切换全部塞进一个居中浮窗；键盘弹出后图标区被压缩，编辑层级要滚到底部才能改。用户选定「方案 A：主表单 + 独立图标选择页」，并要求按预览稿实现。

## 方案与实施

- 主表单：
  - 顶部预览卡（图标、名称、类型/层级/父级）；
  - 新建态模板快捷项，支出/收入分别配置；模板色只使用 `CUSTOM_CATEGORY_COLORS` 的 8 个预设；
  - 名称输入 + `n/12` 计数 + 聚焦主色描边；
  - 外观卡：一级分类显示 8 个颜色点 + 当前图标行；二级分类隐藏色点，显示「跟随所属一级」；
  - 归属卡：新建显示固定归属；编辑态提供「一级/二级」分段、所属一级与更换入口、降级子分类警告；
  - 编辑态异步读取 `getCategoryTreeTransactionCount`，显示「已有 N 笔账目使用」。
  - 外观卡读取并展示最近使用的 6 个分类图标（`app_settings` 持久化），点击即复用；保存分类后自动记录。
  - 主表单底部展示真实分类 chip 的「记账页显示」预览（不使用演示金额）。
- 图标选择页：
  - 同一 Modal 内第二层，返回不丢失主表单；
  - 顶部当前图标、搜索 + 清空、主题选择器（展开 13 个主题 chips）、5 列网格；
  - 选择先进入 `pendingIcon`，点「使用『xx』」才回写主表单；
  - 搜索复用 `searchIconsInGroups`（别名/分组同义词/子序列），品牌图标保留文字。
- 布局：弹窗从居中改为顶部锚定，键盘弹出时不再整体下移；主表单/图标页共用固定 footer。

### 改动文件清单

- `src/features/categories/components/CategoryEditorDialog.tsx`（重构）
- `src/features/categories/recent-icons.ts`、`recent-icons.test.ts`（最近图标持久化）
- `app/categories.tsx`（编辑目标增加 `usageCount` 异步读取与传参）
- `package.json`、`app.json`（版本 2.9.0 / versionCode 58）
- `CHANGELOG.md`
- `docs/changes/0081-category-editor-scheme-a.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK、无头模拟器 `Medium_Phone_API_37.0`。
- **验证命令与实际输出**：
  1. `bun run typecheck`：0 错误；
  2. `bun run lint`：0 警告；
  3. `bun run verify`：版本校验 v2.9.0 通过、tsc 0 错误、eslint 0 警告、57 个测试文件 / 333 条用例全部通过；
  4. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 4m 25s`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`66,225,138` 字节 / 63.16 MB），SHA-256 `6e98a28efaf34c90d79802638bc72b5497e4f64c7896f880411597a4d11d1777`；
  5. 无头模拟器 `Medium_Phone_API_37.0` 实测：
     - 新建支出：模板快捷项、8 个颜色点、名称计数、记账页 chip 预览均正常；
     - 图标页：5 列网格、主题选择器、搜索 `kafei` 返回咖啡图标、取消不改原图标；
     - 编辑餐饮美食：显示「已有 1 笔账目使用」与「使用中」，归属卡可切一级/二级；
     - 新建二级：隐藏颜色点并显示「跟随所属一级」，不再出现无效配色；
     - 新建收入：模板切换为工资/理财/红包/报销；
     - 保存分类后重开，最近图标行出现并持久化。
  6. `aapt2 dump badging`：`versionCode='58'`、`versionName='2.9.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`，签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
- **验证结论**：方案 A 主表单、图标页、模板、编辑提示与最近图标均按预览结构落地；静态门禁与模拟器实测通过。
- **已知限制**：「记账页显示」预览使用真实分类 chip，不展示金额/日期，避免演示数据误导；最近图标最多保留 6 个。

## 后续验证建议

1. 新建支出、收入分类各走一遍模板与空白创建；
2. 进入图标页搜索「咖啡」「麦当劳」，确认选择/取消语义；
3. 编辑一级分类转为二级、编辑二级换上级，确认保存结果与提示；
4. 二级分类确认不显示颜色点。