import { describe, expect, it } from 'vitest';
import { FIXTURE_SNAPSHOT, fixtureSource } from '../src/company/fixtures';
import { reviewState } from '../src/company/review';
import { COMPANY_SECTIONS, WORKSPACES, activeWorkspace } from '../src/ui/nav';
import { companyEnabled } from '../src/company/flag';

describe('company view', () => {
  it('is off by default: no menu item and no active workspace', () => {
    expect(companyEnabled).toBe(false);
    expect(WORKSPACES.some(([k]) => k === 'company')).toBe(false);
    expect(activeWorkspace(['company', 'home'])).toBeNull();
  });
  it('lists the three sections', () => {
    expect(COMPANY_SECTIONS.map((s) => s[0])).toEqual(['home', 'current', 'commissions']);
  });
  it('classifies review state', () => {
    expect(reviewState({ lastVerified: null, reviewDue: null }, '2026-12-11')).toBe('not started');
    expect(reviewState({ lastVerified: '2026-12-01', reviewDue: '2026-12-10' }, '2026-12-11')).toBe('overdue');
    expect(reviewState({ lastVerified: '2026-12-01', reviewDue: '2026-12-24' }, '2026-12-11')).toBe('current');
  });
  it('serves only fictional fixtures through the source interface', async () => {
    const s = await fixtureSource.load();
    expect(s).toBe(FIXTURE_SNAPSHOT);
    expect(s.commissions.every((c) => c.id.includes('SAM'))).toBe(true);
  });
});
