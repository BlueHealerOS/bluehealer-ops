import { describe, expect, it } from 'vitest';
import { ALL_LISTS } from '../src/schema/all';
import { DENY_PATTERN, validateSchema } from '../src/schema/lists';

describe('roadmap tracker schema', () => {
  const ms = ALL_LISTS.find((l) => l.name === 'Milestones')!;
  const hist = ALL_LISTS.find((l) => l.name === 'MilestoneHistory');
  const names = ms.columns.map((c) => c.name);

  it('carries the node fields of requirement 1 on Milestones', () => {
    for (const n of ['ModelId', 'DependsOnSpec', 'DurOptDays', 'DurLikelyDays', 'DurPessDays', 'Certainty', 'EstimateBasis', 'Status', 'ActualStart', 'ActualFinish', 'EvidenceLinks', 'WorkstreamId', 'Owner', 'Wave', 'IsGate']) {
      expect(names, n).toContain(n);
    }
  });

  it('keeps money figures in the two restricted cost lists only', () => {
    for (const l of ALL_LISTS.filter((x) => x.name === 'Milestones' || x.name === 'MilestoneHistory')) {
      for (const c of l.columns) expect(/cost|spend|burn|price/i.test(c.name), `${l.name}.${c.name}`).toBe(false);
    }
    for (const name of ['CostEstimates', 'BurnLines']) {
      const l = ALL_LISTS.find((x) => x.name === name)!;
      expect(l.columns.find((c) => c.name === 'Sensitivity')!.default, name).toBe('restricted');
    }
  });

  it('keeps every earlier value in a history list', () => {
    expect(hist).toBeDefined();
    const h = hist!.columns.map((c) => c.name);
    for (const n of ['MilestoneId', 'Field', 'FromValue', 'ToValue', 'ChangedBy', 'ChangedOn']) expect(h).toContain(n);
  });

  it('still passes the schema rules', () => {
    expect(validateSchema(ALL_LISTS)).toEqual([]);
    expect(names.some((n) => DENY_PATTERN.test(n))).toBe(false);
  });
});
