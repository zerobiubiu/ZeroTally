# 0143 · 批量记账页面 UI 重构与功能补齐（v2.32.0）

- **状态**：已执行
- **影响范围**：`app/batch-record.tsx`、`src/features/transactions/batch-rules.ts`、`src/features/transactions/components/{useBatchRecord,BatchDraftList,BatchEditorDock,BatchKeypadGrid,BatchRecordStyles}`、`src/features/transactions/batch-rules.test.ts`
- **生效版本**：v2.32.0（Android `versionCode` 116）
- **前置文档**：[0066 · 快捷批量记账重做](0066-batch-record-redesign.md)、[0142 · 快捷记账触感与入口重排](0142-quick-record-hig-haptics-and-header.md)

## 背景与方案

原批量记账页面存在四类明显问题：顶部模板追加区多行换行吃光首屏空间；草稿行视觉扁平、错误行无定位、操作热区小；底部编辑坞一行内塞入双胶囊+金额互相挤压；缺少单行独立日期、误删撤销、清空重填、返回防丢失以及 0 位小数币种小数点禁用。本次在零数据库 Schema 变更与零新增依赖前提下完成全面重构：

1. **清爽单行横滑追加条 + 62dp 紧凑双行草稿卡**：
   - 追加条改为单行横向滚动胶囊（带收支语义色圆点 + 名称 + 金额），释放草稿首屏可视高度；右侧按需提供轻量「清空」入口（经 `ConfirmDialog` 确认）。
   - 草稿行重构为序号 + 34dp 圆形分类徽章 + 中栏（分类名、独立日期微标、账户/外币代码/备注副行）+ 右侧大号等宽金额及 30dp（配 `hitSlop={6}`）圆角复制/删除按钮；选中与错误状态分别以主色/红色描边区分。
2. **零挤压 3 层底部编辑坞与 tonal 键盘**：
   - 层 1：按需警示条 / 4 秒误删撤销条 + 分色实时合计（含外币时注明 `折算${baseCurrency}`）+ 主按钮「全部入账（N）」。
   - 层 2：独立当前行白卡，拆为「第 N 行 + 单行日期按钮 / 超大等宽金额与算式预览」、「分类胶囊 + 账户胶囊」、「备注输入」三行，彻底消除挤压截断。
   - 层 3：去除键帽碎阴影，改用 tonal 质感；`0` 位小数币种（JPY/KRW）禁用 `.` 键；表达式含未计算 `+/-` 时右下键动态提示「`= 下一笔`」。
3. **高价值功能补齐与两处实测缺陷修复**：
   - **单行独立日期覆盖**：`BatchDraftRow` 新增可选 `occurredOn`，复用 `DatePickerSheet`（区分默认/单行模式），复制行保留独立日期，与默认日期相同时自动隐藏微标；顶栏默认日期改为友好文案 `formatRelativeDateLabel`（今天/昨天/月日）。
   - **错误自动定位标红**：`BuildBatchInputsResult` 失败分支返回 `errorLocalId`，提交校验失败自动选中、标红并滚动该行入视野。
   - **误删 4 秒原位撤销 + 清空确认 + 返回防丢草稿**：删除非空草稿行弹出 4 秒撤销条原位恢复；存在未入账草稿时使用 `expo-router` 导出的 `usePreventRemove`（注意不可从顶层 `@react-navigation/native` 导入，否则因双 Context 实例直接触发错误边界）拦截返回并弹 `ConfirmDialog`，确认后先提交 `allowLeave=true` 再在 `useEffect` 调用 `repeat()`，避免重入死循环；原子入账成功后同样经 `committed` 状态提交再退出。

## 改动文件

- `app/batch-record.tsx`
- `src/features/transactions/batch-rules.ts`、`src/features/transactions/batch-rules.test.ts`
- `src/features/transactions/components/useBatchRecord.ts`、`BatchDraftList.tsx`、`BatchEditorDock.tsx`、`BatchKeypadGrid.tsx`、`BatchRecordStyles.ts`
- `src/features/onboarding/rules.ts`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md` 与本记录

## 执行验证记录

- **环境**：Windows x64，Android 17（API 37）只读无头静音完整镜像模拟器 `ZV_Review`（端口 5584，已静音），正式签名 Release APK。
- **全量门禁** `bun run verify`（不带路径参数）：
  - `check:version`：通过（`v2.32.0`，`versionCode=116`，README 已同步，SQLite Schema v12，备份格式 v9）。
  - `tsc --noEmit`：0 错误。
  - `eslint .`：0 错误、4 条既有未改文件 `max-lines` 警告。
  - `vitest run`：92 个测试文件、487 项测试全部通过（含新增单行独立日期、复制保留日期与 `errorLocalId` 断言）。
- **APK 构建与产物校验**（删除旧包后 `expo prebuild --platform android --no-install && bun run build:apk`）：
  - `BUILD SUCCESSFUL in 5m 46s`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='116' versionName='2.32.0'`，ABI `arm64-v8a`、`x86_64`。
  - `apksigner verify --verbose --print-certs`：`Verifies`、`Verified using v2 scheme (APK Signature Scheme v2): true`，证书 SHA-256 为 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - 文件大小：`67295790` 字节（`64.18 MB`）；SHA-256：`1f5c1d07e707f7f519638c779ad7c5aeae13d0687c19b8fc80c451d28553cd26`。
- **隔离模拟器实测**（`adb -s emulator-5584`）：
  - 实测拦截并修复 `usePreventRemove` 从 `@react-navigation/native` 误导导致的双 Context 崩溃（改为 `expo-router` 导入 + `allowLeave` / `repeat()`）。
  - 初始页（`.temp/0143-batch-initial.png`）：顶栏显示「今天」，单行横滑追加条释放草稿空间，3 层编辑坞零挤压。
  - 算式（`.temp/0143-batch-formula.png`）：输入 `5+8` 实时显示 `= ¥13.00`，右下按钮动态切换为 `= 下一笔`。
  - 独立日期与错误定位（`.temp/0143-batch-error.png`）：第 3 行单独改「昨天」（顶栏保持「今天」），输 `5-8` 提交后红色警示条与错误行红框高亮准确对应。
  - 误删 4 秒撤销（`.temp/0143-batch-undo.png`）：删非空行弹出撤销条并成功原位恢复。
  - 返回防丢拦截（`.temp/0143-batch-leave-dialog.png`）：点「继续编辑」留在本页，再按返回点「放弃返回」一次顺滑退出回主页，无死循环。
  - 清空取消 + 真实提交「全部入账（2）」：入账后不误弹返回拦截弹窗，主明细页支出精确为 `¥25.00`。
  - 深色模式 + `font_scale 1.3` + `840x1800` 窄屏已截图核验（`.temp/0143-batch-dark-small.png`）；已关闭模拟器。
- **已知限制**：未在实体真机验证物理触感与多币种（JPY/USD）真实账户联动页面；未开启 TalkBack 实测。

## 后续验证建议

1. 新建 JPY（0 位小数）与 USD 账户，在批量记账页切至 JPY 行确认 `.` 键禁用、与 CNY 行混排时底部正确展示「折算CNY」。
2. 旅行补记场景下使用「昨天/前天」单行独立日期与「复制」批量录入后入账，核对明细页按日分组归属正确。
