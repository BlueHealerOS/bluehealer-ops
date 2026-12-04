import { describe, expect, it } from 'vitest';
import { GraphClient, GraphError } from '../../src/graph/client';
import { ConflictError, GraphFS, resolveLibrary } from '../../src/engineering/graphfs';
import { loadBundle } from '../../src/engineering/load';
import { CHANGED_MESSAGE, setChecked } from '../../src/engineering/reviewStore';
import { createFakeDrive } from '../support/fakeDrive';
import { fixtureFS } from './helpers';

const site = { siteHostname: 'tenant.example.test', sitePath: '/sites/Ops' };
function setup(init: Parameters<typeof createFakeDrive>[0] = {}) {
  const drive = createFakeDrive(init);
  const sleeps: number[] = [];
  const client = new GraphClient({ getToken: async () => 't', fetchFn: drive.fetchFn, sleep: async (ms) => { sleeps.push(ms); } });
  const fs = new GraphFS({ client, ...site, libraryName: 'Engineering Bundles', bundle: 'b1' });
  return { drive, client, fs, sleeps };
}
const P = (rel: string) => `bundles/b1/${rel}`;

describe('GraphFS reads', () => {
  it('lists sorted names, hides dot files, and returns [] for a missing folder', async () => {
    const { drive, fs } = setup();
    drive.put(P('trace/b.md'), 'b'); drive.put(P('trace/a.md'), 'a'); drive.put(P('trace/.hidden'), 'x'); drive.put(P('manifest.json'), '{}');
    expect(await fs.list('trace')).toEqual(['a.md', 'b.md']);
    expect(await fs.list('')).toEqual(['manifest.json', 'trace']);
    expect(await fs.list('review')).toEqual([]);
  });
  it('follows paging', async () => {
    const { drive, fs } = setup({ pageSize: 2 });
    for (let i = 1; i <= 5; i++) drive.put(P(`trace/t${i}.md`), String(i));
    expect(await fs.list('trace')).toHaveLength(5);
  });
  it('reads text and binary content, and throws for a missing file', async () => {
    const { drive, fs } = setup();
    drive.put(P('graph.json'), '{"a":1}'); drive.put(P('models/m.glb'), new Uint8Array([1, 2, 3, 4]).buffer);
    expect(await fs.readText('graph.json')).toBe('{"a":1}');
    expect(new Uint8Array(await fs.readBytes('models/m.glb'))).toEqual(new Uint8Array([1, 2, 3, 4]));
    await expect(fs.readText('nope.json')).rejects.toThrow(/not found/);
  });
  it('reports lastModified, or null when the file is missing', async () => {
    const { drive, fs } = setup();
    drive.put(P('manifest.json'), '{}');
    expect(typeof (await fs.lastModified('manifest.json'))).toBe('number');
    expect(await fs.lastModified('absent.json')).toBeNull();
  });
  it('encodes unusual names and rejects parent paths', async () => {
    const { drive, fs } = setup();
    drive.put(P('trace/a b#1.md'), 'x');
    expect(await fs.readText('trace/a b#1.md')).toBe('x');
    await expect(fs.readText('../other/x.md')).rejects.toThrow(/invalid path/);
  });
  it('does not fetch content again while the eTag is unchanged, and does after another writer changes it', async () => {
    const { drive, fs } = setup();
    drive.put(P('graph.json'), 'one');
    const contentGets = () => drive.state.requests.filter((r) => r.path.endsWith(':/content') && r.method === 'GET').length;
    await fs.list(''); await fs.readText('graph.json'); await fs.readText('graph.json');
    expect(contentGets()).toBe(1);
    drive.put(P('graph.json'), 'two'); fs.refresh();
    expect(await fs.readText('graph.json')).toBe('two');
    expect(contentGets()).toBe(2);
  });
  it('finds the library by name and fails clearly when it does not exist', async () => {
    const { client } = setup();
    expect(await resolveLibrary(client, site, 'Engineering Bundles')).toBe('drive-1');
    await expect(resolveLibrary(client, site, 'No Such Library')).rejects.toThrow(/was not found/);
  });
});

