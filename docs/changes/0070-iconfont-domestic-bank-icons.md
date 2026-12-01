# 0070 - 境内银行图标改用 iconfont 合集 23316

- **状态**：已执行
- **影响范围**：`scripts/extract-icongo-vectors.mjs`、`scripts/vendor/iconfont-23316/`、`src/shared/ui/{icongo-vectors,brand-icons,icon-catalog}.ts`、`AccountIconPickerSheet.tsx`
- **生效版本**：v2.3.0
- **前置文档**：[0054](0054-icongo-dual-mode-icons-and-ui-fixes.md)、[0057](0057-remove-global-icon-style.md)

## 1. 背景

境内银行全彩图标要求采用 <https://www.iconfont.cn/collections/detail?cid=23316>，此前仍使用 `@icongo/bl`。

## 2. 方案

- 图标包由用户下载提供（610 个 SVG）。只收境内商业银行单体 logo，排除「组合」、外资与港澳台、监管与非银行机构；图形相同的 8 个条目并入别名，共 219 家。
- 入库时校验 path 的 `d` 与 `fill` 字符集，只保留这两个属性，原始来源与筛选口径见 `scripts/vendor/iconfont-23316/README.md`。
- 31 家既有银行沿用原图标 ID（存量账户图标自动换新），其余以 `bank-if-<iconfont ID>` 命名。
- 白色底板剥离、视框收紧，避免图标过小；彩色底板属于官方图形，保留并满幅展示。
- 线框版由同一路径描边派生，全彩与线框一一对应。
- 分组为「银行 / 城商行 / 农商农信」，各分全彩与线框两页；选择器只渲染当前页与左右相邻页，页内虚拟化，搜索最多展示 120 个。
- 微众、网商银行不在合集中，保留原图标。

## 3. 后续验证建议

- 真机核对 219 个 logo 的观感、分组横滑流畅度与搜索；本环境无渲染器，未做目视检查。
- 合集未声明授权协议，银行 logo 商标权归各银行，公开分发前请自行确认。

## 4. 执行验证记录

- 环境：Linux x64、Bun、Node、Vitest 5.1.1
- `node scripts/extract-icongo-vectors.mjs`：共 305 项图标（607.0 KB）
- `icon-catalog.test.ts`：219 家均可在选择器选到、均有双模式、白底已剥离，通过
- 结论：数据与渲染链路通过；观感待真机
