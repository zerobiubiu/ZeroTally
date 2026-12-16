import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import {
  MAX_BANK_TEXT_LENGTH,
  MAX_CARD_NUMBER_LENGTH,
  MAX_COUNTERPARTY_LENGTH,
} from '../rules';
import { formatCardNumberInput } from '../rules/form-rules';
import { ACCOUNT_FORM_CARD_RADIUS, accountFormStyles as styles } from './AccountFormStyles';

interface AccountFormBankInfoCardProps {
  isEditing?: boolean;
  cardNumber: string;
  onChangeCardNumber: (value: string) => void;
  bankName: string;
  onChangeBankName: (value: string) => void;
  openedOn: string;
  onOpenOpenedOnPicker: () => void;
  onClearOpenedOn: () => void;
  bankBranch: string;
  onChangeBankBranch: (value: string) => void;
  counterparty: string;
  onChangeCounterparty: (value: string) => void;
}

/**
 * 通用账户信息卡片（全模板可填：卡号、银行、开户日期、开户行、对方/归属人）。
 * 新建态默认折叠为单行「补充卡号与开户信息（选填）」，编辑态已有任一字段非空时自动展开。
 */
export function AccountFormBankInfoCard({
  isEditing = false,
  cardNumber,
  onChangeCardNumber,
  bankName,
  onChangeBankName,
  openedOn,
  onOpenOpenedOnPicker,
  onClearOpenedOn,
  bankBranch,
  onChangeBankBranch,
  counterparty,
  onChangeCounterparty,
}: AccountFormBankInfoCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const cardSurfaceStyle = {
    backgroundColor: theme.colors.surfaceRaised,
    borderRadius: ACCOUNT_FORM_CARD_RADIUS,
  };
  const filledCount = [cardNumber, bankName, bankBranch, openedOn, counterparty].filter(
    (value) => value.trim().length > 0
  ).length;
  const [expanded, setExpanded] = useState(false);
  const autoExpandedRef = useRef(false);

  useEffect(() => {
    if (!autoExpandedRef.current && isEditing && filledCount > 0) {
      autoExpandedRef.current = true;
      setExpanded(true);
    }
  }, [filledCount, isEditing]);

  return (
    <View style={styles.moduleGap}>
      <View style={[styles.card, cardSurfaceStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="补充卡号与开户信息（选填）"
          accessibilityState={{ expanded }}
          onPress={() => {
            hapticLight();
            setExpanded((prev) => !prev);
          }}
          style={({ pressed }) => [
            styles.bankInfoToggle,
            { paddingHorizontal: 16 },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              flex: 1,
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            补充卡号与开户信息（选填）
          </Text>
          {filledCount > 0 ? (
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                marginRight: 6,
              }}
            >
              已填 {filledCount} 项
            </Text>
          ) : null}
          <AppIcon
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={theme.colors.textMuted}
          />
        </Pressable>
        {expanded ? (
          <>
        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

        {/* 第 1 行（整行）：卡号，每 4 位自动空格 + 等宽数字 */}
        <View style={styles.compactRow}>
          <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>卡号</Text>
          <TextInput
            accessibilityLabel="卡号"
            value={cardNumber}
            onChangeText={(text) => onChangeCardNumber(formatCardNumberInput(text))}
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
                onChangeCardNumber('');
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
              onChangeText={onChangeBankName}
              placeholder="输入所属银行"
              placeholderTextColor={theme.colors.placeholder}
              maxLength={MAX_BANK_TEXT_LENGTH}
              style={[styles.gridInput, { color: theme.colors.text }]}
            />
          </View>

          <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />

          <View style={styles.twoColRight}>
            <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>开户日期</Text>
            <View style={styles.gridDateRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="选择开户日期"
                onPress={onOpenOpenedOnPicker}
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
                    onClearOpenedOn();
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
                  onPress={onOpenOpenedOnPicker}
                  style={styles.gridDateAction}
                >
                  <AppIcon name="calendar-outline" size={16} color={theme.colors.placeholder} />
                </Pressable>
              )}
            </View>
          </View>
        </View>

        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

        {/* 第 3 行（整行）：开户行 */}
        <View style={styles.compactRow}>
          <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>开户行</Text>
          <TextInput
            accessibilityLabel="开户行"
            value={bankBranch}
            onChangeText={onChangeBankBranch}
            placeholder="选填，如科技园支行"
            placeholderTextColor={theme.colors.placeholder}
            maxLength={MAX_BANK_TEXT_LENGTH}
            style={[styles.rowInput, { color: theme.colors.text }]}
          />
        </View>

        <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />

        {/* 第 4 行（整行）：对方 / 归属人（欠款借出合并计算依据） */}
        <View style={styles.compactRow}>
          <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>对方</Text>
          <TextInput
            accessibilityLabel="对方或归属人"
            value={counterparty}
            onChangeText={onChangeCounterparty}
            placeholder="选填，人名或机构名"
            placeholderTextColor={theme.colors.placeholder}
            maxLength={MAX_COUNTERPARTY_LENGTH}
            style={[styles.rowInput, { color: theme.colors.text }]}
          />
        </View>
          </>
        ) : null}
      </View>
    </View>
  );
}
