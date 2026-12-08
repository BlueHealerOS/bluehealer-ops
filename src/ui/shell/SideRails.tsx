import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isTriageOpen } from '../../domain/lifecycle';
import { proposeToday } from '../../domain/tasks';
import { etToday } from '../../domain/time';
import type { IntakeItem } from '../../domain/types';
import { useOps } from '../ctx';
import { useNow, useSettings, useTasks } from '../data';
import { isFailure } from '../request/QuickNotes';
import { INTAKE_DRAG, useIntakeToTask } from './intakeToTask';
import { useToast } from '../toast';
import { Icon } from '../icons';
import { TRIAGE_OPEN_FILTER } from '../nav';
import { TOPBAR_H } from '../TopBar';

/** Remembered per browser only; no task data is stored. */
function useOpenState(key: string, initial: boolean) {
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(key); return v === null ? initial : v === '1'; } catch { return initial; }
  });
  const set = (v: boolean) => { setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private mode */ } };
  return [open, set] as const;
}

function Rail({ side, title, icon, count, children, footer, onDropIntake }: { side: 'left' | 'right'; title: string; icon: string; count?: number; children: React.ReactNode; footer?: React.ReactNode; onDropIntake?: (id: number) => void }) {
  const [open, setOpen] = useOpenState(`ops.rail.${side}`, false);
  const [hover, setHover] = useState(false);
  const drop = onDropIntake ? {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(INTAKE_DRAG)) { e.preventDefault(); setHover(true); } },
    onDragLeave: () => setHover(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setHover(false); const id = Number(e.dataTransfer.getData(INTAKE_DRAG)); if (id) onDropIntake(id); },
  } : {};
  const edge = side === 'left' ? 'left-0 border-r' : 'right-0 border-l';
  return (
    <>
      {/* Collapsed: a slim tab on the edge. Opened below lg it slides over the page instead of pushing it. */}
      {!open && (
        <button type="button" className={`fixed top-1/2 z-10 flex -translate-y-1/2 flex-col items-center gap-2 border border-hairline bg-surface px-1.5 py-3 text-xs font-medium text-ink-muted shadow-float hover:text-ink ${side === 'left' ? 'left-0 rounded-r-card' : 'right-0 rounded-l-card'}`}
          aria-label={count ? `Open ${title} ${count}` : `Open ${title}`} aria-expanded={false} onClick={() => setOpen(true)} {...drop}>
          <Icon name={icon} className="h-4 w-4" />
          {count ? <span className="nav-count">{count}</span> : null}
        </button>
      )}
      {open && (
        <aside aria-label={title} style={{ top: TOPBAR_H, height: `calc(100vh - ${TOPBAR_H}px)` }}
          className={`fixed z-20 flex w-72 flex-col border-hairline bg-surface shadow-float lg:z-10 lg:shadow-none ${edge} ${hover ? 'bg-primary-soft/25' : ''}`} {...drop}>
          <div className="flex items-center gap-2 border-b border-hairline px-3 py-2.5">
            <Icon name={icon} className="h-4 w-4 text-ink-muted" />
            <h2 className="!font-sans text-sm !font-semibold">{title}</h2>
            {count ? <span className="nav-count">{count}</span> : null}
            <button type="button" className="btn ml-auto !min-h-8 !px-2" aria-label={`Collapse ${title}`} aria-expanded onClick={() => setOpen(false)}>{side === 'left' ? '‹' : '›'}</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">{children}</div>
          {footer && <div className={`border-t border-hairline p-2 ${side === 'right' ? 'pb-16' : ''}`}>{footer}</div>}
        </aside>
      )}
    </>
  );
}

export function useTriageOpen() {
  const { store } = useOps();
  const today = etToday(useNow());
  return useQuery({ queryKey: ['nav', 'triage-count'], staleTime: 15_000, queryFn: () => store.items<IntakeItem>('Intake', { filter: TRIAGE_OPEN_FILTER }) }).data?.filter((i) => isTriageOpen(i, today)) ?? [];
}

