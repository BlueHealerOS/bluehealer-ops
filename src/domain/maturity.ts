// How far a proposal has matured (docs/intake-loop/STAGE0-REPORT.md section 3.2). Pure: no writes.
// Stages stored by ingest: Triaged (category and domain known), Registered (also carries a dedupe key), and Proposed (the proposal is
// complete for its type and waits for a founder). Matured is reached and becomes Proposed in the same step, so ingest never stores it.
import { titleIsVerbFirst, isStub, type ProposalV2 } from './proposal';

export type MaturityState = 'Triaged' | 'Registered' | 'Proposed';
export interface Maturity { state: MaturityState; matured: boolean; missing: string[] }

/** What a task needs beyond a title and a rationale: the task standard. Other types are complete once the contract has accepted them. */
export function missingForTask(p: Exclude<ProposalV2, { handle: string }>): string[] {
  const m: string[] = [];
  if (!titleIsVerbFirst(p.title)) m.push('a title that starts with a verb');
  if (!p.outcome) m.push('the outcome');
  if (!p.doneWhen) m.push('the definition of done');
  if (!p.firstAction) m.push('the first next action');
  if (!p.owner) m.push('an owner');
  if (!p.estimateMinutes) m.push('a size');
  return m;
}

export function maturity(p: ProposalV2): Maturity {
  // A stub holds no content to mature; it waits for a founder to park or reject it.
  if (isStub(p)) return { state: 'Proposed', matured: true, missing: [] };
  const missing = p.type === 'task' ? missingForTask(p) : [];
  if (missing.length === 0) return { state: 'Proposed', matured: true, missing };
  return { state: p.dedupeKey ? 'Registered' : 'Triaged', matured: false, missing };
}
