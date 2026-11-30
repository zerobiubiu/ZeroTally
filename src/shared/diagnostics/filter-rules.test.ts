import { describe, expect, it } from 'vitest';
import {
  filterDiagnosticEntries,
  listPresentDiagnosticModules,
} from './filter-rules';
import type { DiagnosticEntry } from './types';

function entry(module: string, level: DiagnosticEntry['level'], id: string): DiagnosticEntry {
  return { id, ts: '2026-11-30T00:00:00.000Z', level, module, event: 'e', message: 'm' };
}

describe('shared/diagnostics 时间线级别×模块组合过滤', () => {
  const entries: DiagnosticEntry[] = [
    entry('accounts', 'info', '1'),
    entry('transactions', 'warn', '2'),
    entry('accounts', 'error', '3'),
    entry('db', 'debug', '4'),
  ];

  it('两维度均为 all 时不过滤且保持原始顺序', () => {
    expect(filterDiagnosticEntries(entries, 'all', 'all')).toEqual(entries);
  });

  it('级别与模块可组合过滤', () => {
    expect(filterDiagnosticEntries(entries, 'all', 'accounts').map((e) => e.id)).toEqual(['1', '3']);
    expect(filterDiagnosticEntries(entries, 'error', 'accounts').map((e) => e.id)).toEqual(['3']);
    expect(filterDiagnosticEntries(entries, 'warn', 'accounts')).toEqual([]);
  });

  it('模块选项只含实际出现过的模块并按统一枚举顺序排列，枚举外历史模块追加在尾部', () => {
    const withLegacy = [...entries, entry('ui', 'debug', '5')];
    expect(listPresentDiagnosticModules(withLegacy)).toEqual([
      'accounts',
      'transactions',
      'db',
      'ui',
    ]);
    expect(listPresentDiagnosticModules([])).toEqual([]);
  });
});
