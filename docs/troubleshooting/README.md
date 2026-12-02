# 问题排查索引

本目录记录项目中长期、可复现的技术问题、根因分析与验证通过的解决方案。

## 文档清单

| 文档 | 类型 | 状态 | 生效版本 | 概览 |
| --- | --- | --- | --- | --- |
| [0001-windows-android-apk-build.md](0001-windows-android-apk-build.md) | 部署运维 | 参考 | v0.1.0 | Windows 下扁平依赖 hoisting 与 CMake/Ninja 260 字符路径上限排查与永久修复 |
| [0002-json-import-undefined-is-not-a-function.md](0002-json-import-undefined-is-not-a-function.md) | 参考说明 | 参考（已修复） | v2.4.0 | JSON 导入报「undefined is not a function」：`File.pickFileAsync` 返回值契约过期与“校验失败”误归因（已于 v2.4.0 修复） |
