import { useEffect, useRef, useState } from 'react';
import { checklistProgress, statusLabelOf, type GroupColumn } from '../../domain/board';
import { dueLabel } from '../../domain/quickAdd';
import { addDays } from '../../domain/time';
import type { ItemStatus } from '../../data/writeQueue';
import type { TaskItem, Workstream } from '../data';
import { Icon } from '../icons';
import type { DragSlot } from './useBoardDnd';

const initials = (o: string | undefined) => (o === 'Both' ? 'S J' : o === 'Santiago' ? 'S' : o === 'Jay' ? 'J' : '?');

/** Plain words for a due date. No colour and no alarm: a past date is just stated. */
export function dueText(due: string, today: string): string {
  if (due === today) return 'Due today';
  if (due === addDays(today, 1)) return 'Due tomorrow';
  return `${due < today ? 'Was due' : 'Due'} ${dueLabel(due)}`;
}

const SAFE_COLOUR = /^#[0-9a-fA-F]{3,8}$/;

export interface CardProps {
  task: TaskItem;
  today: string;
  workstream?: Workstream;
  slot: DragSlot;
  status?: ItemStatus;
  currentColumn: string;
  /** Where the Move menu can send the card: the columns of the current grouping. */
  targets: readonly GroupColumn[];
  comments?: number;
  onOpen: () => void;
  onDone: () => void;
  onMove: (to: string) => void;
  onRetry: () => void;
}

/** Status chip colours, as in the design: plain for Not started, blue, amber and green for the rest. */
export const STATUS_CHIP: Record<string, string> = {
  'Not started': '',
  'In progress': '!bg-[#dcebf8] !text-primary-strong !ring-primary-soft',
  Waiting: '!bg-[#fdf0dc] !text-[#8a4d0f] !ring-[#f4cf9b]',
  Completed: '!bg-[#e1f3e8] !text-[#1e6b42] !ring-[#a8d8bb]',
};
const small = { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const;

/** A card on the board. The face shows what a founder needs at a glance (docs/PLAN-v2.md section 3); the rest is in the drawer. */
export function Card({ task: t, today, workstream, slot, status, currentColumn, targets, comments, onOpen, onDone, onMove, onRetry }: CardProps) {
  const progress = checklistProgress(t.Checklist);
  const strip = workstream?.color && SAFE_COLOUR.test(workstream.color) ? workstream.color : undefined;
  const done = t.Status === 'Done';
  const label = statusLabelOf(t);
  const allDone = progress !== undefined && progress.done === progress.total;
  return (
    <article aria-label={t.Title} data-card-id={t.id} className={`card group relative !p-2 border-l-4 ${slot.dragging ? 'border-dashed border-primary bg-primary-soft/20' : 'border-l-hairline'}`} style={strip && !slot.dragging ? { borderLeftColor: strip } : undefined}>
      <div className="flex items-start gap-2">
        {done
          ? <span aria-hidden="true" className="mt-px inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 border-[#2f8f5b] bg-[#2f8f5b] text-white"><Icon name="check" className="h-3 w-3" /></span>
          : <button type="button" className="group/done mt-px inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 border-[#8b8b90] bg-surface p-0 text-transparent hover:border-[#2f8f5b] hover:text-[#2f8f5b]" aria-label={`Mark "${t.Title}" done`} title="Mark done" onClick={onDone}><Icon name="check" className="h-3 w-3" /></button>}
        <button type="button" className="min-w-0 flex-1 break-words text-left text-sm font-medium leading-normal" onClick={onOpen}>{t.Title}</button>
        {/* Drag handle and Move menu stay available to the keyboard and to a hover. */}
        <span className="absolute right-1 top-1 flex items-start rounded-control bg-surface opacity-0 shadow-float transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {slot.handle}
          <MoveMenu title={t.Title} current={currentColumn} targets={targets} onMove={onMove} />
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-[30px] text-xs [&_.chip]:max-w-full [&_.chip]:truncate">
        <span className={`chip ${STATUS_CHIP[label] ?? ''}`}>{label === 'Waiting' ? `Waiting${t.WaitingOn ? ` on ${t.WaitingOn}` : ''}` : label}</span>
        {t.Kind === 'Decision' && <span className="chip">Decision</span>}
        {workstream && <span className="chip">{workstream.name}</span>}
        {t.DueDate && !done && <span className="chip">{dueText(t.DueDate, today)}</span>}
        {t.Sensitivity === 'restricted' && <span className="chip" role="img" aria-label="Restricted"><Icon name="lock" className="h-3 w-3" /></span>}
        {comments ? <span className="chip gap-1" role="img" aria-label={`${comments} ${comments === 1 ? 'comment' : 'comments'}`}><svg {...small}><path d="M4 5h16v11H9l-5 4z" /></svg>{comments}</span> : null}
        {progress && <span className={`chip gap-1 ${allDone ? '!bg-[#2f8f5b] !text-white !ring-[#2f8f5b]' : ''}`} role="img" aria-label={`Checklist ${progress.done} of ${progress.total}`}><svg {...small}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m8 12 3 3 5-6" /></svg>{progress.done}/{progress.total}</span>}
        <span role="img" aria-label={`Owner: ${t.Owner ?? 'none'}`} className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-soft/40 px-1 text-[10px] font-semibold text-primary-strong">{initials(t.Owner)}</span>
      </div>
      {status && (status.state === 'failed'
        ? <p className="mt-1 text-xs">Not saved. <button type="button" className="underline" onClick={onRetry}>Retry</button></p>
        : status.state === 'conflict'
          ? <p className="mt-1 text-xs">Changed by another founder. <button type="button" className="underline" onClick={onOpen}>Open to choose</button></p>
          : <p className="mt-1 text-xs text-ink-muted">{status.state === 'retrying' ? 'Waiting to save again' : 'Saving'}</p>)}
    </article>
  );
}

/** A menu of columns: the way to move a card without dragging. Keyboard: Enter or the arrow keys open it; arrows move; Escape closes. */
function MoveMenu({ title, current, targets: all, onMove }: { title: string; current: string; targets: readonly GroupColumn[]; onMove: (to: string) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const targets = all.filter((c) => c.key !== current);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = (refocus: boolean) => { setOpen(false); if (refocus) button.current?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };
  return (
    <span className="relative">
      <button ref={button} type="button" className="btn btn-quiet !min-h-7 !min-w-7 !p-1" aria-label={`Move "${title}" to another column`} aria-haspopup="menu" aria-expanded={open} title="Move to" onClick={() => setOpen((o) => !o)}>
        <Icon name="move" className="h-4 w-4" />
      </button>
      {open && (
        <ul ref={menu} role="menu" aria-label={`Move "${title}" to`} onKeyDown={onKey} className="absolute right-0 z-30 mt-1 min-w-40 rounded-card border border-hairline bg-surface p-1 shadow-float">
          {targets.map((c) => (
            <li key={c.key} role="none">
              <button type="button" role="menuitem" className="w-full rounded-control px-3 py-2 text-left text-sm hover:bg-canvas focus-visible:bg-canvas" onClick={() => { close(true); onMove(c.key); }}>
                {c.key === 'Done' || c.key === 'Completed' ? 'Mark done' : `Move to ${c.label}`}
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
