import type { IntakeItem } from '../../domain/types';
import { SORT_STEP } from '../../domain/sortKey';
import { useOps } from '../ctx';
import { useTasks, useWrite } from '../data';

/** The drag type used to carry an Intake item from the triage panel to a column or to Today's plan. Only the item's id travels. */
export const INTAKE_DRAG = 'application/x-ops-intake-id';

/**
 * Turns a triage item into a card. A founder drags it or presses a button, so nothing is created without one. The card starts in Backlog
 * unless `over` says otherwise, and the Intake row records the card.
 */
export function useIntakeToTask() {
  const { store, founder } = useOps();
  const w = useWrite();
  const tasks = useTasks().data ?? [];
  return async (i: IntakeItem, over: Record<string, unknown> = {}) => {
    const now = new Date().toISOString();
    const fields = await store.existingFields('Tasks', {
      Title: i.Title.replace(/^(Note|Idea|Failure): /, ''), Description: i.Raw, Status: 'Backlog', Horizon: 'Backlog', Kind: 'Task', Source: 'intake',
      Owner: i.Owner && i.Owner !== 'Unassigned' ? i.Owner : founder, Sensitivity: i.Sensitivity ?? 'normal', IntakeId: i.id,
      SortKey: tasks.reduce((m, t) => Math.max(m, t.SortKey ?? 0), 0) + SORT_STEP, // the end of the column
      LastTouched: now, ...over,
    });
    const created = await w.create<{ id: number }>('Tasks', fields);
    await w.update('Intake', i.id, await store.existingFields('Intake', { TriageState: 'Accepted', ProposedType: 'task', ResultListName: 'Tasks', ResultItemId: created.id, StateChangedAt: now }));
  };
}
