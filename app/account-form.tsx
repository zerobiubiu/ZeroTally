/**
 * 约束简报（Workflow B / C）：
 * - 视觉层级：柔和浅灰画布（surfaceGrouped）配纯白无描边卡片（圆角 14px，内部控件 10px），卡片内部采用缩进极浅分割线（divider）
 * - 模块权重由重到轻：顶部模板类型条（六选，创建后锁定）+ 子类型条 → 核心信息卡（左嵌 40×40 可换图标徽章 + 名称、大号等宽初始余额聚焦态、单行备注）→ 账户信息平铺双列压缩卡（全模板可填）+ 模板专属信息卡（信用卡账期 / 欠款借出利息与提醒 / 固定存款）→ 单行平铺三项可勾选属性胶囊（净资产 ⊆ 总资产联动）→ 贴底主保存按钮（唯一保存入口）
 * - 零业务破坏：完全沿用既有接口字段、默认值、类型驱动性质与校验规则；编辑态兼容全部字段回显与底部账户管理（归档 / 恢复 / 三重确认删除）
 * - 新建态账户名称智能默认：默认名（手动切换过的图标显示名 > 当前类型 label）仅作「账户名称：xx」占位提示不写入输入框，空输入保存直接落默认名；编辑态回显与空名校验保持现状
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { requestDueReminderPermission } from '../src/features/reminders/native-reminder';
import { AccountDeleteFlow } from '../src/features/accounts/components/AccountDeleteFlow';
import { AccountIconPickerSheet } from '../src/features/accounts/components/AccountIconPickerSheet';
import {
  formatCardNumberInput,
  truncateSignedDecimalsInput,
} from '../src/features/accounts/form-rules';
import {
  MAX_ACCOUNT_NAME_LENGTH,
  MAX_ACCOUNT_NOTE_LENGTH,
  MAX_BANK_TEXT_LENGTH,
  MAX_CARD_NUMBER_LENGTH,
  MAX_COUNTERPARTY_LENGTH,
  describeAccountBalance,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
  kindForCategory,
} from '../src/features/accounts/rules';
import {
  archiveAccount,
  createAccount,
  getAccountById,
  restoreAccount,
  updateAccount,
} from '../src/features/accounts/service';
import {
  ACCOUNT_CATEGORY_METAS,
  ACCOUNT_TEMPLATE_METAS,
  type Account,
  type AccountCategory,
  type AccountTemplateType,
} from '../src/features/accounts/types';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import {
  countAccountTransactions,
  deleteAccountWithTransactions,
} from '../src/features/transactions/service';
import { getTodayIsoDate } from '../src/shared/date/date';
import { hapticLight, hapticWarning } from '../src/shared/haptics/haptics';
import {
  CURRENCY_SYMBOL,
  parseSignedYuanToCents,
  parseYuanToCents,
  truncateExcessDecimalsInput,
} from '../src/shared/money/money';
import { isFullColorBrandIconName } from '../src/shared/ui/brand-icons';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { getIconDisplayLabel } from '../src/shared/ui/icon-catalog';
import { useTheme } from '../src/theme/theme-context';

const CARD_RADIUS = 14;
const CONTROL_RADIUS = 10;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) {
    return `rgba(244, 245, 247, ${alpha})`;
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function AccountFormScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, notifyChange } = useDatabase();

  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const editId = firstParam(params.id);
  const isEditing = Boolean(editId);

  const [name, setName] = useState('');
  const [templateType, setTemplateType] = useState<AccountTemplateType>('funds');
  const [category, setCategory] = useState<AccountCategory>('bank');
  /** 初始留空以浅灰占位提示 0.00，直接键入即可免手删 */
  const [initialInput, setInitialInput] = useState('');
  const [amountFocused, setAmountFocused] = useState(false);
  const [icon, setIcon] = useState<string>(() => getAccountCategoryMeta('bank').defaultIcon);
  /** 新建态本次会话主动通过选择器切换过的图标；null 表示未切换，默认名跟随账户类型 */
  const [iconOverride, setIconOverride] = useState<string | null>(null);
  const [color, setColor] = useState<string>(() => getAccountCategoryMeta('bank').defaultColor);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [includeInTotalAssets, setIncludeInTotalAssets] = useState(true);
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [isSelectable, setIsSelectable] = useState(true);
  const [cardNumber, setCardNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [openedOn, setOpenedOn] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [counterparty, setCounterparty] = useState('');
  const [statementDay, setStatementDay] = useState('');
  const [repaymentDay, setRepaymentDay] = useState('');
  const [creditLimitInput, setCreditLimitInput] = useState('');
  const [interestRateInput, setInterestRateInput] = useState('');
  const [interestStartDate, setInterestStartDate] = useState('');
  const [depositTermInput, setDepositTermInput] = useState('');
  const [depositStartDate, setDepositStartDate] = useState('');
  const [reminderDaysBefore, setReminderDaysBefore] = useState(0);
  /** 当前日期选择器落值目标：开户日期 / 起息日 / 起存日 */
  const [datePickerTarget, setDatePickerTarget] = useState<'openedOn' | 'interestStart' | 'depositStart'>('openedOn');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [loadedAccount, setLoadedAccount] = useState<Account | null>(null);
  const [txCount, setTxCount] = useState(0);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [deleteFlowOpen, setDeleteFlowOpen] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  // 横向类型胶囊栏滚动对齐与右侧滑动渐隐线索
  const categoryScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const categoryLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const categoryViewportRef = useRef(0);
  const categoryContentRef = useRef(0);
  const categoryOffsetRef = useRef(0);
  const didInitialCategoryAlignRef = useRef(false);
  const [showRightCategoryFade, setShowRightCategoryFade] = useState(true);

  const isLiability = kindForCategory(category) === 'liability';
  const templateMeta = getAccountTemplateMeta(templateType);
  const isCreditTemplate = templateType === 'credit';
  const isDebtOrLent = templateType === 'debt' || templateType === 'lent';
  const isInvestmentTemplate = templateType === 'investment';
  const hasDueDay = isCreditTemplate || isDebtOrLent;
  const hasInterestRate = isDebtOrLent || isInvestmentTemplate;
  const hasFixedDepositReady =
    isInvestmentTemplate &&
    depositTermInput.trim().length > 0 &&
    depositStartDate.trim().length > 0;
  const showDueReminder =
    (hasDueDay && repaymentDay.trim().length > 0) || hasFixedDepositReady;
  const dueDayLabel = templateType === 'lent' ? '每月收款日' : '每月还款日';
  const isFullColorBrandIcon = isFullColorBrandIconName(icon);
  /** 新建态默认账户名：手动切换过图标取其显示名（含品牌图标中文名），否则取当前类型简称（信用卡避免斜杠）；编辑态不参与 */
  const defaultAccountName = useMemo(() => {
    if (isEditing) {
      return '';
    }
    if (iconOverride !== null) {
      return getIconDisplayLabel(iconOverride);
    }
    if (category === 'credit') {
      return '信用卡';
    }
    return getAccountCategoryMeta(category).label;
  }, [isEditing, iconOverride, category]);
  const visibleCategoryMetas = ACCOUNT_CATEGORY_METAS.filter((meta) =>
    templateMeta.categories.includes(meta.value)
  );
  const saveDisabled = saving || (isEditing && !loadedAccount);

  const editBalanceInfo = useMemo(
    () => (loadedAccount ? describeAccountBalance(loadedAccount) : null),
    [loadedAccount]
  );

  const syncCategoryRightFade = useCallback(() => {
    const viewport = categoryViewportRef.current;
    const content = categoryContentRef.current;
    if (viewport <= 0 || content <= viewport + 4) {
      setShowRightCategoryFade(false);
      return;
    }
    setShowRightCategoryFade(categoryOffsetRef.current + viewport < content - 8);
  }, []);

  const scrollCategoryIntoView = useCallback((cat: AccountCategory, animated: boolean) => {
    const layout = categoryLayoutsRef.current[cat];
    const viewport = categoryViewportRef.current;
    const content = categoryContentRef.current;
    if (!layout || viewport <= 0 || content <= viewport) {
      return;
    }
    const maxOffset = Math.max(0, content - viewport);
    const targetOffset = Math.max(
      0,
      Math.min(maxOffset, layout.x - (viewport - layout.width) / 2)
    );
    categoryScrollRef.current?.scrollTo({ x: targetOffset, animated });
  }, []);

  useEffect(() => {
    if (!editId) {
      return;
    }
    let active = true;
    void (async () => {
      const [acc, count] = await Promise.all([
        getAccountById(db, editId),
        countAccountTransactions(db, editId),
      ]);
      if (active && acc) {
        setLoadedAccount(acc);
        setTxCount(count);
        setName(acc.name);
        setTemplateType(acc.templateType);
        setCategory(acc.category);
        setIcon(acc.icon);
        setColor(acc.color);
        setIncludeInTotalAssets(acc.includeInTotalAssets);
        setIncludeInNetWorth(acc.includeInNetWorth);
        setIsSelectable(acc.isSelectable);
        setCardNumber(formatCardNumberInput(acc.cardNumber));
        setBankName(acc.bankName);
        setBankBranch(acc.bankBranch);
        setOpenedOn(acc.openedOn);
        setNote(acc.note);
        setCounterparty(acc.counterparty ?? '');
        setStatementDay(acc.statementDay !== null ? String(acc.statementDay) : '');
        setRepaymentDay(acc.repaymentDay !== null ? String(acc.repaymentDay) : '');
        setCreditLimitInput(
          acc.creditLimitCents !== null ? (acc.creditLimitCents / 100).toFixed(2) : ''
        );
        setInterestRateInput(
          acc.interestRateBp !== null ? (acc.interestRateBp / 100).toFixed(2) : ''
        );
        setInterestStartDate(acc.interestStartDate ?? '');
        setDepositTermInput(acc.depositTermMonths !== null ? String(acc.depositTermMonths) : '');
        setDepositStartDate(acc.depositStartDate ?? '');
        setReminderDaysBefore(acc.reminderDaysBefore ?? 0);
        scrollCategoryIntoView(acc.category, false);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, editId, scrollCategoryIntoView]);

  const handleSelectCategory = (nextCat: AccountCategory) => {
    if (isEditing) {
      return;
    }
    hapticLight();
    setCategory(nextCat);
    const meta = ACCOUNT_CATEGORY_METAS.find((m) => m.value === nextCat);
    if (meta) {
      // 用户未手动挑过图标时跟随子类型默认图标；已手动选过图标则保留图标与对应默认名占位
      if (iconOverride === null) {
        setIcon(meta.defaultIcon);
      }
      setColor(meta.defaultColor);
    }
    scrollCategoryIntoView(nextCat, true);
  };

  /** 新建态切换模板：子类型重置为该模板首个默认项；编辑态锁定不可切换 */
  const handleSelectTemplate = (nextTemplate: AccountTemplateType) => {
    if (isEditing || nextTemplate === templateType) {
      return;
    }
    hapticLight();
    setTemplateType(nextTemplate);
    const nextCategory = getAccountTemplateMeta(nextTemplate).categories[0]!;
    setCategory(nextCategory);
    const meta = ACCOUNT_CATEGORY_METAS.find((m) => m.value === nextCategory);
    if (meta) {
      if (iconOverride === null) {
        setIcon(meta.defaultIcon);
      }
      setColor(meta.defaultColor);
    }
    scrollCategoryIntoView(nextCategory, false);
    if (formError) {
      setFormError(null);
    }
  };

  /** 模板专属字段解析（空串 → null；非法输入报错阻断保存） */
  const parseExtraInfo = useCallback((): {
    statementDay: number | null;
    repaymentDay: number | null;
    creditLimitCents: number | null;
    counterparty: string | null;
    interestRateBp: number | null;
    interestStartDate: string | null;
    depositTermMonths: number | null;
    depositStartDate: string | null;
    reminderDaysBefore: number | null;
  } | null => {
    const parseDay = (raw: string, label: string): number | null => {
      const trimmed = raw.trim();
      if (!trimmed) {
        return null;
      }
      const value = Number(trimmed);
      if (!Number.isInteger(value) || value < 1 || value > 31) {
        throw new Error(`${label}须为 1-31 的整数`);
      }
      return value;
    };
    try {
      let creditLimitCents: number | null = null;
      if (isCreditTemplate && creditLimitInput.trim()) {
        const parsed = parseYuanToCents(creditLimitInput.trim());
        if (parsed === null) {
          throw new Error('信用额度格式无效（最多两位小数）');
        }
        creditLimitCents = parsed;
      }
      let interestRateBp: number | null = null;
      if (hasInterestRate && interestRateInput.trim()) {
        const percent = Number(interestRateInput.trim());
        if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
          throw new Error('年利率须为 0-100 之间的百分比数字');
        }
        interestRateBp = Math.round(percent * 100);
      }
      let depositTermMonths: number | null = null;
      if (isInvestmentTemplate && depositTermInput.trim()) {
        const value = Number(depositTermInput.trim());
        if (!Number.isInteger(value) || value < 1 || value > 600) {
          throw new Error('存期须为 1-600 的整数月');
        }
        depositTermMonths = value;
      }
      return {
        statementDay: isCreditTemplate ? parseDay(statementDay, '出账日') : null,
        repaymentDay: hasDueDay ? parseDay(repaymentDay, dueDayLabel) : null,
        creditLimitCents,
        counterparty: counterparty.trim() || null,
        interestRateBp,
        interestStartDate: isDebtOrLent ? interestStartDate || null : null,
        depositTermMonths,
        depositStartDate: isInvestmentTemplate ? depositStartDate || null : null,
        reminderDaysBefore: showDueReminder ? reminderDaysBefore : null,
      };
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '账户信息格式无效');
      return null;
    }
  }, [
    isCreditTemplate,
    hasDueDay,
    showDueReminder,
    isDebtOrLent,
    isInvestmentTemplate,
    hasInterestRate,
    dueDayLabel,
    statementDay,
    repaymentDay,
    creditLimitInput,
    interestRateInput,
    interestStartDate,
    depositTermInput,
    depositStartDate,
    counterparty,
    reminderDaysBefore,
  ]);

  /** 选择提前提醒时即申请通知权限，未授权则不允许开启，避免设置了却收不到 */
  const handleSelectReminderDays = async (days: number) => {
    hapticLight();
    if (days > 0 && !(await requestDueReminderPermission())) {
      hapticWarning();
      setReminderDaysBefore(0);
      setFormError('未获得通知权限，无法到期提醒');
      return;
    }
    setFormError(null);
    setReminderDaysBefore(days);
  };

  const handleSave = useCallback(async () => {
    if (saving || (isEditing && !loadedAccount)) {
      return;
    }
    setFormError(null);
    // 新建态空输入回退默认名（占位提示所示），不再报错；编辑态空名仍按现状报错
    const resolvedName = isEditing ? name : name.trim() || defaultAccountName;
    if (isEditing && !name.trim()) {
      hapticWarning();
      setFormError('请输入账户名称');
      return;
    }

    Keyboard.dismiss();
    setSaving(true);
    try {
      const extraInfo = parseExtraInfo();
      if (!extraInfo) {
        setSaving(false);
        return;
      }
      const cardInfo = { cardNumber, bankName, bankBranch, openedOn, ...extraInfo };
      if (editId) {
        await updateAccount(db, editId, {
          name: resolvedName,
          includeInTotalAssets,
          includeInNetWorth,
          isSelectable,
          icon,
          color,
          note,
          ...cardInfo,
        });
      } else {
        const trimmedInitial = initialInput.trim();
        let initialBalanceCents = 0;
        if (trimmedInitial) {
          if (isLiability) {
            const debtCents = parseYuanToCents(trimmedInitial);
            if (debtCents === null) {
              hapticWarning();
              setFormError('待还欠款须为非负数字（最多两位小数）');
              setSaving(false);
              return;
            }
            initialBalanceCents = debtCents === 0 ? 0 : -debtCents;
          } else {
            const parsed = parseSignedYuanToCents(trimmedInitial);
            if (parsed === null) {
              hapticWarning();
              setFormError('初始余额格式无效（最多两位小数）');
              setSaving(false);
              return;
            }
            initialBalanceCents = parsed;
          }
        }

        await createAccount(db, {
          name: resolvedName,
          templateType,
          category,
          initialBalanceCents,
          includeInTotalAssets,
          includeInNetWorth,
          isSelectable,
          icon,
          color,
          note,
          ...cardInfo,
        });
      }

      notifyChange();
      router.back();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    isEditing,
    loadedAccount,
    name,
    defaultAccountName,
    cardNumber,
    bankName,
    bankBranch,
    openedOn,
    editId,
    db,
    category,
    includeInTotalAssets,
    includeInNetWorth,
    isSelectable,
    icon,
    color,
    note,
    initialInput,
    templateType,
    parseExtraInfo,
    isLiability,
    notifyChange,
    router,
  ]);

  const handleArchiveConfirm = async () => {
    if (!loadedAccount || archiveLoading) {
      return;
    }
    setArchiveLoading(true);
    setArchiveError(null);
    try {
      await archiveAccount(db, loadedAccount.id);
      notifyChange();
      router.back();
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : '归档账户失败');
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleRestore = async () => {
    if (!loadedAccount || restoreLoading) {
      return;
    }
    setRestoreLoading(true);
    setManageError(null);
    try {
      await restoreAccount(db, loadedAccount.id);
      notifyChange();
      router.back();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : '恢复账户失败');
    } finally {
      setRestoreLoading(false);
    }
  };

  const handleDeletedExit = () => {
    setDeleteFlowOpen(false);
    // 越过「编辑」与刚被删账户的「详情」两层，分别精准退回资产页或已归档列表页
    if (router.canDismiss()) {
      router.dismiss(2);
    } else {
      router.replace('/(tabs)/assets');
    }
  };

  const rightFadeGradient = useMemo(
    () =>
      `linear-gradient(to right, ${hexToRgba(theme.colors.surfaceGrouped, 0)}, ${theme.colors.surfaceGrouped})`,
    [theme.colors.surfaceGrouped]
  );

  const checkableFlags = [
    {
      key: 'includeInTotalAssets',
      label: '计入总资产',
      checked: includeInTotalAssets,
      disabled: false,
      onToggle: () => {
        hapticLight();
        setIncludeInTotalAssets((prev) => {
          const next = !prev;
          // 三开关层级：关总资产 ⇒ 净资产自动关（净资产 ⊆ 总资产）
          if (!next) {
            setIncludeInNetWorth(false);
          }
          return next;
        });
        if (formError) {
          setFormError(null);
        }
      },
    },
    {
      key: 'includeInNetWorth',
      label: '计入净资产',
      checked: includeInNetWorth,
      disabled: !includeInTotalAssets,
      onToggle: () => {
        if (!includeInTotalAssets) {
          return;
        }
        hapticLight();
        setIncludeInNetWorth((prev) => !prev);
        if (formError) {
          setFormError(null);
        }
      },
    },
    {
      key: 'isSelectable',
      label: '记账时可选',
      checked: isSelectable,
      disabled: false,
      onToggle: () => {
        hapticLight();
        setIsSelectable((prev) => !prev);
        if (formError) {
          setFormError(null);
        }
      },
    },
  ] as const;

  const cardSurfaceStyle = {
    backgroundColor: theme.colors.surfaceRaised,
    borderRadius: CARD_RADIUS,
  };

  return (
    <SafeScreen
      edges={['left', 'right']}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen
        options={{
          title: isEditing ? '编辑账户' : '新增账户',
        }}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={insets.top + 56}
      >
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* 1. 账户分类：模板类型六选（创建后锁定）+ 模板下子类型条 */}
          <View>
            <Text
              style={[
                styles.sectionTitle,
                styles.sectionTitleIndented,
                { color: theme.colors.textMuted },
              ]}
            >
              {isEditing ? '账户分类 · 创建后不可更改' : '账户分类'}
            </Text>
            <View style={[styles.templateGrid, { opacity: isEditing ? theme.opacity.disabled : 1 }]}>
              {ACCOUNT_TEMPLATE_METAS.map((meta) => {
                const selected = templateType === meta.value;
                return (
                  <Pressable
                    key={meta.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected, disabled: isEditing }}
                    disabled={isEditing}
                    onPress={() => handleSelectTemplate(meta.value)}
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.templatePill,
                      {
                        backgroundColor: selected
                          ? theme.colors.actionSurface
                          : theme.colors.surfaceRaised,
                        borderRadius: CONTROL_RADIUS,
                      },
                      pressed && !isEditing && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        color: selected
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textSecondary,
                        fontSize: theme.fontSize.sm,
                        fontWeight: selected
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                      }}
                    >
                      {meta.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {visibleCategoryMetas.length > 1 ? (
              <Text
                style={[
                  styles.sectionTitle,
                  styles.sectionTitleIndented,
                  { color: theme.colors.textMuted, marginTop: 10 },
                ]}
              >
                账户类型
              </Text>
            ) : null}
            {visibleCategoryMetas.length > 1 ? (
            <View style={[styles.categoryStripWrap, { opacity: isEditing ? theme.opacity.disabled : 1 }]}>
              <ScrollView
                ref={categoryScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                scrollEventThrottle={16}
                onLayout={(e) => {
                  categoryViewportRef.current = e.nativeEvent.layout.width;
                  syncCategoryRightFade();
                  scrollCategoryIntoView(category, false);
                }}
                onContentSizeChange={(w) => {
                  categoryContentRef.current = w;
                  syncCategoryRightFade();
                  scrollCategoryIntoView(category, false);
                }}
                onScroll={(e) => {
                  categoryOffsetRef.current = e.nativeEvent.contentOffset.x;
                  syncCategoryRightFade();
                }}
                contentContainerStyle={styles.categoryScrollContent}
              >
                {visibleCategoryMetas.map((meta) => {
                  const selected = category === meta.value;
                  return (
                    <Pressable
                      key={meta.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: isEditing }}
                      disabled={isEditing}
                      onLayout={(e) => {
                        categoryLayoutsRef.current[meta.value] = {
                          x: e.nativeEvent.layout.x,
                          width: e.nativeEvent.layout.width,
                        };
                        if (
                          meta.value === category &&
                          (!isEditing || Boolean(loadedAccount)) &&
                          !didInitialCategoryAlignRef.current
                        ) {
                          didInitialCategoryAlignRef.current = true;
                          scrollCategoryIntoView(category, false);
                        }
                      }}
                      onPress={() => handleSelectCategory(meta.value)}
                      hitSlop={4}
                      style={({ pressed }) => [
                        styles.categoryPill,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSurface
                            : theme.colors.surfaceRaised,
                          borderRadius: CONTROL_RADIUS,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={{
                          color: selected
                            ? theme.colors.actionTextOnSubtle
                            : theme.colors.textSecondary,
                          fontSize: theme.fontSize.sm,
                          fontWeight: selected
                            ? theme.fontWeight.semibold
                            : theme.fontWeight.regular,
                        }}
                      >
                        {meta.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {showRightCategoryFade ? (
                <View
                  pointerEvents="none"
                  style={[styles.categoryRightFade, { backgroundImage: rightFadeGradient }]}
                />
              ) : null}
            </View>
            ) : null}
          </View>

          {/* 2. 核心信息卡片（第一视觉焦点：内嵌图标 + 名称 + 大号初始余额 + 轻量备注） */}
          <View style={[styles.card, cardSurfaceStyle, styles.moduleGap]}>
            {/* 身份行：40×40 可切换图标徽章 + 名称输入 */}
            <View style={styles.identityRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="切换账户图标"
                hitSlop={6}
                onPress={() => {
                  Keyboard.dismiss();
                  hapticLight();
                  setIconPickerOpen(true);
                }}
                style={({ pressed }) => [
                  styles.iconBadge,
                  // 全彩品牌图标满幅去壳；线框 / 普通图标保留浅色底壳
                  isFullColorBrandIcon
                    ? null
                    : {
                        backgroundColor: theme.colors.actionSurface,
                        borderRadius: CONTROL_RADIUS,
                      },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name={icon} size={isFullColorBrandIcon ? 40 : 22} color={theme.colors.action} />
                <View
                  style={[
                    styles.iconBadgeCorner,
                    { backgroundColor: theme.colors.surfaceRaised },
                  ]}
                >
                  <AppIcon name="chevron-down" size={10} color={theme.colors.textSecondary} />
                </View>
              </Pressable>

              <TextInput
                accessibilityLabel="账户名称"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (formError) {
                    setFormError(null);
                  }
                }}
                placeholder={
                  isEditing
                    ? (isLiability ? '输入账户名称，如招行信用卡' : '输入账户名称，如招商储蓄卡')
                    : `账户名称：${defaultAccountName}`
                }
                placeholderTextColor={theme.colors.placeholder}
                maxLength={MAX_ACCOUNT_NAME_LENGTH}
                returnKeyType="next"
                style={[styles.nameInput, { color: theme.colors.text }]}
              />

              {name.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="清空账户名称"
                  hitSlop={8}
                  onPress={() => {
                    hapticLight();
                    setName('');
                  }}
                  style={({ pressed }) => [
                    styles.clearInlineBtn,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                </Pressable>
              ) : null}
            </View>

            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

            {/* 核心金额锚点：新建态上下结构大号录入；编辑态紧凑只读回显当前余额 */}
            {!isEditing ? (
              <>
                <View style={styles.amountBlock}>
                  <Text
                    style={{
                      color: amountFocused ? theme.colors.action : theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      fontWeight: amountFocused
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
                    }}
                  >
                    {isLiability ? '待还欠款' : '初始余额'}
                  </Text>
                  <View style={styles.amountInputRow}>
                    <Text
                      style={[
                        styles.currencyPrefix,
                        {
                          color: amountFocused
                            ? theme.colors.action
                            : initialInput.trim()
                              ? theme.colors.text
                              : theme.colors.placeholder,
                        },
                      ]}
                    >
                      {CURRENCY_SYMBOL}
                    </Text>
                    <TextInput
                      accessibilityLabel={isLiability ? '待还欠款' : '初始余额'}
                      value={initialInput}
                      onFocus={() => setAmountFocused(true)}
                      onBlur={() => setAmountFocused(false)}
                      onChangeText={(text) => {
                        setInitialInput(
                          isLiability
                            ? truncateExcessDecimalsInput(text)
                            : truncateSignedDecimalsInput(text)
                        );
                        if (formError) {
                          setFormError(null);
                        }
                      }}
                      inputMode="decimal"
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={theme.colors.placeholder}
                      selectionColor={theme.colors.action}
                      style={[
                        styles.amountHeroInput,
                        styles.tabular,
                        { color: theme.colors.text },
                      ]}
                    />
                    {initialInput.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="清空金额"
                        hitSlop={8}
                        onPress={() => {
                          hapticLight();
                          setInitialInput('');
                        }}
                        style={({ pressed }) => [
                          styles.clearInlineBtn,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <AppIcon name="close-circle" size={18} color={theme.colors.placeholder} />
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                <View
                  style={[
                    styles.insetDivider,
                    amountFocused
                      ? { backgroundColor: theme.colors.action, height: 1.5 }
                      : { backgroundColor: theme.colors.divider },
                  ]}
                />
              </>
            ) : editBalanceInfo ? (
              <>
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                    {editBalanceInfo.caption}
                  </Text>
                  <Text
                    style={[
                      styles.readonlyAmount,
                      styles.tabular,
                      {
                        color: editBalanceInfo.isDebt
                          ? theme.colors.expense
                          : theme.colors.textSecondary,
                      },
                    ]}
                  >
                    {editBalanceInfo.amountText}
                  </Text>
                </View>
                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
              </>
            ) : null}

            {/* 轻量备注行 */}
            <View style={styles.compactRow}>
              <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>备注</Text>
              <TextInput
                accessibilityLabel="备注"
                value={note}
                onChangeText={setNote}
                placeholder="选填，如尾号 8821"
                placeholderTextColor={theme.colors.placeholder}
                maxLength={MAX_ACCOUNT_NOTE_LENGTH}
                style={[styles.rowInput, { color: theme.colors.text }]}
              />
            </View>
          </View>

          {/* 3. 账户信息卡片（全模板可填：平铺不折叠，2 列并排压缩高度） */}
          <View style={styles.moduleGap}>
              <Text
                style={[
                  styles.sectionTitle,
                  styles.sectionTitleCard,
                  { color: theme.colors.textMuted },
                ]}
              >
                账户信息 · 选填
              </Text>
              <View style={[styles.card, cardSurfaceStyle]}>
                {/* 第 1 行（整行）：卡号，每 4 位自动空格 + 等宽数字 */}
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                    卡号
                  </Text>
                  <TextInput
                    accessibilityLabel="卡号"
                    value={cardNumber}
                    onChangeText={(text) => setCardNumber(formatCardNumberInput(text))}
                    keyboardType="number-pad"
                    placeholder="输入或粘贴银行卡号"
                    placeholderTextColor={theme.colors.placeholder}
                    maxLength={MAX_CARD_NUMBER_LENGTH}
                    style={[styles.rowInput, styles.tabular, { color: theme.colors.text }]}
                  />
                  {cardNumber.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清空卡号"
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        setCardNumber('');
                      }}
                      style={({ pressed }) => [
                        styles.clearInlineBtn,
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

                {/* 第 2 行（左右 2 列并排，中间细竖线分隔）：左列银行 + 右列开户日期 */}
                <View style={styles.twoColRow}>
                  <View style={styles.twoColLeft}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>银行</Text>
                    <TextInput
                      accessibilityLabel="银行"
                      value={bankName}
                      onChangeText={setBankName}
                      placeholder="输入所属银行"
                      placeholderTextColor={theme.colors.placeholder}
                      maxLength={MAX_BANK_TEXT_LENGTH}
                      style={[styles.gridInput, { color: theme.colors.text }]}
                    />
                  </View>

                  <View
                    style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]}
                  />

                  <View style={styles.twoColRight}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>
                      开户日期
                    </Text>
                    <View style={styles.gridDateRow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="选择开户日期"
                        onPress={() => {
                          Keyboard.dismiss();
                          hapticLight();
                          setDatePickerTarget('openedOn');
                          setDatePickerOpen(true);
                        }}
                        style={({ pressed }) => [
                          styles.gridDateTrigger,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.tabular,
                            styles.gridDateText,
                            {
                              color: openedOn ? theme.colors.text : theme.colors.placeholder,
                            },
                          ]}
                        >
                          {openedOn || '选择日期'}
                        </Text>
                      </Pressable>

                      {openedOn ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="清空开户日期"
                          hitSlop={10}
                          onPress={() => {
                            hapticLight();
                            setOpenedOn('');
                          }}
                          style={({ pressed }) => [
                            styles.gridDateAction,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="打开日期选择"
                          hitSlop={10}
                          onPress={() => {
                            Keyboard.dismiss();
                            hapticLight();
                            setDatePickerTarget('openedOn');
                            setDatePickerOpen(true);
                          }}
                          style={styles.gridDateAction}
                        >
                          <AppIcon
                            name="calendar-outline"
                            size={16}
                            color={theme.colors.placeholder}
                          />
                        </Pressable>
                      )}
                    </View>
                  </View>
                </View>

                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

                {/* 第 3 行（整行）：开户行 */}
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                    开户行
                  </Text>
                  <TextInput
                    accessibilityLabel="开户行"
                    value={bankBranch}
                    onChangeText={setBankBranch}
                    placeholder="选填，如科技园支行"
                    placeholderTextColor={theme.colors.placeholder}
                    maxLength={MAX_BANK_TEXT_LENGTH}
                    style={[styles.rowInput, { color: theme.colors.text }]}
                  />
                </View>

                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

                {/* 第 4 行（整行）：对方 / 归属人（欠款借出合并计算依据） */}
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                    对方
                  </Text>
                  <TextInput
                    accessibilityLabel="对方或归属人"
                    value={counterparty}
                    onChangeText={setCounterparty}
                    placeholder="选填，人名或机构名"
                    placeholderTextColor={theme.colors.placeholder}
                    maxLength={MAX_COUNTERPARTY_LENGTH}
                    style={[styles.rowInput, { color: theme.colors.text }]}
                  />
                </View>
              </View>
          </View>

          {/* 3b. 信用卡信息（仅 credit 模板）：出账日 / 还款日 / 额度 */}
          {isCreditTemplate ? (
            <View style={styles.moduleGap}>
              <Text
                style={[styles.sectionTitle, styles.sectionTitleCard, { color: theme.colors.textMuted }]}
              >
                信用卡信息 · 选填
              </Text>
              <View style={[styles.card, cardSurfaceStyle]}>
                <View style={styles.twoColRow}>
                  <View style={styles.twoColLeft}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>出账日</Text>
                    <TextInput
                      accessibilityLabel="出账日"
                      value={statementDay}
                      onChangeText={(text) => setStatementDay(text.replace(/[^0-9]/g, '').slice(0, 2))}
                      keyboardType="number-pad"
                      placeholder="1-31"
                      placeholderTextColor={theme.colors.placeholder}
                      style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                    />
                  </View>
                  <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
                  <View style={styles.twoColRight}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>每月还款日</Text>
                    <TextInput
                      accessibilityLabel="每月还款日"
                      value={repaymentDay}
                      onChangeText={(text) => {
                        const cleaned = text.replace(/[^0-9]/g, '').slice(0, 2);
                        setRepaymentDay(cleaned);
                        if (!cleaned) {
                          setReminderDaysBefore(0);
                        }
                      }}
                      keyboardType="number-pad"
                      placeholder="1-31"
                      placeholderTextColor={theme.colors.placeholder}
                      style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                    />
                  </View>
                </View>
                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>额度</Text>
                  <TextInput
                    accessibilityLabel="信用额度"
                    value={creditLimitInput}
                    onChangeText={(text) => setCreditLimitInput(truncateExcessDecimalsInput(text))}
                    keyboardType="decimal-pad"
                    placeholder="选填，元"
                    placeholderTextColor={theme.colors.placeholder}
                    style={[styles.rowInput, styles.tabular, { color: theme.colors.text }]}
                  />
                </View>
                <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
                  出账日当天的消费计入下一期账单；2 月等短月按当月最后一天出账。
                </Text>
              </View>
            </View>
          ) : null}

          {/* 3c. 欠款 / 借出信息（debt / lent 模板）：利息与到期日 */}
          {isDebtOrLent ? (
            <View style={styles.moduleGap}>
              <Text
                style={[styles.sectionTitle, styles.sectionTitleCard, { color: theme.colors.textMuted }]}
              >
                {templateType === 'debt' ? '欠款信息 · 选填' : '借出信息 · 选填'}
              </Text>
              <View style={[styles.card, cardSurfaceStyle]}>
                <View style={styles.twoColRow}>
                  <View style={styles.twoColLeft}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>年利率 %</Text>
                    <TextInput
                      accessibilityLabel="年利率百分比"
                      value={interestRateInput}
                      onChangeText={(text) => setInterestRateInput(text.replace(/[^0-9.]/g, '').slice(0, 6))}
                      keyboardType="decimal-pad"
                      placeholder="0=无息"
                      placeholderTextColor={theme.colors.placeholder}
                      style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                    />
                  </View>
                  <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
                  <View style={styles.twoColRight}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>起息日</Text>
                    <View style={styles.gridDateRow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="选择起息日"
                        onPress={() => {
                          Keyboard.dismiss();
                          hapticLight();
                          setDatePickerTarget('interestStart');
                          setDatePickerOpen(true);
                        }}
                        style={({ pressed }) => [
                          styles.gridDateTrigger,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.tabular,
                            styles.gridDateText,
                            { color: interestStartDate ? theme.colors.text : theme.colors.placeholder },
                          ]}
                        >
                          {interestStartDate || '选择日期'}
                        </Text>
                      </Pressable>
                      {interestStartDate ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="清除起息日"
                          hitSlop={8}
                          onPress={() => {
                            hapticLight();
                            setInterestStartDate('');
                          }}
                          style={styles.gridDateAction}
                        >
                          <AppIcon
                            name="close-circle"
                            size={16}
                            color={theme.colors.placeholder}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                    {dueDayLabel}
                  </Text>
                  <TextInput
                    accessibilityLabel={dueDayLabel}
                    value={repaymentDay}
                    onChangeText={(text) => {
                      const cleaned = text.replace(/[^0-9]/g, '').slice(0, 2);
                      setRepaymentDay(cleaned);
                      if (!cleaned) {
                        setReminderDaysBefore(0);
                      }
                    }}
                    keyboardType="number-pad"
                    placeholder="选填，1-31"
                    placeholderTextColor={theme.colors.placeholder}
                    style={[styles.rowInput, styles.tabular, { color: theme.colors.text }]}
                  />
                </View>
                <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
                  仅支持转账；利息按日单利（实际天数/365），在详情页手动「利息计入余额」走平账入账。
                </Text>
              </View>
            </View>
          ) : null}

          {/* 3d. 固定存款（仅 investment 模板）：存期 + 年利率 + 起存日，留空 = 普通投资理财 */}
          {isInvestmentTemplate ? (
            <View style={styles.moduleGap}>
              <Text
                style={[styles.sectionTitle, styles.sectionTitleCard, { color: theme.colors.textMuted }]}
              >
                固定存款 · 选填
              </Text>
              <View style={[styles.card, cardSurfaceStyle]}>
                <View style={styles.twoColRow}>
                  <View style={styles.twoColLeft}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>存期（月）</Text>
                    <TextInput
                      accessibilityLabel="存期月数"
                      value={depositTermInput}
                      onChangeText={(text) => setDepositTermInput(text.replace(/[^0-9]/g, '').slice(0, 3))}
                      keyboardType="number-pad"
                      placeholder="如 12"
                      placeholderTextColor={theme.colors.placeholder}
                      style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                    />
                  </View>
                  <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
                  <View style={styles.twoColRight}>
                    <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>年利率 %</Text>
                    <TextInput
                      accessibilityLabel="年利率百分比"
                      value={interestRateInput}
                      onChangeText={(text) => setInterestRateInput(text.replace(/[^0-9.]/g, '').slice(0, 6))}
                      keyboardType="decimal-pad"
                      placeholder="0=无息"
                      placeholderTextColor={theme.colors.placeholder}
                      style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                    />
                  </View>
                </View>
                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
                <View style={styles.compactRow}>
                  <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>起存日</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="选择起存日"
                    onPress={() => {
                      Keyboard.dismiss();
                      hapticLight();
                      setDatePickerTarget('depositStart');
                      setDatePickerOpen(true);
                    }}
                    style={({ pressed }) => [
                      styles.gridDateTrigger,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.tabular,
                        styles.gridDateText,
                        { color: depositStartDate ? theme.colors.text : theme.colors.placeholder },
                      ]}
                    >
                      {depositStartDate || '选择日期'}
                    </Text>
                  </Pressable>
                  {depositStartDate ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清除起存日"
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        setDepositStartDate('');
                        setReminderDaysBefore(0);
                      }}
                      style={styles.gridDateAction}
                    >
                      <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                    </Pressable>
                  ) : null}
                </View>
                <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
                  三项齐备即按固定存款整期计息（本金×年利率×存期/12），到期手动入账，不自动计提。
                </Text>
              </View>
            </View>
          ) : null}

          {/* 3e. 到期提醒（credit / debt / lent 已设还款/收款日，或投资理财固定存款已填存期与起存日） */}
          {showDueReminder ? (
            <View style={styles.moduleGap}>
              <Text
                style={[styles.sectionTitle, styles.sectionTitleCard, { color: theme.colors.textMuted }]}
              >
                {hasFixedDepositReady ? '定存到期提醒' : '到期提醒'}
              </Text>
              <View style={[styles.card, cardSurfaceStyle, styles.reminderRow]}>
                {[0, 1, 2, 3, 7].map((days) => {
                  const selected = reminderDaysBefore === days;
                  return (
                    <Pressable
                      key={days}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => void handleSelectReminderDays(days)}
                      style={({ pressed }) => [
                        styles.reminderPill,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSurface
                            : theme.colors.chipInactive,
                          borderRadius: CONTROL_RADIUS,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <Text
                        style={{
                          color: selected ? theme.colors.actionTextOnSubtle : theme.colors.textMuted,
                          fontSize: theme.fontSize.xs,
                          fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
                        }}
                      >
                        {days === 0 ? '不提醒' : `提前${days}天`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* 4. 统计与记账属性（低权重：由 3 行开关压缩为 1 行平铺可勾选胶囊） */}
          <View style={[styles.chipsRow, styles.moduleGap]}>
            {checkableFlags.map((flag) => (
              <Pressable
                key={flag.key}
                accessibilityRole="checkbox"
                accessibilityLabel={flag.label}
                accessibilityState={{ checked: flag.checked, disabled: flag.disabled }}
                disabled={flag.disabled}
                onPress={flag.onToggle}
                hitSlop={{ top: 5, bottom: 5 }}
                style={({ pressed }) => [
                  styles.checkChip,
                  {
                    backgroundColor: flag.checked
                      ? theme.colors.actionSurface
                      : theme.colors.chipInactive,
                    borderRadius: CONTROL_RADIUS,
                  },
                  pressed && !flag.disabled && { opacity: theme.opacity.pressed },
                  flag.disabled && { opacity: theme.opacity.disabled },
                ]}
              >
                {flag.checked ? (
                  <AppIcon name="checkmark" size={14} color={theme.colors.action} />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={{
                    color: flag.checked
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                    fontWeight: flag.checked
                      ? theme.fontWeight.semibold
                      : theme.fontWeight.regular,
                  }}
                >
                  {flag.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* 5. 账户管理（仅编辑态）：归档 / 恢复 / 删除 */}
          {isEditing && loadedAccount ? (
            <View style={styles.manageSection}>
              <Text
                style={[
                  styles.sectionTitle,
                  styles.sectionTitleCard,
                  { color: theme.colors.textMuted },
                ]}
              >
                账户管理
              </Text>
              <View style={[styles.card, cardSurfaceStyle]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={loadedAccount.isArchived ? '恢复账户' : '归档账户'}
                  disabled={restoreLoading}
                  onPress={() => {
                    hapticLight();
                    if (loadedAccount.isArchived) {
                      void handleRestore();
                    } else {
                      setArchiveError(null);
                      setArchiveConfirmOpen(true);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.manageRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon
                    name={loadedAccount.isArchived ? 'refresh-outline' : 'archive-outline'}
                    size={19}
                    color={loadedAccount.isArchived ? theme.colors.action : theme.colors.warning}
                  />
                  <Text
                    style={{
                      flex: 1,
                      color: loadedAccount.isArchived ? theme.colors.action : theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                      marginLeft: 10,
                    }}
                  >
                    {loadedAccount.isArchived ? '恢复账户' : '归档账户'}
                  </Text>
                  <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
                </Pressable>

                <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="删除账户"
                  onPress={() => {
                    hapticLight();
                    setManageError(null);
                    setDeleteFlowOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.manageRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="trash-outline" size={19} color={theme.colors.expense} />
                  <Text
                    style={{
                      flex: 1,
                      color: theme.colors.expense,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                      marginLeft: 10,
                    }}
                  >
                    删除账户
                  </Text>
                  <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
                </Pressable>
              </View>
              {manageError ? (
                <Text
                  style={{
                    color: theme.colors.expenseTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    marginTop: 6,
                    paddingHorizontal: 4,
                  }}
                >
                  {manageError}
                </Text>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        {/* 6. 固定底部安全区主操作栏（含常驻可见的校验错误条） */}
        <View
          style={[
            styles.footerBar,
            {
              backgroundColor: theme.colors.surfaceGrouped,
              borderTopColor: theme.colors.divider,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          {formError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: theme.colors.expenseSubtle,
                  borderLeftColor: theme.colors.expense,
                  borderRadius: CONTROL_RADIUS,
                },
              ]}
            >
              <AppIcon
                name="alert-circle-outline"
                size={16}
                color={theme.colors.expenseTextOnSubtle}
              />
              <Text
                style={{
                  color: theme.colors.expenseTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: 6,
                  flex: 1,
                }}
              >
                {formError}
              </Text>
            </View>
          ) : null}

          <Button
            label="保存"
            onPress={() => void handleSave()}
            loading={saving}
            disabled={saveDisabled}
            style={{ borderRadius: CONTROL_RADIUS }}
          />
        </View>
      </KeyboardAvoidingView>

      <AccountIconPickerSheet
        visible={iconPickerOpen}
        selectedIcon={icon}
        onSelect={(nextIcon) => {
          // 仅当真正切换到不同于当前默认图标的新图标（或已有手动覆盖）时才覆盖默认名，避免误点当前默认图标改名
          if (!isEditing && (iconOverride !== null || nextIcon !== icon)) {
            setIconOverride(nextIcon);
          }
          setIcon(nextIcon);
        }}
        onClose={() => setIconPickerOpen(false)}
      />

      <DatePickerSheet
        visible={datePickerOpen}
        selectedDate={
          (datePickerTarget === 'openedOn'
            ? openedOn
            : datePickerTarget === 'interestStart'
              ? interestStartDate
              : depositStartDate) || getTodayIsoDate()
        }
        onSelect={(iso) => {
          if (datePickerTarget === 'openedOn') {
            setOpenedOn(iso);
          } else if (datePickerTarget === 'interestStart') {
            setInterestStartDate(iso);
          } else {
            setDepositStartDate(iso);
          }
          setDatePickerOpen(false);
        }}
        onClose={() => setDatePickerOpen(false)}
      />

      <ConfirmDialog
        visible={archiveConfirmOpen}
        title="归档账户"
        message="归档后不参与总资产 / 净资产统计，不出现在可选账户中，历史明细完整保留，可随时恢复。"
        icon="archive-outline"
        tone="warning"
        confirmLabel="确认归档"
        loading={archiveLoading}
        error={archiveError}
        onCancel={() => {
          if (!archiveLoading) {
            setArchiveConfirmOpen(false);
            setArchiveError(null);
          }
        }}
        onConfirm={() => void handleArchiveConfirm()}
      />

      {deleteFlowOpen && loadedAccount ? (
        <AccountDeleteFlow
          account={loadedAccount}
          transactionCount={txCount}
          onClose={() => setDeleteFlowOpen(false)}
          onArchive={async () => {
            await archiveAccount(db, loadedAccount.id);
            notifyChange();
          }}
          onDelete={async () => {
            await deleteAccountWithTransactions(db, loadedAccount.id);
            notifyChange();
          }}
          onArchived={() => {
            setDeleteFlowOpen(false);
            router.back();
          }}
          onDeleted={handleDeletedExit}
        />
      ) : null}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 24,
  },
  moduleGap: {
    marginTop: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  sectionTitleIndented: {
    paddingHorizontal: 20,
  },
  sectionTitleCard: {
    paddingHorizontal: 20,
  },
  templateGrid: {
    marginHorizontal: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  templatePill: {
    height: 36,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldHint: {
    fontSize: 11,
    lineHeight: 16,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
  },
  reminderRow: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
  },
  reminderPill: {
    flex: 1,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryStripWrap: {
    position: 'relative',
  },
  categoryScrollContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  categoryPill: {
    height: 36,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryRightFade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 24,
  },
  card: {
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconBadgeCorner: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 15,
    height: 15,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameInput: {
    flex: 1,
    minHeight: 40,
    paddingVertical: 4,
    fontSize: 16,
    fontWeight: '600',
    includeFontPadding: false,
  },
  clearInlineBtn: {
    paddingLeft: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountBlock: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  currencyPrefix: {
    fontSize: 20,
    fontWeight: '600',
    marginRight: 6,
    includeFontPadding: false,
  },
  amountHeroInput: {
    flex: 1,
    fontSize: 30,
    fontWeight: '700',
    paddingVertical: 2,
    minHeight: 40,
    includeFontPadding: false,
  },
  readonlyAmount: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'right',
  },
  compactRow: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  fixedLabel: {
    width: 68,
    fontSize: 14,
  },
  rowInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 8,
    fontSize: 15,
    includeFontPadding: false,
  },
  insetDivider: {
    height: 1,
    marginHorizontal: 16,
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  twoColLeft: {
    flex: 1,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 12,
  },
  twoColRight: {
    flex: 1,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 16,
  },
  verticalDivider: {
    width: 1,
    height: 30,
  },
  gridLabel: {
    fontSize: 12,
  },
  gridInput: {
    marginTop: 2,
    minHeight: 26,
    paddingVertical: 2,
    fontSize: 15,
    includeFontPadding: false,
  },
  gridDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    minHeight: 26,
  },
  gridDateTrigger: {
    flex: 1,
    justifyContent: 'center',
    minHeight: 26,
  },
  gridDateText: {
    fontSize: 15,
  },
  gridDateAction: {
    paddingLeft: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    marginHorizontal: 16,
    flexDirection: 'row',
    gap: 8,
  },
  checkChip: {
    flex: 1,
    height: 38,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  manageSection: {
    marginTop: 18,
  },
  manageRow: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerBar: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
