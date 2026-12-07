// What the v2 board shows (docs/PLAN-v2.md sections 2 and 3). Pure functions over decoded tasks.
import type { Task } from './types';
import { compareCards } from './sortKey';
import { targetStatus } from './migrateV2';
import { addDays } from './time';

export const BOARD_COLUMNS = ['Backlog', 'This week', 'Next week', 'Sometime', 'Done'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** This week shows its count against 7 per founder as an indicator, not a limit (decision D7 of the v2 plan). */
export const THIS_WEEK_TARGET = 7;
/** The Done column is titled "Done this week": it shows what was closed in the last 7 days; older cards are in the archive. */
export const DONE_WINDOW_DAYS = 7;
export const columnTitle = (c: BoardColumn) => (c === 'Done' ? 'Done this week' : c);

/** The status label on a card. Status is stored in the Status field; the column is stored in Horizon. */
export const STATUS_LABELS = ['Not started', 'In progress', 'Waiting', 'Completed'] as const;
export type StatusLabel = (typeof STATUS_LABELS)[number];
export function statusLabelOf(t: Pick<Task, 'Status'>): StatusLabel {
  return t.Status === 'Done' ? 'Completed' : t.Status === 'In progress' ? 'In progress' : t.Status === 'Waiting' ? 'Waiting' : 'Not started';
}
/** The Status to store for a label chosen on an open card, given the card's column. Completed is never written here: closing goes through closeTask. */
export function statusForLabel(l: Exclude<StatusLabel, 'Completed'>, column: HorizonColumn): Task['Status'] {
  return l === 'Not started' ? (column === 'This week' ? 'This week' : 'Backlog') : l;
}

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

export type HorizonColumn = Exclude<BoardColumn, 'Done'>;

/** The Status a card gets when it lands in a column. Cards that are In progress or Waiting keep that status; the rest follow the column. Done is never written here. */
export function statusForColumn(c: HorizonColumn, current?: Task['Status']): Task['Status'] {
  if (current === 'In progress' || current === 'Waiting') return current;
  return c === 'This week' ? 'This week' : 'Backlog';
}

/** The column of an open card. Cards from before Horizon existed are read from Status. */
export function horizonOf(t: Pick<Task, 'Status' | 'ThisWeek' | 'Horizon'>): HorizonColumn {
  if (t.Horizon) return t.Horizon;
  const s = targetStatus(t);
  return s === 'This week' || s === 'In progress' || s === 'Waiting' ? 'This week' : 'Backlog';
}

const isOpen = (t: Pick<Task, 'Status'>) => t.Status !== 'Done' && t.Status !== 'Dropped';

/** Cards on the board need attention when they have no workstream, or wait on nobody in particular. */
export function needsAttention(t: Pick<Task, 'Status' | 'WorkstreamId' | 'WaitingOn'>): boolean {
  if (!isOpen(t)) return false;
  return t.WorkstreamId === undefined || (t.Status === 'Waiting' && !t.WaitingOn);
}

/** Which column a card belongs in, or undefined when it is not on the board (Proposed, Dropped, Done older than the window). */
export function columnOf(t: Pick<Task, 'Status' | 'ThisWeek' | 'CompletedAt' | 'Horizon'>, today: string, suggested = false): BoardColumn | undefined {
  if (t.Status === 'Done') {
    const cutoff = addDays(today, -DONE_WINDOW_DAYS);
    return t.CompletedAt && t.CompletedAt.slice(0, 10) >= cutoff ? 'Done' : undefined;
  }
  if (t.Status === 'Dropped') return undefined;
  if (t.Status === 'Proposed') return suggested ? 'Backlog' : undefined;
  return horizonOf(t);
}

export const SORTS = [['manual', 'Manual order'], ['priority', 'Priority'], ['due', 'Due date'], ['title', 'Title'], ['owner', 'Owner']] as const;
export type SortKey = (typeof SORTS)[number][0];

/** Sort and filters beyond the chips. They live in the URL as values only: `?sort=due&owner=Jay&ws=3&status=Waiting`. */
export interface BoardView {
  chips: ReadonlySet<ChipKey>;
  sort: SortKey;
  owner?: string;
  workstream?: number;
  status?: StatusLabel;
}
export function viewFromQuery(query: string): BoardView {
  const q = new URLSearchParams(query);
  const sort = q.get('sort');
  const ws = Number(q.get('ws'));
  const status = q.get('status');
  return {
    chips: chipsFromQuery(query),
    sort: SORTS.some((s) => s[0] === sort) ? (sort as SortKey) : 'manual',
    owner: ['Santiago', 'Jay', 'Both'].includes(q.get('owner') ?? '') ? q.get('owner')! : undefined,
    workstream: Number.isInteger(ws) && ws > 0 ? ws : undefined,
    status: (STATUS_LABELS as readonly string[]).includes(status ?? '') ? (status as StatusLabel) : undefined,
  };
}
export function viewToQuery(v: BoardView): string {
  const parts = [chipsToQuery(v.chips)];
  if (v.sort !== 'manual') parts.push(`sort=${v.sort}`);
  if (v.owner) parts.push(`owner=${v.owner}`);
  if (v.workstream) parts.push(`ws=${v.workstream}`);
  if (v.status) parts.push(`status=${encodeURIComponent(v.status)}`);
  return parts.filter(Boolean).join('&');
}
export const isFiltered = (v: BoardView) => v.chips.size > 0 || v.sort !== 'manual' || !!v.owner || !!v.workstream || !!v.status;

export interface BoardOptions {
  today: string;
  chips: ReadonlySet<ChipKey>;
  search?: string;
  sort?: SortKey;
  owner?: string;
  workstream?: number;
  status?: StatusLabel;
}

const PRIORITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
function sortBy(sort: SortKey): ((a: Task, b: Task) => number) | undefined {
  switch (sort) {
    case 'priority': return (a, b) => (PRIORITY_RANK[a.Priority ?? 'P2'] ?? 2) - (PRIORITY_RANK[b.Priority ?? 'P2'] ?? 2) || compareCards(a, b);
    case 'due': return (a, b) => (a.DueDate ? a.DueDate.slice(0, 10) : '9999').localeCompare(b.DueDate ? b.DueDate.slice(0, 10) : '9999') || compareCards(a, b);
    case 'title': return (a, b) => a.Title.localeCompare(b.Title);
    case 'owner': return (a, b) => (a.Owner ?? '~').localeCompare(b.Owner ?? '~') || compareCards(a, b);
    default: return undefined;
  }
}

function passes<T extends Task>(t: T, o: BoardOptions): boolean {
  const c = o.chips;
  if (c.has('suggested') ? t.Status !== 'Proposed' : false) return false;
  if (c.has('attention') && !needsAttention(t)) return false;
  if (c.has('deciding') && t.Kind !== 'Decision') return false;
  if (c.has('waitingOn') && t.Status !== 'Waiting') return false;
  if (c.has('waitingOnMe') && !(isOpen(t) && t.RequestedBy)) return false;
  if (o.owner && t.Owner !== o.owner) return false;
  if (o.workstream !== undefined && t.WorkstreamId !== o.workstream) return false;
  if (o.status && statusLabelOf(t) !== o.status) return false;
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
    out[c].sort(c === 'Done' ? (a, b) => (b.CompletedAt ?? '').localeCompare(a.CompletedAt ?? '') || a.id - b.id : sortBy(o.sort ?? 'manual') ?? compareCards);
  }
  return out;
}

