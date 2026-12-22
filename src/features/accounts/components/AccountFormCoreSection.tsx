import React from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import {
  getCurrencyDecimals,
  getCurrencyMeta,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { truncateExcessDecimalsInput } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import {
  MAX_ACCOUNT_NAME_LENGTH,
  MAX_ACCOUNT_NOTE_LENGTH,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
  type describeAccountBalance,
} from '../rules';
import { truncateSignedDecimalsInput } from '../rules/form-rules';
import {
  ACCOUNT_TEMPLATE_METAS,
  type AccountCategory,
  type AccountCategoryMeta,
  type AccountTemplateMeta,
  type AccountTemplateType,
} from '../types';
import {
  ACCOUNT_FORM_CARD_RADIUS,
  ACCOUNT_FORM_CONTROL_RADIUS,
  accountFormStyles as styles,
} from './AccountFormStyles';

interface AccountFormCoreSectionProps {
  isEditing: boolean;
  templateType: AccountTemplateType;
  category: AccountCategory;
  visibleCategoryMetas: readonly AccountCategoryMeta[];
  onSelectTemplate: (next: AccountTemplateType) => void;
  onSelectCategory: (next: AccountCategory) => void;
  icon: string;
  isFullColorBrandIcon: boolean;
  onOpenIconPicker: () => void;
  name: string;
  onChangeName: (value: string) => void;
  isLiability: boolean;
  defaultAccountName: string;
  initialInput: string;
  onChangeInitialInput: (value: string) => void;
  amountFocused: boolean;
  onAmountFocusChange: (focused: boolean) => void;
  editBalanceInfo: ReturnType<typeof describeAccountBalance> | null;
  amountsHidden: boolean;
  currency: CurrencyCode;
  currencyLocked: boolean;
  currencyLockReason: string;
  onOpenCurrencyPicker: () => void;
  note: string;
  onChangeNote: (value: string) => void;
}

/**
 * 账户表单上半区：模板与子类型选择条 + 核心信息卡片（图标、名称、初始余额/当前余额、备注）。
 */
export function AccountFormCoreSection({
  isEditing,
  templateType,
  category,
  visibleCategoryMetas,
  onSelectTemplate,
  onSelectCategory,
  icon,
  isFullColorBrandIcon,
  onOpenIconPicker,
  name,
  onChangeName,
  isLiability,
  defaultAccountName,
  initialInput,
  onChangeInitialInput,
  amountFocused,
  onAmountFocusChange,
  editBalanceInfo,
  amountsHidden,
  currency,
  currencyLocked,
  currencyLockReason,
  onOpenCurrencyPicker,
  note,
  onChangeNote,
}: AccountFormCoreSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const currencyMeta = getCurrencyMeta(currency);
  const currencyDecimals = getCurrencyDecimals(currency);
  const templateMeta = getAccountTemplateMeta(templateType);
  const categoryMeta = getAccountCategoryMeta(category);
  const templateRows: (readonly AccountTemplateMeta[])[] = [];
  for (let index = 0; index < ACCOUNT_TEMPLATE_METAS.length; index += 3) {
    templateRows.push(ACCOUNT_TEMPLATE_METAS.slice(index, index + 3));
  }
  const cardSurfaceStyle = {
    backgroundColor: theme.colors.surfaceRaised,
    borderRadius: ACCOUNT_FORM_CARD_RADIUS,
  };

  return (
    <>
      {/* 1. 账户分类：新建态三列模板与子类型选择；编辑态只读摘要，避免整片禁用胶囊占位 */}
      <View>
        <Text
          style={[
            styles.sectionTitle,
            styles.sectionTitleIndented,
            { color: theme.colors.textMuted },
          ]}
        >
          账户分类
        </Text>
        {isEditing ? (
          <View style={[styles.card, cardSurfaceStyle]}>
            <View style={styles.categorySummaryRow}>
              <View style={styles.categorySummaryText}>
                <Text style={[styles.categorySummaryTitle, { color: theme.colors.text }]}>
                  {templateMeta.label} · {categoryMeta.label}
                </Text>
                <Text style={[styles.categorySummaryHint, { color: theme.colors.textMuted }]}>
                  模板与子类型创建后不可更改
                </Text>
              </View>
              <View
                style={[
                  styles.lockBadge,
                  { backgroundColor: theme.colors.chipInactive, borderRadius: 999 },
                ]}
              >
                <AppIcon name="lock-closed-outline" size={12} color={theme.colors.textMuted} />
                <Text style={[styles.lockBadgeText, { color: theme.colors.textMuted }]}>
                  已锁定
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <>
            {templateRows.map((row, rowIndex) => (
              <View
                key={`template-row-${rowIndex}`}
                style={[styles.templateRow, rowIndex > 0 && { marginTop: 8 }]}
              >
                {row.map((meta) => {
                  const selected = templateType === meta.value;
                  return (
                    <Pressable
                      key={meta.value}
                      accessibilityRole="button"
                      accessibilityLabel={meta.label}
                      accessibilityState={{ selected }}
                      onPress={() => onSelectTemplate(meta.value)}
                      hitSlop={4}
                      style={({ pressed }) => [
                        styles.templatePill,
                        styles.templatePillFlex,
                        {
                          backgroundColor: selected
                            ? theme.colors.actionSurface
                            : theme.colors.surfaceRaised,
                          borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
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
              </View>
            ))}
            {visibleCategoryMetas.length > 1 ? (
              <>
                <Text
                  style={[
                    styles.sectionTitle,
                    styles.sectionTitleIndented,
                    { color: theme.colors.textMuted, marginTop: 12 },
                  ]}
                >
                  账户类型
                </Text>
                <View style={styles.templateGrid}>
                  {visibleCategoryMetas.map((meta) => {
                    const selected = category === meta.value;
                    return (
                      <Pressable
                        key={meta.value}
                        accessibilityRole="button"
                        accessibilityLabel={meta.label}
                        accessibilityState={{ selected }}
                        onPress={() => onSelectCategory(meta.value)}
                        hitSlop={4}
                        style={({ pressed }) => [
                          styles.templatePill,
                          {
                            backgroundColor: selected
                              ? theme.colors.actionSurface
                              : theme.colors.surfaceRaised,
                            borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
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
                </View>
              </>
            ) : null}
          </>
        )}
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
              onOpenIconPicker();
            }}
            style={({ pressed }) => [
              styles.iconBadge,
              // 全彩品牌图标满幅去壳；线框 / 普通图标保留浅色底壳
              isFullColorBrandIcon
                ? null
                : {
                    backgroundColor: theme.colors.actionSurface,
                    borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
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
            onChangeText={onChangeName}
            placeholder={
              isEditing
                ? isLiability
                  ? '输入账户名称，如招行信用卡'
                  : '输入账户名称，如招商储蓄卡'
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
                onChangeName('');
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
                  {currencyMeta.symbol}
                </Text>
                <TextInput
                  accessibilityLabel={isLiability ? '待还欠款' : '初始余额'}
                  value={initialInput}
                  onFocus={() => onAmountFocusChange(true)}
                  onBlur={() => onAmountFocusChange(false)}
                  onChangeText={(text) =>
                    onChangeInitialInput(
                      isLiability
                        ? truncateExcessDecimalsInput(text, currency)
                        : truncateSignedDecimalsInput(text, currency)
                    )
                  }
                  inputMode="decimal"
                  keyboardType="decimal-pad"
                  placeholder={currencyDecimals === 0 ? '0' : '0.00'}
                  placeholderTextColor={theme.colors.placeholder}
                  selectionColor={theme.colors.action}
                  style={[styles.amountHeroInput, styles.tabular, { color: theme.colors.text }]}
                />
                {initialInput.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="清空金额"
                    hitSlop={8}
                    onPress={() => {
                      hapticLight();
                      onChangeInitialInput('');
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
                {maskSensitiveAmount(editBalanceInfo.amountText, amountsHidden)}
              </Text>
            </View>
            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
          </>
        ) : null}

        {/* 结算货币：单行摘要 + 弹窗选择；已有账务或引用时锁定并给出具体原因 */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`结算货币 ${currencyMeta.name} ${currencyMeta.code}`}
          accessibilityHint={currencyLocked ? currencyLockReason || '当前不可更改' : '点按选择结算货币'}
          accessibilityState={{ disabled: currencyLocked }}
          disabled={currencyLocked}
          onPress={() => {
            Keyboard.dismiss();
            hapticLight();
            onOpenCurrencyPicker();
          }}
          style={({ pressed }) => [
            styles.compactRow,
            pressed && !currencyLocked && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={[
              styles.fixedLabel,
              { color: currencyLocked ? theme.colors.textMuted : theme.colors.textSecondary },
            ]}
          >
            结算货币
          </Text>
          <View style={styles.currencyValue}>
            {currencyLocked ? (
              <AppIcon name="lock-closed-outline" size={14} color={theme.colors.textMuted} />
            ) : null}
            <Text
              style={[
                styles.currencyCode,
                styles.tabular,
                { color: currencyLocked ? theme.colors.textSecondary : theme.colors.text },
              ]}
            >
              {currencyMeta.symbol} {currencyMeta.code}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.currencyName, { color: theme.colors.textMuted }]}
            >
              {currencyMeta.name}
            </Text>
            {!currencyLocked ? (
              <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
            ) : null}
          </View>
        </Pressable>
        {currencyLocked && currencyLockReason ? (
          <Text style={[styles.currencyLockHint, { color: theme.colors.textMuted }]}>
            {currencyLockReason}
          </Text>
        ) : null}
        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

        {/* 轻量备注行 */}
        <View style={styles.compactRow}>
          <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>备注</Text>
          <TextInput
            accessibilityLabel="备注"
            value={note}
            onChangeText={onChangeNote}
            placeholder="选填，如尾号 8821"
            placeholderTextColor={theme.colors.placeholder}
            maxLength={MAX_ACCOUNT_NOTE_LENGTH}
            style={[styles.rowInput, { color: theme.colors.text }]}
          />
        </View>
      </View>
    </>
  );
}
