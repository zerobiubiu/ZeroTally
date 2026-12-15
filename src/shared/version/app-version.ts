import Constants from 'expo-constants';
import pkg from '../../../package.json';

/**
 * 获取当前应用版本号（以 package.json / app.json 为唯一事实来源，杜绝页面硬编码回退版本漂移）。
 */
export function getAppVersion(): string {
  return Constants.expoConfig?.version ?? pkg.version;
}
