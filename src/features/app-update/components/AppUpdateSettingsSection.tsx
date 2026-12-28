/**
 * 高级设置 › 应用更新：控制默认关闭的启动自动检查开关，并提供立即检查更新入口。
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SettingLinkRow, SettingSwitchRow } from '../../../shared/ui/SettingRow';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useToast } from '../../../shared/ui/ToastProvider';
import { getAppVersion } from '../../../shared/version/app-version';
import { getAppUpdateSettings, saveAppUpdateSettings } from '../repository';
import { useAppUpdate } from './AppUpdateHost';

export function AppUpdateSettingsSection(): React.JSX.Element {
  const { db, revision } = useDatabase();
  const { showToast } = useToast();
  const { checking, checkNow } = useAppUpdate();
  const [autoCheck, setAutoCheck] = useState(false);

  useEffect(() => {
    let active = true;
    void getAppUpdateSettings(db)
      .then((settings) => {
        if (active) setAutoCheck(settings.autoCheckOnLaunch);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db, revision]);

  const handleToggleAutoCheck = (next: boolean) => {
    setAutoCheck(next);
    void saveAppUpdateSettings(db, { autoCheckOnLaunch: next }).catch((err) => {
      setAutoCheck(!next);
      showToast({
        message: err instanceof Error ? err.message : '保存更新偏好失败',
        tone: 'warning',
      });
    });
  };

  return (
    <View>
      <SectionHeader title="应用更新" />
      <SurfaceCard>
        <SettingSwitchRow
          title="启动时自动检查更新"
          subtitle="默认关闭；开启后每天最多静默检查一次官方 GitHub Release，仅提醒不自动下载"
          value={autoCheck}
          onValueChange={handleToggleAutoCheck}
          showDivider
        />
        <SettingLinkRow
          title="检查更新"
          subtitle="直连官方 HTTPS 校验 SHA-256 与签名指纹，点击升级后自动完成下载与安装"
          valueText={checking ? '检查中…' : `v${getAppVersion()}`}
          icon="cloud-download-outline"
          disabled={checking}
          onPress={() => void checkNow()}
        />
      </SurfaceCard>
    </View>
  );
}
