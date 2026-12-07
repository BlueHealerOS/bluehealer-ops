import { describe, expect, it } from 'vitest';
import { loadBundle, modelFiles, stepFiles } from '../../src/engineering/load';
import { parseFrontMatter } from '../../src/engineering/frontmatter';
import { BundleError } from '../../src/engineering/validate';
import { fixtureFS, memoryFS } from './helpers';

describe('loadBundle with the dummy bracket fixture', () => {
  it('loads manifest, trace, graph and review items', async () => {
    const b = await loadBundle(fixtureFS());
    expect(b.problems).toEqual([]);
    expect(b.manifest.bundle_id).toBe('dummy-bracket');
    expect(b.manifest.classification).toBe('public-fixture');
    expect(b.trace).toHaveLength(12);
    expect(b.reviews.map((r) => r.id)).toEqual(['R-0001', 'R-0002']);
    expect(b.graph?.gaps).toEqual([{ id: 'DEMO-DO-002', reason: 'no_verification' }]);
    expect(modelFiles(b)).toEqual(['models/bracket.glb']);
  });
  it('uses only DEMO prefixes', async () => {
    const b = await loadBundle(fixtureFS());
    for (const t of b.trace) expect(t.id.startsWith('DEMO-')).toBe(true);
  });
});

describe('model and STEP file lists', () => {
  it('lists GLB display meshes and STEP files separately', async () => {
    const base = fixtureFS();
    const m = JSON.parse(base.files['manifest.json']!);
    const e = m.files[0];
    m.files = [e, { ...e, path: 'models/b.glb' }, { ...e, path: 'models/Assembly.STEP', kind: 'doc' }, { ...e, path: 'models/part.stp', kind: 'model' }];
    const b = await loadBundle(memoryFS({ ...base.files, 'manifest.json': JSON.stringify(m) }));
    expect(modelFiles(b)).toEqual(['models/bracket.glb', 'models/b.glb']);
    expect(stepFiles(b)).toEqual(['models/Assembly.STEP', 'models/part.stp']);
  });
});

describe('versions and validation', () => {
  const base = fixtureFS();
  it('refuses an unknown major version with a clear message', async () => {
    const files = { ...base.files, 'manifest.json': base.files['manifest.json']!.replace('manifest/0.1', 'manifest/1.0') };
    await expect(loadBundle(memoryFS(files))).rejects.toThrow('This app reads version 0.x');
    await expect(loadBundle(memoryFS(files))).rejects.toBeInstanceOf(BundleError);
  });
  it('accepts a newer minor version', async () => {
    const files = { ...base.files, 'manifest.json': base.files['manifest.json']!.replace('manifest/0.1', 'manifest/0.2') };
    await expect(loadBundle(memoryFS(files))).resolves.toBeTruthy();
  });
  it('explains a folder without a manifest', async () => {
    await expect(loadBundle(memoryFS({}))).rejects.toThrow('no manifest.json');
  });
  it('reports a bad review file and still loads the rest', async () => {
    const files = { ...base.files, 'review/R-0001.json': '{"schema":"review/1.0"}' };
    const b = await loadBundle(memoryFS(files));
    expect(b.reviews.map((r) => r.id)).toEqual(['R-0002']);
    expect(b.problems[0]).toContain('review version 1.0');
  });
  it('reports a trace file that breaks the schema', async () => {
    const files = { ...base.files, 'trace/demo-x.md': '---\nid: DEMO-X-1\ntype: nonsense\ntitle: x\nlinks: []\nstatus: draft\n---\n' };
    const b = await loadBundle(memoryFS(files));
    expect(b.trace).toHaveLength(12);
    expect(b.problems.join(' ')).toContain('trace schema');
  });
});

