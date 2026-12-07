import { useMemo, useState } from 'react';
import { useOps } from '../ctx';
import { useNow, useWorkstreams, type TaskItem, type Workstream } from '../data';
import { useToast } from '../toast';
import { addWorkingDays, parseQuickAdd, type QuickAddContext, type QuickAddResult, type TokenKind } from '../../domain/quickAdd';
import { etToday } from '../../domain/time';
import { columnTitle, type BoardColumn } from '../../domain/board';
import { useBoard } from './context';

const NO_WORKSTREAMS: Workstream[] = [];

/** Chips for what was understood, each removable. A removed chip puts its words back into the title. */
function Chips({ result, onRemove }: { result: QuickAddResult; onRemove: (k: TokenKind) => void }) {
  if (!result.chips.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1" aria-label="Understood from the line">
      {result.chips.map((c) => (
        <li key={`${c.kind}-${c.label}`} className="chip gap-1">
          {c.label}
          {c.kind !== 'warning' && c.kind !== 'reminder' && (
            <button type="button" className="ml-1 rounded-full px-1 hover:bg-canvas" aria-label={`Remove ${c.label}`} onClick={() => onRemove(c.kind as TokenKind)}>×</button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * One line to add a card. `column` is where it lands (Backlog by default). Enter adds it and keeps the field open for the next one.
 * Needs the v2 board to be ready: the caller shows it only then.
 */
export function QuickAddForm({ column = 'Backlog', cards, autoFocus, onDone, id }: { column?: BoardColumn; cards?: readonly TaskItem[]; autoFocus?: boolean; onDone?: () => void; id: string }) {
  const { founder } = useOps();
  const board = useBoard();
  const toast = useToast();
  const today = etToday(useNow());
  const workstreams = useWorkstreams().data ?? NO_WORKSTREAMS;
  const [line, setLine] = useState('');
  const [ignore, setIgnore] = useState<ReadonlySet<TokenKind>>(new Set());
  const [error, setError] = useState<string>();
  const ctx: QuickAddContext = useMemo(() => ({ today, founder, workstreams }), [today, founder, workstreams]);
  const result = useMemo(() => parseQuickAdd(line, ctx, ignore), [line, ctx, ignore]);

  async function add() {
    if (!result.ok) return;
    setError(undefined);
    const fields: Record<string, unknown> = { Title: result.title, Owner: result.owner, Kind: result.kind };
    if (result.workstream) fields.WorkstreamId = result.workstream.id;
    if (result.due) fields.DueDate = result.due;
    const target: BoardColumn = column;
    if (result.wait) { fields.WaitingOn = result.wait.who; fields.CheckAgain = addWorkingDays(today, 5); fields.Status = 'Waiting'; }
    try {
      await board.createCard(fields, target, cards);
      toast.notify(`Added "${result.title}" to ${columnTitle(target)}.`);
      setLine('');
      setIgnore(new Set());
    } catch (e) {
      setError((e as Error).message || 'Could not add the card.');
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void add(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone?.(); } }}>
      <label htmlFor={id} className="sr-only">Add a card to {column}</label>
      <input id={id} className="input" autoFocus={autoFocus} autoComplete="off" value={line} onChange={(e) => { setLine(e.target.value); setIgnore(new Set()); }}
        placeholder="Reply to Avery @jay #fundraising fri" aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="mt-1 text-xs text-ink-muted">@jay, #workstream, a date such as fri or nov 30, !decision, wait:Name. Enter adds the card.</p>
      <Chips result={result} onRemove={(k) => setIgnore((s) => new Set([...s, k]))} />
      {result.workstream === undefined && result.ok && <p className="mt-1 text-xs text-ink-muted">No workstream yet. The card is still saved and will appear under Needs attention.</p>}
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={!result.ok}>Add card</button>
        {onDone && <button type="button" className="btn" onClick={onDone}>Close</button>}
      </div>
    </form>
  );
}

/** The foot of a column: a button that opens the form. */
export function QuickAddLine({ column, cards }: { column: BoardColumn; cards: readonly TaskItem[] }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return <button type="button" className="btn btn-quiet mt-2 w-full justify-start text-sm" onClick={() => setOpen(true)}>+ Add a card<span className="sr-only"> to {column}</span></button>;
  }
  return <div className="mt-2"><QuickAddForm id={`qa-${column.replace(/\W+/g, '-').toLowerCase()}`} column={column} cards={cards} autoFocus onDone={() => setOpen(false)} /></div>;
}
