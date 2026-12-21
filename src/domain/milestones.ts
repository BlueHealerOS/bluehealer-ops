import type { MilestoneFull, Task } from './types';
import { addDays, diffDays } from './time';

/** Share of linked tasks done. Dropped tasks are ignored. The owner's status stays authoritative. */
export function progress(milestoneId: number, tasks: Pick<Task, 'Status' | 'MilestoneLookupId'>[]) {
  const linked = tasks.filter((t) => t.MilestoneLookupId === milestoneId && t.Status !== 'Dropped');
  const done = linked.filter((t) => t.Status === 'Done').length;
  return { done, total: linked.length, pct: linked.length ? Math.round((done / linked.length) * 100) : 0 };
}

/** A target that moves keeps its baseline: set it once, never overwrite. */
export function withBaseline(before: Pick<MilestoneFull, 'TargetDate' | 'BaselineDate'> | undefined, nextTarget: string | undefined): { BaselineDate?: string } {
  if (before?.BaselineDate) return {};
  const d = before?.TargetDate ?? nextTarget;
  return d ? { BaselineDate: d } : {};
}

export const slipDays = (m: Pick<MilestoneFull, 'TargetDate' | 'BaselineDate'>) =>
  m.TargetDate && m.BaselineDate ? diffDays(m.TargetDate, m.BaselineDate) : 0;

/** The end-of-February 2027 milestones, seeded as drafts for founder confirmation. */
export const FEBRUARY_TARGET = '2027-02-26';
export const SEED_MILESTONES: { Title: string; Owner: 'Santiago' | 'Jay' | 'Both'; Track: string[] }[] = [
  { Title: 'Money in the bank (friends and family round)', Owner: 'Jay', Track: ['Pitch and Investors'] },
  { Title: 'Cadaver testing underway', Owner: 'Santiago', Track: ['Research and Development'] },
  { Title: 'Clarity on customers', Owner: 'Both', Track: ['Clinical and Customer Evidence'] },
  { Title: 'Trial design', Owner: 'Santiago', Track: ['Clinical and Customer Evidence'] },
  { Title: 'Reimbursement and regulatory pathway with benchtop data', Owner: 'Santiago', Track: ['Regulatory and Quality', 'Reimbursement'] },
  { Title: 'Light QMS and risk framework', Owner: 'Santiago', Track: ['Regulatory and Quality'] },
];

// ---- Ranges for the Milestones views (Gantt and Timeline) ----
export const MS_RANGES = [['thisq', 'This Q'], ['next2', 'Next 2 Qs'], ['next4', 'Next 4 Qs'], ['historical', 'Historical'], ['all', 'All']] as const;
export type MsRange = (typeof MS_RANGES)[number][0];
export const MS_VIEWS = [['gantt', 'Gantt'], ['timeline', 'Timeline'], ['forecast', 'Forecast'], ['map', 'Dependency map'], ['moved', 'What moved']] as const;
/** Views drawn from the roadmap network over every milestone; the range filter does not apply. */
export const NETWORK_VIEWS: readonly MsView[] = ['forecast', 'map', 'moved'];
export type MsView = (typeof MS_VIEWS)[number][0];
/** The default bar length when a milestone has no start date: four weeks before its target. */
export const DEFAULT_BAR_DAYS = 28;

const quarterStart = (d: string) => `${d.slice(0, 4)}-${String(Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
function addQuarters(qStart: string, n: number): string {
  const m0 = Number(qStart.slice(5, 7)) - 1 + n * 3;
  const y = Number(qStart.slice(0, 4)) + Math.floor(m0 / 12);
  return `${y}-${String(((m0 % 12) + 12) % 12 + 1).padStart(2, '0')}-01`;
}

/** The calendar window of a range, as first and last day. Calendar quarters. Historical ends today; All has no window (the data decides). */
export function rangeWindow(range: MsRange, today: string): { start: string; end: string } | undefined {
  const q = quarterStart(today);
  const lastDay = (qs: string) => addDays(addQuarters(qs, 1), -1);
  if (range === 'thisq') return { start: q, end: lastDay(q) };
  if (range === 'next2') return { start: q, end: lastDay(addQuarters(q, 1)) };
  if (range === 'next4') return { start: q, end: lastDay(addQuarters(q, 3)) };
  if (range === 'historical') return { start: '0000-01-01', end: addDays(today, -1) };
  return undefined;
}

export const msBarStart = (m: Pick<MilestoneFull, 'TargetDate' | 'StartDate'>): string | undefined =>
  m.TargetDate ? (m.StartDate && m.StartDate <= m.TargetDate ? m.StartDate : addDays(m.TargetDate, -DEFAULT_BAR_DAYS)) : undefined;

/** Milestones whose bar (start to target) touches the window. Undated ones never appear in a dated view. */
export function milestonesInRange<T extends Pick<MilestoneFull, 'TargetDate' | 'StartDate'>>(ms: readonly T[], range: MsRange, today: string): T[] {
  const w = rangeWindow(range, today);
  return ms.filter((m) => {
    if (!m.TargetDate) return false;
    if (!w) return true;
    if (range === 'historical') return m.TargetDate <= w.end; // already past
    return m.TargetDate >= w.start && msBarStart(m)! <= w.end;
  });
}
