import { describe, expect, it } from 'vitest';
import { ALL_LISTS } from '../src/schema/all';
import { TRACTION_AREAS, TRACTION_STATUS } from '../src/schema/choices';

describe('traction tracker schema', () => {
  const claims = ALL_LISTS.find((l) => l.name === 'TractionClaims');
  const history = ALL_LISTS.find((l) => l.name === 'TractionHistory');

  it('provisions both lists', () => {
    expect(claims).toBeDefined();
    expect(history).toBeDefined();
  });

  it('carries the 13 areas and five statuses of the baseline requirements', () => {
    expect(TRACTION_AREAS).toHaveLength(13);
    expect([...TRACTION_STATUS].sort()).toEqual(['Claimed', 'Planned', 'Retired', 'Stale', 'Verified']);
  });

  it('has every field of requirement 1', () => {
    const names = claims!.columns.map((c) => c.name);
    for (const n of ['Area', 'Statement', 'Status', 'EvidenceLink', 'EvidenceDate', 'OwnerDesk', 'LastVerifiedDate', 'VerifiedBy', 'WhereUsed', 'MilestoneId', 'Sensitivity', 'Note']) {
      expect(names, n).toContain(n);
    }
  });

  it('links a claim to a milestone by item ID, not free text', () => {
    expect(claims!.columns.find((c) => c.name === 'MilestoneId')!.type).toBe('number');
    expect(claims!.columns.some((c) => c.name === 'Milestone')).toBe(false);
  });

  it('defaults a new claim to Claimed, never Verified', () => {
    expect(claims!.columns.find((c) => c.name === 'Status')!.default).toBe('Claimed');
  });

  it('records who and when for each change', () => {
    const names = history!.columns.map((c) => c.name);
    for (const n of ['ClaimId', 'FromStatus', 'ToStatus', 'ChangedBy', 'ChangedOn']) expect(names).toContain(n);
  });
});
