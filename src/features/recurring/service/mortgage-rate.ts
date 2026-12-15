import type { SqlExecutor } from '../../../db/types';
import { getTodayIsoDate } from '../../../shared/date/date';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import {
  buildMortgageSchedule,
  normalizeMortgageRateAdjustments,
  resolveMortgageAnnualRateBps,
  resolveMortgageScheduleStartIso,
  summarizeMortgageSchedule,
  validateMortgageRateAdjustmentsForSave,
} from '../mortgage-rules';
import type { MortgagePlanVersion, MortgageRateAdjustment, RecurringPlan } from '../types';
import { listRecurringPlans, saveRecurringPlans } from './store';

/**
 * 更新房贷的分段利率调整计划：
 * - 保存前严格校验生效月份/年利率/重复项；
 * - 将调整前的计划投影摘要写入历史版本（最多 12 条），供页面比较月供与总利息；
 * - 该计划已有入账撤回快照会失效，避免撤回时回退掉新利率设置。
 */
export async function updateMortgageRateAdjustments(
  db: SqlExecutor,
  planId: string,
  adjustments: readonly MortgageRateAdjustment[],
  options?: { reason?: string; todayIso?: string }
): Promise<RecurringPlan> {
  const todayIso = options?.todayIso ?? getTodayIsoDate();
  let before: RecurringPlan | null = null;
  let after: RecurringPlan | null = null;
  return traceWriteOperation({
    module: 'recurring',
    event: 'mortgage_rates_updated',
    message: '更新房贷分段利率',
    context: () => ({
      input: { planId, adjustmentCount: adjustments.length, reason: options?.reason ?? null },
      before: before?.mortgage ?? null,
      after: after?.mortgage ?? null,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const plans = await listRecurringPlans(tx);
        const plan = plans.find((item) => item.id === planId);
        if (!plan) throw new Error('房贷计划不存在');
        if (plan.kind !== 'mortgage' || !plan.mortgage) {
          throw new Error('该计划不属于房贷还款');
        }
        const normalized = validateMortgageRateAdjustmentsForSave(
          adjustments.map((item) => ({
            id: item.id || createId('rate'),
            effectiveFrom: item.effectiveFrom,
            annualRateBps: item.annualRateBps,
            note: item.note,
          }))
        );
        const oldAdjustments = normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments);
        if (JSON.stringify(oldAdjustments) === JSON.stringify(normalized)) {
          before = plan;
          after = plan;
          step('利率方案未变化');
          return plan;
        }
        before = plan;

        const self = plan.mortgage;
        const startFromIso = resolveMortgageScheduleStartIso({
          lastPaymentDate: self.lastPaymentDate,
          todayIso,
          dayOfCycle: plan.dayOfCycle,
        });
        const oldSchedule = buildMortgageSchedule({
          method: self.method,
          remainingPrincipalCents: self.remainingPrincipalCents,
          annualRateBps: self.annualRateBps,
          remainingMonths: self.remainingMonths,
          dayOfCycle: plan.dayOfCycle,
          startFromIso,
          rateAdjustments: oldAdjustments,
        });
        const oldSummary = summarizeMortgageSchedule(oldSchedule);
        const reason =
          (options?.reason ?? '').trim().slice(0, 40) || '利率调整前';
        const version: MortgagePlanVersion = {
          id: createId('mpv'),
          capturedAt: new Date().toISOString(),
          effectiveFrom: todayIso.slice(0, 7),
          annualRateBps: resolveMortgageAnnualRateBps(
            self.annualRateBps,
            oldAdjustments,
            todayIso.slice(0, 7)
          ),
          remainingPrincipalCents: self.remainingPrincipalCents,
          remainingMonths: self.remainingMonths,
          nextPaymentCents: oldSummary.nextPaymentCents,
          totalInterestCents: oldSummary.totalInterestCents,
          reason,
        };
        const newSchedule = buildMortgageSchedule({
          method: self.method,
          remainingPrincipalCents: self.remainingPrincipalCents,
          annualRateBps: self.annualRateBps,
          remainingMonths: self.remainingMonths,
          dayOfCycle: plan.dayOfCycle,
          startFromIso,
          rateAdjustments: normalized,
        });
        const newSummary = summarizeMortgageSchedule(newSchedule);
        const updated: RecurringPlan = {
          ...plan,
          amountCents: newSummary.nextPaymentCents > 0 ? newSummary.nextPaymentCents : plan.amountCents,
          mortgage: {
            ...self,
            rateAdjustments: normalized,
            planHistory: [version, ...(self.planHistory ?? [])].slice(0, 12),
          },
          updatedAt: new Date().toISOString(),
        };
        delete updated.lastPosting;
        after = updated;
        await saveRecurringPlans(
          tx,
          plans.map((item) => (item.id === planId ? updated : item)),
          { event: 'mortgage_rates_updated', mergeInto: step }
        );
        step('保存分段利率并记录历史版本', {
          adjustmentCount: normalized.length,
          nextPaymentCents: newSummary.nextPaymentCents,
          totalInterestCents: newSummary.totalInterestCents,
        });
        return updated;
      }),
  });
}
