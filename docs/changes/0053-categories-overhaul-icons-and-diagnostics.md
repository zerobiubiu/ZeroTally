# 0053 分类合并列表与追随滚动、层级互转、键盘错位与默认分类重置修复、商业/银行图标扩展包及隐藏诊断日志（v2.1.0）

- **状态**：已执行
- **影响范围**：`app/categories.tsx`、`app/diagnostics.tsx`、`app/about.tsx`、`app/advanced-settings.tsx`、`app/_layout.tsx`、`src/db/`、`src/features/categories/`、`src/features/accounts/`、`src/features/export/service.ts`、`src/features/settings/`、`src/shared/ui/`、`src/shared/diagnostics/`、版本清单与文档
- **生效版本**：v2.1.0（Android `versionCode: 47`）
- **前置文档**：[0052-v2-ui-unification-and-release.md](0052-v2-ui-unification-and-release.md)

## 背景

针对真机使用反馈，本版本集中解决 6 项核心问题与增强需求：

1. **分类管理页列表间隙与拖拽排序无法追随滚动**：原先每个一级分类作为独立圆角卡片存在 10px 间隙，视觉松散；且长按拖拽排序时锁定外层 `ScrollView` 且未实现边缘自动滚屏，分类多时无法跨屏拖动。
2. **一级分类新增/编辑弹窗弹出系统键盘后输入框错位**：Android 透明 `Modal` 内使用 `KeyboardAvoidingView behavior="padding"` 与 `adjustResize` 叠加冲突，加之一级分类多出一行颜色选择区导致弹窗高度突破无滚动画布的 `maxHeight: '86%'`，触发原生输入框错位（二级分类无选色行恰好未超限）。
3. **缺少一级分类与二级分类互转能力**：已创建的分类无法直接提升为一级或降级归入其他一级分类。
4. **分类与账户可选图标不足，缺少主流 App 与银行商业图标**：分类图标仅 146 项、账户图标仅 8 项，无法覆盖细分消费场景及国内商业银行、主流支付与商业 App。
5. **已删除的默认分类会被静默恢复（重置）**：根因位于 `src/db/seed.ts` 的 `seedDefaultData`——此前每次应用冷启动时都会无条件对 82 个预设分类执行 `INSERT OR IGNORE`，导致物理删除默认分类或覆盖导入自定义分类后，下次冷启动时所有缺失的预设分类又会被全部灌回。
6. **缺少问题复现与日志导出手段**：偶发问题难以在真机侧定位，需要默认隐藏、零干扰、脱敏安全的本地诊断日志与一键导出排查包能力。

## 方案

1. **彻底修复默认分类被重置 Bug**：
   - 在 `src/db/schema.ts` 新增 `LEGACY_V2_BACKFILL_PENDING_KEY`（仅旧版 v1 升级至 v2+ 时置一次标志）；
   - 在 `src/db/seed.ts` 引入 `app_settings` 持久化键 `categories_seeded_version = '2'`：仅当 `categories` 表为空、显式执行「清空账本重置」（`forcePresetCategories: true`）或存在旧版 v1 一次性补齐标记时写入预设分类；其余启动路径（包含 v2.0.0 老用户覆盖升级、物理删除默认分类、覆盖导入分类或导入全量备份）直接跳过灌入并锁定标记；
   - 在 `importCategoriesFromValidated` 与 `importFullLedgerBackup` 事务末尾同步调用 `markCategoriesSeeded`。
2. **合并分类列表并实现 60fps 边缘追随滚动拖拽**：
   - 抽离纯逻辑模块 `src/features/categories/drag-sort-rules.ts`（边缘加速曲线、有效位移融合滚动增量、目标槽位计算与一级合拢上方高度补偿）；
   - `CategoryManageRows.tsx` 与 `app/categories.tsx` 将全部一级分类合并收纳至单一连续圆角列表卡片（对齐明细页 `sectionCard`，零卡片间隙、行间细分割线、完整保留图标/计数胶囊/右侧 `+`/iOS 左滑菜单/内嵌二级子面板样式，拖拽浮起时自动赋予独立圆角与投影）；
   - 长按一级/二级拖拽接近视口上下边缘 92dp 时，通过 `requestAnimationFrame` 按二次曲线渐进追随滚动，并实时驱动共享 `Animated.Value` 使拖拽项始终紧贴手指。
3. **彻底修复分类编辑弹窗键盘错位并支持一级 ↔ 二级互转**：
   - `CategoryEditorDialog.tsx` 移除 Android 透明 `Modal` 内冲突的 `KeyboardAvoidingView`，改为实时测量 `windowHeight`、容器 `onLayout` 高度与真实 `Keyboard` 高度差值精准扣重，并将弹窗切分为「顶部固定标题与名称输入 + 中部弹性滚动配置与图标网格 + 底部固定错误与按钮栏」，全机型零错位；
   - `categories/service.ts` 与 `repository.ts` 在单事务内支持二级升一级、二级换所属一级、以及一级降二级（保留至少一个启用一级保护；若原一级下有子分类，先校验目标下无重名冲突后平滑一并归入目标一级并同步继承颜色）。
