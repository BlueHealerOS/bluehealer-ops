// Roadmap network: forward and backward pass, actual dates, cycles, map levels and the node snapshot. Fictional nodes only.
import { describe, expect, it } from 'vitest';
import { mapLevels, parseDependsOn, planNetwork, snapshotCsv } from '../src/domain/roadmap';
import type { MilestoneFull } from '../src/domain/types';

const node = (id: number, f: Partial<MilestoneFull> = {}): MilestoneFull => ({ id, Title: `Fictional node ${id}`, ModelId: `N${id}`, DurLikelyDays: 10, ...f });

describe('parseDependsOn', () => {
  it('reads finish-to-start and start-to-start references with lags and skips unknown parts', () => {
    expect(parseDependsOn(';1:FS:0;2:SS:14;x:FS:1;3:ZZ:0;')).toEqual([{ id: 1, kind: 'FS', lagDays: 0 }, { id: 2, kind: 'SS', lagDays: 14 }]);
    expect(parseDependsOn(undefined)).toEqual([]);
  });
});

describe('planNetwork', () => {
  const today = '2027-01-04';
  // 1 -> 2 (FS) -> 4 ; 1 -> 3 (SS + 5 days, short) -> 4
  const ms = [
    node(1, { StartDate: '2027-01-04', DurLikelyDays: 20 }),
    node(2, { DependsOnSpec: ';1:FS:0;', DurLikelyDays: 30 }),
    node(3, { DependsOnSpec: ';1:SS:5;', DurLikelyDays: 10 }),
    node(4, { DependsOnSpec: ';2:FS:0;3:FS:7;', DurLikelyDays: 5, IsGate: true }),
  ];

  it('runs the forward pass with FS and SS lags', () => {
    const net = planNetwork(ms, today);
    expect(net.cycle).toBeUndefined();
    expect(net.nodes.get(1)).toMatchObject({ start: '2027-01-04', finish: '2027-01-24', level: 0 });
    expect(net.nodes.get(2)).toMatchObject({ start: '2027-01-24', finish: '2027-02-23', level: 1 });
    expect(net.nodes.get(3)).toMatchObject({ start: '2027-01-09', finish: '2027-01-19', level: 1 });
    expect(net.nodes.get(4)).toMatchObject({ start: '2027-02-23', finish: '2027-02-28', level: 2 });
    expect(net.end).toBe('2027-02-28');
  });

  it('marks the zero-float chain critical and measures float on the short branch', () => {
    const net = planNetwork(ms, today);
    expect([1, 2, 4].map((id) => net.nodes.get(id)!.critical)).toEqual([true, true, true]);
    expect(net.nodes.get(3)).toMatchObject({ critical: false, floatDays: 28 });
  });

  it('uses actual dates and never marks a finished node critical', () => {
    const net = planNetwork([{ ...ms[0]!, ActualStart: '2027-01-02', ActualFinish: '2027-01-30' }, ...ms.slice(1)], today);
    expect(net.nodes.get(1)).toMatchObject({ start: '2027-01-02', finish: '2027-01-30', actual: true, critical: false });
    expect(net.nodes.get(2)!.start).toBe('2027-01-30');
  });

  it('starts a root without dates today and ignores milestones without a model id', () => {
    const net = planNetwork([node(7), { id: 8, Title: 'Ordinary fictional milestone' }], today);
    expect(net.nodes.get(7)!.start).toBe(today);
    expect(net.nodes.has(8)).toBe(false);
  });

  it('reports a cycle instead of a plan', () => {
    const net = planNetwork([node(1, { DependsOnSpec: ';2:FS:0;' }), node(2, { DependsOnSpec: ';1:FS:0;' })], today);
    expect(net.cycle).toBeDefined();
    expect(net.nodes.size).toBe(0);
  });

  it('groups nodes into top-down rows by level', () => {
    const net = planNetwork(ms, today);
    expect(mapLevels(ms, net).map((r) => r.map((m) => m.id))).toEqual([[1], [2, 3], [4]]);
  });
});

describe('snapshotCsv', () => {
  it('writes model ids for dependencies, quotes commas and carries no cost columns', () => {
    const csv = snapshotCsv([node(1, { Title: 'Fictional, quoted' }), node(2, { DependsOnSpec: ';1:FS:7;', IsGate: true })], () => 'Fictional stream');
    const [head, r1, r2] = csv.trim().split('\n');
    expect(head).not.toMatch(/cost|amount|usd/i);
    expect(r1).toContain('"Fictional, quoted"');
    expect(r2).toContain('N1:FS:7');
    expect(r2).toContain(',yes,');
  });
});
