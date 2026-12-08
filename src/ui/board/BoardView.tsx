import { useMemo, useState } from 'react';
import { useOps } from '../ctx';
import { useItems, useNow, useWorkstreams, type TaskItem, type Workstream } from '../data';
import { useToast } from '../toast';
import { archivedDone, boardColumns, boardGroups, CHIPS, statusForColumn, type HorizonColumn, groupColumns, isFiltered, NO_WORKSTREAM, statusForLabel, horizonOf, type BoardGroup, type StatusLabel, SORTS, STATUS_LABELS, viewFromQuery, viewToQuery, type BoardView as View, type BoardColumn, type ChipKey } from '../../domain/board';
import { etToday } from '../../domain/time';
import type { Task } from '../../domain/types';
import { Empty, Loading } from '../parts';
import { navigate, useHashRoute } from '../router';
import { Card } from './Card';
import { INTAKE_DRAG, useIntakeToTask } from '../shell/intakeToTask';
import { useTriageOpen } from '../shell/SideRails';
import { SORT_STEP } from '../../domain/sortKey';
import { useCommentCounts } from './Comments';
import { useBoard } from './context';
import { QuickAddLine } from './QuickAddForm';
import { BoardDnd, DragColumn } from './useBoardDnd';

function FilterChips({ tasks, today, active, onToggle }: { tasks: readonly TaskItem[]; today: string; active: ReadonlySet<ChipKey>; onToggle: (k: ChipKey) => void }) {
  const counts = useMemo(() => Object.fromEntries(CHIPS.map(([k]) => [k, Object.values(boardColumns(tasks, { today, chips: new Set<ChipKey>([k]) })).flat().length])), [tasks, today]) as Record<ChipKey, number>;
  return (
    <div role="group" aria-label="Filters" className="mb-5 flex flex-wrap gap-3">
      {CHIPS.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={active.has(k)} className={`chip cursor-pointer !px-4 !py-1.5 !text-[0.9375rem] ${active.has(k) ? '!bg-[#dcebf8] !text-ink !ring-primary' : '!bg-surface'}`} onClick={() => onToggle(k)}>
          {label}<span className="ml-1 opacity-80">{counts[k]}</span>
        </button>
      ))}
    </div>
  );
}

