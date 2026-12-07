// Owns the write queue and the optimistic updates for the board (docs/PLAN-v2.md section 5). The task list itself stays in the
// react-query cache, which is the in-memory store: an edit changes that cache at once, and the queue writes it to SharePoint.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOps } from '../ctx';
import { useToast } from '../toast';
import { useOutreachOffer } from '../outreach';
import { useV2Ready, type TaskItem } from '../data';
import type { Task } from '../../domain/types';
import { WriteQueue, type KnownState } from '../../data/writeQueue';
import type { Fields } from '../../data/merge';
import { closeTask } from '../../domain/closeTask';
import { keyAt, needsRebalance, rebalance, SORT_STEP } from '../../domain/sortKey';
import { columnOf, statusForColumn, type BoardColumn, type HorizonColumn } from '../../domain/board';
import { validateTransition } from '../../domain/tasks';
import { etToday } from '../../domain/time';
import { BoardContext, type BoardApi, type MoveResult } from './context';

/** The card's fields as the queue compares them: domain keys, without the item id and metadata. */
function fieldsOf(t: TaskItem): Fields {
  const f: Fields = {};
  for (const [k, v] of Object.entries(t)) if (k !== 'id' && !k.startsWith('_')) f[k] = v;
  return f;
}
const knownOf = (t: TaskItem): KnownState => ({ etag: t._etag, fields: fieldsOf(t) });

/** A patch applied to a card on screen. A value of null clears the field. */
function applyToCard(t: TaskItem, patch: Fields): TaskItem {
  const out = { ...t } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out as unknown as TaskItem;
}

