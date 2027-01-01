/**
 * 约束简报（Workflow B / C）：
 * - 侧栏布局：顶栏右侧「i」图标直达关于 -> 外观切换（系统/浅色/深色）固定置顶 -> 四组功能卡片 -> 底部居中版本号
 * - 统一复用 SurfaceCard、compact SettingLinkRow 与分组状态摘要，优先保持单手触达效率与稳定分级
 */
import { useRouter } from 'expo-router';
import React, { useRef } from 'react';
import { Platform, Pressable, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../../db/database-context';
import { useSecurity } from '../../security/security-context';
import { getAppVersion } from '../../../shared/version/app-version';
import { hapticLight, hapticSuccess } from '../../../shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../../../shared/layout/content-width-rules';
import { useContentWidth } from '../../../shared/layout/use-content-width';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SettingLinkRow } from '../../../shared/ui/SettingRow';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme, type ThemePreference } from '../../../theme/theme-context';
import { setThemePreferenceSetting } from '../repository';
import { useSettingsStatusSummaries } from './useSettingsStatusSummaries';

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: '系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

type SettingsRoutePath =
  | '/search'
  | '/batch-record'
  | '/categories'
  | '/currency-settings'
  | '/statement-import'
  | '/reconciliation'
  | '/recurring'
  | '/cashflow'
  | '/budgets'
  | '/reimbursements'
  | '/cloud-backup'
  | '/backup-protection'
  | '/security'
  | '/reminders'
  | '/gestures-guide'
  | '/about'
  | '/diagnostics'
  | '/advanced-settings';

export interface SettingsPanelProps {
  variant?: 'drawer' | 'page';
  onClose?: () => void;
}

