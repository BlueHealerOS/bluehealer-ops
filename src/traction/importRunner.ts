import type { OpsStore } from '../graph/store';
import type { Founder } from '../domain/types';
import { planTractionImport } from './importPlan';

/** Dry run, then a `run` that writes the claims and one history row each. Nothing is overwritten: existing statements are skipped. */
export async function planTractionCsvImport(store: OpsStore, csv: string, who: Founder, today: string) {
  const [claims, milestones] = await Promise.all([
    store.items<{ Statement?: string }>('TractionClaims', { top: 500 }),
    store.items<{ ModelId?: string }>('Milestones', { top: 500 }),
  ]);
  const byModel = new Map(milestones.filter((m) => m.ModelId).map((m) => [m.ModelId!, m.id]));
  const plan = planTractionImport(csv, claims, byModel);
  if (plan.problems.length) throw new Error(`Import blocked. Please fix the file first: ${plan.problems.slice(0, 8).join(' ')}${plan.problems.length > 8 ? ` (${plan.problems.length - 8} more)` : ''}`);
  const run = async (progress?: (m: string) => void) => {
    progress?.(`Creating ${plan.creates.length} rows.`);
    const made = await store.createMany('TractionClaims', plan.creates.map((c) => c.fields));
    const hist = plan.creates.flatMap((c, i) => {
      const id = made[i]?.id;
      return id ? [{ Title: `T-${id} Imported as ${c.status}`, ClaimId: id, ToStatus: c.status, ChangedBy: who, ChangedOn: today, Reason: 'Imported from the starting-rows file.', Sensitivity: 'normal' }] : [];
    });
    if (hist.length) await store.createMany('TractionHistory', hist);
    const failed = made.filter((r) => r.id === null).length;
    return `Traction rows imported: ${made.length - failed} created, ${plan.duplicates} skipped as already present${failed ? `, ${failed} failed (run the dry run again to retry them)` : ''}.`;
  };
  return { report: plan.report, warnings: plan.unresolvedGates.length ? [`No milestone yet for: ${plan.unresolvedGates.join(', ')}. Those Planned rows are created without a link; import the roadmap first to link them.`] : [], run };
}
