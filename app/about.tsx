/**
 * 约束简报（Workflow B）：
 * - 信息层级：主（顶部品牌徽章 + 应用名与版本号）、次（软件核心特性清单与隐私/开源入口）、弱（协议说明）
 * - 视觉统一：复用 SurfaceCard、SettingLinkRow 与 InsetDivider，保持原内容结构与重心不变
 */
import { Stack, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppUpdate } from '../src/features/app-update';
import { hapticLight, hapticSuccess } from '../src/shared/haptics/haptics';
import { getAppVersion } from '../src/shared/version/app-version';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { InsetDivider } from '../src/shared/ui/InsetDivider';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SettingLinkRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

const REPO_URL = 'https://github.com/zerobiubiu/ZeroTally';
const DIAGNOSTICS_UNLOCK_TAPS = 5;
const DIAGNOSTICS_TAP_WINDOW_MS = 2500;

export default function AboutScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const appVersion = getAppVersion();
  const { checking: checkingUpdate, checkNow: checkForUpdate } = useAppUpdate();
  const tapCountRef = useRef(0);
  const lastTapMsRef = useRef(0);
  const [tapHint, setTapHint] = useState<string | null>(null);

  const handlePressVersion = () => {
    const now = Date.now();
    if (now - lastTapMsRef.current > DIAGNOSTICS_TAP_WINDOW_MS) {
      tapCountRef.current = 0;
    }
    lastTapMsRef.current = now;
    tapCountRef.current += 1;

    if (tapCountRef.current >= DIAGNOSTICS_UNLOCK_TAPS) {
      tapCountRef.current = 0;
      setTapHint(null);
      hapticSuccess();
      // 仅直达隐藏诊断页，不擅自改写「在高级设置显示入口」开关（默认保持关闭，由用户在诊断页自主决定）
      router.push('/diagnostics');
      return;
    }

    if (tapCountRef.current >= 3) {
      hapticLight();
      setTapHint(`再点击 ${DIAGNOSTICS_UNLOCK_TAPS - tapCountRef.current} 次打开诊断日志`);
    }
  };

  const highlights: readonly { icon: string; title: string; subtitle: string }[] = [
    {
      icon: 'shield-checkmark-outline',
      title: '本地优先，主权归己',
      subtitle:
        '账本默认存于本机 SQLite 无需注册；仅主动配置 WebDAV / Google Drive 后同步至自有网盘，敏感配置只存本机',
    },
    {
      icon: 'calculator-outline',
      title: '整数「分」原子记账',
      subtitle:
        '收支和余额同步更新。支持多货币账户、交易时汇率快照与手动改汇率；退款可在高级设置中选择计入收入或冲减原支出，切换不改账户余额。',
    },
    {
      icon: 'flash-outline',
      title: '快捷记账，原地拖拽与整理',
      subtitle: '上滑底栏左侧新建、右侧编辑图标切换抖动整理，按下即浮起并带原生触感反馈，红杠确认删除。批量记账位于设置侧栏「账务工具」。',
    },
    {
      icon: 'code-working-outline',
      title: '开放 JSON 格式无锁定',
      subtitle:
        'Schema v9 完整 JSON 备份与分类配置导入导出，可选独立备份密码加密及覆盖前本机回滚点保护',
    },
    {
      icon: 'document-attach-outline',
      title: '本地账单导入与账户对账',
      subtitle:
        '本地解析微信 / 支付宝 / 银行流水，支持查重、分类建议与批次撤销；账户对账定位差额并保留历史',
    },
    {
      icon: 'trending-up-outline',
      title: '预算、现金流与资产洞察',
      subtitle:
        '二级分类预算与每日可用、未来 12 个月现金流预测、订阅管理、房贷分段利率与净资产增长归因',
    },
  ];

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '关于' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        <View
          style={[
            styles.brandCard,
            {
              backgroundColor: theme.colors.heroBg,
              borderColor: theme.colors.heroDivider,
              borderWidth: theme.mode === 'dark' ? theme.borderWidth.hairline : 0,
              borderRadius: 16,
              paddingVertical: theme.spacing.xl,
              paddingHorizontal: theme.spacing.lg,
            },
          ]}
        >
          <View
            style={[
              styles.logoBadge,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: 16,
              },
            ]}
          >
            <AppIcon name="wallet-outline" size={30} color={theme.colors.action} />
          </View>
          <Text
            style={{
              color: theme.colors.heroText,
              fontSize: theme.fontSize.xxl,
              fontWeight: theme.fontWeight.semibold,
              marginTop: theme.spacing.md,
              letterSpacing: -0.4,
            }}
          >
            ZeroTally
          </Text>
          <Pressable onPress={handlePressVersion} hitSlop={10}>
            <Text
              style={{
                color: theme.colors.heroSubtext,
                fontSize: theme.fontSize.sm,
                marginTop: theme.spacing.xs,
                textAlign: 'center',
              }}
            >
              版本 v{appVersion} · 本地离线个人记账与资产管理
            </Text>
          </Pressable>
          {tapHint ? (
            <Text
              style={{
                color: theme.colors.heroSubtext,
                fontSize: theme.fontSize.xs,
                marginTop: 4,
                opacity: 0.85,
              }}
            >
              {tapHint}
            </Text>
          ) : null}
        </View>

        <SurfaceCard>
          {highlights.map((item, idx) => (
            <View key={item.title}>
              <View style={styles.featureRow}>
                <View
                  style={[
                    styles.featureIcon,
                    {
                      backgroundColor: theme.colors.actionSurface,
                      borderRadius: 10,
                    },
                  ]}
                >
                  <AppIcon name={item.icon} size={18} color={theme.colors.action} />
                </View>
                <View style={styles.featureBody}>
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {item.title}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      marginTop: 2,
                      lineHeight: 18,
                    }}
                  >
                    {item.subtitle}
                  </Text>
                </View>
              </View>
              {idx < highlights.length - 1 ? <InsetDivider /> : null}
            </View>
          ))}
        </SurfaceCard>

        <SurfaceCard>
          <SettingLinkRow
            title="检查更新"
            subtitle="仅直连官方 GitHub Release（HTTPS + SHA-256 + 签名校验）"
            valueText={checkingUpdate ? '检查中…' : `v${appVersion}`}
            disabled={checkingUpdate}
            accessibilityLabel="检查应用更新"
            onPress={() => void checkForUpdate()}
            showDivider
          />
          <SettingLinkRow
            title="隐私说明"
            accessibilityLabel="查看隐私说明"
            onPress={() => {
              hapticLight();
              router.push('/privacy');
            }}
            showDivider
          />
          <SettingLinkRow
            title="开源仓库"
            accessibilityRole="link"
            accessibilityLabel="打开 GitHub 开源仓库"
            onPress={() => {
              hapticLight();
              void Linking.openURL(REPO_URL).catch(() => {});
            }}
            rightAccessory={
              <View style={styles.linkRight}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  GitHub
                </Text>
                <AppIcon name="open-outline" size={16} color={theme.colors.textMuted} />
              </View>
            }
            showDivider
          />
          <SettingLinkRow title="开源协议" valueText="MIT License" showChevron={false} />
        </SurfaceCard>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  brandCard: {
    alignItems: 'center',
  },
  logoBadge: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  featureIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureBody: {
    flex: 1,
    minWidth: 0,
  },
  linkRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
