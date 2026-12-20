import { describe, expect, it } from 'vitest';
import { byArea, changedSince, countsByStatus, effectiveStatus, evidenceLinkProblem, flagged, isFlagged, isInvalidVerified, plannedByDate, statementChangeFields, verifiedCsv, verifyProblem } from '../src/traction/rules';
import type { TractionClaim } from '../src/traction/types';

const TODAY = '2026-12-20';
const SP = 'https://bluehealer.sharepoint.com/sites/BlueHealer/Shared%20Documents/doc.pdf';
const row = (o: Partial<TractionClaim>): TractionClaim => ({ id: 1, Area: 'Product', Statement: 'A fictional claim.', Status: 'Claimed', ...o });
const verified = (o: Partial<TractionClaim> = {}) => row({ Status: 'Verified', EvidenceLink: SP, EvidenceDate: '2026-12-01', VerifiedBy: 'Santiago', LastVerifiedDate: '2026-12-10', ...o });

describe('traction status rules', () => {
  it('reads Verified as Stale after 90 days without a re-check', () => {
    expect(effectiveStatus(verified({ LastVerifiedDate: '2026-09-21' }), TODAY)).toBe('Verified'); // exactly 90 days
    expect(effectiveStatus(verified({ LastVerifiedDate: '2026-09-20' }), TODAY)).toBe('Stale'); // 91 days
  });
  it('flags only Claimed or Stale rows that are in use', () => {
    expect(isFlagged(row({ InUse: true }), TODAY)).toBe(true);
    expect(isFlagged(row({ InUse: false }), TODAY)).toBe(false);
    expect(isFlagged(verified({ InUse: true }), TODAY)).toBe(false);
    expect(isFlagged(verified({ InUse: true, LastVerifiedDate: '2026-01-01' }), TODAY)).toBe(true);
    expect(flagged([row({ id: 1, InUse: true }), row({ id: 2, InUse: true, Status: 'Retired' })], TODAY).map((c) => c.id)).toEqual([1]);
  });
  it('refuses to verify without an acceptable evidence link and date', () => {
    expect(verifyProblem(row({}))).toMatch(/evidence link/);
    expect(verifyProblem(row({ EvidenceLink: SP }))).toMatch(/date/);
    expect(verifyProblem(row({ EvidenceLink: SP, EvidenceDate: '2026-12-01' }))).toBeNull();
    expect(verifyProblem(row({ Status: 'Planned', EvidenceLink: SP, EvidenceDate: '2026-12-01' }))).toMatch(/milestone/);
    expect(verifyProblem(row({ Status: 'Retired' }))).toMatch(/retired/);
  });
  it('accepts only the BlueHealer sites and the hub as evidence', () => {
    expect(evidenceLinkProblem(SP)).toBeNull();
    expect(evidenceLinkProblem('https://bluehealer.sharepoint.com/sites/BlueHealerOps/Documents/x.pdf')).toBeNull();
    expect(evidenceLinkProblem('https://github.com/BlueHealerOS/bluehealer-hub/blob/main/domains/lead/CURRENT.md')).toBeNull();
    expect(evidenceLinkProblem('https://bluehealer-my.sharepoint.com/personal/someone/Documents/x.pdf')).toMatch(/personal OneDrive/);
    expect(evidenceLinkProblem('https://bluehealer.sharepoint.com/sites/Other/x.pdf')).toMatch(/BlueHealer/);
    expect(evidenceLinkProblem('http://bluehealer.sharepoint.com/sites/BlueHealer/x')).toMatch(/https/);
    expect(evidenceLinkProblem('not a link')).toMatch(/web address/);
  });
  it('marks a stored Verified row without evidence, date or verifier as invalid', () => {
    expect(isInvalidVerified(verified())).toBe(false);
    expect(isInvalidVerified(verified({ VerifiedBy: undefined }))).toBe(true);
    expect(isInvalidVerified(verified({ EvidenceLink: undefined }))).toBe(true);
    expect(isInvalidVerified(row({}))).toBe(false);
  });
  it('resets a changed statement to Claimed and clears the verification', () => {
    expect(statementChangeFields('New wording.', TODAY)).toEqual({ Statement: 'New wording.', StatementChangedDate: TODAY, Status: 'Claimed', LastVerifiedDate: null, VerifiedBy: null });
  });
});

describe('traction views', () => {
  const rows = [row({ id: 1, Area: 'Team' }), row({ id: 2, Area: 'Product', Status: 'Planned', TargetDate: '2028-01-15' }), row({ id: 3, Area: 'Product', Status: 'Planned', TargetDate: '2027-09-01' }), row({ id: 4, Status: 'Planned' })];
  it('orders Planned rows by date, undated last', () => { expect(plannedByDate(rows).map((c) => c.id)).toEqual([3, 2, 4]); });
  it('groups by area in name order', () => { expect(byArea(rows).map(([a]) => a)).toEqual(['Product', 'Team']); });
  it('lists rows changed after the last review, or all rows before the first review', () => {
    const r = [row({ id: 1, _modified: '2026-12-12T10:00:00Z' }), row({ id: 2, _modified: '2026-12-14T10:00:00Z' })];
    expect(changedSince(r, '2026-12-13').map((c) => c.id)).toEqual([2]);
    expect(changedSince(r, undefined)).toHaveLength(2);
  });
  it('counts by status with Stale computed', () => {
    const n = countsByStatus([row({ InUse: true }), verified(), verified({ LastVerifiedDate: '2026-01-01', InUse: true }), row({ Status: 'Planned' })], TODAY);
    expect(n).toMatchObject({ Claimed: 1, Verified: 1, Stale: 1, Planned: 1, flagged: 2 });
  });
});

describe('verified export', () => {
  it('keeps Verified, unrestricted, valid rows only', () => {
    const { csv, count } = verifiedCsv([verified({ id: 1 }), verified({ id: 2, Sensitivity: 'restricted' }), row({ id: 3 }), verified({ id: 4, VerifiedBy: undefined }), verified({ id: 5, LastVerifiedDate: '2026-01-01' })], TODAY);
    expect(count).toBe(1);
    expect(csv).toContain('T-001');
    expect(csv).not.toContain('T-002');
    expect(csv.split('\r\n')[0]).toBe('"ID","Area","Statement","Evidence","Evidence date","Owner desk","Last verified","Verified by"');
  });
  it('quotes cells and defuses spreadsheet formulas', () => {
    const { csv } = verifiedCsv([verified({ Statement: '=HYPERLINK("x")' })], TODAY);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
