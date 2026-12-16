import React from 'react';
import { View } from 'react-native';
import { OptionChip } from '../../../shared/ui/OptionChip';

export type StatementPreviewFilter = 'all' | 'duplicates' | 'needs_category';

export interface StatementPreviewFiltersProps {
  filter: StatementPreviewFilter;
  totalCount: number;
  duplicateCount: number;
  needCategoryCount: number;
  onChange: (filter: StatementPreviewFilter) => void;
}

/** 账单导入预览筛选胶囊：全部 / 疑似重复 / 需确认分类 */
export function StatementPreviewFilters({
  filter,
  totalCount,
  duplicateCount,
  needCategoryCount,
  onChange,
}: StatementPreviewFiltersProps): React.JSX.Element {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <OptionChip
        label={`全部（${totalCount}）`}
        selected={filter === 'all'}
        onPress={() => onChange('all')}
      />
      <OptionChip
        label={`疑似重复（${duplicateCount}）`}
        selected={filter === 'duplicates'}
        onPress={() => onChange('duplicates')}
      />
      <OptionChip
        label={`需确认分类（${needCategoryCount}）`}
        selected={filter === 'needs_category'}
        onPress={() => onChange('needs_category')}
      />
    </View>
  );
}