describe('front matter', () => {
  it('reads plain, quoted and list values', () => {
    const { meta, body } = parseFrontMatter("---\nid: A-1\ntitle: 'It''s: fine'\nlinks: [X-1, \"Y-2\"]\nempty: []\n---\nBody text\n");
    expect(meta).toEqual({ id: 'A-1', title: "It's: fine", links: ['X-1', 'Y-2'], empty: [] });
    expect(body).toBe('Body text\n');
  });
  it('rejects anything outside the supported subset', () => {
    expect(() => parseFrontMatter('no front matter')).toThrow('missing front matter');
    expect(() => parseFrontMatter('---\nid: A\n')).toThrow('not closed');
    expect(() => parseFrontMatter('---\n  nested: x\n---\n')).toThrow('unsupported');
  });
  it('keeps markup in the body as plain text', () => {
    const { body } = parseFrontMatter('---\nid: A\n---\n<img src=x onerror=alert(1)>\n');
    expect(body).toContain('<img');
  });
});

describe('trace schema 0.2', () => {
  const base = fixtureFS();
  it('loads assumption and glossary items and ids that contain a dot', async () => {
    const b = await loadBundle(base);
    expect(b.problems).toEqual([]);
    const byId = new Map(b.trace.map((t) => [t.id, t]));
    expect(byId.get('DEMO-AS-1.1')?.type).toBe('assumption');
    expect(byId.get('DEMO-GL-1')?.type).toBe('glossary');
    expect(b.graph?.nodes.map((n) => n.id)).toContain('DEMO-AS-1.1');
    expect(b.graph?.edges).toContainEqual({ from: 'DEMO-DI-001', to: 'DEMO-AS-1.1', type: 'traces_to' });
  });
  it('still rejects an id with a space, a lower-case letter or a leading dot', async () => {
    for (const id of ['DEMO AS-1', 'demo-as-1', '.DEMO-AS-1']) {
      const files = { ...base.files, 'trace/demo-bad.md': `---\nid: ${id}\ntype: assumption\ntitle: x\nlinks: []\nstatus: draft\n---\n` };
      const b = await loadBundle(memoryFS(files));
      expect(b.problems.join(' ')).toContain('trace schema');
    }
  });
});

describe('graph.json is optional for a bundle that lists a model', () => {
  const base = fixtureFS();
  const noGraph = Object.fromEntries(Object.entries(base.files).filter(([k]) => k !== 'graph.json'));
  it('opens a models-only bundle without a problem', async () => {
    const b = await loadBundle(memoryFS(noGraph));
    expect(b.graph).toBeNull();
    expect(b.problems).toEqual([]);
    expect(modelFiles(b)).toEqual(['models/bracket.glb']);
  });
  it('still reports a missing graph when no model is listed (trace bundles unchanged)', async () => {
    const m = JSON.parse(base.files['manifest.json']!);
    m.files = m.files.filter((f: { path: string }) => !f.path.endsWith('.glb'));
    const b = await loadBundle(memoryFS({ ...noGraph, 'manifest.json': JSON.stringify(m) }));
    expect(b.problems.length).toBeGreaterThan(0);
  });
  it('still reports a graph.json that is present but invalid', async () => {
    const b = await loadBundle(memoryFS({ ...noGraph, 'graph.json': '{not json' }));
    expect(b.problems.join(' ')).toContain('graph.json is not valid JSON');
  });
});

describe('schema 0.3 register-layer types', () => {
  it('accepts part and constraint items and the new gap reasons', async () => {
    const base = fixtureFS();
    const g = JSON.parse(base.files['graph.json']!);
    g.schema = 'graph/0.3';
    g.nodes.push({ id: 'DEMO-PT-1', type: 'part', title: 'Demo part', file: 'trace/DEMO-PT-1.md' }, { id: 'DEMO-C-1', type: 'constraint', title: 'Demo constraint', file: 'trace/DEMO-C-1.md' });
    g.gaps.push({ id: 'DEMO-PT-1', reason: 'part_unmapped' }, { id: 'DEMO-C-1', reason: 'constraint_violated' });
    const md = (id: string, type: string) => `---\nid: ${id}\ntype: ${type}\ntitle: Demo\nlinks: []\nstatus: draft\n---\nBody\n`;
    const b = await loadBundle(memoryFS({ ...base.files, 'graph.json': JSON.stringify(g), 'trace/DEMO-PT-1.md': md('DEMO-PT-1', 'part'), 'trace/DEMO-C-1.md': md('DEMO-C-1', 'constraint') }));
    expect(b.problems).toEqual([]);
    expect(b.graph?.gaps.map((x) => x.reason)).toContain('constraint_violated');
  });
});
