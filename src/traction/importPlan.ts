// Traction import: plans how a CSV of starting rows becomes TractionClaims rows. Pure: text and current rows in, a plan out.
// Rows enter as Claimed or Planned only. Verified is never imported: a founder opens the source and verifies in the app.
import { readCsv } from '../domain/roadmapImport.ts';
import { dealDataProblem } from '../domain/guards.ts';
import { TRACTION_AREAS } from '../schema/choices.ts';
import { evidenceLinkProblem } from './rules.ts';

export interface PlannedClaim { line: number; fields: Record<string, unknown>; gateKey?: string; status: 'Claimed' | 'Planned' }
export interface TractionImportPlan { creates: PlannedClaim[]; duplicates: number; unresolvedGates: string[]; problems: string[]; report: Record<string, number> }

const REQUIRED = ['Statement', 'Area', 'Status', 'OwnerDesk'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bool = (v: string) => /^(true|yes|1)$/i.test(v.trim());

export function planTractionImport(csv: string, current: { Statement?: string }[], milestoneIdByModelId: Map<string, number>): TractionImportPlan {
  const rows = readCsv(csv);
  const problems: string[] = [];
  if (!rows.length) problems.push('The file has no rows.');
  else for (const c of REQUIRED) if (!(c in rows[0]!)) problems.push(`The file has no ${c} column.`);
  const have = new Set(current.map((c) => (c.Statement ?? '').trim().toLowerCase()));
  const seen = new Set<string>();
  const creates: PlannedClaim[] = [];
  const unresolved = new Set<string>();
  let duplicates = 0;
  if (!problems.length) rows.forEach((r, i) => {
    const line = i + 2, at = (m: string) => problems.push(`Line ${line}: ${m}`);
    const statement = (r.Statement ?? '').trim(), status = r.Status;
    if (!statement) return at('the statement is empty.');
    const deal = dealDataProblem(statement) ?? dealDataProblem(r.Note) ?? dealDataProblem(r.WhereUsed);
    if (deal) return at(deal);
    if (!(TRACTION_AREAS as readonly string[]).includes(r.Area ?? '')) return at(`the area "${r.Area}" is not one of the 13 areas.`);
    if (status !== 'Claimed' && status !== 'Planned') return at(`the status "${status}" cannot be imported. Rows enter as Claimed or Planned; verify them in the app.`);
    if (!r.OwnerDesk) return at('the owner desk is empty.');
    if (r.EvidenceLink) { const p = evidenceLinkProblem(r.EvidenceLink); if (p) return at(p); }
    for (const d of ['EvidenceDate', 'TargetDate']) if (r[d] && !DATE.test(r[d]!)) return at(`${d} must look like 2027-01-31.`);
    if (status === 'Planned' && !r.TargetDate) return at('a Planned row needs a target date.');
    const key = statement.toLowerCase();
    if (have.has(key) || seen.has(key)) { duplicates++; return; }
    seen.add(key);
    const gateKey = r.GateKey || undefined;
    const milestoneId = gateKey ? milestoneIdByModelId.get(gateKey) : undefined;
    if (gateKey && milestoneId === undefined) unresolved.add(gateKey);
    creates.push({
      line, status, gateKey,
      fields: {
        Title: (r.Title || statement).slice(0, 80), Statement: statement, Area: r.Area, Status: status, OwnerDesk: r.OwnerDesk,
        WhereUsed: r.WhereUsed || undefined, InUse: bool(r.InUse ?? ''), EvidenceLink: r.EvidenceLink || undefined, EvidenceDate: r.EvidenceDate || undefined,
        Note: r.Note || undefined, TargetDate: r.TargetDate || undefined, MilestoneId: milestoneId, StatementChangedDate: undefined, Sensitivity: 'normal',
      },
    });
  });
  const report: Record<string, number> = {
    'Rows in the file': rows.length, 'Claims to create': creates.filter((c) => c.status === 'Claimed').length, 'Planned rows to create': creates.filter((c) => c.status === 'Planned').length,
    'Already present (skipped)': duplicates, 'Planned rows linked to a milestone': creates.filter((c) => c.fields.MilestoneId !== undefined).length,
    'Gate keys without a milestone yet': unresolved.size, Problems: problems.length,
  };
  return { creates, duplicates, unresolvedGates: [...unresolved].sort(), problems, report };
}
