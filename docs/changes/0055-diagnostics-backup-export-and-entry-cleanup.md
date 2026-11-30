# 0055 - 全量诊断日志插桩与自动清理、自动云备份默认开启与单文件滚动、全量设置备份、入口收敛

- **状态**：已执行
- **影响范围**：`src/shared/diagnostics/`、`src/features/{accounts,transactions,quick-record,settings,cloud-backup,export,security}/`、`src/db/`、`app/`、`docs/`、`CHANGELOG.md`
- **生效版本**：v2.2.0（Android `versionCode: 48`）
- **前置文档**：[0054-icongo-dual-mode-icons-and-ui-fixes.md](0054-icongo-dual-mode-icons-and-ui-fixes.md)

## 背景

v2.2.0 收尾阶段反馈集中暴露以下四类问题：

1. **诊断日志遗漏关键操作**：创建/删除账户、增删改账目、平账、快捷模板等写操作没有任何日志；同时存在「详细追踪模式」概念，普通用户无法定位问题，且缓冲区只按 800 条硬编码裁剪，缺少按时间与字节的容量治理。
2. **自动云备份默认关闭且每次新建文件**：新装用户必须手动开启；开启后每次自动备份都会在云端堆积 `ZeroTally-<UTC>.json` 历史文件，挤占保留份数并与手动快照混淆。
3. **全量备份不含大部分设置**：导出/云备份只保存 `themePreference`，恢复后图标风格、诊断配置、预算、周期、报销、提醒、安全开关等全部丢失。
4. **入口冗余**：明细页顶栏搜索按钮与设置抽屉重复、账户表单同时存在顶栏「保存」与贴底主按钮两个保存入口。

## 方案

### 1. 诊断日志：单一全量模式 + 三条自动清理规则

- 删除 `verbose` 概念，日志默认记录全部 `debug/info/warn/error` 事件；仅保留 `enabled` 总开关（严重错误始终写入）。
- `DiagnosticConfig` 扩展为 `maxEntries` / `retentionDays` / `maxBytes`（0 = 不限制），默认 800 条 / 30 天 / 2 MiB；`normalizeDiagnosticConfig` 兼容旧配置并夹紧越界值。
- `logger.ts` 统一 `trimEntries`：先按保留天数过滤过期条目，再按条数上限截断，最后从最旧一侧丢弃直至 UTF-8 字节总量不超限；写入文件前同样裁剪。
- `app/diagnostics.tsx` 的「采集与自动清理」卡片提供三组胶囊选项；`settings/repository.ts` 与 `database-context.tsx` 启动时读取并应用。
- 全量插桩：账户创建/编辑/平账/归档/恢复、账目增删改/退款/还款/平账/批量/删账户、快捷模板增删改、所有 `app_settings` 写入（覆盖预算/周期/报销/提醒/安全/云备份/外观/诊断配置）、导出与导入；事件名统一 `模块:事件`，附加上下文仅含标识与开关，不含金额、备注与凭据。

### 2. 自动云备份默认开启 + 固定单文件滚动 + 手动快照分离

- `createDefaultCloudBackupConfig()` 的 `autoBackupEnabled` 改为 `true`；旧配置缺失该字段时同样回落到默认开启。
- 自动备份固定写入/覆盖 `ZeroTally-auto.json`：WebDAV 依赖 `PUT` 同名覆盖；Google Drive 先按文件名查找，存在则 `PATCH` 覆盖正文，不存在才 `POST` 新建。
- 手动备份仍生成 `ZeroTally-<UTC>.json` 时间戳快照；`selectSnapshotsToPrune` 只对时间戳快照执行保留份数裁剪，自动文件永不参与裁剪。
- 历史快照面板为自动文件显示「自动」徽标、隐藏删除按钮（仍可恢复）。
- 触发面收敛：安全配置、提醒、云备份策略/通道开关、外观与图标风格写入后均调用 `notifyChange()`，与既有记账、账户、分类、预算、周期、报销页保持一致，全部进入 15 秒防抖自动备份。

### 3. 全量设置随备份导出/恢复（不含日志条目与敏感凭据）

