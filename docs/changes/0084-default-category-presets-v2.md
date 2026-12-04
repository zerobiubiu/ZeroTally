# 0084 默认分类预设切换为用户整理版

- **状态**：已执行
- **影响范围**：新安装 / 重置数据库后的默认分类树（`src/features/categories/presets.ts`）
- **生效版本**：v2.12.0（Android `versionCode: 61`）
- **前置 / 关联文档**：
  - [docs/changes/0081-category-editor-scheme-a.md](0081-category-editor-scheme-a.md)（分类编辑弹窗）
  - 用户提供的分类整理 JSON：`ZeroTally-categories-2026-12-04 (1)(1).json`

## 背景

用户将分类整理为 14 个支出一级 + 5 个收入一级、共 80 个二级的方案，希望作为程序默认预设。原预设为 11 个支出一级 + 7 个收入一级，合计 82 项，名称/层级/图标均已过时。

## 方案与实施

- 用整理版替换 `PRESET_TREE`：
  - 支出：餐饮饮食、居家住房、服饰个护、母婴育儿、综合购物、用车消费、交通出行、通讯数字、医疗健康、休闲娱乐、学习教育、人情往来、保险金融、其他支出；
  - 收入：职业薪酬、理财收益、人情礼往、退款报销、其他收入；
  - 二级名称 / 图标 / 顺序与整理版一致，二级继承一级颜色。
- 保留稳定 ID：
  - 一级沿用 `cat_exp_food`、`cat_exp_housing`、`cat_exp_transport`、`cat_exp_shopping`、`cat_exp_clothing`、`cat_exp_telecom`、`cat_exp_medical`、`cat_exp_entertainment`、`cat_exp_education`、`cat_exp_social`、`cat_exp_other`、`cat_inc_salary`、`cat_inc_invest`、`cat_inc_redpacket`、`cat_inc_refund`、`cat_inc_other`；
  - 新增 `cat_exp_baby`、`cat_exp_vehicle`、`cat_exp_insurance`；
  - 保留 `cat_exp_food_lunch/drinks/dinner`、`cat_exp_shopping_daily`、`cat_exp_telecom_phone/broadband/cloud` 等被测试/回退逻辑引用的二级 ID。
- 非预设颜色直接沿用整理版；2.10.0 起编辑器支持任意 `#RRGGBB` 回显与修改，不再是问题。
- 新增 `src/features/categories/presets.test.ts`。
- 更新既有测试：默认分类总数 82→99；早餐/晚餐等旧二级引用改为新 ID；分析排行断言名称改为「餐饮饮食 / 职业薪酬」。

### 改动文件清单

- `src/features/categories/presets.ts`
- `src/features/categories/presets.test.ts`
- `src/db/schema.test.ts`、`src/features/categories/service.test.ts`、`src/features/quick-record/service.test.ts`、`src/features/transactions/service.test.ts`、`src/features/analytics/service.test.ts`
- `package.json`、`app.json`（版本 2.12.0 / versionCode 61）
- `CHANGELOG.md`
- `docs/changes/0084-default-category-presets-v2.md`、`docs/changes/README.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows（Git Bash）、Bun、Node.js、Android SDK、无头模拟器 `Medium_Phone_API_37.0`。
- **验证命令与实际输出**：
  1. `bun run verify`：版本 v2.12.0、tsc 0 错误、eslint 0 警告、58 个测试文件 / 335 条用例全部通过；
  2. `bun x expo prebuild --platform android --no-install && bun run build:apk`：`BUILD SUCCESSFUL in 3m 43s`，产物 `66,223,514` 字节 / 63.16 MB，SHA-256 `087d92ba15012aebfc2560e8100a508d3dcea5c391e9464743d5682cbf22b431`；
  3. 无头模拟器清空应用数据后启动：分类管理显示餐饮饮食、居家住房、服饰个护、母婴育儿、综合购物、用车消费、交通出行、通讯数字、医疗健康、休闲娱乐、学习教育、人情往来等新一级及正确二级数量；
  4. `aapt2 dump badging`：`versionCode='61'`、`versionName='2.12.0'`；`apksigner verify --verbose`：`Verifies`、v2 scheme = `true`。
- **验证结论**：默认预设、图标白名单、二级颜色继承与全新安装数据均验证通过。
- **已知限制**：既有用户不会自动改名/合并分类，只有新安装或重置数据库后使用新预设；默认 ID 变更可能影响历史配置中的旧分类引用（分类 JSON 导入仍按 ID/名称匹配）。

## 后续验证建议

1. 清空应用数据后确认分类管理首页为 14 支出 + 5 收入；
2. 抽查餐饮饮食/综合购物/用车消费/保险金融的二级与图标；
3. 旧用户升级后确认已有分类不被自动改写。