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
import { dueText } from '../board/Card';
import { Icon } from '../icons';
import { TRIAGE_OPEN_FILTER } from '../nav';
import { TOPBAR_H } from '../TopBar';

/** Remembered per browser only; no task data is stored. Open by default on a wide screen, closed on a phone or tablet. */
function useOpenState(key: string) {
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(key); if (v !== null) return v === '1'; } catch { /* private mode */ }
    return typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1024px)').matches === true;
  });
  const set = (v: boolean) => { setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private mode */ } };
  return [open, set] as const;
}

/**
 * A full-height rail under the top bar, in the page flow on a wide screen (so the board is never covered) and sliding over the page below lg.
 * Collapsed, it is a slim strip with the title set vertically.
 */
function Rail({ side, title, icon, count, children, footer, onDropIntake, badge }: { side: 'left' | 'right'; title: string; icon: string; count?: number; children: React.ReactNode; footer?: React.ReactNode; onDropIntake?: (id: number) => void; badge?: string }) {
  const [open, setOpen] = useOpenState(`ops.rail.${side}`);
  const [hover, setHover] = useState(false);
  const drop = onDropIntake ? {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(INTAKE_DRAG)) { e.preventDefault(); setHover(true); } },
    onDragLeave: () => setHover(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setHover(false); const id = Number(e.dataTransfer.getData(INTAKE_DRAG)); if (id) onDropIntake(id); },
  } : {};
  const edge = side === 'left' ? 'left-0 border-r order-first' : 'right-0 border-l order-last';
  const pos = { top: TOPBAR_H, height: `calc(100vh - ${TOPBAR_H}px)` };
  return (
    <>
      {/* Below lg a collapsed rail is a small tab on the edge, so it takes no width from the page. */}
      {!open && (
        <button type="button" className={`fixed top-1/2 z-10 flex -translate-y-1/2 flex-col items-center gap-2 border border-hairline bg-surface px-1.5 py-3 text-xs font-medium text-ink-muted shadow-float hover:text-ink lg:hidden ${side === 'left' ? 'left-0 rounded-r-card' : 'right-0 rounded-l-card'}`}
          aria-label={count ? `Open ${title} ${count}` : `Open ${title}`} aria-expanded={false} onClick={() => setOpen(true)} {...drop}>
          <Icon name={icon} className="h-4 w-4" />
          {count ? <span className="nav-count">{count}</span> : null}
        </button>
      )}
      {!open && (
        <aside aria-label={`${title} (collapsed)`} style={pos} className={`sticky hidden w-14 shrink-0 border-hairline bg-rail lg:block ${edge} ${hover ? 'bg-primary-soft/25' : ''}`} {...drop}>
          <button type="button" className="flex w-full flex-col items-center gap-2.5 px-1 py-3 text-ink hover:bg-primary-soft/20"
            aria-label={count ? `Expand ${title} ${count}` : `Expand ${title}`} aria-expanded={false} onClick={() => setOpen(true)}>
            <Icon name={icon} className="h-5 w-5" />
            {count ? <span className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-xs font-semibold text-white ${badge ?? 'bg-primary-strong'}`}>{count}</span> : null}
            <span className="text-sm font-semibold [writing-mode:vertical-rl]">{title}</span>
          </button>
        </aside>
      )}
      {open && (
        <aside aria-label={title} style={pos}
          className={`fixed z-20 flex w-64 shrink-0 xl:w-72 flex-col border-hairline bg-rail shadow-float lg:sticky lg:z-auto lg:shadow-none ${edge} ${hover ? '!bg-primary-soft/25' : ''}`} {...drop}>
          <div className="flex items-center gap-2 px-3 pb-1 pt-2.5">
            <h2 className="!font-sans text-[0.9375rem] !font-semibold">{title}{count ? <span className="ml-1.5 font-normal text-ink-muted">{count}</span> : null}</h2>
            <button type="button" className="btn btn-quiet ml-auto !min-h-9 !min-w-9 !p-0" aria-label={`Collapse ${title}`} aria-expanded onClick={() => setOpen(false)}><Icon name={icon} className="h-5 w-5" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{children}</div>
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

const SRC_CHIP: Record<string, string> = {
  Note: '',
  Idea: '!bg-[#e1f3e8] !text-[#1e6b42] !ring-[#a8d8bb]',
  Failure: '!bg-danger-soft !text-danger !ring-[#f3b9b3]',
  Email: '!bg-[#dcebf8] !text-primary-strong !ring-primary-soft',
  Meeting: '!bg-[#eee6f7] !text-[#5b3a8a] !ring-[#cdb9ea]',
  Teams: '!bg-[#e3e6f9] !text-[#34408a] !ring-[#b9c0ea]',
  Suggested: '!bg-[#fdf0dc] !text-[#8a4d0f] !ring-[#f4cf9b]',
};
/** The label of an intake item's chip: a note's type, else where it came from. */
const sourceLabel = (i: IntakeItem) => (isFailure(i) ? 'Failure' : i.RequestType === 'Note' || i.RequestType === 'Idea' ? i.RequestType : i.Source ?? 'Intake');

export function TriageRail() {
  const items = useTriageOpen();
  const add = useIntakeToTask();
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState<string>();
  const failures = items.filter(isFailure).length;
  return (
    <Rail side="left" title="Intake triage" icon="triage" count={items.length} badge="bg-signal"
      footer={<a className="btn w-full justify-center" href="#/tasks/triage">Open Triage</a>}>
      <p className="mx-1.5 mb-2.5 text-xs leading-snug text-ink-muted">New items from email, meetings and Teams. Drag one onto a column or onto Today's plan, or press Add.</p>
      {failures > 0 && <p className="mb-2 px-1 text-xs font-medium text-danger">{failures} {failures === 1 ? 'failure' : 'failures'} to monitor</p>}
      {error && <p role="alert" className="mb-2 px-1 text-xs text-danger">{error}</p>}
      {items.length === 0
        ? <p className="px-2 py-3 text-sm text-ink-muted">Nothing to triage. New requests and notes appear here.</p>
        : <ul className="space-y-2">{items.slice(0, 30).map((i) => {
          const label = sourceLabel(i);
          return (
            <li key={i.id} draggable data-intake-id={i.id} onDragStart={(e) => { e.dataTransfer.setData(INTAKE_DRAG, String(i.id)); e.dataTransfer.effectAllowed = 'copyMove'; }}
              className="card cursor-grab !px-2.5 !py-2 text-sm" title="Drag onto a column or Today's plan, or use the button">
              <div className="mb-1 flex items-center gap-1.5">
                <span className={`chip ${SRC_CHIP[label] ?? ''}`}>{label}</span>
                {isFailure(i) && <span className="chip !bg-surface !text-danger !ring-[#f3b9b3]">Monitoring</span>}
              </div>
              <a href="#/tasks/triage" className="line-clamp-3 text-sm font-medium leading-snug text-ink hover:underline">{i.Title}</a>
              <div className="mt-1.5 flex justify-end">
                <button type="button" className="btn !min-h-8 !px-2.5 !py-0.5 text-[0.8125rem]" disabled={busy === i.id}
                  aria-label={isFailure(i) ? `Add fix to Backlog: ${i.Title}` : `Add to Backlog: ${i.Title}`}
                  onClick={() => { setBusy(i.id); setError(undefined); add(i).catch((e: Error) => setError(e.message || 'Could not add the card.')).finally(() => setBusy(undefined)); }}>
                  {isFailure(i) ? 'Add fix to Backlog' : 'Add to Backlog'}
                </button>
              </div>
            </li>
          );
        })}</ul>}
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
      <p className="mx-1.5 mb-2 text-xs text-ink-muted">{longDay(today)}. To-dos by priority and due date. Drag a card here to add it.</p>
      {plan.length === 0
        ? <p className="px-2 py-3 text-sm text-ink-muted">Nothing planned for today.</p>
        : <ol>{plan.map((t) => (
          <li key={t.id} className="flex items-start gap-2 border-t border-hairline/60 px-1 py-2 text-sm">
            <div className="w-14 shrink-0 pt-0.5 text-xs leading-snug text-ink-muted">Anytime<div>{t.Priority ?? ''}</div></div>
            <div className="min-w-0 flex-1">
              <span className="line-clamp-3 font-medium leading-snug">{t.Title}</span>
              <div className="mt-1 flex flex-wrap gap-1"><span className="chip">To do</span>{t.DueDate && <span className="chip">{dueText(t.DueDate, today)}</span>}</div>
            </div>
          </li>
        ))}</ol>}
    </Rail>
  );
}

const longDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
