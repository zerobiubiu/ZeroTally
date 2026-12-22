import { describe, expect, it } from 'vitest';
import {
  convertMinorUnits,
  crossRateFromRatesPerBase,
  formatCurrency,
  formatCurrencyPlain,
  formatExchangeRate,
  getCurrencyDecimals,
  getCurrencyMeta,
  isValidExchangeRate,
  normalizeCurrencyCode,
  parseCurrencyInputToMinor,
  parseExchangeRateInput,
  parseSignedCurrencyInputToMinor,
  rateToBaseFromRatesPerBase,
  rebaseRatesPerBase,
  truncateExcessCurrencyDecimals,
} from './currency';

describe('多货币纯规则', () => {
  it('按币种小数位解析与格式化金额（JPY/KRW 无小数，其余两位）', () => {
    expect(getCurrencyDecimals('CNY')).toBe(2);
    expect(getCurrencyDecimals('JPY')).toBe(0);
    expect(getCurrencyDecimals('KRW')).toBe(0);
    expect(parseCurrencyInputToMinor('12.34', 'USD')).toBe(1234);
    expect(parseCurrencyInputToMinor('12.3', 'USD')).toBe(1230);
    expect(parseCurrencyInputToMinor('12.345', 'USD')).toBeNull();
    expect(parseCurrencyInputToMinor('1500', 'JPY')).toBe(1500);
    expect(parseCurrencyInputToMinor('1500.5', 'JPY')).toBeNull();
    expect(parseSignedCurrencyInputToMinor('-18.5', 'USD')).toBe(-1850);
    expect(formatCurrency(1500, 'JPY')).toBe('JP¥1,500');
    expect(formatCurrency(12345, 'USD')).toBe('$123.45');
    expect(formatCurrencyPlain(12345, 'USD', false)).toBe('123.45');
    expect(truncateExcessCurrencyDecimals('12.345', 'USD')).toBe('12.34');
    expect(truncateExcessCurrencyDecimals('12.34', 'JPY')).toBe('12');
    expect(normalizeCurrencyCode('UNKNOWN')).toBe('CNY');
    expect(getCurrencyMeta('EUR').symbol).toBe('€');
  });

  it('跨币种换算按最小单位四舍五入并拒绝非法汇率', () => {
    expect(convertMinorUnits(1000, 'USD', 'JPY', 150)).toBe(1500);
    expect(convertMinorUnits(1500, 'JPY', 'USD', 1 / 150)).toBe(1000);
    expect(convertMinorUnits(100, 'CNY', 'USD', 0.14)).toBe(14);
    expect(convertMinorUnits(1234, 'USD', 'USD', 99)).toBe(1234);
    expect(isValidExchangeRate(0)).toBe(false);
    expect(isValidExchangeRate(Number.NaN)).toBe(false);
    expect(isValidExchangeRate(7.2)).toBe(true);
  });

  it('由 per-base 汇率表求对基准汇率、交叉汇率并支持基准切换重算', () => {
    const rates = { CNY: 1, USD: 0.14, JPY: 20 };
    expect(rateToBaseFromRatesPerBase(rates, 'CNY', 'CNY')).toBe(1);
    expect(rateToBaseFromRatesPerBase(rates, 'CNY', 'USD')).toBeCloseTo(1 / 0.14, 10);
    expect(rateToBaseFromRatesPerBase(rates, 'CNY', 'EUR')).toBeNull();
    expect(
      crossRateFromRatesPerBase(rates, 'CNY', 'USD', 'JPY')
    ).toBeCloseTo(20 / 0.14, 10);
    expect(crossRateFromRatesPerBase(rates, 'CNY', 'USD', 'USD')).toBe(1);

    const rebased = rebaseRatesPerBase(rates, ['CNY', 'USD', 'JPY'], 'USD');
    expect(rebased).not.toBeNull();
    expect(rebased!.USD).toBe(1);
    expect(rebased!.CNY).toBeCloseTo(1 / 0.14, 10);
    expect(rebased!.JPY).toBeCloseTo(20 / 0.14, 10);
    expect(rebaseRatesPerBase({ CNY: 1 }, ['CNY', 'USD'], 'USD')).toBeNull();
  });

  it('汇率文本格式化与输入解析限制 8 位小数且 > 0', () => {
    expect(formatExchangeRate(7.2)).toBe('7.2');
    expect(formatExchangeRate(0.138888888)).toBe('0.138889');
    expect(parseExchangeRateInput('7.20')).toBe(7.2);
    expect(parseExchangeRateInput('0')).toBeNull();
    expect(parseExchangeRateInput('-7')).toBeNull();
    expect(parseExchangeRateInput('1.123456789')).toBeNull();
    expect(parseExchangeRateInput('1,000.5')).toBe(1000.5);
  });
});
