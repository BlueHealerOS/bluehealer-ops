import { describe, expect, it } from 'vitest';
import { diffBundles } from '../../src/engineering/compare';
import type { Bundle, TraceItem } from '../../src/engineering/types';

const t = (id: string, links: string[], type: TraceItem['type'] = 'part', title = id, body = ''): TraceItem => ({ id, type, title, links, status: 'draft', body, file: `trace/${id}.md` });
const mk = (trace: TraceItem[], gaps: { id: string; reason: 'constraint_violated' | 'part_unmapped' }[] = []): Bundle => ({
  manifest: { schema: 'manifest/0.1', bundle_id: 'x', title: 'x', classification: 'private', created: '', files: [] }, trace, reviews: [], problems: [],
  graph: { schema: 'graph/0.3', generated: '', nodes: [], edges: [], gaps },
});

describe('diffBundles', () => {
  const before = mk([t('DO-1', [], 'design_output'), t('PT-1', ['DO-1'], 'part', 'Pin 1.5', 'dia 1.5'), t('VER-1', ['DO-1'], 'verification'), t('PT-2', ['DO-1']), t('C-1', [], 'constraint')], [{ id: 'C-1', reason: 'constraint_violated' }]);
  const after = mk([t('DO-1', [], 'design_output'), t('PT-1', ['DO-1'], 'part', 'Pin 2.0', 'dia 2.0'), t('VER-1', ['DO-1'], 'verification'), t('PT-3', ['DO-1']), t('C-1', [], 'constraint')]);
  const d = diffBundles(before, after);
  it('lists added, removed and changed items by id', () => {
    expect(d.added.map((x) => x.id)).toEqual(['PT-3']);
    expect(d.removed.map((x) => x.id)).toEqual(['PT-2']);
    expect(d.changed).toEqual([{ id: 'PT-1', title: 'Pin 2.0', type: 'part', fields: ['title', 'body'] }]);
  });
  it('reports a gap that was fixed', () => {
    expect(d.gaps).toEqual([{ id: 'C-1', from: 'constraint_violated', to: null }]);
  });
  it('asks to re-check the requirement and its verification, not the touched items', () => {
    expect(d.recheck.map((x) => x.id).sort()).toEqual(['DO-1', 'VER-1']);
  });
  it('is empty when nothing differs', () => {
    expect(diffBundles(after, after)).toEqual({ added: [], removed: [], changed: [], gaps: [], recheck: [] });
  });
});
