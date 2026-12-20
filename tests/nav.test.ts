import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEWS } from '../src/domain/filters';
import { QUEUES, queueLabel, statusLabel, triageStateLabel } from '../src/ui/nav';

describe('display labels', () => {
  it('shows Suggested for the stored Proposed value and leaves other values alone', () => {
    expect(statusLabel('Proposed')).toBe('Suggested');
    expect(triageStateLabel('Proposed')).toBe('Suggested');
    for (const s of ['New', 'Triaged', 'Registered', 'Matured', 'Parked', 'Accepted', 'Rejected']) expect(triageStateLabel(s)).toBe(s);
    expect(statusLabel('Next')).toBe('Next');
    expect(statusLabel(undefined)).toBe('');
  });
  it('keeps route keys unchanged while renaming labels', () => {
    expect(QUEUES.map((q) => q[0])).toContain('hygiene');
    expect(QUEUES.map((q) => q[0])).toContain('proposed');
    expect(queueLabel('hygiene')).toBe('Needs attention');
    expect(queueLabel('proposed')).toBe('Suggested');
    expect(DEFAULT_VIEWS.find((v) => v.path === '/tasks/proposed')?.name).toBe('Suggested');
  });
});

describe('Traction workspace', () => {
  it('is in the workspace menu and owns its routes', async () => {
    const { WORKSPACES, activeWorkspace, TRACTION_SECTIONS } = await import('../src/ui/nav');
    expect(WORKSPACES.some(([k, , href]) => k === 'traction' && href === '#/traction/flagged')).toBe(true);
    expect(activeWorkspace(['traction', 'all'])).toBe('traction');
    expect(TRACTION_SECTIONS.map((s) => s[0])).toEqual(['flagged', 'all', 'areas', 'changed', 'planned', 'review', 'export']);
  });
});
