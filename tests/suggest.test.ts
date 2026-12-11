import { describe, expect, it } from 'vitest';
import { suggestFields } from '../src/domain/suggest';
import type { IntakeItem } from '../src/domain/types';

const ctx = {
  today: '2026-12-08', founder: 'Santiago' as const,
  workstreams: [{ id: 1, name: 'Hardware' }, { id: 2, name: 'Fundraising' }],
  milestones: [{ id: 7, Title: 'Fictional prototype build', TargetDate: '2026-12-18', Status: 'on track' as const }, { id: 8, Title: 'Old fictional freeze', TargetDate: '2026-05-01', Status: 'done' as const }],
};
const item = (o: Partial<IntakeItem>): IntakeItem => ({ id: 1, Title: 'x', ...o } as IntakeItem);

describe('suggested card fields', () => {
  it('fills workstream, milestone, date and column from the text', () => {
    const s = suggestFields(item({ Title: 'Review revised supplier quote', Raw: 'Hardware: quote for the fictional prototype build is attached.', RawSource: 'email' }), ctx);
    expect(s).toMatchObject({ owner: 'Santiago', workstreamId: 1, milestoneId: 7, due: '2026-12-18', status: 'Backlog', priority: 'P2', kind: 'Task' });
    expect(s.why).toContain('milestone');
  });
  it('puts a near date in This week and raises priority', () => {
    const s = suggestFields(item({ Title: 'Reply to Dana', ProposalJson: JSON.stringify({ proposalId: 'p1', type: 'task', category: 'task', domain: 'BlueHealer', title: 'Reply to Dana', due: '2026-12-09', rationale: 'r' }) }), ctx);
    expect(s).toMatchObject({ due: '2026-12-09', status: 'This week', priority: 'P1' });
  });
  it('treats a failure as P1 in Backlog, and a choice as a Decision', () => {
    expect(suggestFields(item({ Title: 'Failure: digest did not run', RequestType: 'Failure' }), ctx)).toMatchObject({ title: 'Fix: digest did not run', priority: 'P1', status: 'Backlog' });
    expect(suggestFields(item({ Title: 'Choose fictional supplier' }), ctx).kind).toBe('Decision');
  });
  it('keeps the owner on the row and never matches a finished milestone', () => {
    const s = suggestFields(item({ Title: 'Old fictional freeze follow-up', Owner: 'Jay' }), ctx);
    expect(s.owner).toBe('Jay');
    expect(s.milestoneId).toBeUndefined();
  });
});
