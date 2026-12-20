import { describe, expect, it } from 'vitest';
import { depSpec, parseDeps, planRoadmapImport } from '../src/domain/roadmapImport';

// Fictional roadmap: three activities, one gate.
const HEAD = 'ModelId,Title,Workstream,Owner,Party,Kind,Phase,DependsOnSpec,NotBefore,DurOptDays,DurLikelyDays,DurPessDays,Certainty,EstimateBasis,SourceKeys,NextAction,Status,StartDate,TargetDate,BaselineDate,P80Date,Wave,IsGate,CritToSubmit,SlackWeeks';
const ROWS = [
  'X_BUILD,Fictional prototype build,Hardware,Santiago,Santiago; Example Vendor,activity,1,,,7,14,28,medium,Example quote,EST,Ask the vendor,not started,2027-01-04,2027-01-20,2027-01-20,2027-02-10,Detailed,no,0.5,0',
  'X_TEST,Fictional bench test,Hardware,Both,Santiago; Jay,activity,1,;X_BUILD:FS:0;,,14,21,42,low,Assumption,EST,,not started,2027-01-20,2027-02-15,2027-02-15,2027-03-20,Detailed,no,0.5,0',
  'X_GATE,Gate: fictional freeze,Design,Jay,Jay,milestone,1,;X_TEST:FS:0;X_BUILD:SS:14;,,0,0,7,low,Derived,EST,,not started,2027-02-15,2027-02-20,2027-02-20,2027-03-30,Range,yes,1,0',
];
const CSV = [HEAD, ...ROWS].join('\n');
const ACT = 'id,cost_lo,cost_ml,cost_hi,basis\nX_BUILD,10,20,40,"Example quote of $20K"\nX_TEST,0,5,10,Assumption\nX_GATE,0,0,0,Derived';
const BURN = 'id,label,phase,from_node,from_edge,to_node,to_edge,monthly_lo,monthly_ml,monthly_hi,basis\nB_X,Fictional running costs,1,START,start,X_GATE,finish,5,8,12,Assumption';
const empty = { milestones: [], costs: [], burn: [], workstreams: [{ id: 7, name: 'Hardware' }] };

describe('roadmap import planner', () => {
  it('plans creates, a missing workstream, costs and burn on an empty store', () => {
    const p = planRoadmapImport({ milestonesCsv: CSV, activitiesCsv: ACT, burnCsv: BURN, current: empty });
    expect(p.problems).toEqual([]);
    expect(p.workstreamsToCreate).toEqual(['Design']);
    expect(p.report['milestones to create']).toBe(3);
    expect(p.report.gates).toBe(1);
    expect(p.report['cost rows to create']).toBe(3);
    expect(p.report['burn lines to create']).toBe(1);
    const b = p.milestones.find((m) => m.modelId === 'X_BUILD')!;
    expect(b.fields).toMatchObject({ ModelId: 'X_BUILD', WorkstreamId: 7, DurLikelyDays: 14, Certainty: 'medium', Wave: 'Detailed', IsGate: false, BaselineDate: '2027-01-20' });
    expect(p.costs[0]!.fields).toMatchObject({ CostLikelyK: 20, Sensitivity: 'restricted' });
  });

  it('keeps founder edits and logs every model-field change with its earlier value', () => {
    const current = { ...empty, workstreams: [{ id: 7, name: 'Hardware' }, { id: 8, name: 'Design' }], milestones: [
      { id: 1, ModelId: 'X_BUILD', Title: 'Renamed by a founder', Status: 'on track', TargetDate: '2027-01-30', DurOptDays: 7, DurLikelyDays: 10, DurPessDays: 28, Certainty: 'low', EstimateBasis: 'Example quote', Wave: 'Detailed', IsGate: false, WorkstreamId: 7, DependsOnSpec: '' },
    ] };
    const p = planRoadmapImport({ milestonesCsv: CSV, current });
    const b = p.milestones.find((m) => m.modelId === 'X_BUILD')!;
    expect(b.id).toBe(1);
    expect(b.fields.Title).toBeUndefined();
    expect(b.fields.Status).toBeUndefined();
    expect(b.fields.TargetDate).toBeUndefined();
    expect(b.changes).toEqual([{ field: 'DurLikelyDays', from: '10', to: '14' }, { field: 'Certainty', from: 'low', to: 'medium' }]);
  });

  it('plans nothing on a second run with the same file', () => {
    const p1 = planRoadmapImport({ milestonesCsv: CSV, current: { ...empty, workstreams: [{ id: 7, name: 'Hardware' }, { id: 8, name: 'Design' }] } });
    let n = 10;
    const ids = new Map(p1.milestones.map((m) => [m.modelId, n++]));
    const milestones = p1.milestones.map((m) => ({ id: ids.get(m.modelId)!, ...m.fields, DependsOnSpec: depSpec(m.deps, (x) => ids.get(x)) } as never));
    const p2 = planRoadmapImport({ milestonesCsv: CSV, current: { ...empty, workstreams: [{ id: 7, name: 'Hardware' }, { id: 8, name: 'Design' }], milestones } });
    expect(p2.report['milestones to create']).toBe(0);
    expect(p2.report['milestones to update']).toBe(0);
    expect(p2.report['milestones unchanged']).toBe(3);
  });

  it('refuses unknown dependencies, cycles and bad certainty', () => {
    const bad = [HEAD, ROWS[0]!.replace(',,,7,14', ',;X_GATE:FS:0;,,7,14'), ROWS[1]!.replace(',low,', ',unsure,'), ROWS[2]!, 'X_LONE,Lonely,Design,Jay,Jay,activity,1,;NOPE:FS:0;,,1,2,3,low,,,,,,,,,Range,no,0,0'].join('\n');
    const p = planRoadmapImport({ milestonesCsv: bad, current: empty });
    expect(p.problems.join(' ')).toMatch(/cycle/i);
    expect(p.problems.join(' ')).toMatch(/NOPE, which is not in the file/);
    expect(p.problems.join(' ')).toMatch(/Certainty must be/);
  });

  it('reads dependency specs with type and lag', () => {
    expect(parseDeps(';A:FS:0;B:SS:14;')).toEqual([{ modelId: 'A', kind: 'FS', lagDays: 0 }, { modelId: 'B', kind: 'SS', lagDays: 14 }]);
    expect(() => parseDeps(';A:XX:0;')).toThrow();
  });
});
