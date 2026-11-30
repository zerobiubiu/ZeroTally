/**
 * 常用推荐纯规则（独立于 React Native 运行时，供服务层与 Vitest 单测复用）：
 * - 签名口径：type + categoryId + accountId + amountCents 四元组；
 * - 与任一活跃自定义模板同签名的推荐视为「已覆盖」，从推荐中剔除；
 * - 推荐列表内部按同签名去重（保留先出现者，即频次更高项）；
 * - 扇形极速入口补位：优先自定义模板，不足以填满容量时用推荐补足。
 */
import { MAX_RADIAL_QUICK_ITEMS } from './radial-menu-rules';
import type { QuickRecordButtonItem } from './types';

/** 覆盖判定只读取四元组字段；额外展示字段（名称/备注等）不参与签名 */
export type QuickButtonSignatureSource = Pick<
  QuickRecordButtonItem,
  'type' | 'categoryId' | 'accountId' | 'amountCents'
>;

/** 生成推荐覆盖判定的四元组签名（type|categoryId|accountId|amountCents） */
export function quickButtonSignature(item: QuickButtonSignatureSource): string {
  return `${item.type}|${item.categoryId}|${item.accountId}|${item.amountCents}`;
}

/**
 * 过滤常用推荐：剔除已被活跃自定义模板覆盖的签名，并对推荐内部同签名去重。
 * 保持入参顺序（即历史频次降序），不做任何排序。
 */
export function filterUncoveredRecommendations(
  recommendations: readonly QuickRecordButtonItem[],
  activeTemplates: readonly QuickButtonSignatureSource[]
): QuickRecordButtonItem[] {
  const seen = new Set(activeTemplates.map(quickButtonSignature));
  const result: QuickRecordButtonItem[] = [];
  for (const item of recommendations) {
    const signature = quickButtonSignature(item);
    if (seen.has(signature)) {
      continue;
    }
    seen.add(signature);
    result.push(item);
  }
  return result;
}

/**
 * 扇形长按菜单补位：自定义模板优先，不足以填满 capacity（默认扇形最大 5 项）时用推荐补足。
 * 推荐已由覆盖过滤保证与模板签名互斥，此处不再二次去重。
 */
export function fillRadialQuickItems(
  custom: readonly QuickRecordButtonItem[],
  recommendations: readonly QuickRecordButtonItem[],
  capacity: number = MAX_RADIAL_QUICK_ITEMS
): QuickRecordButtonItem[] {
  if (custom.length >= capacity) {
    return custom.slice(0, capacity);
  }
  return [...custom, ...recommendations.slice(0, capacity - custom.length)];
}