export function TriageRail() {
  const items = useTriageOpen();
  const add = useIntakeToTask();
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState<string>();
  const failures = items.filter(isFailure).length;
  return (
    <Rail side="left" title="Intake triage" icon="triage" count={items.length}
      footer={<a className="btn w-full justify-center" href="#/tasks/triage">Open Triage</a>}>
      {failures > 0 && <p className="mb-2 px-1 text-xs font-medium text-danger">{failures} {failures === 1 ? 'failure' : 'failures'} to monitor</p>}
      {error && <p role="alert" className="mb-2 px-1 text-xs text-danger">{error}</p>}
      {items.length === 0
        ? <p className="px-2 py-3 text-sm text-ink-muted">Nothing waiting. New requests and notes appear here.</p>
        : <ul className="space-y-1.5">{items.slice(0, 30).map((i) => (
          <li key={i.id} draggable data-intake-id={i.id} onDragStart={(e) => { e.dataTransfer.setData(INTAKE_DRAG, String(i.id)); e.dataTransfer.effectAllowed = 'copyMove'; }}
            className="cursor-grab rounded-control border border-hairline bg-canvas px-2.5 py-2 text-sm" title="Drag onto a column or Today's plan, or use the button">
            <a href="#/tasks/triage" className="line-clamp-2 font-medium text-ink hover:underline">{i.Title}</a>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              {isFailure(i) && <span className="chip !border-danger !text-danger">Failure</span>}
              {i.RequestType && !isFailure(i) && <span className="chip">{i.RequestType}</span>}
              {i.Source && <span>{i.Source}</span>}
              <button type="button" className="btn !min-h-7 !px-2 !py-0.5 ml-auto text-xs" disabled={busy === i.id}
                aria-label={isFailure(i) ? `Add fix to Backlog: ${i.Title}` : `Add to Backlog: ${i.Title}`}
                onClick={() => { setBusy(i.id); setError(undefined); add(i).catch((e: Error) => setError(e.message || 'Could not add the card.')).finally(() => setBusy(undefined)); }}>
                {isFailure(i) ? 'Add fix to Backlog' : 'Add to Backlog'}
              </button>
            </div>
          </li>
        ))}</ul>}
    </Rail>
  );
}

export function TodayRail() {
  const { founder } = useOps();
  const today = etToday(useNow());
  const { settings } = useSettings();
  const tasks = useTasks().data ?? [];
  const plan = proposeToday(tasks.filter((t) => t.Owner === founder || t.Owner === 'Both'), today, settings.todayCap);
  const open = useTriageOpen();
  const add = useIntakeToTask();
  const toast = useToast();
  const drop = (id: number) => {
    const item = open.find((i) => i.id === id);
    if (!item) return;
    add(item, { Horizon: 'This week', Status: 'This week', TodayDate: today })
      .then(() => toast.notify(`Added "${item.Title}" to Today's plan.`))
      .catch((e: Error) => toast.notify(e.message || 'Could not add the card.', { ms: 8000 }));
  };
  return (
    <Rail side="right" title="Today's plan" icon="today" count={plan.length} onDropIntake={drop}
      footer={<a className="btn w-full justify-center" href="#/tasks/today">Open Today</a>}>
      {plan.length === 0
        ? <p className="px-2 py-3 text-sm text-ink-muted">Nothing planned for today.</p>
        : <ol className="space-y-1.5">{plan.map((t) => (
          <li key={t.id} className="rounded-control border border-hairline bg-canvas px-2.5 py-2 text-sm">
            <span className="line-clamp-2 font-medium">{t.Title}</span>
            <p className="mt-0.5 text-xs text-ink-muted">{[t.Priority, t.DueDate && `due ${t.DueDate}`].filter(Boolean).join(' · ')}</p>
          </li>
        ))}</ol>}
    </Rail>
  );
}
