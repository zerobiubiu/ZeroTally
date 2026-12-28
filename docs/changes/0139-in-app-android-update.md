# 0139 · 新增 Android 应用内升级能力（v2.31.0）

- **状态**：已执行
- **影响范围**：`plugins/with-android-app-updater.js`、`src/features/app-update/`、`app/about.tsx`、`app/advanced-settings.tsx`、`app/privacy.tsx`、`app/_layout.tsx`、`app.json`、`package.json`、`.github/workflows/release-apk.yml`、`AGENTS.md`、`CHANGELOG.md`、`README.md`、`docs/`
- **生效版本**：v2.31.0（Android `versionCode` 115）
- **前置文档**：无（数据库 Schema v12 与备份格式 v9 不变）

## 背景

ZeroTally 已通过 GitHub Releases（`zerobiubiu/ZeroTally`）发布正式签名的 Android Release APK 与 `.sha256` 校验文件，但此前用户必须手动打开浏览器下载并从文件管理器安装。本变更在守住「本地离线优先、默认零后台联网、零新增 npm 依赖」约束下，补齐应用内升级全链路，并同步修补 `versionCode` 发布门禁、应用层强制 HTTPS 校验及 Android 13+ 通知兜底权限引导三处边界。

## 方案

1. **零新增依赖原生插件（`plugins/with-android-app-updater.js`）**：
   - 声明 `REQUEST_INSTALL_PACKAGES` 与 `UPDATE_PACKAGES_WITHOUT_USER_ACTION` 权限。
   - 注册 `ZeroTallyAppUpdaterModule`、`ZeroTallyAppUpdaterPackage`、非导出 `ZeroTallyAppUpdateStatusReceiver`（`PackageInstaller` 回调）与非导出 `ZeroTallyAppUpdateReplacedReceiver`（监听 `ACTION_MY_PACKAGE_REPLACED`，不含 `<data>`）。
   - 向 `MainApplication.kt` 自动挂载 `ZeroTallyAppUpdaterPackage()`，向 `proguard-rules.pro` 写入 R8 Keep 规则。
   - 在原生层实现 `openStrictHttpsConnection`：关闭自动重定向，逐跳强校验 `https://`、无 userinfo、仅 443 端口、域名限定 `api.github.com` / `github.com` / `objects.githubusercontent.com` / `release-assets.githubusercontent.com`（兼容仓库 `cleartextTrafficPermitted="true"` 背景下的局域网 WebDAV，绝不在更新链路发生明文降级），并在握手/重定向期同步挂载 `activeConnection` 与 `cancelFlag`，确保取消下载始终返回 `E_UPDATER_CANCELLED`。
   - 流式下载到私有缓存 `cacheDir/app-updates/`，边下边算 SHA-256；下载完成与提交 `PackageInstaller` 会话前双重校验包名、`versionCode > installedVersionCode` 及签名证书 SHA-256 指纹一致。
   - 升级完成后清理 APK 缓存、发送内部广播 `${packageName}.ACTION_WIDGET_REFRESH` 刷新桌面小组件（无反射，R8 安全）、尽力自动重开新版本，并在已授权通知权限前提下投递可点击完成通知兜底（启动消费状态时立即取消该通知）。
2. **JS 更新切片（`src/features/app-update/`）**：
   - `types.ts`、`rules.ts`（及单测 `rules.test.ts`）、`native-updater.ts`、`repository.ts`（设备本地键 `app_update_config_v1`，不加入 `EXPORTABLE_SETTING_KEYS`）、`service.ts`、`index.ts`。
   - UI 复用 `ConfirmDialog` / `SurfaceCard` / `SettingRow`：`useAppUpdateFlow.ts`、`AppUpdateDialog.tsx`、`PostUpgradeDialog.tsx`、`AppUpdateHost.tsx`（单实例 `AppUpdateProvider` / `useAppUpdate`，避免多页面重复订阅原生事件与启动双弹窗竞态）、`AppUpdateSettingsSection.tsx`。
   - 默认零后台联网，仅在「关于」页与「高级设置 › 应用更新」手动检查；可选「启动时自动检查更新」（默认关，24h 冷却，仅提醒不自动下载）。
   - Android 13+ 若未授权 `POST_NOTIFICATIONS`，升级对话框明确提示“若被系统后台限制拦截则不会弹完成通知，需手动从桌面启动”，并提供可选授权按钮。
