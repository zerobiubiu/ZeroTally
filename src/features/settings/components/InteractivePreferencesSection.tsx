import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import {
  hapticLight,
  setHapticsEnabled,
} from '../../../shared/haptics/haptics';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SettingSwitchRow } from '../../../shared/ui/SettingRow';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useToast } from '../../../shared/ui/ToastProvider';
import {
  getHapticsEnabledSetting,
  getLedgerRowNoteSetting,
  setHapticsEnabledSetting,
  setLedgerRowNoteSetting,
} from '../repository';

/** 高级设置 › 交互偏好：明细行备注摘要与全局触感反馈开关 */
export function InteractivePreferencesSection(): React.JSX.Element {
  const { db, revision, notifyChange } = useDatabase();
  const { showToast } = useToast();
  const [rowNoteEnabled, setRowNoteEnabled] = useState(true);
  const [hapticsEnabled, setHapticsEnabledState] = useState(true);

  useEffect(() => {
    let active = true;
    void Promise.all([getLedgerRowNoteSetting(db), getHapticsEnabledSetting(db)])
      .then(([rowNote, haptics]) => {
        if (!active) return;
        setRowNoteEnabled(rowNote);
        setHapticsEnabledState(haptics);
        setHapticsEnabled(haptics);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db, revision]);

  const handleToggleRowNote = (next: boolean) => {
    setRowNoteEnabled(next);
    void setLedgerRowNoteSetting(db, next)
      .then(() => notifyChange())
      .catch((err) => {
        setRowNoteEnabled(!next);
        showToast({
          message: err instanceof Error ? err.message : '保存偏好失败',
          tone: 'warning',
        });
      });
  };

  const handleToggleHaptics = (next: boolean) => {
    setHapticsEnabledState(next);
    setHapticsEnabled(next);
    if (next) hapticLight();
    void setHapticsEnabledSetting(db, next)
      .then(() => notifyChange())
      .catch((err) => {
        setHapticsEnabledState(!next);
        setHapticsEnabled(!next);
        showToast({
          message: err instanceof Error ? err.message : '保存偏好失败',
          tone: 'warning',
        });
      });
  };

  return (
    <View>
      <SectionHeader title="交互偏好" />
      <SurfaceCard>
        <SettingSwitchRow
          title="明细行显示备注摘要"
          subtitle="同日多笔同分类支出直接显示「时间 · 备注」"
          value={rowNoteEnabled}
          onValueChange={handleToggleRowNote}
          showDivider
        />
        <SettingSwitchRow
          title="触感反馈"
          subtitle="操作确认、切档与保存时轻震；关闭后全应用静音"
          value={hapticsEnabled}
          onValueChange={handleToggleHaptics}
        />
      </SurfaceCard>
    </View>
  );
}
