// Intake lifecycle read model (docs/intake-loop/STAGE0-REPORT.md section 3). Pure functions: no writes, no network.
// TriageState holds the stored step; Closed is derived from the linked task and is never written.
import type { IntakeItem, Task } from './types';

export type LifecycleStage = 'Captured' | 'Triaged' | 'Registered' | 'Matured' | 'Proposed' | 'Pushed' | 'Closed' | 'Parked' | 'Rejected';

const FROM_STATE: Record<string, LifecycleStage> = {
  New: 'Captured', Triaged: 'Triaged', Registered: 'Registered', Matured: 'Matured', Proposed: 'Proposed',
  Accepted: 'Pushed', Converted: 'Pushed', Parked: 'Parked', Rejected: 'Rejected',
};

/** The stage of an intake item. A blank or unknown state reads as Captured. A Pushed item whose linked task is Done reads as Closed. */
export function lifecycleStage(item: Pick<IntakeItem, 'TriageState'>, linkedTask?: Pick<Task, 'Status'>): LifecycleStage {
  const stage = FROM_STATE[item.TriageState ?? ''] ?? 'Captured';
  return stage === 'Pushed' && linkedTask?.Status === 'Done' ? 'Closed' : stage;
}

/** Rows that existed before the intake loop have no Domain: they hold BlueHealer content by rule (docs/SPEC.md data rule 4). */
export const effectiveDomain = (item: Pick<IntakeItem, 'Domain'>) => item.Domain ?? 'BlueHealer';
/** A blank Category reads as "not yet accounted for". */
export const effectiveCategory = (item: Pick<IntakeItem, 'Category'>) => item.Category ?? 'not yet accounted for';

const FINISHED = new Set(['Accepted', 'Rejected', 'Converted']);

/** Whether Triage lists the item today: not finished, and not Parked before its revisit date. A Parked item with no date stays out of the list. */
export function isTriageOpen(item: Pick<IntakeItem, 'TriageState' | 'RevisitDate'>, today: string): boolean {
  const s = item.TriageState ?? 'New';
  if (FINISHED.has(s)) return false;
  if (s === 'Parked') return !!item.RevisitDate && item.RevisitDate <= today;
  return true;
}
