// The only file that imports the drag-and-drop library (docs/PLAN-v2.md section 4), so it can be replaced in one place.
// The spike on branch spike/dnd-kit proved: mouse, touch (hold 200 ms) and keyboard moves between columns, announcements in a
// live region, no axe findings, and no Content Security Policy violation. Two lessons from it are built in here:
//  - dnd-kit does not undo a cross-column move when a drag is cancelled, so the order at pick-up is kept and restored.
//  - The element that carries role=button must not contain other buttons, so a separate drag handle carries it.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, useDroppable, useSensor, useSensors,
  type Announcements, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TaskItem } from '../data';

// Columns are named by a string so the same board can be grouped by column, by status or by workstream.
type Ids = Record<string, number[]>;
const fromColumns = (order: readonly string[], c: Record<string, TaskItem[]>): Ids => Object.fromEntries(order.map((k) => [k, (c[k] ?? []).map((t) => t.id)]));
const colId = (c: string) => `col:${c}`;
const isCol = (id: string): boolean => id.startsWith('col:');

interface Ctx { ids: Ids; byId: Map<number, TaskItem>; dragging: boolean }
const DndCtx = createContext<Ctx | null>(null);

export interface BoardDndProps {
  /** Column keys, in the order they are shown. */
  order: readonly string[];
  columns: Record<string, TaskItem[]>;
  /** Words for a column key when it is announced. */
  columnLabel?: (key: string) => string;
  /** A card was dropped. `index` is its place among the cards of that column. */
  onMove: (task: TaskItem, to: string, index: number, columnCards: readonly TaskItem[]) => void;
  /** Words for a card when it is announced. */
  label?: (t: TaskItem) => string;
  children: ReactNode;
}

