# 0082 分类自定义颜色与记账页颜色复用

- **状态**：已执行
- **影响范围**：分类编辑弹窗颜色选择；记一笔/批量记账/快捷卡片/平账/周期账单的分类选择器
- **生效版本**：v2.10.0（Android `versionCode: 59`）
- **前置 / 关联文档**：
  - [docs/changes/0081-category-editor-scheme-a.md](0081-category-editor-scheme-a.md)（分类编辑弹窗方案 A）

## 背景

1. 分类数据允许任意 `#RRGGBB`，但编辑弹窗只渲染 8 个预设色点；导入使用扩展色板的分类后（如 `#65A30D`、`#2563EB`），编辑页 8 个点全部未选中，看起来像没有颜色。
2. 记一笔页的分类网格没有使用 `category.color`：一级/二级图标统一为主题色，与分类管理页的颜色不一致。

## 方案与实施

- `CategoryEditorDialog`：
  - 8 个预设色改为推荐值，颜色行下新增「自定义颜色」行；点击「编辑」展开十六进制输入与应用按钮。
  - 当前色非预设时，色块显示实际颜色与 `#RRGGBB` 值；应用前用 `^#[0-9a-fA-F]{6}$` 校验，非法格式就地提示且不改原色。
  - 点击预设色会关闭自定义输入；二级分类继续隐藏颜色编辑并显示「跟随所属一级」。
- `CategoryHierarchyPicker`：
  - 一级：图标颜色恒为 `node.category.color`；选中态使用 `color1F` 浅底 + 同色描边，文字改为主文字色。
  - 二级抽屉：图标恒为 `child.color`，选中态使用 `child.color` 浅底 + 同色描边；顶部指示条使用一级分类色。
  - 组件被记一笔、批量记账、快捷卡片、平账、周期账单复用，修复自动覆盖这些入口。

### 改动文件清单

- `src/features/categories/components/CategoryEditorDialog.tsx`
- `src/features/categories/components/CategoryHierarchyPicker.tsx`
- `package.json`、`app.json`（版本 2.10.0 / versionCode 59）
- `CHANGELOG.md`
- `docs/changes/0082-category-custom-color-and-picker-color.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK、无头模拟器 `Medium_Phone_API_37.0`。
- **验证命令与实际输出**：
  1. `bun run typecheck`：0 错误；
  2. `bun run lint`：0 警告；
  3. `bun run verify`：tsc 0 错误、eslint 0 警告、57 文件 / 333 用例全部通过（随 v2.11.0 一并验证）；
  4. 模拟器实测：编辑页自定义颜色入口、当前色回显、十六进制输入框可见；记一笔分类网格图标与选中描边已使用分类色；
- **验证结论**：自定义色入口与分类色复用已落地；十六进制输入的实际提交因 adb 注入限制未在模拟器完成，逻辑由静态校验覆盖。
- **已知限制**：自定义颜色输入为十六进制文本，不提供取色盘；非法值不落库。

## 后续验证建议

1. 编辑一个使用非预设色的分类，确认色块显示当前 HEX、可直接应用；
2. 输入非法值确认提示且不改色；
3. 记一笔页确认一级/二级图标与选中描边使用分类色；
4. 二级分类确认仍无自定义颜色入口。