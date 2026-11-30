import { describe, expect, it } from 'vitest';
import { addWorkingDays, parseQuickAdd, TITLE_MAX, type QuickAddContext } from '../src/domain/quickAdd';

// Thursday 2026-11-26, America/New_York. Names and workstreams are invented test fixtures.
const ctx: QuickAddContext = {
  today: '2026-11-26',
  founder: 'Santiago',
  workstreams: [{ id: 1, name: 'Fundraising' }, { id: 2, name: 'Hardware' }, { id: 3, name: 'Regulatory' }, { id: 4, name: 'Workspace and AI' }],
  people: [{ id: 7, name: 'Avery Placeholder' }],
};

type Row = [line: string, want: { title: string; owner?: string; workstream?: string; due?: string; kind?: string; wait?: string; reminder?: string; warning?: string }];
const rows: Row[] = [
  ['Reply to Avery @jay #fundraising fri', { title: 'Reply to Avery', owner: 'Jay', workstream: 'Fundraising', due: '2026-11-27' }],
  ['Draft test protocol', { title: 'Draft test protocol', owner: 'Santiago' }],
  ['Book vendor call tomorrow #hardware', { title: 'Book vendor call', workstream: 'Hardware', due: '2026-11-27' }],
  ['Review budget notes @both nov 30', { title: 'Review budget notes', owner: 'Both', due: '2026-11-30' }],
  ['Send agenda @santiago #regulatory mon', { title: 'Send agenda', owner: 'Santiago', workstream: 'Regulatory', due: '2026-11-30' }],
  ['Prepare slides !decision #fundraising', { title: 'Prepare slides', workstream: 'Fundraising', kind: 'Decision' }],
  ['Chase quote wait:"Example Vendor" #hardware', { title: 'Chase quote', workstream: 'Hardware', wait: 'Example Vendor' }],
  ['Fix login typo #workspace', { title: 'Fix login typo', workstream: 'Workspace and AI' }],
  ['Avery Placeholder in december', { title: 'Avery Placeholder', due: '2026-12-01', reminder: 'Avery Placeholder' }],
  ['Pay invoice #unknown', { title: 'Pay invoice #unknown', warning: 'No workstream called unknown' }],
  ['Email Jay about Q1 @jay', { title: 'Email Jay about Q1', owner: 'Jay' }],
  ['Ship build 12/3', { title: 'Ship build', due: '2026-12-03' }],
  ['Plan trip dec 3 @me', { title: 'Plan trip', owner: 'Santiago', due: '2026-12-03' }],
  ['Meet at 3pm friday', { title: 'Meet at 3pm', due: '2026-11-27' }],
  ['Follow up @jay @santiago', { title: 'Follow up', owner: 'Both' }],
  ['Order parts next week', { title: 'Order parts', due: '2026-11-30' }],
  ['Write summary today', { title: 'Write summary', due: '2026-11-26' }],
  ['Review draft in 3 days', { title: 'Review draft', due: '2026-11-29' }],
  ['Renew licence 2027-01-15 #regulatory', { title: 'Renew licence', workstream: 'Regulatory', due: '2027-01-15' }],
  ['Email avery@example.com @jay', { title: 'Email avery@example.com', owner: 'Jay' }],
];

describe('quick add: the 20 lines of the plan', () => {
  it.each(rows)('%s', (line, want) => {
    const r = parseQuickAdd(line, ctx);
    expect(r.ok).toBe(true);
    expect(r.title).toBe(want.title);
    expect(r.owner).toBe(want.owner ?? 'Santiago');
    expect(r.workstream?.name).toBe(want.workstream);
    expect(r.due).toBe(want.due);
    expect(r.kind).toBe(want.kind ?? 'Task');
    expect(r.wait?.who).toBe(want.wait);
    expect(r.reminder?.person.name).toBe(want.reminder);
    if (want.warning) expect(r.chips.some((c) => c.kind === 'warning' && c.label === want.warning)).toBe(true);
    else expect(r.chips.some((c) => c.kind === 'warning')).toBe(false);
  });
});