export function BoardProvider({ ready, children }: { ready: boolean; children: ReactNode }) {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const toast = useToast();
  const offerOutreach = useOutreachOffer();
  const readyRef = useRef(ready);
  readyRef.current = ready;

  const setCards = useCallback((fn: (cards: TaskItem[]) => TaskItem[]) => {
    qc.setQueriesData<TaskItem[]>({ queryKey: ['tasks'] }, (old) => (old ? fn(old) : old));
  }, [qc]);
  const patchOnScreen = useCallback((id: number, patch: Fields) => setCards((cs) => cs.map((c) => (c.id === id ? applyToCard(c, patch) : c))), [setCards]);

  const queue = useMemo(() => new WriteQueue({
    update: (id, patch, opts) => store.update('Tasks', id, patch, opts),
    getItem: async (id) => {
      const d = await store.getItem<Task>('Tasks', id);
      return { etag: d._etag, fields: fieldsOf(d as TaskItem) };
    },
    // LastTouched exists only once the lists have been updated; it is what the aging fade will read.
    stamp: () => (readyRef.current ? { LastTouched: new Date().toISOString() } : {}),
    onSaved: (id, known) => setCards((cs) => cs.map((c) => (c.id === id ? { ...c, _etag: known.etag } : c))),
  }), [store, setCards]);

  const snap = useSyncExternalStore(queue.subscribe, queue.getSnapshot);

  // When every write has been saved, read the list again so the screen shows what SharePoint holds.
  const hadUnsaved = useRef(false);
  useEffect(() => {
    if (snap.unsaved > 0) { hadUnsaved.current = true; return; }
    if (hadUnsaved.current) { hadUnsaved.current = false; void qc.invalidateQueries({ queryKey: ['tasks'] }); void qc.invalidateQueries({ queryKey: ['versions'] }); }
  }, [snap.unsaved, qc]);

  // A conflict keeps the other founder's version on screen until a person chooses, so nothing is overwritten silently.
  const shown = useRef(new Set<number>());
  useEffect(() => {
    for (const [idText, s] of Object.entries(snap.items)) {
      const id = Number(idText);
      if (s.state === 'conflict' && s.conflicts && !shown.current.has(id)) {
        shown.current.add(id);
        patchOnScreen(id, Object.fromEntries(s.conflicts.map((c) => [c.field, c.theirs ?? null])));
        toast.notify('Another founder changed this card first. Their version is shown. Open the card to choose.', { ms: 10000 });
      }
      if (s.state !== 'conflict') shown.current.delete(id);
    }
  }, [snap, patchOnScreen, toast]);

  useEffect(() => {
    const onOnline = () => queue.retryAll();
    const onUnload = (e: BeforeUnloadEvent) => { if (queue.unsaved() > 0) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('online', onOnline);
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('online', onOnline); window.removeEventListener('beforeunload', onUnload); };
  }, [queue]);

  const patchCard: BoardApi['patchCard'] = useCallback((task, patch) => {
    patchOnScreen(task.id, patch as Fields);
    queue.enqueue(task.id, patch as Fields, { known: knownOf(task) });
  }, [queue, patchOnScreen]);

  const closeCard: BoardApi['closeCard'] = useCallback((task, outcome) => {
    const now = new Date();
    const c = closeTask(task, founder, etToday(now), now.toISOString(), outcome, 'Backlog');
    const before: Fields = { Status: task.Status, ClosedBy: task.ClosedBy ?? null, CompletedAt: task.CompletedAt ?? null, OutcomeNote: outcome ? (task.OutcomeNote ?? null) : undefined };
    patchOnScreen(task.id, c.update as Fields);
    queue.enqueue(task.id, c.update as Fields, { known: knownOf(task), close: c.close });
    // A recurring card makes its next instance now; if the close is undone, that instance is dropped with a reason.
    const nextP = c.next ? store.create<Task>('Tasks', c.next as Record<string, unknown>).then((n) => { setCards((cs) => [...cs, n as TaskItem]); return n.id; }).catch(() => undefined) : undefined;
    void offerOutreach(task);
    toast.notify(`Closed "${task.Title}".`, {
      ms: 10_000,
      action: {
        label: 'Undo',
        run: () => {
          const cur = (qc.getQueryData<TaskItem[]>(['tasks', etToday(new Date())]) ?? []).find((x) => x.id === task.id) ?? task;
          const restore = Object.fromEntries(Object.entries(before).filter(([, v]) => v !== undefined)) as Fields;
          patchOnScreen(task.id, restore);
          queue.enqueue(task.id, restore, { known: knownOf(cur) });
          void nextP?.then((nid) => { if (nid) { void store.update('Tasks', nid, { Status: 'Dropped', DropReason: 'The card it came from was reopened' }).then(() => qc.invalidateQueries({ queryKey: ['tasks'] })); } });
        },
      },
    });
  }, [founder, queue, store, qc, toast, offerOutreach, patchOnScreen, setCards]);

  /** Writes a patch to a card and gives it its place among the cards of its new column (a numeric SortKey between its neighbours). */
  const place = useCallback((task: TaskItem, patch: Fields, index: number, columnCards: readonly TaskItem[]) => {
    const others = columnCards.filter((c) => c.id !== task.id);
    const keyed = others.every((c) => c.SortKey !== undefined);
    if (keyed) {
      const key = keyAt(others.map((c) => c.SortKey!), index);
      patch.SortKey = key;
      const all = [...others.map((c) => c.SortKey!), key].sort((a, b) => a - b);
      if (needsRebalance(all)) {
        const order = [...others.slice(0, index), task, ...others.slice(index)];
        const keys = new Map(rebalance(order.map((c) => c.id)).map((r) => [r.id, r.SortKey]));
        patch.SortKey = keys.get(task.id);
        for (const c of others) { const k = keys.get(c.id)!; patchOnScreen(c.id, { SortKey: k }); queue.enqueue(c.id, { SortKey: k }, { known: knownOf(c) }); }
      }
    } else {
      // Some cards have no key yet: number the whole column.
      const order = [...others.slice(0, index), task, ...others.slice(index)];
      const keys = new Map(rebalance(order.map((c) => c.id)).map((r) => [r.id, r.SortKey]));
      patch.SortKey = keys.get(task.id);
      for (const c of others) { const k = keys.get(c.id)!; patchOnScreen(c.id, { SortKey: k }); queue.enqueue(c.id, { SortKey: k }, { known: knownOf(c) }); }
    }
    patchCard(task, patch as Partial<Task>);
  }, [patchCard, queue, patchOnScreen]);

  const moveCard: BoardApi['moveCard'] = useCallback((task, to, index, columnCards): MoveResult => {
    if (to === 'Done') { closeCard(task); return { ok: true }; }
    const nextStatus = task.Status === 'Done' ? statusForColumn(to) : statusForColumn(to, task.Status); // In progress and Waiting stay as they are
    const statusChanged = (task.Status as string) !== nextStatus;
    if (statusChanged) {
      const v = validateTransition(task, nextStatus);
      if (!v.ok) return { ok: false, reason: v.reason };
    }
    const patch: Fields = { Horizon: to };
    if (statusChanged) patch.Status = nextStatus;
    if (task.Status === 'Done') { patch.ClosedBy = null; patch.CompletedAt = null; } // reopening is a founder's drag
    if (to !== 'This week' && task.ThisWeek) patch.ThisWeek = false; // the older flag must not keep it in This week
    place(task, patch, index, columnCards);
    return { ok: true };
  }, [closeCard, place]);

  const regroupCard: BoardApi['regroupCard'] = useCallback((task, patch, index, columnCards) => {
    place(task, { ...patch } as Fields, index, columnCards);
  }, [place]);

  const createCard: BoardApi['createCard'] = useCallback(async (fields, column, columnCards) => {
    const col: BoardColumn = column && column !== 'Done' ? column : 'Backlog';
    const today = etToday(new Date());
    const there = columnCards ?? (qc.getQueryData<TaskItem[]>(['tasks', today]) ?? []).filter((c) => columnOf(c, today) === col);
    const last = there.reduce((m, c) => Math.max(m, c.SortKey ?? 0), 0);
    const now = new Date().toISOString();
    const body = { Source: 'manual', Owner: founder, Kind: 'Task', ...fields, Horizon: col as HorizonColumn, Status: fields.Status ?? statusForColumn(col as HorizonColumn), SortKey: last + SORT_STEP, LastTouched: now };
    const created = (await store.create<Task>('Tasks', body)) as TaskItem;
    setCards((cs) => [...cs, created]);
    return created;
  }, [founder, store, qc, setCards]);

  const resolveConflict: BoardApi['resolveConflict'] = useCallback((id, choice) => {
    const s = queue.getSnapshot().items[id];
    if (choice === 'mine' && s?.conflicts) patchOnScreen(id, Object.fromEntries(s.conflicts.map((c) => [c.field, c.mine])));
    queue.resolveConflict(id, choice);
  }, [queue, patchOnScreen]);

  const api = useMemo<BoardApi>(() => ({
    ready, queue: snap, patchCard, moveCard, regroupCard, closeCard, createCard,
    retry: (id) => queue.retry(id), retryAll: () => queue.retryAll(), resolveConflict,
  }), [ready, snap, patchCard, moveCard, regroupCard, closeCard, createCard, queue, resolveConflict]);

  return <BoardContext.Provider value={api}>{children}</BoardContext.Provider>;
}

/** Decides whether the new board is ready (lists updated and cards migrated) and provides the board to everything inside. */
export function BoardRoot({ children }: { children: ReactNode }) {
  const gate = useV2Ready();
  return <BoardProvider ready={gate.data?.ready === true}>{children}</BoardProvider>;
}
