/**
 * 应用内升级 Feature 公共 API。
 */
export { AppUpdateDialog, type AppUpdateDialogPhase } from './components/AppUpdateDialog';
export {
  AppUpdateProvider,
  useAppUpdate,
  type AppUpdateContextValue,
} from './components/AppUpdateHost';
export { AppUpdateSettingsSection } from './components/AppUpdateSettingsSection';
export { PostUpgradeDialog } from './components/PostUpgradeDialog';
export {
  APP_UPDATE_CONFIG_KEY,
  DEFAULT_APP_UPDATE_SETTINGS,
  getAppUpdateSettings,
  saveAppUpdateSettings,
} from './repository';
export {
  LATEST_RELEASE_API_URL,
  RELEASES_PAGE_URL,
  assertStrictHttpsUpdateUrl,
  formatBytes,
  isNewerReleaseVersion,
} from './rules';
export {
  checkForAppUpdate,
  handlePostUpgradeOnLaunch,
  runAutoUpdateCheckOnLaunch,
} from './service';
export type {
  AppUpdateCheckResult,
  AppUpdateReleaseInfo,
  AppUpdateSettings,
  PostUpgradeSummary,
} from './types';
