// Suggested card fields for an Intake item. Pure: no network, no clock. The founder sees every value in the triage card and can change it before accepting.
// Order of trust: a stored routine proposal, then the intake row itself, then simple rules on the title and captured text (data, never instructions).
import { addDays } from './time';
import { parseStoredProposal } from './proposal';
import type { IntakeItem, MilestoneFull } from './types';

export interface SuggestContext {
  today: string;
  founder: 'Santiago' | 'Jay';
  workstreams: readonly { id: number; name: string }[];
  milestones: readonly Pick<MilestoneFull, 'id' | 'Title' | 'TargetDate' | 'Status'>[];
}
export interface Suggested {
  title: string;
  owner: 'Santiago' | 'Jay' | 'Both';
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  due?: string;
  /** Board column: Backlog, or This week when the date is within seven days. */
  status: 'Backlog' | 'This week';
  workstreamId?: number;
  milestoneId?: number;
  kind: 'Task' | 'Decision';
  /** A failure stays in Backlog until fixed, whatever its date. */
  failure: boolean;
  /** One plain sentence on where the values came from. */
  why: string;
}

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'for', 'and', 'on', 'in', 'with', 'from', 'about', 'v1', 'new']);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
const isFailure = (i: IntakeItem) => i.RequestType === 'Failure' || (i.Labels ?? '').toLowerCase().includes('monitoring');

/** The board column for a date: This week when it falls within seven days, otherwise Backlog. */
export const columnForDue = (due: string | undefined, today: string): 'Backlog' | 'This week' => (due && due <= addDays(today, 7) ? 'This week' : 'Backlog');

export function suggestFields(i: IntakeItem, c: SuggestContext): Suggested {
  const stored = parseStoredProposal(i.ProposalJson);
  const failure = isFailure(i);
  const clean = i.Title.replace(/^(Note|Idea|Failure): /, '');
  const title = stored?.title ?? (failure ? `Fix: ${clean}` : clean);
  const text = `${title} ${(i.Raw ?? '').slice(0, 400)}`;
  const reasons: string[] = [];

  const ownerFromRow = i.Owner === 'Santiago' || i.Owner === 'Jay' || i.Owner === 'Both' ? i.Owner : undefined;
  const owner = stored?.owner && stored.owner !== 'Unassigned' ? stored.owner : ownerFromRow ?? c.founder;
  reasons.push(stored?.owner || ownerFromRow ? 'owner from the source' : 'owner is you');

  const lower = text.toLowerCase();
  const ws = [...c.workstreams].sort((a, b) => b.name.length - a.name.length).find((w) => lower.includes(w.name.toLowerCase()));
  if (ws) reasons.push(`workstream ${ws.name} named in the text`);

  const open = c.milestones.filter((m) => m.Status !== 'done');
  const tw = new Set(words(text));
  let best: { m: (typeof open)[number]; score: number } | undefined;
  for (const m of open) {
    const mw = words(m.Title);
    const score = mw.filter((w) => tw.has(w)).length;
    if (score >= 2 && (!best || score > best.score)) best = { m, score };
  }
  const milestone = best?.m;
  if (milestone) reasons.push(`matches the milestone "${milestone.Title}"`);

  const milestoneDue = milestone?.TargetDate?.slice(0, 10);
  const due = stored?.due ?? (milestoneDue && milestoneDue >= c.today ? milestoneDue : undefined);
  if (!stored?.due && due) reasons.push('date taken from the milestone');

  const priority = stored?.priority ?? (failure ? 'P1' : due && due <= addDays(c.today, 2) ? 'P1' : 'P2');
  if (failure) reasons.push('failures are P1 and stay in Backlog until fixed');

  const kind = /\b(choose|decide|decision|approve)\b/i.test(title) ? 'Decision' : 'Task';
  const status = failure ? 'Backlog' : columnForDue(due, c.today);
  const why = `Suggested from the ${i.RawSource ?? i.Source ?? 'source'}: ${reasons.join('; ')}.`;
  return { title, owner, priority, due, status, workstreamId: ws?.id, milestoneId: milestone?.id, kind, failure, why };
}
