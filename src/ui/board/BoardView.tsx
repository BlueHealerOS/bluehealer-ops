import { useMemo } from 'react';
import { useOps } from '../ctx';
import { useItems, useNow, useWorkstreams, type TaskItem, type Workstream } from '../data';
import { useToast } from '../toast';
import { archivedDone, BOARD_COLUMNS, boardColumns, CHIPS, chipsFromQuery, chipsToQuery, THIS_WEEK_TARGET, thisWeekLoad, type BoardColumn, type ChipKey } from '../../domain/board';
import { etToday } from '../../domain/time';
import type { Task } from '../../domain/types';
import { Empty, Loading } from '../parts';
import { navigate, useHashRoute } from '../router';
import { Card } from './Card';
import { useBoard } from './context';
import { QuickAddLine } from './QuickAddForm';
import { BoardDnd, DragColumn } from './useBoardDnd';

function FilterChips({ tasks, today, active, onToggle }: { tasks: readonly TaskItem[]; today: string; active: ReadonlySet<ChipKey>; onToggle: (k: ChipKey) => void }) {
  const counts = useMemo(() => Object.fromEntries(CHIPS.map(([k]) => [k, Object.values(boardColumns(tasks, { today, chips: new Set<ChipKey>([k]) })).flat().length])), [tasks, today]) as Record<ChipKey, number>;
  return (
    <div role="group" aria-label="Filters" className="mb-3 flex flex-wrap gap-2">
      {CHIPS.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={active.has(k)} className={`chip cursor-pointer !px-3 !py-1 !text-sm ${active.has(k) ? 'chip-on' : ''}`} onClick={() => onToggle(k)}>
          {label}<span className="ml-1 opacity-80">{counts[k]}</span>
        </button>
      ))}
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

export function BoardView({ tasks }: { tasks: TaskItem[] }) {
  const { founder, search, openTask } = useOps();
  const board = useBoard();
  const toast = useToast();
  const today = etToday(useNow());
  const { query } = useHashRoute();
  const chips = chipsFromQuery(query);
  const workstreams = useWorkstreams().data ?? NO_WORKSTREAMS;
  const wsById = useMemo(() => new Map(workstreams.map((w) => [w.id, w])), [workstreams]);
  const columns = useMemo(() => boardColumns(tasks, { today, chips, search }), [tasks, today, query, search]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = thisWeekLoad(tasks, founder);

  const toggle = (k: ChipKey) => {
    const next = new Set(chips);
    if (next.has(k)) next.delete(k); else next.add(k);
    const q = chipsToQuery(next);
    navigate(`/tasks/board${q ? `?${q}` : ''}`);
  };
  const move = (task: TaskItem, to: BoardColumn, index: number, cards: readonly TaskItem[]) => {
    const r = board.moveCard(task, to, index, cards);
    if (!r.ok) { toast.notify(r.reason, { ms: 8000 }); openTask(task.id); }
  };

  return (
    <div>
      <FilterChips tasks={tasks} today={today} active={chips} onToggle={toggle} />
      <UnsavedBar />
      <BoardDnd columns={columns} onMove={move}>
        {/* relative: text hidden for screen readers is absolutely positioned and would otherwise escape this scroller and widen the page on a phone */}
        <div className="relative flex gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-5 md:overflow-visible">
          {BOARD_COLUMNS.map((col) => (
            <section key={col} aria-label={col} className="min-w-[17rem] rounded-card bg-canvas p-2 md:min-w-0">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
                <h2 className="!font-sans text-sm !font-semibold">{col} <span className="font-normal text-ink-muted">{columns[col].length}</span></h2>
                {col === 'This week' && <span className="text-xs text-ink-muted" title="A soft target, not a limit">{load} of {THIS_WEEK_TARGET} for you</span>}
                {col === 'Done' && <a href="#/tasks/archive" className="text-xs text-primary-strong underline">Archive</a>}
              </div>
              <DragColumn name={col} label={`${col} cards`} className="min-h-12 space-y-2">
                {(task, slot) => (
                  <Card task={task} today={today} workstream={task.WorkstreamId !== undefined ? wsById.get(task.WorkstreamId) : undefined} slot={slot}
                    status={board.queue.items[task.id]} currentColumn={col} onOpen={() => openTask(task.id)} onDone={() => board.closeCard(task)}
                    onMove={(to) => move(task, to, columns[to].length, columns[to])} onRetry={() => board.retry(task.id)} />
                )}
              </DragColumn>
              {col !== 'Done' && <QuickAddLine column={col} cards={columns[col]} />}
            </section>
          ))}
        </div>
      </BoardDnd>
    </div>
  );
}

/** Done cards older than the 14 days the board shows. */
export function ArchiveView() {
  const { openTask } = useOps();
  const today = etToday(useNow());
  const q = useItems<Task>('Tasks', "fields/Status eq 'Done'");
  const rows = archivedDone(q.data ?? [], today);
  return (
    <section aria-labelledby="arch-h">
      <p className="mb-3"><a href="#/tasks/board" className="text-sm text-primary-strong underline">Back to the board</a></p>
      <h1 id="arch-h" className="mb-3 text-[1.75rem] md:text-display">Archive</h1>
      <p className="mb-3 text-sm text-ink-muted">Cards closed more than 14 days ago.</p>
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
