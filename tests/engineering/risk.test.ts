import { describe, expect, it } from 'vitest';
import { loadBundle } from '../../src/engineering/load';
import { ACCEPT_TEXT, acceptability, controlsOf, familyOf, hazardsOf, riskCounts } from '../../src/engineering/risk';
import { fixtureFS, memoryFS } from './helpers';

const md = (id: string, type: string, extra = '', links = '') => `---\nid: ${id}\ntype: ${type}\ntitle: ${id} title\nlinks: [${links}]\nstatus: draft\n${extra}---\nBody\n`;

async function withRisks() {
  const base = fixtureFS();
  const g = JSON.parse(base.files['graph.json']!);
  g.schema = 'graph/0.4';
  const add = (id: string, type: string) => g.nodes.push({ id, type, title: id + ' title', file: `trace/${id.toLowerCase()}.md` });
  ['DEMO-H-M1', 'DEMO-H-T1', 'DEMO-H-S1', 'DEMO-H-U1', 'DEMO-H-P1'].forEach((i) => add(i, 'risk'));
  add('DEMO-RC-1', 'risk_control');
  g.gaps.push({ id: 'DEMO-H-U1', reason: 'hazard_unestimated' });
  const f = (s: string, p: string) => `severity: '${s}'\nprobability: '${p}'\nattribution: 'Device/Procedure'\n`;
  return loadBundle(memoryFS({
    ...base.files, 'graph.json': JSON.stringify(g),
    'trace/demo-h-m1.md': md('DEMO-H-M1', 'risk', f('Catastrophic', 'Occasional')),
    'trace/demo-h-t1.md': md('DEMO-H-T1', 'risk', f('Critical', 'Remote')),
    'trace/demo-h-s1.md': md('DEMO-H-S1', 'risk', f('Minor', 'Improbable')),
    'trace/demo-h-u1.md': md('DEMO-H-U1', 'risk'),
    'trace/demo-h-p1.md': md('DEMO-H-P1', 'risk', "attribution: 'Patient-factor'\n"),
    'trace/demo-rc-1.md': md('DEMO-RC-1', 'risk_control', '', 'DEMO-H-M1'),
  }));
}

describe('risk matrix of the Risk Management Plan v0.1 section 6', () => {
  it('follows the plan: catastrophic with occasional is unacceptable, critical with remote is ALARP, minor with improbable is acceptable', () => {
    expect(acceptability('Catastrophic', 'Improbable')).toBe('alarp');
    expect(acceptability('Catastrophic', 'Occasional')).toBe('unacceptable');
    expect(acceptability('Critical', 'Improbable')).toBe('acceptable');
    expect(acceptability('Critical', 'Remote')).toBe('alarp');
    expect(acceptability('Serious', 'Occasional')).toBe('alarp');
    expect(acceptability('Serious', 'Probable')).toBe('unacceptable');
    expect(acceptability('Minor', 'Probable')).toBe('alarp');
    expect(acceptability('Minor', 'Frequent')).toBe('alarp');
    expect(ACCEPT_TEXT.alarp).toBe('ALARP');
  });
  it('reads the family from the hub id', () => {
    expect(familyOf('H-MA3')).toBe('MA');
    expect(familyOf('H-T7')).toBe('T');
    expect(familyOf('DEMO-H-M1')).toBe('');
  });
});

describe('schema 0.4 hazards in a bundle', () => {
  it('loads severity, probability and attribution and counts them', async () => {
    const b = await withRisks();
    expect(b.problems).toEqual([]);
    const hs = hazardsOf(b);
    expect(hs).toHaveLength(5);
    const m1 = hs.find((h) => h.item.id === 'DEMO-H-M1')!;
    expect(m1.severity).toBe('Catastrophic'); expect(m1.accept).toBe('unacceptable');
    const c = riskCounts(hs.map((h) => (h.item.id === 'DEMO-H-P1' ? { ...h, population: true } : h)), b);
    expect(c).toMatchObject({ total: 4, estimated: 3, unacceptable: 1, alarp: 1, acceptable: 1, unestimated: 1, population: 1 });
    expect(controlsOf('DEMO-H-M1', b).map((t) => t.id)).toEqual(['DEMO-RC-1']);
    expect(c.uncontrolled).toBe(3);
  });
  it('rejects a severity that is not on the plan scale', async () => {
    const base = fixtureFS();
    const g = JSON.parse(base.files['graph.json']!);
    g.nodes.push({ id: 'DEMO-H-X', type: 'risk', title: 'x', file: 'trace/demo-h-x.md' });
    const b = await loadBundle(memoryFS({ ...base.files, 'graph.json': JSON.stringify(g), 'trace/demo-h-x.md': md('DEMO-H-X', 'risk', "severity: 'Severe'\n") }));
    expect(b.problems.join(' ')).toContain('demo-h-x.md');
  });
});
