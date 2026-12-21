// Roadmap model runs: file names, parsing, what moved and unsupported dates. Fictional runs only.
import { describe, expect, it } from 'vitest';
import { compareRuns, fmtShift, latestPair, parseRun, runConflicts, runNames, type RunFile } from '../src/domain/roadmapRuns';
import type { MilestoneFull } from '../src/domain/types';

const prev: RunFile = {
  scenario: 'A_fictional',
  nodes: {
    FX_A: { name: 'Fictional A', p50: '2027-02-01', p80: '2027-02-10', slack_wk: 0 },
    FX_B: { name: 'Fictional B', p50: '2027-05-01', p80: '2027-05-20', slack_wk: 0 },
    FX_C: { name: 'Fictional C', p50: '2027-03-01', p80: '2027-03-05', slack_wk: 4 },
    FX_OLD: { name: 'Fictional retired', p80: '2027-04-01', slack_wk: 2 },
  },
  targets: { FX_B: { target: '2027-06-30', probability: 0.9 } },
  cost_k: { to_seed: { p50: 100 } },
  cashout: { p50: '2027-09-01' },
};
const cur: RunFile = {
  scenario: 'A_fictional',
  nodes: {
    FX_A: { name: 'Fictional A', p50: '2027-02-01', p80: '2027-02-12', slack_wk: 0 },
    FX_B: { name: 'Fictional B', p50: '2027-06-01', p80: '2027-06-24', slack_wk: 0 },
    FX_C: { name: 'Fictional C', p50: '2027-03-01', p80: '2027-03-07', slack_wk: 0 },
    FX_NEW: { name: 'Fictional new', p80: '2027-07-01', slack_wk: 1 },
  },
  targets: { FX_B: { target: '2027-06-30', probability: 0.55 } },
  cost_k: { to_seed: { p50: 120 } },
  cashout: { p50: '2027-08-15' },
};

describe('run files', () => {
  it('lists run files newest first and pairs the latest two of a scenario', () => {
    const names = runNames(['2027-01-03-A_fictional.json', 'README.md', '2027-01-10-A_fictional.json', '2027-01-10-B_fictional.json', 'bad.json']);
    expect(names.map((n) => n.name)).toEqual(['2027-01-10-A_fictional.json', '2027-01-10-B_fictional.json', '2027-01-03-A_fictional.json']);
    const { cur: c, prev: p } = latestPair(names, 'A_fictional');
    expect([c?.date, p?.date]).toEqual(['2027-01-10', '2027-01-03']);
    expect(latestPair(names, 'B_fictional').prev).toBeUndefined();
  });

  it('refuses a file that is not a run', () => {
    expect(() => parseRun('not json')).toThrow(/not valid JSON/);
    expect(() => parseRun('{"scenario":"x"}')).toThrow(/no scenario or nodes/);
    expect(parseRun(JSON.stringify(cur)).nodes.FX_A?.p80).toBe('2027-02-12');
  });
});

describe('compareRuns', () => {
  const d = compareRuns(prev, cur);
  it('lists slips of a week or more, critical path changes, new and removed nodes, largest first', () => {
    expect(d.nodes.map((n) => [n.id, n.change, n.p80Shift])).toEqual([
      ['FX_B', 'moved', 35],
      ['FX_C', 'critical', 2],
      ['FX_NEW', 'new', undefined],
      ['FX_OLD', 'removed', undefined],
    ]);
    expect(d.nodes.find((n) => n.id === 'FX_C')).toMatchObject({ critFrom: false, critTo: true });
  });
  it('reports target chances, spend and the cash-out shift', () => {
    expect(d.targets[0]).toMatchObject({ id: 'FX_B', probFrom: 0.9, probTo: 0.55, p80From: '2027-05-20', p80To: '2027-06-24' });
    expect(d.costs).toEqual([{ key: 'to_seed', fromK: 100, toK: 120 }]);
    expect(d.cashout).toEqual({ from: '2027-09-01', to: '2027-08-15', shift: -17 });
  });
  it('lists no moves for a first run', () => {
    expect(compareRuns(undefined, cur).nodes).toEqual([]);
  });
});

describe('runConflicts', () => {
  it('flags open targets before the 80% date and roadmap milestones the run lacks', () => {
    const ms: MilestoneFull[] = [
      { id: 1, Title: 'Fictional B', ModelId: 'FX_B', TargetDate: '2027-06-01T12:00:00Z' },
      { id: 2, Title: 'Fictional A', ModelId: 'FX_A', TargetDate: '2027-03-01T12:00:00Z' },
      { id: 3, Title: 'Fictional later', ModelId: 'FX_LATER' },
      { id: 4, Title: 'Fictional done', ModelId: 'FX_C', TargetDate: '2027-01-01T12:00:00Z', Status: 'done' },
      { id: 5, Title: 'Ordinary fictional milestone', TargetDate: '2027-01-01T12:00:00Z' },
    ];
    expect(runConflicts(ms, cur).map((c) => [c.milestone.id, c.kind, c.days])).toEqual([[1, 'target before P80', 23], [3, 'not in run', undefined]]);
  });
  it('formats shifts', () => { expect([fmtShift(5), fmtShift(-3), fmtShift(undefined)]).toEqual(['+5 d', '-3 d', '']); });
});