3. **发布与文档联动**：
   - `.github/workflows/release-apk.yml` 的 `build` checkout 启用 `fetch-depth: 0`，Tag 发版强制校验当前 `expo.android.versionCode` 严格高于所有历史 `v*` 标签最大值；更新 `AGENTS.md` 版本规则。
   - 更新 `app/privacy.tsx`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`；版本升至 `v2.31.0`（`versionCode` 115）。

## 实施（改动文件清单）

- 新增：`plugins/with-android-app-updater.js`
- 新增：`src/features/app-update/{types,rules,rules.test,native-updater,repository,service,index}.ts`
- 新增：`src/features/app-update/components/{AppUpdateDialog,PostUpgradeDialog,AppUpdateHost,AppUpdateSettingsSection}.tsx`、`src/features/app-update/components/useAppUpdateFlow.ts`
- 修改：`app.json`、`package.json`、`app/about.tsx`、`app/advanced-settings.tsx`、`app/privacy.tsx`、`app/_layout.tsx`
- 修改：`.github/workflows/release-apk.yml`、`AGENTS.md`、`CHANGELOG.md`、`README.md`、`docs/architecture/overview.md`、`docs/README.md`

## 执行验证记录

- **执行环境**：Windows x64，`bun@1.4.5`，Android Studio JBR，Android Build-Tools `37.0.0`，`compileSdk 37` / `targetSdk 36` / `minSdk 24`，ABI `arm64-v8a,x86_64`。
- **静态与单测门禁**（`bun run verify`）：
  - `check:version`：通过（`v2.31.0`，`versionCode=115`，README 已同步，SQLite Schema `v12`，备份格式 `v9`）。
  - `tsc --noEmit`：0 错误。
  - `eslint .`：0 错误、4 条既有 `max-lines` 告警（本次新增与修改文件 0 告警）。
  - `vitest run`：91 个测试文件、479 条用例全部通过（含 `src/features/app-update/rules.test.ts`）。
- **CI `versionCode` 门禁本地仿真**：
  - `GITHUB_REF_NAME=v2.31.0`：`pass: v2.31.0 versionCode=115 > v2.30.0:114`。
  - 负向用例（`versionCode=114`）：`blocked=true`。
- **Android Release 打包与产物校验**（`expo prebuild --platform android --no-install && rm -f android/app/build/outputs/apk/release/app-release.apk && bun run build:apk`）：
  - `BUILD SUCCESSFUL in 4m 38s`（`signing.local.json`，Alias `zerotally-release`）。
  - 产物：`android/app/build/outputs/apk/release/app-release.apk`（`67261110` 字节 / `64.15 MB`，mtime `2026-12-28 17:49:25.840068900 +0800`）。
  - SHA-256：`d898623f0c2ee08b84e4696fdd1bb95819ef43ca3f6302f7959b466cad23032b`。
  - `aapt2 dump badging`：`package: name='com.keepaccounts.app' versionCode='115' versionName='2.31.0'`；包含 `REQUEST_INSTALL_PACKAGES`、`UPDATE_PACKAGES_WITHOUT_USER_ACTION`；不含 `SYSTEM_ALERT_WINDOW`。
  - `apksigner verify`：退出码 `0`；V2 签名证书 SHA-256 为 `2637326a44ca229f97c62ee4cd72f7ea0082cba1792558ee726c93086a1fbebc`（与正式发行证书一致）。
- **验证结论**：通过（构建、签名、权限与 CI 门禁全部达标）。
- **已知限制**：未在真机/模拟器上执行跨版本实包升级（需要后续发布更高 `versionCode` 的正式签名版本后按「后续验证建议」实测 `PackageInstaller` 与国产 ROM 后台启动拦截表现）。

## 后续验证建议

- 在 Android 12+ 与 Android 13/14/15 真机（覆盖未授通知权限与已授通知权限两种状态）安装 v2.31.0 正式签名包后，发布一个更高 `versionCode` 的正式签名版本（如 v2.31.1 / 116），端到端实测：
  1. 手动检查更新 → SHA-256 校验 → 首次「安装未知应用」授权引导与返回自动续装；
  2. `PackageInstaller` 免确认/确认框分支、`MY_PACKAGE_REPLACED` 清理缓存与小组件刷新、BAL 拦截时通知兜底；
  3. 篡改 SHA-256、签名不匹配或低 `versionCode` 测试包被原生层拒装；
  4. 国内网络直连失败时「浏览器打开 Release」兜底可用。
