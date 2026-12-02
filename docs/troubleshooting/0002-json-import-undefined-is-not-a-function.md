# 0002 JSON 导入报「undefined is not a function」

- **状态**：参考（已修复，v2.4.0）
- **影响范围**：分类管理 → 导入、设置 → 高级设置 → 导入数据（全量备份）
- **首次记录版本**：v2.4.0（`expo-file-system@58.0.14`）

## 结论

这是源码调用过期 API 的缺陷，不是 JSON 文件、校验器或 APK 版本问题。`pickJsonFileText()` 把 `File.pickFileAsync({ mimeTypes })` 的返回值当成 `File` 使用，而 `expo-file-system` 58 的新重载返回 `{ result, canceled }` 包装对象，导致 `file.text` 为 `undefined`，Hermes 抛出 `undefined is not a function`。所有导入入口、所有文件（包括刚导出的原文件）必现；`validateCategoriesImportJson` / `validateLedgerImportJson` 根本没有执行。

## 现象

- 分类管理 → 右上角「分类导入与导出」→ 增量或覆盖导入，任选 JSON 文件。
- 弹窗标题：「分类 JSON 校验未通过」，正文：「undefined is not a function」。
- 高级设置的「导入数据」同一表现，标题为「JSON 校验未通过」。
- 取消文件选择也一样报错。

## 根因

出错位置：`src/features/export/native-io.ts:49-56`。

```ts
const picked = await File.pickFileAsync({
  mimeTypes: ['application/json', 'text/plain', '*/*'],
});
const file = Array.isArray(picked) ? picked[0] : picked;
if (!file) {
  return { cancelled: true };
}
const content = await file.text(); // ← 抛错
```

本机安装的 `expo-file-system@58.0.14` 的实际契约：

- `node_modules/expo-file-system/build/File.js:383-397`：对象入参经 `parsePickFileOptions` 解析为 `usingOldAPI: false`。
- `node_modules/expo-file-system/build/File.js:105-131`：成功返回 `{ result: new File(uri), canceled: false }`，取消返回 `{ result: null, canceled: true }`；只有旧版字符串入参重载返回 `File | File[]`。
- `node_modules/expo-file-system/build/File.d.ts:83`：`File.pickFileAsync(options?)` 返回 `Promise<PickSingleFileResult>`。
- `node_modules/expo-file-system/build/File.types.d.ts:310`：`PickSingleFileResult` 的字段是 `result` 与 `canceled`。

因此 `picked` 是包装对象，`Array.isArray(picked)` 为 false，`file` 仍是包装对象，`file.text` 不存在。取消选择时包装对象同样 truthy，`if (!file)` 拦不住，一样崩溃。

## 为什么显示成“校验失败”

```mermaid
flowchart LR
  A[选择 JSON 文件] --> B[pickJsonFileText]
  B --> C[File.pickFileAsync 返回 result 包装对象]
  C --> D[当作 File 调用 .text]
  D -->|text 为 undefined| E[TypeError]
  E --> F[handlePickCategoryImport 的 catch]
  F --> G[标题：分类 JSON 校验未通过]
  G --> H[校验函数从未执行]
```

`app/categories.tsx` 的 `handlePickCategoryImport`（约 616-644 行）把“选文件/读文件”和“JSON 校验”放在同一个 `try` 中，`catch` 固定使用「分类 JSON 校验未通过」标题；`app/advanced-settings.tsx` 同样把读文件失败归入「JSON 校验未通过」。底层错误是文件读取异常，界面却指向校验，误导排查方向。

## 为什么类型检查没拦住

`const file = Array.isArray(picked) ? picked[0] : picked;` 中，`Array.isArray` 的 true 分支被推断为 `any[]` 的元素即 `any`，三元表达式整体类型被污染为 `any`，后续 `file.text()` 不再受类型约束。实测 `bun run typecheck`（`tsc --noEmit`）通过，与运行时行为脱节。

## 排除项

| 假设 | 结论 |
| --- | --- |
| 分类 JSON 文件损坏或指纹不符 | 排除。原文件与整理后文件均通过 `validateCategoriesImportJson`，`checksumMatched: true`、无警告 |
| 图标不在项目目录中 | 排除。与本错误无关；此前已按 `ALL_CATALOG_ICONS` 校正 |
| 旧 APK 缺少原生方法 | 排除。错误由 JS 层返回值形状不匹配造成，任何当前正常构建的 APK 都必现 |
| 用错了导入入口 | 排除。分类入口与全量入口都会在同一处失败，报错文案不同但底层相同 |
| 手机端文件被转码 / 加 BOM | 排除。文件未被读取到校验阶段 |

## 修复方案（已实施）

1. 在 `src/features/export/native-io.ts` 中按 `expo-file-system@58` 新契约解构返回值，移除导致类型被污染为 `any` 的 `Array.isArray` 分支，并对 `uri` 回退解码增加容错：

```ts
const picked = await File.pickFileAsync({
  mimeTypes: ['application/json', 'text/plain', '*/*'],
});
if (picked.canceled || !picked.result) {
  return { cancelled: true };
}
const file = picked.result;
const content = await file.text();
```

2. 拆分错误语义：在 `app/categories.tsx`（`handlePickCategoryImport`）与 `app/advanced-settings.tsx`（`handlePickImportFile`）中，将 `pickJsonFileText()` 的读取异常与 `validateCategoriesImportJson` / `parseAndValidateFullBackup` 的校验异常分开捕获：前者记 `*_import_read_failed` 日志并提示「读取文件失败」，后者才提示「分类 JSON 校验未通过 / JSON 校验未通过」。
3. 新增单元测试 `src/features/export/native-io.test.ts`，覆盖 `{ canceled: false, result }` 成功读取、`{ canceled: true, result: null }` 静默取消、空文件名回退解码与读取异常透传，并纳入 `bun run verify` 回归门禁。

## 相关代码

- `src/features/export/native-io.ts` — `pickJsonFileText`（根因）
- `app/categories.tsx` — `handlePickCategoryImport`（错误归因）
- `app/advanced-settings.tsx` — 全量导入校验与错误归因
- `node_modules/expo-file-system/build/File.js`、`File.d.ts`、`File.types.d.ts` — 返回值契约依据