/**
 * 应用设置 Feature 公共 API。
 */
export {
  DEFAULT_DIAGNOSTIC_CONFIG,
  DIAGNOSTICS_CONFIG_KEY,
  EXPORTABLE_SETTING_KEYS,
  LEDGER_REFERENCING_SETTING_KEYS,
  SETTLE_CATEGORY_MEMORY_KEY,
  filterExportableAppSettings,
  getAppSetting,
  getDiagnosticConfig,
  getSettleCategoryMemory,
  getThemePreferenceSetting,
  parseSettleCategoryMemory,
  saveSettleCategoryMemory,
  setAppSetting,
  setDiagnosticConfig,
  setThemePreferenceSetting,
  type SettleCategoryMemory,
} from './repository';
