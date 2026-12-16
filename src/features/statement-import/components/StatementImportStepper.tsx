import React, { Fragment } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export type StatementImportStep = 1 | 2 | 3;

const STEPS: readonly string[] = ['选择文件', '核对分类', '确认入账'];

/** 外部账单导入三步进度指示：1 选择文件 → 2 核对分类 → 3 确认入账 */
export function StatementImportStepper({
  currentStep,
}: {
  currentStep: StatementImportStep;
}): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      accessible
      accessibilityLabel={`导入进度：第 ${currentStep} 步，共 3 步，${STEPS[currentStep - 1]}`}
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderColor: theme.colors.border,
          borderWidth: theme.borderWidth.hairline,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
        },
      ]}
    >
      {STEPS.map((label, idx) => {
        const stepNo = (idx + 1) as StatementImportStep;
        const done = stepNo < currentStep;
        const current = stepNo === currentStep;
        const activeColor = theme.colors.action;
        return (
          <Fragment key={label}>
            <View style={styles.step}>
              <View
                style={[
                  styles.circle,
                  {
                    backgroundColor: done || current ? activeColor : theme.colors.chipInactive,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                {done ? (
                  <AppIcon name="checkmark" size={12} color={theme.colors.onAction} />
                ) : (
                  <Text
                    style={{
                      color: current ? theme.colors.onAction : theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {stepNo}
                  </Text>
                )}
              </View>
              <Text
                numberOfLines={1}
                style={{
                  color: current || done ? theme.colors.text : theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  fontWeight: current ? theme.fontWeight.semibold : theme.fontWeight.regular,
                  marginLeft: 5,
                }}
              >
                {label}
              </Text>
            </View>
            {idx < STEPS.length - 1 ? (
              <View
                style={[
                  styles.connector,
                  { backgroundColor: stepNo < currentStep ? activeColor : theme.colors.border },
                ]}
              />
            ) : null}
          </Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  circle: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connector: {
    flex: 1,
    height: 1,
    marginHorizontal: 6,
    minWidth: 8,
  },
});
