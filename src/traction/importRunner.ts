import type { OpsStore } from '../graph/store';
import type { Founder } from '../domain/types';
import { planTractionImport } from './importPlan';

/** Dry run, then a `run` that writes the claims and one history row each. Nothing is overwritten: existing statements are skipped. */
export async function planTractionCsvImport(store: OpsStore, csv: string, who: Founder, today: string) {
  const [claims, milestones] = await Promise.all([
    store.items<{ Statement?: string; EvidenceUrl?: string; EvidenceDate?: string }>('TractionClaims', { top: 500 }),
    store.items<{ ModelId?: string }>('Milestones', { top: 500 }),
  ]);
  const byModel = new Map(milestones.filter((m) => m.ModelId).map((m) => [m.ModelId!, m.id]));
  const plan = planTractionImport(csv, claims, byModel);
  if (plan.problems.length) throw new Error(`Import blocked. Please fix the file first: ${plan.problems.slice(0, 8).join(' ')}${plan.problems.length > 8 ? ` (${plan.problems.length - 8} more)` : ''}`);
  const run = async (progress?: (m: string) => void) => {
    progress?.(`Creating ${plan.creates.length} rows.`);
    const made = await store.createMany('TractionClaims', plan.creates.map((c) => c.fields));
    // A row that failed in the batch is tried once on its own, so the reason is known and a batch problem does not lose the row.
    const reasons = new Set<string>();
    let withoutEvidence = 0;
    for (let i = 0; i < made.length; i++) {
      if (made[i]!.id !== null) continue;
      const c = plan.creates[i]!, why = (e: unknown) => `line ${c.line}: ${(e as Error).message || made[i]!.error || 'failed'}`.slice(0, 300);
      try { const row = await store.create<{ id: number }>('TractionClaims', c.fields); made[i] = { id: row.id, status: 201 }; continue; } catch (e) { reasons.add(why(e)); }
      // Last resort for a row with evidence: keep the row and carry the evidence in its note, so a founder can set the evidence fields in Lists. Verifying stays blocked until they do.
      if (c.fields.EvidenceUrl || c.fields.EvidenceDate) {
        const note = [c.fields.Note, `Evidence to enter: ${c.fields.EvidenceUrl ?? 'no link'}${c.fields.EvidenceDate ? ` (${c.fields.EvidenceDate})` : ''}`].filter(Boolean).join(' ');
        try { const row = await store.create<{ id: number }>('TractionClaims', { ...c.fields, EvidenceUrl: undefined, EvidenceDate: undefined, Note: String(note).slice(0, 1000) }); made[i] = { id: row.id, status: 201 }; withoutEvidence++; } catch (e) { reasons.add(why(e)); }
      }
    }
    let filled = 0;
    for (const f of plan.fills) {
      try { await store.update('TractionClaims', f.id, f.fields); filled++; } catch (e) { reasons.add(`row T-${f.id}: ${(e as Error).message}`.slice(0, 300)); }
    }
    const hist = plan.creates.flatMap((c, i) => {
      const id = made[i]?.id;
      return id ? [{ Title: `T-${id} Imported as ${c.status}`, ClaimId: id, ToStatus: c.status, ChangedBy: who, ChangedOn: today, Reason: 'Imported from the starting-rows file.', Sensitivity: 'normal' }] : [];
    });
    if (hist.length) await store.createMany('TractionHistory', hist);
    const failed = made.filter((r) => r.id === null).length;
    return `Traction rows imported: ${made.length - failed} created, ${plan.duplicates} skipped as already present${filled ? `, ${filled} present rows gained their evidence` : ''}${withoutEvidence ? `, ${withoutEvidence} created without the evidence fields (set them in Lists; the evidence is in the note)` : ''}${failed ? `, ${failed} failed` : ''}${reasons.size ? `. Reasons: ${[...reasons].slice(0, 3).join(' | ')}` : ''}.`;
  };
  return { report: plan.report, warnings: plan.unresolvedGates.length ? [`No milestone yet for: ${plan.unresolvedGates.join(', ')}. Those Planned rows are created without a link; import the roadmap first to link them.`] : [], run };
}