export function SettingsPanel({
  variant = 'page',
  onClose,
}: SettingsPanelProps): React.JSX.Element {
  const { theme, preference, setPreference } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { config: securityConfig, ready: securityReady } = useSecurity();
  const summaries = useSettingsStatusSummaries(db, revision);

  const appVersion = getAppVersion();
  const versionTapCountRef = useRef(0);
  const versionLastTapMsRef = useRef(0);

  const handlePressFooterVersion = () => {
    const now = Date.now();
    if (now - versionLastTapMsRef.current > 2500) {
      versionTapCountRef.current = 0;
    }
    versionLastTapMsRef.current = now;
    versionTapCountRef.current += 1;

    if (versionTapCountRef.current >= 5) {
      versionTapCountRef.current = 0;
      hapticSuccess();
      onClose?.();
      // 仅直达隐藏诊断页，不擅自打开「在高级设置显示入口」开关
      router.push('/diagnostics');
      return;
    }
    if (versionTapCountRef.current >= 3) {
      hapticLight();
    }
  };
  const isDrawer = variant === 'drawer';
  const topInset = isDrawer
    ? Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top
    : 0;

  const handleSelectTheme = (next: ThemePreference) => {
    if (next === preference) {
      return;
    }
    setPreference(next);
    void setThemePreferenceSetting(db, next)
      .then(() => notifyChange())
      .catch(() => {});
  };

  const navigateTo = (pathname: SettingsRoutePath) => {
    hapticLight();
    onClose?.();
    router.push(pathname);
  };

  type SettingsEntry = {
    key: string;
    label: string;
    icon: string;
    path: SettingsRoutePath;
    valueText?: string;
  };

  const securitySummary = securityReady
    ? securityConfig.appLockEnabled
      ? '应用锁已开'
      : '应用锁已关'
    : undefined;

  const accountingTools: readonly SettingsEntry[] = [
    { key: 'search', label: '搜索账单', icon: 'search-outline', path: '/search' },
    { key: 'batch-record', label: '批量记账', icon: 'layers-outline', path: '/batch-record' },
    { key: 'categories', label: '分类管理', icon: 'pricetags-outline', path: '/categories' },
    {
      key: 'statement-import',
      label: '账单导入',
      icon: 'document-attach-outline',
      path: '/statement-import',
      valueText: summaries.statementImport,
    },
    {
      key: 'reconciliation',
      label: '账户对账',
      icon: 'checkmark-done-outline',
      path: '/reconciliation',
      valueText: summaries.reconciliation,
    },
  ];

  const financePlanning: readonly SettingsEntry[] = [
    {
      key: 'currency-settings',
      label: '货币与汇率',
      icon: 'cash-outline',
      path: '/currency-settings',
      valueText: summaries.currency,
    },
    {
      key: 'budgets',
      label: '预算管理',
      icon: 'pie-chart-outline',
      path: '/budgets',
      valueText: summaries.budgets,
    },
    {
      key: 'recurring',
      label: '周期账单',
      icon: 'repeat-outline',
      path: '/recurring',
      valueText: summaries.recurring,
    },
    { key: 'cashflow', label: '现金流与订阅', icon: 'trending-up-outline', path: '/cashflow' },
    {
      key: 'reimbursements',
      label: '报销追踪',
      icon: 'receipt-outline',
      path: '/reimbursements',
      valueText: summaries.reimbursement,
    },
  ];

  const dataSecurity: readonly SettingsEntry[] = [
    {
      key: 'cloud-backup',
      label: '云备份',
      icon: 'cloud-upload-outline',
      path: '/cloud-backup',
      valueText: summaries.cloudBackup,
    },
    {
      key: 'backup-protection',
      label: '备份保护',
      icon: 'lock-closed-outline',
      path: '/backup-protection',
      valueText: summaries.backupProtection,
    },
    {
      key: 'security',
      label: '隐私与安全',
      icon: 'shield-checkmark-outline',
      path: '/security',
      valueText: securitySummary,
    },
    { key: 'advanced', label: '高级设置', icon: 'construct-outline', path: '/advanced-settings' },
  ];

  const preferenceHelp: readonly SettingsEntry[] = [
    {
      key: 'reminders',
      label: '提醒与小组件',
      icon: 'notifications-outline',
      path: '/reminders',
      valueText: summaries.reminders,
    },
    {
      key: 'gestures-guide',
      label: '手势与快捷技巧',
      icon: 'hand-left-outline',
      path: '/gestures-guide',
    },
  ];

  const renderGroup = (
    title: string,
    entries: readonly SettingsEntry[]
  ): React.JSX.Element => (
    <View style={styles.groupBlock}>
      <Text
        style={{
          color: theme.colors.textMuted,
          fontSize: theme.fontSize.xs,
          fontWeight: theme.fontWeight.semibold,
          marginBottom: 6,
          paddingHorizontal: 4,
        }}
      >
        {title}
      </Text>
      <SurfaceCard>
        {entries.map((item, idx) => (
          <SettingLinkRow
            key={item.key}
            title={item.label}
            icon={item.icon}
            valueText={item.valueText}
            compact
            onPress={() => navigateTo(item.path)}
            showDivider={idx < entries.length - 1}
          />
        ))}
      </SurfaceCard>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceGrouped }]}>
      {isDrawer ? (
        <View
          style={[
            styles.drawerHeader,
            {
              backgroundColor: theme.colors.heroBg,
              paddingTop: topInset + theme.spacing.md,
              paddingHorizontal: theme.spacing.lg,
              paddingBottom: theme.spacing.lg,
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              color: theme.colors.heroText,
              fontSize: theme.fontSize.xxl,
              fontWeight: theme.fontWeight.semibold,
              letterSpacing: -0.4,
            }}
          >
            ZeroTally
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关于"
            onPress={() => navigateTo('/about')}
            hitSlop={10}
            style={({ pressed }) => [
              styles.drawerHeaderActionBtn,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon
              name="information-circle-outline"
              size={24}
              color={theme.colors.heroText}
            />
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.scrollContent,
          contentContainerLayoutStyle(contentLayout),
          {
            paddingHorizontal: 14,
            paddingTop: 14,
            paddingBottom: Math.max(insets.bottom, 16) + 12,
          },
        ]}
      >
        <View>
          <SurfaceCard padding="md" style={{ marginBottom: 16 }}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
                marginBottom: 8,
              }}
            >
              外观
            </Text>
            <SlidingSegmentedControl
              options={THEME_OPTIONS}
              value={preference}
              onChange={handleSelectTheme}
              fullWidth
              height={40}
              shape="pill"
              trackTone="surface"
              textSize="sm"
            />
          </SurfaceCard>
          {renderGroup('账务工具', accountingTools)}
          {renderGroup('财务规划', financePlanning)}
          {renderGroup('数据与安全', dataSecurity)}
          {renderGroup('偏好与帮助', preferenceHelp)}
        </View>

        {/* 最底部居中版本标识（连点 5 次可唤出隐藏诊断日志） */}
        <View style={styles.versionFooter}>
          <Pressable onPress={handlePressFooterVersion} hitSlop={10}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
              }}
            >
              ZeroTally v{appVersion}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  drawerHeaderActionBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupBlock: {
    marginBottom: 16,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
  },
  versionFooter: {
    alignItems: 'center',
    paddingTop: 20,
    paddingBottom: 6,
  },
});