/** How the board is grouped: by column (Horizon), by status label, or by workstream. */
export type BoardGroup = 'horizon' | 'status' | 'workstream';
export interface GroupColumn { key: string; label: string }
export const NO_WORKSTREAM = 'none';

export function groupColumns(group: BoardGroup, workstreams: readonly { id: number; name: string }[]): GroupColumn[] {
  if (group === 'status') return STATUS_LABELS.map((l) => ({ key: l, label: l }));
  if (group === 'workstream') return [...workstreams.map((w) => ({ key: String(w.id), label: w.name })), { key: NO_WORKSTREAM, label: 'No workstream' }];
  return BOARD_COLUMNS.map((c) => ({ key: c, label: columnTitle(c) }));
}

/** Cards for each column of the chosen grouping, with the same filters and sort. Workstreams leave out Done cards. */
export function boardGroups<T extends Task>(tasks: readonly T[], o: BoardOptions, group: BoardGroup, workstreams: readonly { id: number; name: string }[]): Record<string, T[]> {
  if (group === 'horizon') return boardColumns(tasks, o);
  const known = new Set(workstreams.map((w) => w.id));
  const out: Record<string, T[]> = Object.fromEntries(groupColumns(group, workstreams).map((c) => [c.key, [] as T[]]));
  const suggested = o.chips.has('suggested');
  for (const t of tasks) {
    const col = columnOf(t, o.today, suggested);
    if (!col || !passes(t, o)) continue;
    if (group === 'status') out[col === 'Done' ? 'Completed' : statusLabelOf(t)]!.push(t);
    else if (col !== 'Done') out[t.WorkstreamId !== undefined && known.has(t.WorkstreamId) ? String(t.WorkstreamId) : NO_WORKSTREAM]!.push(t);
  }
  const by = sortBy(o.sort ?? 'manual') ?? compareCards;
  for (const [k, list] of Object.entries(out)) list.sort(k === 'Completed' ? (a, b) => (b.CompletedAt ?? '').localeCompare(a.CompletedAt ?? '') || a.id - b.id : by);
  return out;
}

/** Done cards older than the window, newest first, for the archive view. */
export function archivedDone<T extends Task>(done: readonly T[], today: string): T[] {
  const cutoff = addDays(today, -DONE_WINDOW_DAYS);
  return done.filter((t) => t.Status === 'Done' && (!t.CompletedAt || t.CompletedAt.slice(0, 10) < cutoff)).sort((a, b) => (b.CompletedAt ?? '').localeCompare(a.CompletedAt ?? ''));
}

/** Cards in This week for one founder (cards owned by Both count for each), for the indicator against 7. */
export function thisWeekLoad(tasks: readonly Task[], founder: 'Santiago' | 'Jay'): number {
  return tasks.filter((t) => horizonOf(t) === 'This week' && isOpen(t) && (t.Owner === founder || t.Owner === 'Both')).length;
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
