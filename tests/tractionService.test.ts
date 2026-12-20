import { describe, expect, it } from 'vitest';
import { provisioned } from './helpers';
import { addClaim, changeStatement, loadClaims, loadHistory, loadReview, retireClaim, saveReview, TractionError, verifyClaim } from '../src/traction/service';
import { DealDataError } from '../src/graph/store';

const TODAY = '2026-12-20';
const SP = 'https://bluehealer.sharepoint.com/sites/BlueHealer/Shared%20Documents/doc.pdf';

describe('traction service', () => {
  it('adds a claim as Claimed, with a history row', async () => {
    const { store } = await provisioned();
    const c = await addClaim(store, { Statement: 'A fictional claim.', Area: 'Product', OwnerDesk: 'Lead', WhereUsed: 'Deck', InUse: true }, 'Santiago', TODAY);
    expect(c.Status).toBe('Claimed');
    const h = await loadHistory(store, c.id);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ ToStatus: 'Claimed', ChangedBy: 'Santiago', ChangedOn: TODAY });
  });
  it('keeps currency figures out of a statement', async () => {
    const { store } = await provisioned();
    await expect(addClaim(store, { Statement: 'Raised $150K already.', Area: 'Fundraising', OwnerDesk: 'Lead' }, 'Jay', TODAY)).rejects.toBeInstanceOf(DealDataError);
  });
  it('verifies only with evidence, then records who and when', async () => {
    const { store } = await provisioned();
    const c = await addClaim(store, { Statement: 'Another fictional claim.', Area: 'Team', OwnerDesk: 'Lead' }, 'Santiago', TODAY);
    await expect(verifyClaim(store, c, 'Santiago', TODAY)).rejects.toBeInstanceOf(TractionError);
    await store.update('TractionClaims', c.id, { EvidenceLink: SP, EvidenceDate: '2026-12-01' });
    const fresh = (await loadClaims(store)).find((x) => x.id === c.id)!;
    await verifyClaim(store, fresh, 'Jay', TODAY);
    const after = (await loadClaims(store)).find((x) => x.id === c.id)!;
    expect(after).toMatchObject({ Status: 'Verified', VerifiedBy: 'Jay', LastVerifiedDate: TODAY });
    const h = await loadHistory(store, c.id);
    expect(h.map((r) => r.ToStatus).sort()).toEqual(['Claimed', 'Verified']);
  });
  it('resets a verified row to Claimed when its statement changes', async () => {
    const { store } = await provisioned();
    const c = await addClaim(store, { Statement: 'Old wording.', Area: 'Team', OwnerDesk: 'Lead' }, 'Santiago', TODAY);
    await store.update('TractionClaims', c.id, { EvidenceLink: SP, EvidenceDate: '2026-12-01' });
    await verifyClaim(store, (await loadClaims(store))[0]!, 'Santiago', TODAY);
    await changeStatement(store, (await loadClaims(store))[0]!, 'New wording.', 'Santiago', TODAY);
    const after = (await loadClaims(store))[0]!;
    expect(after.Status).toBe('Claimed');
    expect(after.VerifiedBy).toBeUndefined();
    expect(after.Statement).toBe('New wording.');
  });
  it('retires a row and keeps it', async () => {
    const { store } = await provisioned();
    const c = await addClaim(store, { Statement: 'Soon retired.', Area: 'Team', OwnerDesk: 'Lead' }, 'Santiago', TODAY);
    await retireClaim(store, c, 'Santiago', TODAY, 'No longer used.');
    expect((await loadClaims(store))[0]!.Status).toBe('Retired');
    expect((await loadHistory(store, c.id)).map((r) => r.ToStatus)).toContain('Retired');
  });
  it('refuses a write when the other founder changed the claim first', async () => {
    const { store, fake } = await provisioned();
    const c = await addClaim(store, { Statement: 'Contested.', Area: 'Team', OwnerDesk: 'Lead' }, 'Santiago', TODAY);
    const loaded = (await loadClaims(store))[0]!;
    fake.touch('TractionClaims', c.id);
    await expect(retireClaim(store, loaded, 'Jay', TODAY, '')).rejects.toThrow(/changed this claim first/);
    expect((await loadClaims(store))[0]!.Status).toBe('Claimed');
  });
  it('stores the review state in Settings', async () => {
    const { store } = await provisioned();
    expect((await loadReview(store)).state).toEqual({ confirmed: {} });
    await saveReview(store, { lastReview: TODAY, confirmed: { Lead: TODAY } });
    const r = await loadReview(store);
    expect(r.state.lastReview).toBe(TODAY);
    await saveReview(store, { lastReview: '2026-12-27', confirmed: {} }, r.itemId);
    expect((await loadReview(store)).state.lastReview).toBe('2026-12-27');
  });
});