export function BoardDnd({ order, columns, columnLabel = (k) => k, onMove, label = (t) => t.Title, children }: BoardDndProps) {
  const [dragIds, setDragIds] = useState<Ids | null>(null); // the order while a card is being dragged
  const [atStart, setAtStart] = useState<Ids | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const byId = useMemo(() => new Map(order.flatMap((c) => columns[c] ?? []).map((t) => [t.id, t])), [order, columns]);
  const ids = dragIds ?? fromColumns(order, columns);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columnOf = (id: string, from: Ids): string | undefined => (isCol(id) ? id.slice(4) : order.find((c) => from[c]?.includes(Number(id))));
  const title = (id: string | number) => { const t = byId.get(Number(id)); return t ? label(t) : String(id); };

  function start(e: DragStartEvent) {
    setActive(Number(e.active.id));
    setAtStart(ids);
    setDragIds(ids);
  }
  function over(e: DragOverEvent) {
    const a = Number(e.active.id), o = e.over ? String(e.over.id) : undefined;
    if (!o) return;
    setDragIds((cur) => {
      const now = cur ?? ids;
      const from = columnOf(String(a), now), to = columnOf(o, now);
      if (!from || !to || from === to) return now;
      const target = now[to] ?? [];
      const overIndex = isCol(o) ? -1 : target.indexOf(Number(o));
      const index = overIndex >= 0 ? overIndex : target.length;
      return { ...now, [from]: (now[from] ?? []).filter((x) => x !== a), [to]: [...target.slice(0, index), a, ...target.slice(index)] };
    });
  }
  function end(e: DragEndEvent) {
    const a = Number(e.active.id);
    let final = dragIds ?? ids;
    const o = e.over ? String(e.over.id) : undefined;
    const col = columnOf(String(a), final);
    if (o && col && !isCol(o) && columnOf(o, final) === col) {
      const inCol = final[col] ?? [];
      const from = inCol.indexOf(a), to = inCol.indexOf(Number(o));
      if (from !== to && to >= 0) final = { ...final, [col]: arrayMove(inCol, from, to) };
    }
    const target = columnOf(String(a), final);
    const task = byId.get(a);
    setActive(null);
    setAtStart(null);
    if (o && task && target) {
      const inTarget = final[target] ?? [];
      const index = inTarget.indexOf(a);
      const cards = inTarget.map((id) => byId.get(id)).filter((t): t is TaskItem => !!t);
      const startCol = atStart ? columnOf(String(a), atStart) : undefined;
      const unchanged = startCol === target && (atStart![target] ?? []).indexOf(a) === index;
      if (!unchanged) onMove(task, target, index, cards);
    }
    setDragIds(null); // from here the order comes from the data again, which the move has already updated
  }
  function cancel() {
    setActive(null);
    setDragIds(null); // restores the order at pick-up: the data was never changed
    setAtStart(null);
  }

  // What a screen reader hears. It names the card and the column, not ids.
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => `Picked up ${title(a.id)}. Use the arrow keys to move it, space to drop it, escape to cancel.`,
    // Silent while the card is still over its own place, so "Picked up" is not replaced at once.
    onDragOver: ({ active: a, over: o }) => {
      if (!o) return `${title(a.id)} is not over a column.`;
      if (String(o.id) === String(a.id)) return undefined;
      const c = columnOf(String(o.id), dragIds ?? ids);
      return `${title(a.id)} is over ${c ? columnLabel(c) : 'a column'}.`;
    },
    onDragEnd: ({ active: a, over: o }) => (o ? `Dropped ${title(a.id)} in ${(() => { const c = columnOf(String(a.id), dragIds ?? ids); return c ? columnLabel(c) : 'a column'; })()}.` : `Dropped ${title(a.id)}.`),
    onDragCancel: ({ active: a }) => `Moving ${title(a.id)} was cancelled.`,
  };

  return (
    <DndCtx.Provider value={{ ids, byId, dragging: active !== null }}>
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={start} onDragOver={over} onDragEnd={end} onDragCancel={cancel}
        accessibility={{ announcements, screenReaderInstructions: { draggable: 'To pick up a card, focus its handle and press space or enter. Use the arrow keys to move it between columns. Press space or enter to drop it, or escape to cancel.' } }}>
        {children}
        <DragOverlay>{active !== null && byId.get(active) ? <div className="card text-sm shadow-float">{byId.get(active)!.Title}</div> : null}</DragOverlay>
      </DndContext>
    </DndCtx.Provider>
  );
}

const useDnd = () => {
  const v = useContext(DndCtx);
  if (!v) throw new Error('BoardDnd missing');
  return v;
};

export interface DragSlot { handle: ReactNode; dragging: boolean }

/** One column: a drop target holding a sortable list. The cards are shown in the order of the drag in progress. */
export function DragColumn({ name, children, className, label }: { name: string; label: string; className?: string; children: (task: TaskItem, slot: DragSlot) => ReactNode }) {
  const { ids, byId } = useDnd();
  const { setNodeRef } = useDroppable({ id: colId(name) });
  const list = ids[name] ?? [];
  return (
    <SortableContext items={list} strategy={verticalListSortingStrategy}>
      <ul ref={setNodeRef} aria-label={label} className={className}>
        {list.map((id) => { const t = byId.get(id); return t ? <DragCard key={id} task={t}>{children}</DragCard> : null; })}
      </ul>
    </SortableContext>
  );
}

function DragCard({ task, children }: { task: TaskItem; children: (task: TaskItem, slot: DragSlot) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const handle = (
    <button ref={setActivatorNodeRef} type="button" {...attributes} aria-label={`Reorder ${task.Title}`}
      className="touch-none cursor-grab rounded-control px-1 text-ink-muted hover:bg-canvas" title="Drag, or press space to pick up">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" /><circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" /><circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" /></svg>
    </button>
  );
  // The list item stays a plain list item; the pointer and touch listeners sit on it, and the keyboard listener only reacts to the handle.
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} {...listeners} className="list-none">
      {children(task, { handle, dragging: isDragging })}
    </li>
  );
}
