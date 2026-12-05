// Funnel read model for the Friday wrap-up (docs/intake-loop/STAGE0-REPORT.md section 7). Pure: counts only, no titles, no text.
// Restricted rows are counted like any other (a count discloses nothing) and are never listed, because nothing is listed here.
// Limit, stated on screen: a row stores only its latest state and the time of that change, so "reached Registered this week" is read from the
// current state and undercounts a row that moved on again within the week.
import { addDays, diffDays, etToday } from './time';
import { effectiveDomain } from './lifecycle';
import type { IntakeItem, Task } from './types';

export type FunnelIntake = Pick<IntakeItem, 'TriageState' | 'ReceivedAt' | 'StateChangedAt' | 'Domain'>;
export type FunnelTask = Pick<Task, 'IntakeId' | 'CompletedAt'> & { id?: number };

export interface Funnel {
  weekStart: string; weekEnd: string;
  /** Rows received in the week. */
  in: number;
  registered: number; matured: number; pushed: number; closed: number; parked: number; rejected: number;
  /** Open rows untouched for more than 7 days. */
  stuck: number;
  /** Median days since received over open rows, or null when there are none. */
  medianAgeDays: number | null;
  open: number;
  /** Rows received in the week, by domain. Vector Control and JHU rows hold no content. */
  inByDomain: Record<string, number>;
}

/** Eastern calendar day of a stored date or date-time, or undefined when blank or unreadable. */
function etDay(v: string | undefined): string | undefined {
  if (!v) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? undefined : etToday(t);
}

const OPEN = new Set(['New', 'Triaged', 'Registered', 'Matured', 'Proposed']);
/** The stored states that are Registered or later on the way to a push. */
const FROM_REGISTERED = new Set(['Registered', 'Matured', 'Proposed', 'Accepted', 'Converted']);
const FROM_MATURED = new Set(['Matured', 'Proposed', 'Accepted', 'Converted']);
const PUSHED = new Set(['Accepted', 'Converted']);

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** `weekStart` is a Monday (YYYY-MM-DD); the week runs to the following Sunday. A blank state reads as New. */
export function funnel(intake: FunnelIntake[], tasks: FunnelTask[], weekStart: string, now: Date): Funnel {
  const weekEnd = addDays(weekStart, 6);
  const today = etToday(now);
  const inWeek = (d: string | undefined) => d !== undefined && d >= weekStart && d <= weekEnd;
  const f: Funnel = { weekStart, weekEnd, in: 0, registered: 0, matured: 0, pushed: 0, closed: 0, parked: 0, rejected: 0, stuck: 0, medianAgeDays: null, open: 0, inByDomain: {} };
  const ages: number[] = [];
  for (const row of intake) {
    const state = row.TriageState ?? 'New';
    const received = etDay(row.ReceivedAt);
    const changed = etDay(row.StateChangedAt);
    if (inWeek(received)) { f.in++; const d = effectiveDomain(row); f.inByDomain[d] = (f.inByDomain[d] ?? 0) + 1; }
    if (inWeek(changed)) {
      if (FROM_REGISTERED.has(state)) f.registered++;
      if (FROM_MATURED.has(state)) f.matured++;
      if (PUSHED.has(state)) f.pushed++;
      if (state === 'Parked') f.parked++;
      if (state === 'Rejected') f.rejected++;
    }
    if (OPEN.has(state)) {
      f.open++;
      const since = changed ?? received;
      if (since && diffDays(today, since) > 7) f.stuck++;
      if (received) ages.push(Math.max(0, diffDays(today, received)));
    }
  }
  f.medianAgeDays = median(ages);
  f.closed = new Set(tasks.filter((t) => t.IntakeId !== undefined && inWeek(etDay(t.CompletedAt))).map((t, i) => t.id ?? `i${i}`)).size;
  return f;
}

/** One line for the Triage strip. Counts only. */
export function funnelLine(f: Funnel): string {
  const age = f.medianAgeDays === null ? 'no open items' : `median age ${Number.isInteger(f.medianAgeDays) ? f.medianAgeDays : f.medianAgeDays.toFixed(1)} day${f.medianAgeDays === 1 ? '' : 's'}`;
  return `This week: ${f.in} in, ${f.registered} registered, ${f.matured} matured, ${f.pushed} pushed, ${f.closed} closed, ${f.parked} parked, ${f.rejected} rejected. ${f.stuck} stuck over 7 days; ${age}.`;
}
