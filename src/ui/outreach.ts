// After a founder closes an outreach task, offer to add the person to CRM (intake loop S6). Nothing is saved here: the offer opens a prefilled,
// unsaved person form that the founder completes. Never sends anything.
import { useCallback } from 'react';
import { useOps } from './ctx';
import { useToast } from './toast';
import { navigate } from './router';
import { candidateOf, draftFromCandidate, isOutreach, nameFromTitle, type PersonDraft } from '../domain/outreach';
import type { IntakeItem, Task } from '../domain/types';

let pending: PersonDraft | undefined;
/** Held in memory only, so a page reload drops it. The CRM tab takes it when it opens. */
export const setPersonDraft = (d: PersonDraft | undefined) => { pending = d; };
export function takePersonDraft(): PersonDraft | undefined { const d = pending; pending = undefined; return d; }
export const hasPersonDraft = () => pending !== undefined;

export function useOutreachOffer() {
  const { store } = useOps();
  const toast = useToast();
  return useCallback(async (task: Pick<Task, 'id' | 'Title' | 'Kind' | 'IntakeId'>) => {
    if (!isOutreach(task)) return;
    try {
      let cand = undefined as ReturnType<typeof candidateOf>;
      if (task.IntakeId) { try { cand = candidateOf((await store.getItem<IntakeItem>('Intake', task.IntakeId)).ProposalJson); } catch { /* the row may be gone: fall back to the title */ } }
      const name = cand?.name ?? nameFromTitle(task.Title);
      if (!name) return;
      const draft = draftFromCandidate(cand ?? { name }, task);
      toast.notify(`Add ${name} to CRM?`, { ms: 20_000, action: { label: 'Add to CRM', run: () => { setPersonDraft(draft); navigate('/crm/people'); } } });
    } catch { /* an offer that cannot be made is simply not shown */ }
  }, [store, toast]);
}
