# 明细渲染稳定性与备份校验性能优化

- **状态**：已执行
- **生效版本**：v2.26.2（Android versionCode 103）
- **影响范围**：明细页列表行重渲染、通用交易行重渲染、备份完整性校验指纹算法；不改变视觉、手势、交互流程、SQLite Schema 与 v8 备份格式（`fnv1a-64-v1` 输出逐位一致）
- **前置文档**：无

## 背景

在不破坏当前功能与设计细节的前提下落地既有 RN 优化清单的低风险项。代码证据：

1. 全仓此前没有使用 `React.memo`；`LedgerFlatRowItem`、`TransactionRow` 每次父级重渲染都会重建 JSX 与样式对象。
2. `app/(tabs)/index.tsx` 的 `FlatList` 使用内联 `renderItem`；`useTransactionListInteractions` 每次渲染返回新对象；`balanceDays` 是 `ReadonlySet`，切换任意一天的小计都会新建 Set 身份，导致全部可见行重渲染。
3. `src/shared/integrity/checksum.ts` 的 `computeJsonChecksum` 对规范化后的整段 JSON 字符串逐字符做 `BigInt` 乘法，全量导出/导入时是主要 JS 阻塞点。

## 方案

1. `TransactionRow` 使用 `React.memo` 包装，导出的 `TransactionRow` 名称与 props 保持不变。
2. `LedgerFlatRowItem` 使用 `React.memo` 并配自定义语义比较器：`flattenLedgerSections` 在分页追加/刷新时会重建行包装对象，但同一笔交易的 `row.item` 引用由 `mergePaginatedTransactions` 保持稳定；比较器按 `kind/key`、header 的 `occurredOn/expenseCents/incomeCents`、item 的 `item` 引用与 `isFirstInDay/isLastInDay` 以及稳定 props 比较，避免包装对象身份变化导致已加载可见行全部重渲染，同时保证日小计、首尾圆角等真实变化更新。props 由 `balanceDays: Set`、`interactions` 整体对象改为稳定布尔值 `showBalance` / `isSwipeOpen`、稳定回调（`onPress` / `onEdit` / `onCopy` / `onRefund` / `onDelete` / `onSwipeOpen` / `onSwipeClose`）与 `pressMenuControls`。
3. `app/(tabs)/index.tsx` 使用 `useCallback` 生成稳定 `renderLedgerRow`，在列表层提前计算 `showBalance` 与 `isSwipeOpen`；`interactions` 解构后传递稳定回调；`interactions.overlays` 继续在列表外渲染。
4. `computeJsonChecksum` 改为高/低两个无符号 32 位字的 FNV-1a 64 实现（质数 `0x100000001b3` 拆为高 `0x100`、低 `0x1b3`），移除逐字符 `BigInt` 分配；规范化逻辑、偏移基、质数与 final hex 输出保持不变。
5. 保留不动的项：`onScroll` 回调经核实只写 ref 或做轻量阈值判断（`categories.tsx` 的 `setScrollOffsetY` 在 `use-category-drag-sort.ts:309-310` 仅写 ref），无需改动；JS 驱动手势/动效（`useRecordAccountGridExpansion.ts:89,95` 的 `useNativeDriver: false` 与 `usePanGesture` 中逐帧 `setValue`）本轮不改，迁 UI 线程需要 Reanimated worklet 重写及真机跟手/视觉验收，避免破坏既有 Dock Bloom 几何、FLIP 与弹簧手感。

## 改动文件清单

- 校验算法：`src/shared/integrity/checksum.ts`
- 列表与交易行：`src/features/transactions/components/TransactionRow.tsx`、`src/features/transactions/components/LedgerFlatRowItem.tsx`
- 明细路由页：`app/(tabs)/index.tsx`
- 版本与文档：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`docs/README.md`、`docs/changes/README.md`、`docs/changes/0127-render-memoization-and-checksum-perf.md`

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android Build-Tools 37.0.0；JDK Android Studio JBR；隔离无头模拟器 AVD `Agent_ATD_37`（Android 37 / x86_64 / 1080×2400）。
- **验证命令与结果**
  - `bun run verify`：通过（v2.26.2 版本校验、`tsc --noEmit`、ESLint 0 错 0 警、Vitest 85 个测试文件 / 440 个用例全绿）。
  - 新校验算法等价性（临时 `bun -e`，用完即删）：对空对象、含 `undefined`/Unicode/emoji、含 `__proto__` 键的嵌套对象及 20,000 条交易形状对象与旧 BigInt 参考实现逐位比对，输出一致；20,000 条对象校验约 54.4ms（Bun/JSC，非设备帧率实测）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：成功，耗时 5m04s，产物 `android/app/build/outputs/apk/release/app-release.apk`（67,062,234 字节，约 63.96 MB）。
  - `aapt2 dump badging`：`package='com.keepaccounts.app'`、`versionCode='103'`、`versionName='2.26.2'`、`minSdkVersion='24'`、`targetSdkVersion='36'`、`native-code: 'arm64-v8a' 'x86_64'`。
  - `java -jar build-tools/37.0.0/lib/apksigner.jar verify --verbose --print-certs`：`Verifies`，APK Signature Scheme v2 通过，证书 `CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - `sha256sum app-release.apk`：`ff9e8ead84f46ae2b6813a83e102f29b99c197fc75da5a17e474fae53b359c4c`。
  - 模拟器实测（`adb -s emulator-5584`，release APK）：首启引导关闭后主界面正常渲染；通过内置键盘录入并保存一笔 ¥12.00 支出，明细行正常显示分类/时间/账户；点按日小计在「支 ¥12.00」与「结余 -¥12.00」间切换并恢复；左滑行露出修改/复制/删除/退款操作项；logcat 无应用崩溃或 ReactNativeJS 报错。验证后已关闭模拟器并清理临时 UI 文件。
- **验证结论**：低风险优化项已验证通过且未观察到视觉/交互回归；正式发布 APK 版本、签名与哈希一致。
- **已知限制**：本轮未做真机 FrameMetrics/gfxinfo 前后帧率对比（无目标真机基线）；JS 驱动手势与 Dock Bloom 动效迁 UI 线程尚未实施，需单独以 Reanimated worklet 改写并在真机逐项验收跟手、可打断与几何细节；模拟器使用 `uiautomator` 控件树验收，未使用无头截图。

## 后续验证建议

- 在目标真机采样 `dumpsys gfxinfo com.keepaccounts.app framestats` 对比优化前后日小计切换、左滑展开、加载下一页的 janky frames 与 p95 帧耗时。
- 若要继续拿手势动效帧率收益，按 `docs/architecture/overview.md` 与设计护栏文档先做 Reanimated 独立分支验证，保留现有 `useNativeDriver` 动效不动。
