// The new board is shown only when the lists carry the v2 columns and the status migration has been recorded
// (docs/PLAN-v2.md section 6). Until then the app keeps working as before.

/** Tasks columns the board reads and writes. They arrive when an administrator applies the schema on the Admin page. */
export const READY_COLUMNS = ['SortKey', 'LastTouched', 'Kind', 'WorkstreamId', 'CheckAgain', 'WaitingFor', 'ClosedBy'] as const;

export type V2State =
  | { ready: true }
  | { ready: false; reason: 'columns' | 'migration' };

export function v2State(hasColumns: boolean, migrationRecorded: boolean): V2State {
  if (!hasColumns) return { ready: false, reason: 'columns' };
  if (!migrationRecorded) return { ready: false, reason: 'migration' };
  return { ready: true };
}