/** Sort and filter controls. Values live in the URL, so a view can be shared and survives a reload. */
function SortFilter({ view, workstreams, shown, onChange }: { view: View; workstreams: readonly Workstream[]; shown: number; onChange: (v: View) => void }) {
  const sel = 'input !min-h-9 !w-auto !py-1 text-sm';
  return (
    <div role="group" aria-label="Sort and filter" className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-2 text-sm">
      <label className="flex items-center gap-1"><span aria-hidden="true" className="text-ink-muted">Sort</span>
        <select aria-label="Sort cards by" className={sel} value={view.sort} onChange={(e) => onChange({ ...view, sort: e.target.value as View['sort'] })}>
          {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1"><span aria-hidden="true" className="text-ink-muted">Owner</span>
        <select aria-label="Filter by owner" className={sel} value={view.owner ?? ''} onChange={(e) => onChange({ ...view, owner: e.target.value || undefined })}>
          <option value="">All</option>
          {['Santiago', 'Jay', 'Both'].map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1"><span aria-hidden="true" className="text-ink-muted">Workstream</span>
        <select aria-label="Filter by workstream" className={sel} value={view.workstream ?? ''} onChange={(e) => onChange({ ...view, workstream: e.target.value ? Number(e.target.value) : undefined })}>
          <option value="">All</option>
          {workstreams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1"><span aria-hidden="true" className="text-ink-muted">Status</span>
        <select aria-label="Filter by status" className={sel} value={view.status ?? ''} onChange={(e) => onChange({ ...view, status: (e.target.value || undefined) as View['status'] })}>
          <option value="">All</option>
          {STATUS_LABELS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      {isFiltered(view) && <button type="button" className="btn !min-h-9" onClick={() => onChange({ chips: new Set(), sort: 'manual' })}>Clear</button>}
      <span className="ml-auto text-[0.8125rem] text-ink-muted">{shown} {shown === 1 ? 'card' : 'cards'}</span>
    </div>
  );
}

/** Says plainly when edits are waiting to be saved, and offers a retry. Nothing is lost quietly. */
function UnsavedBar() {
  const { queue, retryAll } = useBoard();
  if (queue.unsaved === 0) return null;
  const failed = Object.values(queue.items).filter((i) => i.state === 'failed').length;
  return (
    <p role="status" className="mb-3 flex flex-wrap items-center gap-2 rounded-control bg-canvas px-3 py-2 text-sm">
      {queue.unsaved === 1 ? '1 card is' : `${queue.unsaved} cards are`} not saved yet.{failed > 0 && ` ${failed === 1 ? 'One' : failed} could not be saved.`}
      {failed > 0 && <button type="button" className="btn !min-h-8 !px-2 !py-1 text-xs" onClick={retryAll}>Retry</button>}
    </p>
  );
}

const NO_WORKSTREAMS: Workstream[] = [];

/** Column colours from the design: warm for This week, blue for Next week, green for done; a workstream column takes a soft tint of its own colour. */
const TINTS: Record<string, string> = {
  Backlog: '#ececef', 'This week': '#fcefd9', 'Next week': '#dcebf8', Sometime: '#eceef2', Done: '#e1f0e6',
  'Not started': '#ececef', 'In progress': '#dcebf8', Waiting: '#fdf0dc', Completed: '#e1f0e6',
};
function tint(group: BoardGroup, col: string, wsById: ReadonlyMap<number, Workstream>): string {
  if (group !== 'workstream') return TINTS[col] ?? '#ececef';
  const c = wsById.get(Number(col))?.color;
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? `${c}26` : '#ececef';
}

const GROUP_PATH: Record<BoardGroup, string> = { horizon: 'board', status: 'status', workstream: 'workstreams' };

/** The board. `group` chooses its columns: the horizon columns, the status labels, or one column per workstream. */
export function BoardView({ tasks, group = 'horizon' }: { tasks: TaskItem[]; group?: BoardGroup }) {
  const { search, openTask } = useOps();
  const board = useBoard();
  const toast = useToast();
  const today = etToday(useNow());
  const { query } = useHashRoute();
  const view = viewFromQuery(query);
  const chips = view.chips;
  const workstreams = useWorkstreams().data ?? NO_WORKSTREAMS;
  const commentCounts = useCommentCounts(board.ready);
  const wsById = useMemo(() => new Map(workstreams.map((w) => [w.id, w])), [workstreams]);
  const defs = useMemo(() => groupColumns(group, workstreams), [group, workstreams]);
  const order = useMemo(() => defs.map((d) => d.key), [defs]);
  const labelOf = (key: string) => defs.find((d) => d.key === key)?.label ?? key;
  const columns = useMemo(() => boardGroups(tasks, { today, chips, search, sort: view.sort, owner: view.owner, workstream: view.workstream, status: view.status }, group, workstreams), [tasks, today, query, search, group, workstreams]); // eslint-disable-line react-hooks/exhaustive-deps
  const triage = useTriageOpen();
  const addFromTriage = useIntakeToTask();
  const [dropOver, setDropOver] = useState<string>();
  // Collapsed columns are remembered for this visit only.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggleCol = (k: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  /** What a triage item becomes when it is dropped on a column of this grouping. Undefined: the column takes no drops (Done and Completed are closed by a founder; Waiting needs who). */
  const dropFields = (col: string): Record<string, unknown> | undefined => {
    const last = (columns[col] ?? []).reduce((m, c) => Math.max(m, c.SortKey ?? 0), 0) + SORT_STEP;
    if (group === 'horizon') return col === 'Done' ? undefined : { Horizon: col, Status: statusForColumn(col as HorizonColumn), SortKey: last };
    if (group === 'status') return col === 'Not started' || col === 'In progress' ? { Status: col === 'In progress' ? 'In progress' : 'Backlog', Horizon: 'Backlog', SortKey: last } : undefined;
    return col === NO_WORKSTREAM ? { SortKey: last } : { WorkstreamId: Number(col), SortKey: last };
  };
  const dropOn = (col: string, id: number) => {
    const item = triage.find((i) => i.id === id);
    const over = dropFields(col);
    if (!item || !over) return;
    addFromTriage(item, over)
      .then(() => toast.notify(`Added "${item.Title}" to ${labelOf(col)}.`))
      .catch((e: Error) => toast.notify(e.message || 'Could not add the card.', { ms: 8000 }));
  };

  const toggle = (k: ChipKey) => {
    const next = new Set(chips);
    if (next.has(k)) next.delete(k); else next.add(k);
    setView({ ...view, chips: next });
  };
  const setView = (v: View) => {
    const q = viewToQuery(v);
    navigate(`/tasks/${GROUP_PATH[group]}${q ? `?${q}` : ''}`);
  };
  const move = (task: TaskItem, to: string, index: number, cards: readonly TaskItem[]) => {
    if (group === 'horizon') {
      const r = board.moveCard(task, to as BoardColumn, index, cards);
      if (!r.ok) { toast.notify(r.reason, { ms: 8000 }); openTask(task.id); }
    } else if (group === 'status') {
      if (to === 'Completed') { if (task.Status !== 'Done') board.closeCard(task); return; }
      const label = to as Exclude<StatusLabel, 'Completed'>;
      const next = statusForLabel(label, horizonOf(task));
      if (next === 'Waiting' && !task.WaitingOn) { toast.notify('Please say who or what this task is waiting on.', { ms: 8000 }); openTask(task.id); return; }
      board.regroupCard(task, { Status: next, ...(task.Status === 'Done' ? { ClosedBy: null, CompletedAt: null } : {}) } as Partial<Task>, index, cards);
    } else {
      board.regroupCard(task, { WorkstreamId: to === NO_WORKSTREAM ? null : Number(to) } as unknown as Partial<Task>, index, cards);
    }
  };

  return (
    <div>
      <SortFilter view={view} workstreams={workstreams} shown={Object.values(columns).reduce((n, c) => n + c.length, 0)} onChange={setView} />
      <FilterChips tasks={tasks} today={today} active={chips} onToggle={toggle} />
      <UnsavedBar />
      <BoardDnd order={order} columns={columns} columnLabel={labelOf} onMove={move}>
        {/* relative: text hidden for screen readers is absolutely positioned and would otherwise escape this scroller and widen the page on a phone */}
        <div className={`relative flex items-start gap-3 overflow-x-auto pb-2 ${group === 'workstream' ? '' : 'md:grid'}`}
          style={group === 'workstream' ? undefined : { gridTemplateColumns: defs.map((d) => (collapsed.has(d.key) ? '3rem' : 'minmax(9.5rem,1fr)')).join(' ') }}>
          {defs.map(({ key: col, label }) => collapsed.has(col) ? (
            <section key={col} aria-label={label} className="w-12 shrink-0 rounded-card p-1.5 md:w-auto" style={{ background: tint(group, col, wsById) }}>
              <button type="button" className="flex w-full justify-center py-2" aria-label={`Expand ${label}`} aria-expanded={false} onClick={() => toggleCol(col)}>
                <span className="text-[0.9375rem] font-semibold [writing-mode:vertical-rl]">{label} <span className="font-normal text-ink-muted">{(columns[col] ?? []).length}</span></span>
              </button>
            </section>
          ) : (
            <section key={col} aria-label={label}
              onDragOver={(e) => { if (e.dataTransfer.types.includes(INTAKE_DRAG) && dropFields(col)) { e.preventDefault(); setDropOver(col); } }}
              onDragLeave={() => setDropOver((c) => (c === col ? undefined : c))}
              onDrop={(e) => { const id = Number(e.dataTransfer.getData(INTAKE_DRAG)); setDropOver(undefined); if (id) { e.preventDefault(); dropOn(col, id); } }}
              style={dropOver === col ? undefined : { background: tint(group, col, wsById) }}
              className={`rounded-card p-1.5 ${dropOver === col ? 'bg-primary-soft/30 outline-2 outline-dashed outline-primary' : ''} ${group === 'workstream' ? 'w-72 shrink-0' : 'min-w-[17rem] md:min-w-0'}`}>
              <div className="mb-2 ml-1.5 mr-0.5 flex items-center justify-between gap-1">
                <h2 className="!font-sans text-[0.9375rem] !font-semibold">{label} <span className="font-normal text-ink-muted">{(columns[col] ?? []).length}</span></h2>
                <span className="flex items-center gap-1">
                  {(col === 'Done' || col === 'Completed') && <a href="#/tasks/archive" className="text-xs text-primary-strong underline">Archive</a>}
                  <button type="button" className="btn btn-quiet !min-h-8 !min-w-8 !p-0" aria-label={`Collapse ${label}`} aria-expanded onClick={() => toggleCol(col)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg>
                  </button>
                </span>
              </div>
              <DragColumn name={col} label={`${label} cards`} className="min-h-12 space-y-2">
                {(task, slot) => (
                  <Card task={task} today={today} workstream={task.WorkstreamId !== undefined ? wsById.get(task.WorkstreamId) : undefined} slot={slot}
                    status={board.queue.items[task.id]} currentColumn={col} targets={defs} comments={commentCounts.get(task.id)} onOpen={() => openTask(task.id)} onDone={() => board.closeCard(task)}
                    onMove={(to) => move(task, to, (columns[to] ?? []).length, columns[to] ?? [])} onRetry={() => board.retry(task.id)} />
                )}
              </DragColumn>
              {group === 'horizon' && col !== 'Done' && <QuickAddLine column={col as BoardColumn} cards={columns[col] ?? []} />}
            </section>
          ))}
        </div>
      </BoardDnd>
    </div>
  );
}

/** Done cards older than the 7 days the board shows. */
export function ArchiveView() {
  const { openTask } = useOps();
  const today = etToday(useNow());
  const q = useItems<Task>('Tasks', "fields/Status eq 'Done'");
  const rows = archivedDone(q.data ?? [], today);
  return (
    <section aria-labelledby="arch-h">
      <p className="mb-3"><a href="#/tasks/board" className="text-sm text-primary-strong underline">Back to the board</a></p>
      <h1 id="arch-h" className="mb-3 text-[1.75rem] md:text-display">Archive</h1>
      <p className="mb-3 text-sm text-ink-muted">Cards closed more than 7 days ago.</p>
      {q.isLoading && <Loading what="the archive" />}
      {!q.isLoading && rows.length === 0 && <Empty>Nothing in the archive yet.</Empty>}
      <ul className="space-y-2" aria-label="Archived cards">
        {rows.map((t) => (
          <li key={t.id} className="card flex items-baseline justify-between gap-3">
            <button type="button" className="min-w-0 flex-1 truncate text-left font-medium" onClick={() => openTask(t.id)}>{t.Title}</button>
            <span className="text-xs text-ink-muted">{t.CompletedAt ? `Closed ${t.CompletedAt.slice(0, 10)}` : 'Closed'}{t.ClosedBy ? ` by ${t.ClosedBy}` : ''}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
