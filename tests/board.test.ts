import { describe, expect, it } from 'vitest';
import type { Task } from '../src/domain/types';
import { archivedDone, boardColumns, checklistProgress, chipsFromQuery, chipsToQuery, columnOf, needsAttention, parseChecklist, thisWeekLoad, THIS_WEEK_TARGET } from '../src/domain/board';

const today = '2026-12-01';
const t = (id: number, o: Partial<Task>): Task => ({ id, Title: `Card ${id}`, Status: 'Backlog', ...o }) as Task;
const none = new Set<never>();

describe('columns', () => {
  it('puts each status in its column and keeps Proposed and Dropped off the board', () => {
    expect(columnOf({ Status: 'Backlog' }, today)).toBe('Backlog');
    expect(columnOf({ Status: 'This week' }, today)).toBe('This week');
    expect(columnOf({ Status: 'In progress' }, today)).toBe('In progress');
    expect(columnOf({ Status: 'Waiting' }, today)).toBe('Waiting');
    expect(columnOf({ Status: 'Proposed' }, today)).toBeUndefined();
    expect(columnOf({ Status: 'Dropped' }, today)).toBeUndefined();
  });
  it('reads legacy Inbox and Next the way the migration will', () => {
    expect(columnOf({ Status: 'Inbox' }, today)).toBe('Backlog');
    expect(columnOf({ Status: 'Next', ThisWeek: true }, today)).toBe('This week');
    expect(columnOf({ Status: 'Next' }, today)).toBe('Backlog');
  });
  it('shows Done only for the last 14 days', () => {
    expect(columnOf({ Status: 'Done', CompletedAt: '2026-11-17T10:00:00Z' }, today)).toBe('Done'); // 14 days ago
    expect(columnOf({ Status: 'Done', CompletedAt: '2026-11-16T10:00:00Z' }, today)).toBeUndefined();
    expect(columnOf({ Status: 'Done' }, today)).toBeUndefined();
  });
  it('shows Proposed cards, in Backlog, only when the Suggested chip is on', () => {
    expect(columnOf({ Status: 'Proposed' }, today, true)).toBe('Backlog');
  });
});

describe('boardColumns', () => {
  const tasks = [
    t(1, { SortKey: 2048 }), t(2, { SortKey: 1024 }), t(3, { Status: 'This week', SortKey: 1024 }),
    t(4, { Status: 'Done', CompletedAt: '2026-11-30T10:00:00Z' }), t(5, { Status: 'Done', CompletedAt: '2026-12-01T10:00:00Z' }),
    t(6, { Status: 'Proposed' }), t(7, { Status: 'Dropped' }),
  ];
  it('orders each column by key and Done by most recently closed', () => {
    const c = boardColumns(tasks, { today, chips: none });
    expect(c.Backlog.map((x) => x.id)).toEqual([2, 1]);
    expect(c['This week'].map((x) => x.id)).toEqual([3]);
    expect(c.Done.map((x) => x.id)).toEqual([5, 4]);
    expect(Object.values(c).flat().map((x) => x.id)).not.toContain(6);
    expect(Object.values(c).flat().map((x) => x.id)).not.toContain(7);
  });
  it('filters by chip, AND across chips', () => {
    const cards = [
      t(1, { WorkstreamId: 1, Kind: 'Decision' }), t(2, { Kind: 'Decision' }), t(3, { WorkstreamId: 1 }),
      t(4, { Status: 'Waiting', WorkstreamId: 1, WaitingOn: 'Example Vendor' }), t(5, { RequestedBy: 'Example Partner', WorkstreamId: 1 }),
      t(6, { Status: 'Proposed' }),
    ];
    const ids = (chips: string[]) => Object.values(boardColumns(cards, { today, chips: new Set(chips) as never })).flat().map((x) => x.id).sort();
    expect(ids(['deciding'])).toEqual([1, 2]);
    expect(ids(['attention'])).toEqual([2]); // only card 2 has no workstream
    expect(ids(['attention', 'deciding'])).toEqual([2]);
    expect(ids(['waitingOn'])).toEqual([4]);
    expect(ids(['waitingOnMe'])).toEqual([5]);
    expect(ids(['suggested'])).toEqual([6]);
  });
  it('searches title and description without regard to case', () => {
    const cards = [t(1, { Title: 'Prepare Summary' }), t(2, { Description: 'summary of tests' }), t(3, { Title: 'Other' })];
    expect(Object.values(boardColumns(cards, { today, chips: none, search: 'SUMMARY' })).flat().map((x) => x.id)).toEqual([1, 2]);
  });
});

describe('needs attention', () => {
  it('flags an open card without a workstream, and a Waiting card that waits on nobody', () => {
    expect(needsAttention({ Status: 'Backlog' })).toBe(true);
    expect(needsAttention({ Status: 'Backlog', WorkstreamId: 3 })).toBe(false);
    expect(needsAttention({ Status: 'Waiting', WorkstreamId: 3 })).toBe(true);
    expect(needsAttention({ Status: 'Waiting', WorkstreamId: 3, WaitingOn: 'Example Vendor' })).toBe(false);
    expect(needsAttention({ Status: 'Done' })).toBe(false);
  });
});

describe('load and archive', () => {
  it('counts This week cards for one founder against the target of 7', () => {
    const cards = [t(1, { Status: 'This week', Owner: 'Santiago' }), t(2, { Status: 'This week', Owner: 'Jay' }), t(3, { Status: 'This week', Owner: 'Both' }), t(4, { Status: 'Next', ThisWeek: true, Owner: 'Santiago' }), t(5, { Status: 'Backlog', Owner: 'Santiago' })];
    expect(thisWeekLoad(cards, 'Santiago')).toBe(3);
    expect(thisWeekLoad(cards, 'Jay')).toBe(2);
    expect(THIS_WEEK_TARGET).toBe(7);
  });
  it('lists Done cards older than the window, newest first', () => {
    const done = [t(1, { Status: 'Done', CompletedAt: '2026-10-01T00:00:00Z' }), t(2, { Status: 'Done', CompletedAt: '2026-11-01T00:00:00Z' }), t(3, { Status: 'Done', CompletedAt: '2026-11-30T00:00:00Z' })];
    expect(archivedDone(done, today).map((x) => x.id)).toEqual([2, 1]);
  });
});

describe('chips in the URL and checklist', () => {
  it('round-trips the chip filters and ignores unknown values', () => {
    expect(chipsToQuery(new Set(['deciding', 'attention']))).toBe('chip=attention,deciding');
    expect(chipsToQuery(new Set())).toBe('');
    expect([...chipsFromQuery('chip=attention,nonsense,deciding')]).toEqual(['attention', 'deciding']);
    expect(chipsFromQuery('').size).toBe(0);
  });
  it('reads checklist progress from the JSON text and tolerates bad data', () => {
    expect(checklistProgress('[{"text":"a","done":true},{"text":"b"},{"text":"c","done":false}]')).toEqual({ done: 1, total: 3 });
    expect(checklistProgress(undefined)).toBeUndefined();
    expect(parseChecklist('not json')).toEqual([]);
    expect(parseChecklist('{"a":1}')).toEqual([]);
  });
});
