import { describe, expect, it } from 'vitest';
import {
  applySettleAmountKey,
  centsToSettleExpression,
  evaluateSettleAmountExpression,
  hasPendingSettleOperation,
} from './rules/settle-keypad-rules';

describe('settle-keypad-rules 平账内置键盘计算规则', () => {
  it('资产账户支持前导负号、0 与两位小数输入限制', () => {
    let expr = '';
    for (const k of ['-', '2', '0', '0', '.', '5', '6', '7'] as const) {
      expr = applySettleAmountKey(expr, k, { allowLeadingNegative: true });
    }
    expect(expr).toBe('-200.56');
    expect(hasPendingSettleOperation(expr)).toBe(false);
    expect(evaluateSettleAmountExpression(expr)).toBe(-20056);

    // 单个负号按 + 可抵消归空
    expect(applySettleAmountKey('-', '+', { allowLeadingNegative: true })).toBe('');
    // 0 合法求值且按键替换前导 0
    expect(evaluateSettleAmountExpression('0')).toBe(0);
    expect(applySettleAmountKey('0', '8', { allowLeadingNegative: true })).toBe('8');
    expect(applySettleAmountKey('', '.', { allowLeadingNegative: true })).toBe('0.');
  });

  it('负债账户屏蔽前导负号但仍支持加减试算表达式', () => {
    expect(applySettleAmountKey('', '-', { allowLeadingNegative: false })).toBe('');
    let expr = '';
    for (const k of ['1', '2', '0', '0', '-', '3', '5', '0', '.', '5'] as const) {
      expr = applySettleAmountKey(expr, k, { allowLeadingNegative: false });
    }
    expect(expr).toBe('1200-350.5');
    expect(hasPendingSettleOperation(expr)).toBe(true);
    expect(evaluateSettleAmountExpression(expr)).toBe(84950);
    expect(centsToSettleExpression(84950)).toBe('849.5');
    expect(centsToSettleExpression(0)).toBe('0');
    expect(centsToSettleExpression(-1205)).toBe('-12.05');
  });

  it('容错处理悬空运算符与空输入', () => {
    expect(evaluateSettleAmountExpression('')).toBeNull();
    expect(evaluateSettleAmountExpression('-')).toBeNull();
    expect(evaluateSettleAmountExpression('500+')).toBe(50000);
    expect(evaluateSettleAmountExpression('-100+250')).toBe(15000);
    expect(evaluateSettleAmountExpression('100-100')).toBe(0);
  });
});
