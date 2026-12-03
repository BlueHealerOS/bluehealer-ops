import { describe, expect, it } from 'vitest';
import { GraphClient } from '../../src/graph/client';
import { GraphFS, listBundles } from '../../src/engineering/graphfs';
import { DeltaWatcher } from '../../src/engineering/delta';
import { createFakeDrive } from '../support/fakeDrive';

const site = { siteHostname: 'tenant.example.test', sitePath: '/sites/Ops' };
const LIB = 'Engineering Bundles';
function setup(bundle = 'b1') {
  const drive = createFakeDrive();
  const client = new GraphClient({ getToken: async () => 't', fetchFn: drive.fetchFn, sleep: async () => {} });
  const fs = new GraphFS({ client, ...site, libraryName: LIB, bundle });
  return { drive, client, fs, watcher: new DeltaWatcher(client, fs) };
}

describe('listBundles', () => {
  it('returns the sorted bundle folders, ignores loose files and dot folders, and [] when bundles/ is missing', async () => {
    const { drive, client } = setup();
    expect(await listBundles(client, site, LIB)).toEqual([]);
    drive.put('bundles/slice16/manifest.json', '{}'); drive.put('bundles/alpha/manifest.json', '{}'); drive.put('bundles/.hidden/x', 'x'); drive.put('bundles/note.txt', 'x');
    drive.put('workspace/state.json', '{}');
    expect(await listBundles(client, site, LIB)).toEqual(['alpha', 'slice16']);
  });
});

describe('DeltaWatcher', () => {
  it('sets a baseline on the first poll and reports nothing', async () => {
    const { drive, watcher } = setup();
    drive.put('bundles/b1/graph.json', '{}');
    expect(await watcher.poll()).toEqual([]);
    expect(await watcher.poll()).toEqual([]);
  });

  it('reports watched files changed outside this tab, once, as bundle-relative paths', async () => {
    const { drive, fs, watcher } = setup();
    drive.put('bundles/b1/graph.json', '{}'); drive.put('bundles/b1/review/R-0001.json', '{}');
    await fs.list(''); await fs.list('review');
    await watcher.poll();
    drive.put('bundles/b1/review/R-0001.json', '{"rev":2}'); drive.put('bundles/b1/review/R-0002.json', '{}'); drive.put('bundles/b1/notes.txt', 'x');
    expect(await watcher.poll()).toEqual(['review/R-0001.json', 'review/R-0002.json']);
    expect(await watcher.poll()).toEqual([]);
  });

  it('ignores other bundles and files the tab does not watch', async () => {
    const { drive, watcher } = setup();
    await watcher.poll();
    drive.put('bundles/other/graph.json', '{}'); drive.put('bundles/b1/calcs/c-001.json', '{}'); drive.put('workspace/state.json', '{}');
    expect(await watcher.poll()).toEqual([]);
  });

  it('ignores this tab\'s own writes by eTag', async () => {
    const { drive, fs, watcher } = setup();
    drive.put('bundles/b1/review/R-0001.json', '{}');
    await fs.list('review');
    await watcher.poll();
    await fs.writeText('review/R-0001.json', '{"rev":2}');
    expect(await watcher.poll()).toEqual([]);
  });

  it('matches by item id when the feed omits the parent path, and reports a deleted file', async () => {
    const { drive, fs, watcher } = setup();
    drive.put('bundles/b1/review/R-0001.json', '{}');
    await fs.list('review');
    await watcher.poll();
    drive.state.omitParentPath = true;
    drive.put('bundles/b1/review/R-0001.json', '{"rev":2}');
    expect(await watcher.poll()).toEqual(['review/R-0001.json']);
    drive.drop('bundles/b1/review/R-0001.json');
    expect(await watcher.poll()).toEqual(['review/R-0001.json']);
  });
});