4. **大幅扩展分类/账户图标库与商业品牌扩展包**：
   - 新增 `src/shared/ui/brand-icons.ts`，内置离线商业品牌、支付 App、27 家国内商业银行、国际卡组织与专户品牌徽标（`brand:` 前缀，优先复用真实矢量字形，本土银行与高频 App 采用官方品牌色与极简识别徽记）；
   - `AppIcon.tsx` 扩展支持 `AntDesign`（`ant:`）、`FontAwesome5`（`fa5:`）、`FontAwesome6`（`fa6:`）、`MaterialIcons`（`mi:`）、`Fontisto`（`fi:`）与 `brand:`；
   - `icon-catalog.ts` 将分类图标扩展至 **13 大主题 330+ 项**，账户图标扩展至 **5 大主题 95 项**，并提供中英文关键词搜索；同步升级 `AccountIconPickerSheet.tsx` 与 `portability.ts` 图标正则校验。
5. **隐藏式本地诊断日志与导出排查包**：
   - 新增 `src/shared/diagnostics/`（零业务依赖，800 条 FIFO 本地环形缓冲，自动脱敏密码/令牌/PIN/卡号，支持 JSON 完整诊断包与纯文本摘要格式化）；
   - 新增隐藏路由 `app/diagnostics.tsx`，在「关于」页或设置侧栏底部连点版本号 **5 次** 解锁直达，解锁后可在高级设置显式展示或随时重新隐藏，支持开关详细追踪模式、级别筛选预览、复制与导出发送；
   - 接入数据库启动/种子、分类全生命周期、导入导出、全局未捕获 JS 异常与 `AppErrorBoundary`。

## 实施（改动文件清单）

- **新增**：
  - `src/shared/diagnostics/types.ts`、`src/shared/diagnostics/logger.ts`、`src/shared/diagnostics/logger.test.ts`
  - `src/shared/ui/brand-icons.ts`
  - `src/features/categories/drag-sort-rules.ts`、`src/features/categories/drag-sort-rules.test.ts`
  - `app/diagnostics.tsx`
- **修改**：
  - `src/db/schema.ts`、`src/db/seed.ts`、`src/db/database-context.tsx`、`src/db/schema.test.ts`
  - `src/features/categories/types.ts`、`src/features/categories/repository.ts`、`src/features/categories/service.ts`、`src/features/categories/service.test.ts`、`src/features/categories/portability.ts`
  - `src/features/categories/components/CategoryManageRows.tsx`、`src/features/categories/components/CategoryEditorDialog.tsx`、`app/categories.tsx`
  - `src/shared/ui/AppIcon.tsx`、`src/shared/ui/icon-catalog.ts`、`src/shared/ui/icon-catalog.test.ts`、`src/shared/ui/AppErrorBoundary.tsx`
  - `src/features/accounts/types.ts`、`src/features/accounts/components/AccountIconPickerSheet.tsx`
  - `src/features/export/service.ts`、`src/features/settings/repository.ts`、`src/features/settings/components/SettingsPanel.tsx`
  - `app/_layout.tsx`、`app/about.tsx`、`app/advanced-settings.tsx`
- **版本与文档**：`package.json`、`app.json`、`CHANGELOG.md`、`docs/architecture/overview.md`、`docs/changes/0053-categories-overhaul-icons-and-diagnostics.md`、`docs/changes/README.md`、`docs/README.md`。

## 执行验证记录

- **执行环境**：Windows 11（PowerShell），Bun + TypeScript 6 + ESLint 9 + Vitest 5 + Android SDK Build-Tools 37.0.0 + Android Studio JBR + Gradle 9.4.1
- **静态与单元验证命令**：`bun run verify`
  - `node scripts/check-version.mjs`：`版本校验通过：v2.1.0`
  - `tsc --noEmit`：0 错误退出
  - `eslint .`：0 错误、0 警告退出
  - `vitest run`：`Test Files 38 passed (38)`，`Tests 152 passed (152)`（801ms）
- **Android Release APK 构建与产物校验命令**：
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`
  - 产物路径：`android/app/build/outputs/apk/release/app-release.apk`（`61,668,539` 字节 / `58.81 MB`，`BUILD SUCCESSFUL in 3m 18s`）
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='47' versionName='2.1.0'`，`application-label:'ZeroTally'`，`minSdkVersion:'24'`，`targetSdkVersion:'36'`，`native-code: 'arm64-v8a' 'x86_64'`
  - `apksigner verify --verbose --print-certs`：`Verifies`，`Verified using v2 scheme (APK Signature Scheme v2): true`，Signer DN：`CN=ZeroTally, OU=Personal, O=ZeroTally, L=Unknown, ST=Unknown, C=CN`（SHA-256 证书指纹 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`）
  - APK SHA-256：`FC82B251D2062DB2DEDA043D41CFE6A34FF388CA754829472DEED0392BDB40A9`
- **验证结论**：全部静态校验、单元测试、正式签名打包与 APK 元信息/签名核验均通过。
- **已知限制**：已完成全量自动化单测与正式 Release APK 校验，拖拽边缘追随滚动手感与不同输入法键盘高度需在真机安装 APK 实测确认。

## 后续验证建议

1. 安装 `v2.1.0` APK 后，在分类管理页删除任意默认一级/二级分类，彻底杀掉应用进程后冷重启，确认被删分类不再复活；
2. 分别新增与编辑一级分类、二级分类，调起系统键盘验证名称输入框始终稳定对齐无错位，并测试一级 ↔ 二级互转（含带子分类的一级转二级）；
3. 展开或收起分类列表，确认分类已合并为单一连续卡片列表，长按拖拽接近屏幕上下边缘时屏幕平滑追随滚动；
4. 在分类编辑与账户新增/编辑页分别体验扩展图标库与银行/App 搜索；
5. 在「关于」页或设置侧栏底部连点版本号 5 次解锁「诊断日志」，开启详细追踪模式并试导出 JSON 诊断包。
