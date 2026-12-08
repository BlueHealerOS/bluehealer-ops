import { describe, expect, it } from 'vitest';
import { childrenOf, countsOf, evidenceOf, gapMap, rootsOf } from '../../src/engineering/status';
import type { Bundle, TraceItem } from '../../src/engineering/types';

const t = (id: string, links: string[], status: 'draft' | 'approved' = 'draft', type: TraceItem['type'] = 'part'): TraceItem => ({ id, type, title: id, links, status, body: '', file: `trace/${id}.md` });
const items = [t('DI-1', [], 'approved', 'design_input'), t('DO-1', ['DI-1']), t('PT-1', ['DO-1']), t('C-1', ['DI-1'], 'draft', 'constraint')];
const bundle = {
  manifest: { schema: 'manifest/0.1', bundle_id: 'x', title: 'x', classification: 'private', created: '', files: [] }, trace: items, problems: [],
  reviews: [{ id: 'R-1', status: 'open' }, { id: 'R-2', status: 'resolved' }] as Bundle['reviews'],
  graph: { schema: 'graph/0.3', generated: '', nodes: [], edges: [], gaps: [{ id: 'C-1', reason: 'constraint_violated' }, { id: 'PT-1', reason: 'part_unmapped' }] },
} as Bundle;

describe('engineering status helpers', () => {
  it('finds roots and children by upward links', () => {
    expect(rootsOf(items).map((i) => i.id)).toEqual(['DI-1']);
    expect(childrenOf('DI-1', items).map((i) => i.id)).toEqual(['DO-1', 'C-1']);
  });
  it('reads evidence from gaps first, then draft status', () => {
    const g = gapMap(bundle);
    expect(evidenceOf(items[3]!, g)).toBe('gap');
    expect(evidenceOf(items[1]!, g)).toBe('attention');
    expect(evidenceOf(items[0]!, g)).toBe('ok');
  });
  it('counts gaps, violated constraints and open reviews', () => {
    expect(countsOf(bundle)).toEqual({ items: 4, drafts: 3, gaps: 2, violated: 1, reviews: 1, parts: 2 });
  });
});