- `EXPORT_SCHEMA_VERSION` 升至 **6**；`LedgerExportPayload.settings` 扩展为 `{ themePreference, iconStylePreference, appSettings }`。
- `appSettings` 为白名单键值快照：`theme_preference`、`icon_style_preference`、`diagnostics_config`、`cloud_backup_config`、`budget_config_v1`、`recurring_plans_v1`、`reimbursement_config_v1`、`reimbursement_records_v1`、`daily_reminder_config_v1`、`privacy_security_config_v1`、`onboarding_tips_seen_v1`、`categories_seeded_version`。
- **只存诊断配置、不存日志条目**；PIN 哈希与云盘密码/OAuth Token 存于 SecureStore，永不进入备份。
- 导入兼容 v1~v5：旧备份无 `appSettings` 时回落到仅恢复主题；白名单外的键一律忽略，超长值丢弃。
- 导入事务开始写配置前先清空预算 / 周期 / 报销配置与记录四类引用账本实体 ID 的键，避免旧备份未携带时残留指向已被替换账户/分类/交易的悬挂配置。

### 4. 入口收敛

- 删除 `app/(tabs)/_layout.tsx` 顶栏搜索按钮与 `headerSearchBtn` 样式；设置抽屉功能组首位新增「搜索账单」，扩宽 `SettingsRoutePath`。
- 删除 `app/account-form.tsx` 顶栏 `headerRight` 保存按钮与 `headerSaveBtn` 样式，贴底主按钮成为唯一保存入口。

## 实施（改动文件清单）

- 新增文件：
  - `docs/changes/0055-diagnostics-backup-export-and-entry-cleanup.md`
- 修改文件：
  - `src/shared/diagnostics/types.ts`、`logger.ts`、`logger.test.ts`、`app/diagnostics.tsx`、`src/db/database-context.tsx`、`src/features/settings/repository.ts` — 去 `verbose`、三条清理规则、白名单配置读写与启动应用
  - `src/features/accounts/service.ts`、`src/features/transactions/service.ts`、`src/features/quick-record/service.ts` — 全量写操作插桩
  - `src/features/cloud-backup/config-repository.ts`、`rules.ts`、`service.ts`、`google-drive-provider.ts`、`components/CloudSnapshotsSheet.tsx`、`service.test.ts`、`app/cloud-backup.tsx` — 默认开启、单文件滚动、Drive 覆盖语义、自动徽标与策略通知
  - `src/features/export/types.ts`、`formatter.ts`、`service.ts` — Schema v6 全量设置载荷与恢复
  - `src/features/security/security-context.tsx`、`app/reminders.tsx`、`src/features/settings/components/SettingsPanel.tsx` — 配置写入后通知账本变更
  - `app/(tabs)/_layout.tsx`、`app/account-form.tsx` — 搜索入口迁移与保存按钮收敛
  - `docs/architecture/overview.md`、`docs/README.md`、`docs/changes/README.md`、`CHANGELOG.md` — 规则与索引同步

## 执行验证记录

- **执行环境**：Windows（Node + Bun + Vitest + Android Gradle / SDK Build Tools 37.0.0，JAVA_HOME `Android Studio/jbr`）
- **验证命令与实际输出**：
  - `bun run verify` → `版本校验通过：v2.2.0`；`tsc --noEmit`、`eslint .` 无错误；`vitest run` → 39 个测试文件 / 158 用例全部通过（较基线新增日志清理与云备份默认开启相关用例）。
  - `bun x expo prebuild --platform android --no-install --clean` + `bun run build:apk` → `BUILD SUCCESSFUL`，产物 `app-release.apk`（65,201,730 bytes）。
  - `aapt2 dump badging` → `versionCode='48' versionName='2.2.0'`；`apksigner verify` 退出码 0，证书 SHA-256 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`。
  - APK SHA-256：`b3df3efda0b8b55c5d31e17df45ea5d785bd3eaf4eb05460825d7f5419e50d59`。
- **验证结论**：类型、Lint 与全量单测通过；日志清理规则（条数/字节）、导出 Schema v6 往返、云备份自动单文件路径均有覆盖或由既有用例回归；Android Release 包名/版本/签名校验通过。
- **已知限制**：Google Drive `PATCH` 覆盖与 WebDAV 单文件覆盖需真实云账号联调；真机观感与云端滚动效果需在 Android 设备复核。

## 后续验证建议

1. 在诊断日志页切换三条清理上限，确认旧条目被裁剪且最新记录保留。
2. 配置 WebDAV 后连续记账，确认云端始终只有一份 `ZeroTally-auto.json` 被覆盖，手动「立即备份」仍新增时间戳快照。
3. 导出全量 JSON，检查 `settings.appSettings` 覆盖预算/周期/报销/提醒/安全开关且不含任何凭据；清空后导入确认全部设置恢复。
4. 确认明细页顶栏无搜索按钮，设置抽屉「搜索账单」可正常进入；账户表单仅保留底部保存按钮。