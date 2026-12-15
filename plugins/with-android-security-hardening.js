const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const TOOLS_NAMESPACE = 'http://schemas.android.com/tools';
const SYSTEM_ALERT_WINDOW_PERMISSION = 'android.permission.SYSTEM_ALERT_WINDOW';
const NETWORK_SECURITY_CONFIG_REF = '@xml/network_security_config';

const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<!--
  ZeroTally Android 网络安全配置（分层安全设计说明）：
  1. Android network_security_config.xml 的 <domain> 标签不支持 RFC1918 私网段通配符
     （10.0.0.0/8、172.16.0.0/12、192.168.0.0/16），若系统层全局禁用明文流量，会导致
     Release 安装包无法连接用户自建的局域网 NAS WebDAV。
  2. 明文 HTTP 放行边界由应用层 normalizeWebDavServerUrl 严格把关：默认强制 HTTPS，仅当用户
     显式勾选「允许 HTTP 明文连接」且目标主机属于 RFC1918 私网 / localhost / .local 时才允许
     发起 http:// 请求；所有公网地址一律在应用层拒绝明文传输。
  3. 证书信任锚显式限定为系统根证书（system），不信任用户导入证书，降低 TLS 中间人风险。
-->
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

const RELEASE_ANDROID_MANIFEST_XML = `<?xml version="1.0" encoding="utf-8"?>
<!--
  仅在 Release 构建中通过 tools:node="remove" 强制移除悬浮窗权限（SYSTEM_ALERT_WINDOW），
  确保即使三方依赖注入该权限也会被 Manifest Merger 剥离；
  Debug 构建继续由 src/debug/AndroidManifest.xml 保留该权限以支持 RN 调试菜单。
-->
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="${SYSTEM_ALERT_WINDOW_PERMISSION}" tools:node="remove" />
</manifest>
`;

function writeFileEnsuringDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function mergeToolsReplace(existingValue, attributeName) {
  const items = String(existingValue || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (!items.includes(attributeName)) {
    items.push(attributeName);
  }
  return items.join(',');
}

/**
 * Expo Config Plugin：Android 发布安全基线加固。
 * 1. 关闭 Android Auto Backup（android:allowBackup="false"），并通过 tools:replace 防合并冲突，
 *    同时保留 expo-secure-store 注入的 fullBackupContent / dataExtractionRules 属性避免冲突。
 * 2. 从主 AndroidManifest.xml 移除 SYSTEM_ALERT_WINDOW，并额外生成 src/release/AndroidManifest.xml
 *    使用 tools:node="remove" 在 Release 构建中兜底剥离（Debug 仍由 src/debug/AndroidManifest.xml 提供）。
 * 3. 注入 res/xml/network_security_config.xml 并挂载到 <application>，仅信任系统根证书并兼容应用层受控的局域网 WebDAV。
 */
function withAndroidSecurityHardening(config) {
  const withFiles = withDangerousMod(config, [
    'android',
    async (mod) => {
      const appSrcRoot = path.join(mod.modRequest.platformProjectRoot, 'app', 'src');
      writeFileEnsuringDir(
        path.join(appSrcRoot, 'main', 'res', 'xml', 'network_security_config.xml'),
        NETWORK_SECURITY_CONFIG_XML
      );
      writeFileEnsuringDir(
        path.join(appSrcRoot, 'release', 'AndroidManifest.xml'),
        RELEASE_ANDROID_MANIFEST_XML
      );
      return mod;
    },
  ]);

  return withAndroidManifest(withFiles, (mod) => {
    const manifest = mod.modResults.manifest;
    if (!manifest) {
      return mod;
    }

    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = TOOLS_NAMESPACE;
    }

    // 主 Manifest 不携带 SYSTEM_ALERT_WINDOW；Debug 构建由 src/debug/AndroidManifest.xml 单独声明
    if (Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = manifest['uses-permission'].filter(
        (item) => item?.$?.['android:name'] !== SYSTEM_ALERT_WINDOW_PERMISSION
      );
    }

    const appNode = manifest.application?.[0];
    if (appNode) {
      appNode.$ = appNode.$ || {};
      appNode.$['android:allowBackup'] = 'false';
      appNode.$['tools:replace'] = mergeToolsReplace(
        appNode.$['tools:replace'],
        'android:allowBackup'
      );
      appNode.$['android:networkSecurityConfig'] = NETWORK_SECURITY_CONFIG_REF;
    }

    return mod;
  });
}

module.exports = withAndroidSecurityHardening;
