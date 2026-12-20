import type { OpsStore } from '../graph/store';
import type { Founder } from '../domain/types';
import { statementChangeFields, verifyFields, verifyProblem } from './rules';
import type { ReviewState, TractionClaim, TractionHistoryRow, TractionStatus } from './types';

export class TractionError extends Error {}

export const loadClaims = (store: OpsStore) => store.items<TractionClaim>('TractionClaims', { top: 500 });
export async function loadHistory(store: OpsStore, claimId: number): Promise<TractionHistoryRow[]> {
  const rows = await store.items<TractionHistoryRow>('TractionHistory', { filter: `fields/ClaimId eq ${claimId}` });
  return rows.sort((a, b) => (b.ChangedOn ?? '').localeCompare(a.ChangedOn ?? '') || b.id - a.id);
}

/** Every status change keeps its date and author (requirement 8). */
async function addHistory(store: OpsStore, c: TractionClaim, to: TractionStatus, by: Founder, today: string, reason: string) {
  await store.create('TractionHistory', { Title: `T-${c.id} ${c.Status ?? 'Claimed'} to ${to}`, ClaimId: c.id, FromStatus: c.Status ?? 'Claimed', ToStatus: to, ChangedBy: by, ChangedOn: today, Reason: reason });
}

/** The claim is written with If-Match, so a change by the other founder is refused instead of overwritten. */
async function writeClaim(store: OpsStore, c: TractionClaim, fields: Record<string, unknown>) {
  try { await store.update('TractionClaims', c.id, fields, { ifMatch: c._etag }); }
  catch (e) { if ((e as { status?: number }).status === 412) throw new TractionError('Someone changed this claim first. Reload and try again.'); throw e; }
}

export async function addClaim(store: OpsStore, input: { Statement: string; Area: string; OwnerDesk: string; WhereUsed?: string; InUse?: boolean }, by: Founder, today: string) {
  if (!input.Statement.trim()) throw new TractionError('Write the claim as it would be said outside.');
  const created = await store.create<TractionClaim>('TractionClaims', { Title: input.Statement.trim().slice(0, 80), ...input, Status: 'Claimed', StatementChangedDate: today, Sensitivity: 'normal' });
  await addHistory(store, { ...created, Status: undefined }, 'Claimed', by, today, 'Entered.');
  return created;
}

export async function verifyClaim(store: OpsStore, c: TractionClaim, by: Founder, today: string) {
  const problem = verifyProblem(c);
  if (problem) throw new TractionError(problem);
  await writeClaim(store, c, verifyFields(by, today));
  await addHistory(store, c, 'Verified', by, today, 'Source document opened and it says what the row says.');
}

export async function retireClaim(store: OpsStore, c: TractionClaim, by: Founder, today: string, reason: string) {
  await writeClaim(store, c, { Status: 'Retired' });
  await addHistory(store, c, 'Retired', by, today, reason || 'Retired.');
}

export async function changeStatement(store: OpsStore, c: TractionClaim, statement: string, by: Founder, today: string) {
  if (!statement.trim()) throw new TractionError('The statement cannot be empty.');
  if (statement.trim() === (c.Statement ?? '').trim()) return;
  await writeClaim(store, c, statementChangeFields(statement.trim(), today));
  await addHistory(store, c, 'Claimed', by, today, 'Statement changed; the row is Claimed again until it is re-verified.');
}

const REVIEW_KEY = 'tractionReview';
export async function loadReview(store: OpsStore): Promise<{ state: ReviewState; itemId?: number }> {
  const rows = await store.items<{ ValueJson?: string }>('Settings', { filter: `fields/Key eq '${REVIEW_KEY}'` });
  const row = rows[0];
  try { return { state: row?.ValueJson ? (JSON.parse(row.ValueJson) as ReviewState) : { confirmed: {} }, itemId: row?.id }; } catch { return { state: { confirmed: {} }, itemId: row?.id }; }
}
export async function saveReview(store: OpsStore, state: ReviewState, itemId?: number) {
  const fields = { Title: REVIEW_KEY, Key: REVIEW_KEY, ValueJson: JSON.stringify(state), Scope: 'global' };
  if (itemId) await store.update('Settings', itemId, fields); else await store.create('Settings', fields);
}
