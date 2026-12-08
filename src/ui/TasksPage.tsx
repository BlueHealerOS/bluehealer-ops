import { useMemo, useState } from 'react';
import { useOps } from './ctx';
import { useNow, useSettings, useTaskActions, useTasks, useV2Ready, type TaskItem } from './data';
import { applyFacets, DUE_WINDOWS, facetsFromQuery, facetsToQuery, type FacetKey, type FacetState } from '../domain/filters';
import { doneThisWeek, hygiene, proposeToday, proposed, statusOptions, thisWeek, waitingOnOthers } from '../domain/tasks';
import { etToday } from '../domain/time';
import { monthCells, monthStart, monthTitle, weekDays, weekTitle, type CalendarMode } from '../domain/calendar';
import * as C from '../schema/choices';
import { navigate, useHashRoute } from './router';
import { Empty, Loading } from './parts';
import { queueLabel, statusLabel } from './nav';
import { TasksSubbar } from './shell/TasksSubbar';
import { ArchiveView, BoardView } from './board/BoardView';
import { STATUS_CHIP } from './board/Card';
import { horizonOf, statusLabelOf } from '../domain/board';

const FACETS: { key: FacetKey; label: string; options: readonly string[] }[] = [
  { key: 'owner', label: 'Owner', options: C.OWNERS }, { key: 'status', label: 'Status', options: C.TASK_STATUS },
  { key: 'priority', label: 'Priority', options: C.PRIORITY }, { key: 'contribution', label: 'Contribution', options: C.CONTRIBUTION },
  { key: 'track', label: 'Track', options: C.TRACKS }, { key: 'source', label: 'Source', options: C.SOURCES },
  { key: 'context', label: 'Context', options: C.CONTEXT }, { key: 'effort', label: 'Effort', options: C.EFFORT },
  { key: 'sensitivity', label: 'Sensitivity', options: C.SENSITIVITY }, { key: 'due', label: 'Due window', options: DUE_WINDOWS },
];