describe('GraphFS writes', () => {
  it('creates a new file guarded by conflictBehavior=fail and never sends If-None-Match', async () => {
    const { drive, fs } = setup();
    await fs.writeText('review/R-0001.json', '{"rev":1}');
    expect(drive.files.get(P('review/R-0001.json'))?.text).toBe('{"rev":1}');
    const put = drive.state.requests.find((r) => r.method === 'PUT')!;
    expect(put.query).toContain('conflictBehavior=fail');
    expect(drive.state.requests.every((r) => !('if-none-match' in r.headers))).toBe(true);
  });
  it('refuses to create over a file it has not seen (409 becomes ConflictError)', async () => {
    const { drive, fs } = setup();
    drive.put(P('review/R-0001.json'), 'theirs');
    await expect(fs.writeText('review/R-0001.json', 'mine')).rejects.toBeInstanceOf(ConflictError);
    expect(drive.files.get(P('review/R-0001.json'))?.text).toBe('theirs');
  });
  it('replaces a file it has read with If-Match, and keeps tracking the new eTag', async () => {
    const { drive, fs } = setup();
    drive.put(P('review/R-0001.json'), 'v1');
    await fs.readText('review/R-0001.json');
    await fs.writeText('review/R-0001.json', 'v2');
    await fs.writeText('review/R-0001.json', 'v3');
    expect(drive.files.get(P('review/R-0001.json'))?.text).toBe('v3');
    const puts = drive.state.requests.filter((r) => r.method === 'PUT');
    expect(puts.every((r) => r.headers['if-match'])).toBe(true);
    expect(await fs.readText('review/R-0001.json')).toBe('v3');
  });
  it('throws ConflictError and writes nothing when another writer saved first (412)', async () => {
    const { drive, fs } = setup();
    drive.put(P('review/R-0001.json'), 'v1');
    await fs.readText('review/R-0001.json');
    drive.put(P('review/R-0001.json'), 'claude was here');
    await expect(fs.writeText('review/R-0001.json', 'mine')).rejects.toBeInstanceOf(ConflictError);
    expect(drive.files.get(P('review/R-0001.json'))?.text).toBe('claude was here');
  });
  it('treats a file deleted since it was read as a conflict', async () => {
    const { drive, fs } = setup();
    drive.put(P('review/R-0001.json'), 'v1');
    await fs.readText('review/R-0001.json');
    drive.files.delete(P('review/R-0001.json'));
    await expect(fs.writeText('review/R-0001.json', 'mine')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('GraphFS throttling', () => {
  it('retries once on 429 and honours Retry-After', async () => {
    const { drive, fs, sleeps } = setup({ throttleNext: 1 });
    drive.put(P('graph.json'), 'x');
    // site resolution is the first request and is the one throttled
    expect(await fs.readText('graph.json')).toBe('x');
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(1000);
  });
  it('surfaces a second 429 as a GraphError instead of retrying again', async () => {
    const { drive, fs } = setup({ throttleNext: 2 });
    drive.put(P('graph.json'), 'x');
    const e = await fs.readText('graph.json').catch((x) => x);
    expect(e).toBeInstanceOf(GraphError);
    expect(e).toMatchObject({ status: 429 });
  });
});

describe('GraphFS model file reads', () => {
  const bytes = new Uint8Array(5 * 1024 * 1024).map((_, i) => i % 251).buffer; // above the 4 MB simple-upload limit; reads are a plain GET
  it('reads a file larger than 4 MB with one content GET', async () => {
    const { drive, fs } = setup();
    drive.put(P('models/big.glb'), bytes);
    const got = await fs.readBytes('models/big.glb');
    expect(got.byteLength).toBe(bytes.byteLength);
    expect(drive.state.requests.filter((r) => r.path.endsWith(':/content') && r.method === 'GET')).toHaveLength(1);
  });
  it('retries a throttled model read up to three times with Retry-After, then succeeds', async () => {
    const { drive, fs, sleeps } = setup();
    drive.put(P('models/m.glb'), new Uint8Array([1, 2]).buffer);
    await fs.list('models'); drive.state.throttleNext = 3; // the library is already resolved when a model is opened
    expect(new Uint8Array(await fs.readBytes('models/m.glb'))).toEqual(new Uint8Array([1, 2]));
    expect(sleeps).toHaveLength(3);
  });
  it('gives up after the third retry with the 429 status', async () => {
    const { drive, fs } = setup();
    drive.put(P('models/m.glb'), new Uint8Array([1]).buffer);
    await fs.list('models'); drive.state.throttleNext = 4;
    await expect(fs.readBytes('models/m.glb')).rejects.toMatchObject({ status: 429 });
  });
  it('keeps a missing file as a not-found error', async () => {
    const { fs } = setup();
    await expect(fs.readBytes('models/none.glb')).rejects.toThrow(/not found/);
  });
});

describe('GraphFS with the review store and the bundle loader', () => {
  const load = (files: Record<string, string>) => {
    const t = setup();
    for (const [k, v] of Object.entries(files)) t.drive.put(P(k), v);
    return t;
  };
  it('loads a bundle through the same loader as a local folder', async () => {
    const t = load(fixtureFS().files);
    const b = await loadBundle(t.fs);
    expect(b.manifest.bundle_id).toBe('dummy-bracket');
    expect(b.reviews.length).toBeGreaterThan(0);
    expect(b.problems).toEqual([]);
  });
  it('reports "changed" (not an exception) when the file changed between the re-read and the write', async () => {
    const t = load(fixtureFS().files);
    const item = (await loadBundle(t.fs)).reviews[0]!;
    // another writer saves after the store's last re-read but before its write
    const orig = t.fs.readText.bind(t.fs); let reads = 0;
    t.fs.readText = async (p: string) => {
      const v = await orig(p);
      if (p === 'review/R-0001.json' && ++reads === 2) t.drive.put(P(p), v.replace('"checked": true', '"checked": false') + ' ');
      return v;
    };
    const res = await setChecked(t.fs, item, !item.checked);
    expect(res).toEqual({ ok: false, reason: 'changed', message: CHANGED_MESSAGE });
  });
});