describe('quick add: edge cases', () => {
  it('rejects a line with no words (nothing is created)', () => {
    expect(parseQuickAdd('   ', ctx).ok).toBe(false);
    expect(parseQuickAdd('', ctx).ok).toBe(false);
    expect(parseQuickAdd('@jay #hardware fri', ctx).ok).toBe(false); // only tokens, no title
  });

  it('cuts a long title at 250 characters and says so', () => {
    const r = parseQuickAdd('x'.repeat(300), ctx);
    expect(r.title).toHaveLength(TITLE_MAX);
    expect(r.chips.some((c) => c.kind === 'warning' && c.label.includes('250'))).toBe(true);
  });

  it('puts the owner as the signed-in founder when the owner is Jay', () => {
    expect(parseQuickAdd('Draft note @me', { ...ctx, founder: 'Jay' }).owner).toBe('Jay');
    expect(parseQuickAdd('Draft note', { ...ctx, founder: 'Jay' }).owner).toBe('Jay');
  });

  it('keeps an unknown @name in the title and an unknown owner never blocks saving', () => {
    const r = parseQuickAdd('Call @kenny about samples', ctx);
    expect(r.title).toBe('Call @kenny about samples');
    expect(r.owner).toBe('Santiago');
  });

  it('reads a weekday as the next such day, never today', () => {
    expect(parseQuickAdd('Review thu', ctx).due).toBe('2026-12-03');
    expect(parseQuickAdd('Review Friday', ctx).due).toBe('2026-11-27');
    expect(parseQuickAdd('Review sun', ctx).due).toBe('2026-11-29');
  });

  it('does not take a weekday word at the start of a title for a date', () => {
    const r = parseQuickAdd('Sun exposure study', ctx);
    expect(r.title).toBe('Sun exposure study');
    expect(r.due).toBeUndefined();
  });

  it('uses the next year for a day that has passed, and ignores an impossible date', () => {
    expect(parseQuickAdd('Plan jan 5', ctx).due).toBe('2027-01-05');
    expect(parseQuickAdd('Plan 2/30', ctx)).toMatchObject({ due: undefined, title: 'Plan 2/30' });
    expect(parseQuickAdd('Plan 2026-02-30', ctx).due).toBeUndefined();
  });

  it('first date wins; a second date stays in the title', () => {
    const r = parseQuickAdd('Send draft tomorrow or fri', ctx);
    expect(r.due).toBe('2026-11-27');
    expect(r.title).toBe('Send draft or fri');
  });

  it('is case-insensitive for tokens and workstream prefixes', () => {
    const r = parseQuickAdd('Draft plan @JAY #HARD !DECISION TOMORROW', ctx);
    expect(r).toMatchObject({ title: 'Draft plan', owner: 'Jay', kind: 'Decision', due: '2026-11-27' });
    expect(r.workstream?.name).toBe('Hardware');
  });

  it('reports an ambiguous workstream prefix instead of guessing', () => {
    const r = parseQuickAdd('Draft plan #r', { ...ctx, workstreams: [{ id: 1, name: 'Regulatory' }, { id: 2, name: 'Reimbursement' }] });
    expect(r.workstream).toBeUndefined();
    expect(r.title).toBe('Draft plan #r');
    expect(r.chips.some((c) => c.kind === 'warning' && c.label.includes('Several workstreams'))).toBe(true);
  });

  it('prefers an exact workstream name over a longer one that starts with it', () => {
    const r = parseQuickAdd('Draft plan #hardware', { ...ctx, workstreams: [{ id: 1, name: 'Hardware' }, { id: 2, name: 'Hardware testing' }] });
    expect(r.workstream?.id).toBe(1);
  });

  it('puts a removed chip back into the title', () => {
    const r = parseQuickAdd('Reply to Avery @jay fri', ctx, new Set(['owner', 'due']));
    expect(r.title).toBe('Reply to Avery @jay fri');
    expect(r.owner).toBe('Santiago');
    expect(r.due).toBeUndefined();
  });

  it('offers a reminder only when there is a name and no action word', () => {
    expect(parseQuickAdd('Avery Placeholder', ctx).reminder?.person.name).toBe('Avery Placeholder');
    expect(parseQuickAdd('Call Avery Placeholder', ctx).reminder).toBeUndefined();
    expect(parseQuickAdd('Draft agenda', ctx).reminder).toBeUndefined();
  });

  it('counts five working days for the Waiting dialog default, skipping weekends', () => {
    expect(addWorkingDays('2026-11-26', 5)).toBe('2026-12-03'); // Thu to the next Thu
    expect(addWorkingDays('2026-11-27', 1)).toBe('2026-11-30'); // Fri to Mon
    expect(addWorkingDays('2026-11-28', 1)).toBe('2026-11-30'); // Sat to Mon
  });
});
