import { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';
import type { SqlExecutor } from '../../../db/types';
import {
  getActiveBaseCurrency,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { hapticLight, hapticWarning } from '../../../shared/haptics/haptics';
import { centsToInputString, truncateExcessDecimalsInput } from '../../../shared/money/money';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { getIconDisplayLabel } from '../../../shared/ui/icon-catalog';
import { requestDueReminderPermission } from '../../reminders/native-reminder';
import { countAccountTransactions } from '../../transactions/service';
import {
  describeAccountBalance,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
  kindForCategory,
} from '../rules';
import { formatCardNumberInput } from '../rules/form-rules';
import {
  createAccount,
  getAccountById,
  getAccountCurrencyLockInfo,
  updateAccount,
} from '../service';
import {
  ACCOUNT_CATEGORY_METAS,
  type Account,
  type AccountCategory,
  type AccountTemplateType,
  type StatementDayRule,
} from '../types';
import {
  parseAccountFormExtraInfo,
  parseAccountInitialBalanceCents,
} from './account-form-helpers';
import { useAccountManageActions } from './useAccountManageActions';

export type AccountFormDatePickerTarget = 'openedOn' | 'interestStart' | 'depositStart';

export interface AccountFormFlagItem {
  key: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}

interface UseAccountFormParams {
  db: SqlExecutor;
  editId: string | undefined;
  notifyChange: () => void;
  onExitBack: () => void;
  onExitDeleted: () => void;
}

/**
 * 账户新建 / 编辑表单状态与提交编排 Hook。
 * 保持原有默认值、类型驱动字段、校验规则、通知权限检查与归档/恢复/删除流转一致。
 */
export function useAccountForm({
  db,
  editId,
  notifyChange,
  onExitBack,
  onExitDeleted,
}: UseAccountFormParams) {
  const isEditing = Boolean(editId);

  const [name, setName] = useState('');
  const [templateType, setTemplateType] = useState<AccountTemplateType>('funds');
  const [currency, setCurrency] = useState<CurrencyCode>(() => getActiveBaseCurrency());
  const [category, setCategory] = useState<AccountCategory>('bank');
  /** 初始留空以浅灰占位提示 0.00，直接键入即可免手删 */
  const [initialInput, setInitialInput] = useState('');
  const [amountFocused, setAmountFocused] = useState(false);
  const [icon, setIcon] = useState<string>(() => getAccountCategoryMeta('bank').defaultIcon);
  /** 新建态本次会话主动通过选择器切换过的图标；null 表示未切换，默认名跟随账户类型 */
  const [iconOverride, setIconOverride] = useState<string | null>(null);
  const [color, setColor] = useState<string>(() => getAccountCategoryMeta('bank').defaultColor);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [currencyPickerOpen, setCurrencyPickerOpen] = useState(false);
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
  const [statementDayRule, setStatementDayRule] = useState<StatementDayRule>('next');
  const [repaymentDay, setRepaymentDay] = useState('');
  const [creditLimitInput, setCreditLimitInput] = useState('');
  const [interestRateInput, setInterestRateInput] = useState('');
  const [interestStartDate, setInterestStartDate] = useState('');
  const [depositTermInput, setDepositTermInput] = useState('');
  const [depositStartDate, setDepositStartDate] = useState('');
  const [reminderDaysBefore, setReminderDaysBefore] = useState(0);
  const [datePickerTarget, setDatePickerTarget] =
    useState<AccountFormDatePickerTarget>('openedOn');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [loadedAccount, setLoadedAccount] = useState<Account | null>(null);
  const [txCount, setTxCount] = useState(0);
  const [currencyLockInfo, setCurrencyLockInfo] = useState({ locked: false, reason: '' });

  const manageActions = useAccountManageActions({
    db,
    loadedAccount,
    notifyChange,
    onExitBack,
    onExitDeleted,
  });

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

  /** 新建态默认账户名：手动切换过图标取其显示名（含品牌图标中文名），否则取当前类型简称；编辑态不参与 */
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

  const visibleCategoryMetas = useMemo(
    () => ACCOUNT_CATEGORY_METAS.filter((meta) => templateMeta.categories.includes(meta.value)),
    [templateMeta.categories]
  );

  const currencyLocked = isEditing && (!loadedAccount || currencyLockInfo.locked);
  const currencyLockReason = loadedAccount ? currencyLockInfo.reason : '';
  const saveDisabled = saving || (isEditing && !loadedAccount);
  const editBalanceInfo = useMemo(
    () => (loadedAccount ? describeAccountBalance(loadedAccount) : null),
    [loadedAccount]
  );

  useEffect(() => {
    if (!editId) {
      return;
    }
    let active = true;
    void (async () => {
      const [acc, count, lockInfo] = await Promise.all([
        getAccountById(db, editId),
        countAccountTransactions(db, editId),
        getAccountCurrencyLockInfo(db, editId),
      ]);
      if (active && acc) {
        setLoadedAccount(acc);
        setTxCount(count);
        setCurrencyLockInfo(lockInfo);
        setName(acc.name);
        setTemplateType(acc.templateType);
        setCurrency(normalizeCurrencyCode(acc.currency));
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
        setStatementDayRule(acc.statementDayRule);
        setRepaymentDay(acc.repaymentDay !== null ? String(acc.repaymentDay) : '');
        setCreditLimitInput(
          acc.creditLimitCents !== null
            ? centsToInputString(acc.creditLimitCents, normalizeCurrencyCode(acc.currency))
            : ''
        );
        setInterestRateInput(
          acc.interestRateBp !== null ? (acc.interestRateBp / 100).toFixed(2) : ''
        );
        setInterestStartDate(acc.interestStartDate ?? '');
        setDepositTermInput(acc.depositTermMonths !== null ? String(acc.depositTermMonths) : '');
        setDepositStartDate(acc.depositStartDate ?? '');
        setReminderDaysBefore(acc.reminderDaysBefore ?? 0);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, editId]);

  const handleSelectCurrency = (nextCurrency: CurrencyCode) => {
    if (currencyLocked || nextCurrency === currency) {
      return;
    }
    hapticLight();
    setCurrency(nextCurrency);
    setInitialInput((prev) => truncateExcessDecimalsInput(prev, nextCurrency));
    setCreditLimitInput((prev) => truncateExcessDecimalsInput(prev, nextCurrency));
    if (formError) {
      setFormError(null);
    }
  };

  const handleSelectCategory = (nextCat: AccountCategory) => {
    if (isEditing) {
      return;
    }
    hapticLight();
    setCategory(nextCat);
    const meta = ACCOUNT_CATEGORY_METAS.find((m) => m.value === nextCat);
    if (meta) {
      if (iconOverride === null) {
        setIcon(meta.defaultIcon);
      }
      setColor(meta.defaultColor);
    }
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
    if (formError) {
      setFormError(null);
    }
  };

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
    const resolvedName = isEditing ? name : name.trim() || defaultAccountName;
    if (isEditing && !name.trim()) {
      hapticWarning();
      setFormError('请输入账户名称');
      return;
    }

    Keyboard.dismiss();
    setSaving(true);
    try {
      const extraResult = parseAccountFormExtraInfo({
        isCreditTemplate,
        hasDueDay,
        showDueReminder,
        isDebtOrLent,
        isInvestmentTemplate,
        hasInterestRate,
        dueDayLabel,
        statementDay,
        statementDayRule,
        repaymentDay,
        creditLimitInput,
        interestRateInput,
        interestStartDate,
        depositTermInput,
        depositStartDate,
        counterparty,
        reminderDaysBefore,
        currency,
      });
      if (!extraResult.ok) {
        hapticWarning();
        setFormError(extraResult.message);
        setSaving(false);
        return;
      }

      const cardInfo = { cardNumber, bankName, bankBranch, openedOn, ...extraResult.data };
      if (editId) {
        await updateAccount(db, editId, {
          name: resolvedName,
          currency,
          includeInTotalAssets,
          includeInNetWorth,
          isSelectable,
          icon,
          color,
          note,
          ...cardInfo,
        });
      } else {
        const balanceResult = parseAccountInitialBalanceCents(initialInput, isLiability, currency);
        if (!balanceResult.ok) {
          hapticWarning();
          setFormError(balanceResult.message);
          setSaving(false);
          return;
        }
        await createAccount(db, {
          name: resolvedName,
          templateType,
          category,
          currency,
          initialBalanceCents: balanceResult.cents,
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
      onExitBack();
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
    currency,
    defaultAccountName,
    isCreditTemplate,
    hasDueDay,
    showDueReminder,
    isDebtOrLent,
    isInvestmentTemplate,
    hasInterestRate,
    dueDayLabel,
    statementDay,
    statementDayRule,
    repaymentDay,
    creditLimitInput,
    interestRateInput,
    interestStartDate,
    depositTermInput,
    depositStartDate,
    counterparty,
    reminderDaysBefore,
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
    isLiability,
    notifyChange,
    onExitBack,
  ]);

  const handleSelectIcon = (nextIcon: string) => {
    if (!isEditing && (iconOverride !== null || nextIcon !== icon)) {
      setIconOverride(nextIcon);
    }
    setIcon(nextIcon);
  };

  const openDatePicker = (target: AccountFormDatePickerTarget) => {
    Keyboard.dismiss();
    hapticLight();
    setDatePickerTarget(target);
    setDatePickerOpen(true);
  };

  const handleSelectDate = (iso: string) => {
    if (datePickerTarget === 'openedOn') {
      setOpenedOn(iso);
    } else if (datePickerTarget === 'interestStart') {
      setInterestStartDate(iso);
    } else {
      setDepositStartDate(iso);
    }
    setDatePickerOpen(false);
  };

  const checkableFlags: readonly AccountFormFlagItem[] = [
    {
      key: 'includeInTotalAssets',
      label: '计入总资产',
      checked: includeInTotalAssets,
      disabled: false,
      onToggle: () => {
        hapticLight();
        setIncludeInTotalAssets((prev) => {
          const next = !prev;
          if (!next) setIncludeInNetWorth(false);
          return next;
        });
        if (formError) setFormError(null);
      },
    },
    {
      key: 'includeInNetWorth',
      label: '计入净资产',
      checked: includeInNetWorth,
      disabled: !includeInTotalAssets,
      onToggle: () => {
        if (!includeInTotalAssets) return;
        hapticLight();
        setIncludeInNetWorth((prev) => !prev);
        if (formError) setFormError(null);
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
        if (formError) setFormError(null);
      },
    },
  ];

  return {
    isEditing,
    name,
    setName,
    templateType,
    category,
    currency,
    currencyLocked,
    currencyLockReason,
    currencyPickerOpen,
    setCurrencyPickerOpen,
    handleSelectCurrency,
    initialInput,
    setInitialInput,
    amountFocused,
    setAmountFocused,
    icon,
    iconPickerOpen,
    setIconPickerOpen,
    cardNumber,
    setCardNumber,
    bankName,
    setBankName,
    bankBranch,
    setBankBranch,
    openedOn,
    setOpenedOn,
    datePickerOpen,
    setDatePickerOpen,
    datePickerTarget,
    counterparty,
    setCounterparty,
    statementDay,
    setStatementDay,
    statementDayRule,
    setStatementDayRule,
    repaymentDay,
    setRepaymentDay,
    creditLimitInput,
    setCreditLimitInput,
    interestRateInput,
    setInterestRateInput,
    interestStartDate,
    setInterestStartDate,
    depositTermInput,
    setDepositTermInput,
    depositStartDate,
    setDepositStartDate,
    reminderDaysBefore,
    setReminderDaysBefore,
    note,
    setNote,
    formError,
    setFormError,
    saving,
    loadedAccount,
    txCount,
    ...manageActions,
    isLiability,
    isCreditTemplate,
    isDebtOrLent,
    isInvestmentTemplate,
    hasFixedDepositReady,
    showDueReminder,
    dueDayLabel,
    isFullColorBrandIcon,
    defaultAccountName,
    visibleCategoryMetas,
    saveDisabled,
    editBalanceInfo,
    checkableFlags,
    handleSelectCategory,
    handleSelectTemplate,
    handleSelectReminderDays,
    handleSave,
    handleSelectIcon,
    openDatePicker,
    handleSelectDate,
  };
}
