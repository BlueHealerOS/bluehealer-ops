import { describe, expect, it } from 'vitest';
import type { Task } from '../src/domain/types';
import { archivedDone, boardColumns, checklistProgress, chipsFromQuery, chipsToQuery, columnOf, needsAttention, parseChecklist, boardGroups, groupColumns, statusLabelOf, statusForColumn, thisWeekLoad, THIS_WEEK_TARGET, viewFromQuery, viewToQuery } from '../src/domain/board';

const today = '2026-12-01';
const t = (id: number, o: Partial<Task>): Task => ({ id, Title: `Card ${id}`, Status: 'Backlog', ...o }) as Task;
const none = new Set<never>();

describe('columns', () => {
  it('puts each status in its column and keeps Proposed and Dropped off the board', () => {
    expect(columnOf({ Status: 'Backlog' }, today)).toBe('Backlog');
    expect(columnOf({ Status: 'This week' }, today)).toBe('This week');
    expect(columnOf({ Status: 'In progress' }, today)).toBe('This week'); // older cards without a Horizon
    expect(columnOf({ Status: 'Waiting' }, today)).toBe('This week');
    expect(columnOf({ Status: 'In progress', Horizon: 'Sometime' }, today)).toBe('Sometime'); // status is a label, the column is Horizon
    expect(columnOf({ Status: 'Backlog', Horizon: 'Next week' }, today)).toBe('Next week');
    expect(columnOf({ Status: 'Proposed' }, today)).toBeUndefined();
    expect(columnOf({ Status: 'Dropped' }, today)).toBeUndefined();
  });
  it('reads legacy Inbox and Next the way the migration will', () => {
    expect(columnOf({ Status: 'Inbox' }, today)).toBe('Backlog');
    expect(columnOf({ Status: 'Next', ThisWeek: true }, today)).toBe('This week');
    expect(columnOf({ Status: 'Next' }, today)).toBe('Backlog');
  });
  it('shows Done only for the last 7 days', () => {
    expect(columnOf({ Status: 'Done', CompletedAt: '2026-11-24T10:00:00Z' }, today)).toBe('Done'); // 7 days ago
    expect(columnOf({ Status: 'Done', CompletedAt: '2026-11-23T10:00:00Z' }, today)).toBeUndefined();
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

describe('status label, sort and filter', () => {
  it('reads the status label from Status, and keeps In progress and Waiting when a card changes column', () => {
    expect(statusLabelOf({ Status: 'Backlog' })).toBe('Not started');
    expect(statusLabelOf({ Status: 'Done' })).toBe('Completed');
    expect(statusForColumn('Next week', 'In progress')).toBe('In progress');
    expect(statusForColumn('Next week', 'This week')).toBe('Backlog');
    expect(statusForColumn('This week', 'Backlog')).toBe('This week');
  });
  const cards = [
    t(1, { Title: 'Banana', Priority: 'P2', Owner: 'Jay', DueDate: '2026-12-05', WorkstreamId: 2 }),
    t(2, { Title: 'Apple', Priority: 'P0', Owner: 'Santiago' }),
    t(3, { Title: 'Cherry', Priority: 'P1', Owner: 'Santiago', DueDate: '2026-12-03', Status: 'Waiting', WaitingOn: 'Example Vendor', Horizon: 'Backlog' }),
  ];
  const ids = (o: object) => boardColumns(cards, { today, chips: none, ...o }).Backlog.map((x) => x.id);
  it('sorts a column', () => {
    expect(ids({ sort: 'priority' })).toEqual([2, 3, 1]);
    expect(ids({ sort: 'due' })).toEqual([3, 1, 2]);
    expect(ids({ sort: 'title' })).toEqual([2, 1, 3]);
    expect(ids({ sort: 'owner' })).toEqual([1, 2, 3]);
  });
  it('filters by owner, workstream and status', () => {
    expect(ids({ owner: 'Santiago' })).toEqual([2, 3]);
    expect(ids({ workstream: 2 })).toEqual([1]);
    expect(ids({ status: 'Waiting' })).toEqual([3]);
  });
  it('keeps sort and filters in the URL as values only', () => {
    const v = viewFromQuery('chip=deciding&sort=due&owner=Jay&ws=3&status=Waiting&junk=1');
    expect(v).toMatchObject({ sort: 'due', owner: 'Jay', workstream: 3, status: 'Waiting' });
    expect(viewToQuery(v)).toBe('chip=deciding&sort=due&owner=Jay&ws=3&status=Waiting');
    expect(viewFromQuery('sort=nonsense&owner=Eve').sort).toBe('manual');
    expect(viewFromQuery('sort=nonsense&owner=Eve').owner).toBeUndefined();
  });
});

describe('grouping the board by status and workstream', () => {
  const ws = [{ id: 1, name: 'Fundraising' }, { id: 2, name: 'Hardware' }];
  const cards = [
    t(1, { WorkstreamId: 1 }), t(2, { WorkstreamId: 2, Status: 'In progress' }), t(3, { Status: 'Waiting', WaitingOn: 'Example Vendor' }),
    t(4, { WorkstreamId: 99 }), t(5, { Status: 'Done', CompletedAt: '2026-11-30T10:00:00Z', WorkstreamId: 1 }),
  ];
  const ids = (g: 'status' | 'workstream') => Object.fromEntries(Object.entries(boardGroups(cards, { today, chips: none }, g, ws)).map(([k, v]) => [k, v.map((x) => x.id)]));
  it('has one column per status label, with recent Done cards under Completed', () => {
    expect(groupColumns('status', ws).map((c) => c.label)).toEqual(['Not started', 'In progress', 'Waiting', 'Completed']);
    expect(ids('status')).toEqual({ 'Not started': [1, 4], 'In progress': [2], Waiting: [3], Completed: [5] });
  });
  it('has one column per workstream plus No workstream, and leaves Done cards out', () => {
    expect(groupColumns('workstream', ws).map((c) => c.label)).toEqual(['Fundraising', 'Hardware', 'No workstream']);
    expect(ids('workstream')).toEqual({ '1': [1], '2': [2], none: [3, 4] }); // card 4 names an unknown workstream
  });
  it('applies the same filters in every grouping', () => {
    const g = boardGroups(cards, { today, chips: none, status: 'Waiting' }, 'workstream', ws);
    expect(Object.values(g).flat().map((x) => x.id)).toEqual([3]);
  });
});
