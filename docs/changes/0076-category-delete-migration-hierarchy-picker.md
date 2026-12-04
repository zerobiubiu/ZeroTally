# 0076 分类删除迁移目标改为分层有序选择

- **状态**：已执行
- **影响范围**：分类管理 → 删除含历史账目的分类时的「迁移账务至」选择列表（`src/features/categories/components/CategoryDeleteDialog.tsx`）
- **生效版本**：v2.4.2（Android `versionCode: 53`）
- **前置 / 关联文档**：
  - [docs/changes/0024-v1-settings-categories-portability-and-quick-record.md](0024-v1-settings-categories-portability-and-quick-record.md)（删除分类原子迁移与 `CategoryDeleteDialog` 初版）
  - [docs/changes/0073-global-picker-overhaul-account-info-and-credit-cycle.md](0073-global-picker-overhaul-account-info-and-credit-cycle.md)（全局选择器分层化改造）

## 背景

删除带历史账目的分类时，弹窗要求用户选择承接账务的目标分类。原实现把这些候选**平铺**成一个列表：一级分类与二级分类混排，每行以「一级 · 二级」拼接文本标识。分类数量一多，列表既没有层级也没有可预期的顺序，用户只能逐行扫读标签才能找到目标，选择成本高。

## 方案与实施

- 候选集规则保持不变：排除已停用分类、待删分类自身及其直属子分类（与 `deleteCategoryWithMigration` 的服务端校验一致）。
- 候选集先按 `sortOrder` 排序，再用既有 `buildCategoryTree` 组装为「一级 + 二级」分组，避免依赖调用方传入顺序；分组顺序即界面阅读顺序。
- 界面改为分层列表：
  - 一级分类行显示图标、名称，并在有下属时补充「N 个子分类」提示；
  - 二级分类缩进展示，左侧以发丝线引导，字号与图标略小；
  - 一级与二级均可作为迁移目标，选中行沿用 `actionSubtle` 底色与勾选图标。
- 默认选中项改为层级阅读顺序中的第一个候选；错误提示、滚动高度（`maxHeight: 216`）与操作按钮不变。
- 顺带核对全程序分类选择入口：
  - 记账、批量记账、快捷卡片、周期账单、平账均复用 `CategoryHierarchyPicker` / `CategoryPickerView` 分层网格；
  - 分类编辑的上级选择只列一级分类，本身即顶层；
  - 账单搜索与预算按一级分类聚合并有注释说明为设计口径；
  - 未发现其它「一级与二级混排平铺」的选择列表。

### 改动文件清单

- `src/features/categories/components/CategoryDeleteDialog.tsx`
- `package.json`、`app.json`（版本 2.4.2 / versionCode 53）
- `CHANGELOG.md`
- `docs/changes/0076-category-delete-migration-hierarchy-picker.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js。
- **验证命令与实际输出**：
  1. `bun run verify`：版本校验通过、`tsc --noEmit` 0 错误、`eslint .` 0 警告、Vitest 56 个测试文件 / 329 条用例全部通过。
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 50s`，`616 actionable tasks`，产物 `android/app/build/outputs/apk/release/app-release.apk`（`65,889,054` 字节 / 62.84 MB），SHA-256 `5365b915b88c2efc42791d2d031503072ab51978781e021f8982d11ffb119c94`；
  3. `aapt2 dump badging`：`versionCode='53'`、`versionName='2.4.2'`；`apksigner verify --print-certs`：`Verifies`、v2 scheme = `true`、签名者证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与既有正式签名一致）。
- **验证结论**：静态门禁与全量单测通过；迁移候选改为按 `sortOrder` 分层渲染，选中与提交仍传原分类 ID，不触碰服务端迁移逻辑。
- **已知限制**：弹窗选中态与层级观感需在 Android Release APK 真机/模拟器上目视确认；未新增自动化 UI 测试。

## 后续验证建议

1. 在分类管理删除一个含历史账目的一级分类，确认候选以一级分组展示、二级缩进且顺序与分类管理页一致；
2. 分别选择一级与二级分类完成迁移，确认账目与快捷模板落到目标分类、原分类树删除；
3. 删除二级分类时确认其所属一级仍在候选内且自身不出现。