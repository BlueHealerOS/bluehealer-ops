// What the v2 board shows (docs/PLAN-v2.md sections 2 and 3). Pure functions over decoded tasks.
import type { Task } from './types';
import { compareCards } from './sortKey';
import { targetStatus } from './migrateV2';
import { addDays } from './time';

export const BOARD_COLUMNS = ['Backlog', 'This week', 'In progress', 'Waiting', 'Done'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** This week shows its count against 7 per founder as an indicator, not a limit (decision D7 of the v2 plan). */
export const THIS_WEEK_TARGET = 7;
/** The Done column shows what was closed in the last 14 days; older cards are in the archive. */
export const DONE_WINDOW_DAYS = 14;

export type ChipKey = 'attention' | 'suggested' | 'deciding' | 'waitingOn' | 'waitingOnMe';
export const CHIPS: readonly (readonly [ChipKey, string])[] = [
  ['attention', 'Needs attention'], ['suggested', 'Suggested'], ['deciding', 'Deciding'], ['waitingOn', 'I am waiting on'], ['waitingOnMe', 'Waiting on me'],
];
const CHIP_KEYS = new Set<string>(CHIPS.map((c) => c[0]));

/** Filters live in the URL as `?chip=attention,deciding`: values only, never record content. */
export function chipsFromQuery(query: string): Set<ChipKey> {
  const v = new URLSearchParams(query).get('chip') ?? '';
  return new Set(v.split(',').filter((k): k is ChipKey => CHIP_KEYS.has(k)));
}
export function chipsToQuery(chips: ReadonlySet<ChipKey>): string {
  return chips.size ? `chip=${CHIPS.map((c) => c[0]).filter((k) => chips.has(k)).join(',')}` : '';
}

/** The Status a card gets when it lands in a column. Done is never written here: closing goes through closeTask. */
export function statusForColumn(c: Exclude<BoardColumn, 'Done'>): Task['Status'] {
  return c;
}

const isOpen = (t: Pick<Task, 'Status'>) => t.Status !== 'Done' && t.Status !== 'Dropped';

/** Cards on the board need attention when they have no workstream, or wait on nobody in particular. */
export function needsAttention(t: Pick<Task, 'Status' | 'WorkstreamId' | 'WaitingOn'>): boolean {
  if (!isOpen(t)) return false;
  return t.WorkstreamId === undefined || (t.Status === 'Waiting' && !t.WaitingOn);
}

/** Which column a card belongs in, or undefined when it is not on the board (Proposed, Dropped, Done older than the window). */
export function columnOf(t: Pick<Task, 'Status' | 'ThisWeek' | 'CompletedAt'>, today: string, suggested = false): BoardColumn | undefined {
  if (t.Status === 'Done') {
    const cutoff = addDays(today, -DONE_WINDOW_DAYS);
    return t.CompletedAt && t.CompletedAt.slice(0, 10) >= cutoff ? 'Done' : undefined;
  }
  if (t.Status === 'Dropped') return undefined;
  if (t.Status === 'Proposed') return suggested ? 'Backlog' : undefined;
  const s = targetStatus(t); // Inbox and Next are read as Backlog or This week until the migration has run
  return (BOARD_COLUMNS as readonly string[]).includes(s) ? (s as BoardColumn) : undefined;
}

export interface BoardOptions {
  today: string;
  chips: ReadonlySet<ChipKey>;
  search?: string;
}

function passes<T extends Task>(t: T, o: BoardOptions): boolean {
  const c = o.chips;
  if (c.has('suggested') ? t.Status !== 'Proposed' : false) return false;
  if (c.has('attention') && !needsAttention(t)) return false;
  if (c.has('deciding') && t.Kind !== 'Decision') return false;
  if (c.has('waitingOn') && t.Status !== 'Waiting') return false;
  if (c.has('waitingOnMe') && !(isOpen(t) && t.RequestedBy)) return false;
  const q = o.search?.trim().toLowerCase();
  if (q && !`${t.Title} ${t.Description ?? ''}`.toLowerCase().includes(q)) return false;
  return true;
}

/** Cards for each column, in order: by SortKey, then priority and due date; Done by most recently closed. */
export function boardColumns<T extends Task>(tasks: readonly T[], o: BoardOptions): Record<BoardColumn, T[]> {
  const out = Object.fromEntries(BOARD_COLUMNS.map((c) => [c, [] as T[]])) as Record<BoardColumn, T[]>;
  const suggested = o.chips.has('suggested');
  for (const t of tasks) {
    const col = columnOf(t, o.today, suggested);
    if (col && passes(t, o)) out[col].push(t);
  }
  for (const c of BOARD_COLUMNS) {
    out[c].sort(c === 'Done' ? (a, b) => (b.CompletedAt ?? '').localeCompare(a.CompletedAt ?? '') || a.id - b.id : compareCards);
  }
  return out;
}

/** Done cards older than the window, newest first, for the archive view. */
export function archivedDone<T extends Task>(done: readonly T[], today: string): T[] {
  const cutoff = addDays(today, -DONE_WINDOW_DAYS);
  return done.filter((t) => t.Status === 'Done' && (!t.CompletedAt || t.CompletedAt.slice(0, 10) < cutoff)).sort((a, b) => (b.CompletedAt ?? '').localeCompare(a.CompletedAt ?? ''));
}

/** Cards in This week for one founder (cards owned by Both count for each), for the indicator against 7. */
export function thisWeekLoad(tasks: readonly Task[], founder: 'Santiago' | 'Jay'): number {
  return tasks.filter((t) => targetStatus(t) === 'This week' && isOpen(t) && (t.Owner === founder || t.Owner === 'Both')).length;
}

/** Checklist progress for the card face, for example 2 of 5. Checklist is stored as JSON text: [{"text": "...", "done": true}]. */
export interface ChecklistItem { text: string; done: boolean }
export function parseChecklist(raw: string | undefined): ChecklistItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is { text: unknown; done?: unknown } => !!x && typeof x === 'object' && 'text' in x)
      .map((x) => ({ text: String(x.text), done: x.done === true }));
  } catch {
    return [];
  }
}
export const checklistProgress = (raw: string | undefined): { done: number; total: number } | undefined => {
  const items = parseChecklist(raw);
  return items.length ? { done: items.filter((i) => i.done).length, total: items.length } : undefined;
};