export function TasksPage() {
  const { segments, query } = useHashRoute();
  const view = segments[1] ?? 'today';
  const { founder, search } = useOps();
  const now = useNow();
  const today = etToday(now);
  const tasksQ = useTasks();
  const v2 = useV2Ready();
  const { settings } = useSettings();
  const facets = facetsFromQuery(query);
  const [everyone, setEveryone] = useState(false);

  const all = tasksQ.data ?? [];
  const matchSearch = (t: TaskItem) => !search || `${t.Title} ${t.Description ?? ''}`.toLowerCase().includes(search.toLowerCase());
  const mine = (t: TaskItem) => everyone || t.Owner === founder || t.Owner === 'Both';

  const rows = useMemo(() => {
    const f = (ts: TaskItem[]) => applyFacets(ts, facets, today).filter(matchSearch);
    switch (view) {
      case 'today': return proposeToday(all.filter(mine), today, settings.todayCap) as TaskItem[];
      case 'week': return f(thisWeek(all, today) as TaskItem[]);
      case 'waiting': return f(waitingOnOthers(all) as TaskItem[]);
      case 'proposed': return f(proposed(all) as TaskItem[]);
      case 'done': return f(doneThisWeek(all, today) as TaskItem[]);
      default: return f(all.filter((t) => t.Status !== 'Done' && t.Status !== 'Dropped'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, view, query, today, search, settings.todayCap, founder, everyone]);

  const setFacet = (k: FacetKey, vals: string[]) => {
    const next: FacetState = { ...facets, [k]: vals };
    const q = facetsToQuery(next);
    navigate(`/tasks/${view}${q ? `?${q}` : ''}`);
  };

  if (view === 'archive') return <><TasksSubbar /><ArchiveView /></>;
  const isBoard = view === 'board' || view === 'status' || view === 'workstreams';
  const boardReady = isBoard && v2.data?.ready === true;
  const group = view === 'status' ? 'status' : view === 'workstreams' ? 'workstream' : 'horizon';
  return (
    <section aria-labelledby="tasks-h">
      <TasksSubbar />
      <h1 id="tasks-h" className="mb-4 text-[1.75rem] md:text-display">{queueLabel(view) ?? 'All open tasks'}</h1>
      {['week', 'list', 'waiting', 'proposed', 'done'].includes(view) || (isBoard && !boardReady && !v2.isLoading) ? <FacetBar facets={facets} setFacet={setFacet} /> : null}
      {isBoard && !boardReady && !v2.isLoading && (
        <p role="status" className="card mb-3 text-sm">The new board needs a one-time update by an administrator. Please open <a className="underline" href="#/admin">Admin</a>, apply the lists, and then move the cards to the new board. The earlier board is shown until then.</p>
      )}
      {view === 'today' && (
        <div className="mb-3 flex items-center justify-between text-sm">
          <p>Pinned tasks come first, then priority and due date.</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Show everyone</label>
        </div>
      )}
      {(tasksQ.isLoading || (isBoard && v2.isLoading)) && <Loading what="tasks" />}
      {tasksQ.error && <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">Tasks could not be loaded. {(tasksQ.error as Error).message}</p>}
      {!tasksQ.isLoading && !tasksQ.error && !(isBoard && v2.isLoading) && (
        boardReady ? <BoardView tasks={all} group={group} /> :
        isBoard ? <Board tasks={rows} /> :
        view === 'calendar' ? <Calendar tasks={rows} today={today} /> :
        view === 'hygiene' ? <NeedsAttention tasks={all} today={today} /> :
        <TaskList tasks={rows} today={today} proposedView={view === 'proposed'} empty={view === 'today' ? 'Nothing is queued for today. Pull tasks into This week to plan.' : view === 'proposed' ? 'Nothing suggested right now. Tasks proposed by routines wait here for your review.' : view === 'waiting' ? 'Nothing is waiting on others. Set a task to Waiting to track it here.' : view === 'done' ? 'Nothing finished yet this week.' : 'No tasks here. Press n to add one.'} />
      )}
    </section>
  );
}

function FacetBar({ facets, setFacet }: { facets: FacetState; setFacet: (k: FacetKey, v: string[]) => void }) {
  const active = Object.values(facets).flat().length;
  return (
    <details className="card mb-3" open={active > 0}>
      <summary className="cursor-pointer text-sm font-medium">Filters{active ? ` (${active} selected)` : ''}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FACETS.map((f) => (
          <fieldset key={f.key}>
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{f.label}</legend>
            <div className="flex flex-wrap gap-1">
              {f.options.map((o) => {
                const on = facets[f.key]?.includes(o) ?? false;
                return (
                  <label key={o} className={`chip cursor-pointer gap-1 ${on ? 'chip-on' : ''}`}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => setFacet(f.key, on ? (facets[f.key] ?? []).filter((x) => x !== o) : [...(facets[f.key] ?? []), o])} />
                    {f.key === 'status' ? statusLabel(o) : o}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
    </details>
  );
}

function Chips({ t, today }: { t: TaskItem; today: string }) {
  const overdue = t.DueDate !== undefined && t.DueDate < today && t.Status !== 'Done';
  return (
    <div className="mt-1 flex flex-wrap gap-1 text-xs">
      <span className={`chip ${STATUS_CHIP[statusLabelOf(t)] ?? ''}`}>{statusLabelOf(t)}</span>
      {t.Status !== 'Done' && <span className="chip">{horizonOf(t)}</span>}
      {t.Priority && <span className="chip">{t.Priority}</span>}
      {t.Owner && <span className="chip">{t.Owner}</span>}
      {t.DueDate && <span className={`chip ${overdue ? 'bg-danger-soft text-danger' : ''}`}>{overdue ? 'Overdue ' : 'Due '}{t.DueDate}</span>}
      {t.Status === 'Waiting' && t.WaitingOn && <span className="chip">Waiting on {t.WaitingOn}</span>}
      {t.Sensitivity === 'restricted' && <span className="chip" role="img" aria-label="Restricted"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg></span>}
    </div>
  );
}

function TaskList({ tasks, today, empty, proposedView }: { tasks: TaskItem[]; today: string; empty: string; proposedView?: boolean }) {
  const { openTask } = useOps();
  const actions = useTaskActions();
  if (!tasks.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="space-y-2" aria-label="Tasks">
      {tasks.map((t) => (
        <li key={t.id} className="card flex items-start gap-3">
          {t.Status !== 'Done' && !proposedView && (
            <input type="checkbox" aria-label={`Mark "${t.Title}" done`} className="mt-1 h-5 w-5" onChange={() => actions.complete.mutate({ task: t })} />
          )}
          <button className="min-w-0 flex-1 text-left" onClick={() => openTask(t.id)}>
            <span className="block truncate font-medium">{t.Title}</span>
            <Chips t={t} today={today} />
          </button>
          {proposedView && (
            <div className="flex gap-1">
              <button className="btn btn-primary" onClick={() => actions.save.mutate({ id: t.id, before: t, fields: { Status: 'Inbox' } })}>Accept</button>
              <button className="btn" onClick={() => openTask(t.id)}>Edit</button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

const BOARD_COLS = ['Inbox', 'Next', 'In progress', 'Waiting', 'Done'] as const;
function Board({ tasks }: { tasks: TaskItem[] }) {
  const { openTask } = useOps();
  const actions = useTaskActions();
  return (
    <div className="grid gap-3 md:grid-cols-5" role="list" aria-label="Board">
      {BOARD_COLS.map((col) => (
        <section key={col} role="listitem" aria-label={col} className="rounded-card bg-canvas p-2">
          <h2 className="mb-2 !font-sans text-sm !font-semibold">{col}</h2>
          <ul className="space-y-2">
            {tasks.filter((t) => t.Status === col).map((t) => (
              <li key={t.id} className="card p-2">
                <button className="w-full text-left text-sm font-medium" onClick={() => openTask(t.id)}>{t.Title}</button>
                <label className="mt-1 block text-xs">
                  <span className="sr-only">Move {t.Title} to</span>
                  <select className="input mt-1 !min-h-8 !py-1 text-xs" value={t.Status} onChange={(e) => actions.save.mutate({ id: t.id, before: t, fields: { Status: e.target.value as TaskItem['Status'] } }, { onError: (err) => alert((err as Error).message) })}>
                    {statusOptions(t.Status).map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                  </select>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Calendar({ tasks, today }: { tasks: TaskItem[]; today: string }) {
  const { openTask } = useOps();
  const [mode, setMode] = useState<CalendarMode>('month');
  const [offset, setOffset] = useState(0);
  const week = weekDays(today, offset);
  const cells = mode === 'month' ? monthCells(today, offset) : week;
  const title = mode === 'month' ? monthTitle(monthStart(today, offset)) : weekTitle(week);
  const unit = mode === 'month' ? 'month' : 'week';
  const switchMode = (m: CalendarMode) => { setMode(m); setOffset(0); };
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button className="btn" aria-label={`Previous ${unit}`} onClick={() => setOffset(offset - 1)}>Previous</button>
          <button className="btn" aria-label={`Next ${unit}`} onClick={() => setOffset(offset + 1)}>Next</button>
          <button className="btn" disabled={offset === 0} onClick={() => setOffset(0)}>Today</button>
        </div>
        <h2 className="font-semibold">{title}</h2>
        <nav aria-label="Calendar mode" className="seg">
          {(['month', 'week'] as const).map((m) => <button key={m} type="button" aria-current={mode === m ? 'page' : undefined} onClick={() => switchMode(m)}>{m === 'month' ? 'Month' : 'Week'}</button>)}
        </nav>
      </div>
      <div className="grid grid-cols-7 gap-1 text-xs" role="grid" aria-label="Calendar of due dates">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} role="columnheader" className="p-1 font-semibold">{d}</div>)}
        {cells.map((d, i) => (
          <div key={i} role="gridcell" className={`${mode === 'week' ? 'min-h-64' : 'min-h-16'} rounded border p-1 ${d === today ? 'border-primary bg-primary-soft/25' : 'border-hairline bg-white'}`}>
            {d && <div className="text-ink-muted">{Number(d.slice(8))}</div>}
            {d && tasks.filter((t) => t.DueDate === d).map((t) => <button key={t.id} className="mt-0.5 block w-full truncate rounded bg-canvas px-1 text-left" onClick={() => openTask(t.id)}>{t.Title}</button>)}
          </div>
        ))}
      </div>
    </div>
  );
}

function NeedsAttention({ tasks, today }: { tasks: TaskItem[]; today: string }) {
  const { openTask } = useOps();
  const h = hygiene(tasks, today, (t) => (t as TaskItem)._created?.slice(0, 10));
  const groups: [string, TaskItem[]][] = [
    ['Strategic tasks without a link', h.unlinkedStrategic as TaskItem[]],
    ['Inbox items older than 3 days', h.staleInbox as TaskItem[]],
    ['Next tasks without dates older than 14 days', h.undatedNext as TaskItem[]],
  ];
  return (
    <div className="space-y-4">
      {groups.map(([title, ts]) => (
        <section key={title} aria-label={title}>
          <h2 className="mb-1 font-semibold">{title} ({ts.length})</h2>
          {ts.length ? <ul className="space-y-1">{ts.map((t) => <li key={t.id}><button className="underline" onClick={() => openTask(t.id)}>{t.Title}</button></li>)}</ul> : <p className="text-sm text-ink-muted">All clear.</p>}
        </section>
      ))}
    </div>
  );
}
