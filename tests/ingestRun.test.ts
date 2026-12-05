import { describe, expect, it } from 'vitest';
import { GraphClient, GraphError } from '../src/graph/client';
import { OpsStore } from '../src/graph/store';
import { applyProvision, planProvision } from '../src/provision/provision';
import { ALL_LISTS } from '../src/schema/all';
import { describeReport, LEDGER_PREFIX, MAX_FILES_PER_RUN, runIngest } from '../src/ingest/run';
import { createFakeDrive } from './support/fakeDrive';
import { createFakeGraph } from './support/fakeGraph';

// One client, two fakes: lists go to the list fake, library calls to the drive fake. Invented data only.
const SITE = { siteHostname: 'tenant.example.test', sitePath: '/sites/Ops' };
const LIB = 'Ops Documents';
async function setup(opts: { lists?: typeof ALL_LISTS } = {}) {
  const fake = createFakeGraph();
  const drive = createFakeDrive({ library: LIB });
  const fetchFn: typeof fetch = (input, init) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    return /^(\/v1\.0)?\/(drives\/|sites\/[^/]+\/drives$)/.test(u.pathname) ? drive.fetchFn(input, init) : fake.fetchFn(input, init);
  };
  const client = new GraphClient({ getToken: async () => 't', fetchFn, sleep: async () => {} });
  const store = new OpsStore(client, SITE);
  await applyProvision(client, await planProvision(client, await store.siteId(), opts.lists ?? ALL_LISTS));
  store.invalidate();
  const run = () => runIngest({ store, client, site: SITE, library: LIB, now: () => new Date('2026-12-06T23:00:00Z') });
  const rows = (list: string) => fake.state.lists.find((l) => l.displayName === list)!.items.map((i) => ({ id: i.id, ...i.fields }) as Record<string, unknown> & { id: number });
  return { fake, drive, store, client, run, rows };
}
const task = (o: Record<string, unknown> = {}) => ({ proposalId: 'p1', type: 'task', category: 'task', domain: 'BlueHealer', title: 'Draft the outline', rationale: 'Asked for.', outcome: 'An outline.', doneWhen: 'Read.', firstAction: 'Copy headings.', owner: 'Santiago', estimateMinutes: 30, ...o });
const v2 = (...proposals: unknown[]) => JSON.stringify({ schemaVersion: 2, generated: '2026-12-05T23:00:00Z', proposals });
const P = (n: string) => `routine/proposals/${n}`;

describe('runIngest', () => {
  it('creates Intake rows from a file and records the file', async () => {
    const e = await setup();
    e.drive.put(P('proposals-20261205T230000Z.json'), v2(task(), task({ proposalId: 'p2', title: 'Order the parts' })));
    const r = await e.run();
    expect(r).toMatchObject({ status: 'ok', filesSeen: 1, filesRead: 1, counts: { created: 2 } });
    expect(e.rows('Intake')).toHaveLength(2);
    expect(e.rows('Intake')[0]).toMatchObject({ Title: 'Draft the outline', TriageState: 'Proposed', RawSource: 'routine find', ProposalFile: 'proposals-20261205T230000Z.json' });
    const ledger = e.rows('Settings').filter((s) => String(s.Key).startsWith(LEDGER_PREFIX));
    expect(ledger).toHaveLength(1);
    expect(JSON.parse(String(ledger[0]!.ValueJson))).toMatchObject({ status: 'ok', counts: { created: 2 } });
  });

  it('does nothing the second time: the file is recorded', async () => {
    const e = await setup();
    e.drive.put(P('proposals-a.json'), v2(task()));
    await e.run();
    const reads = () => e.drive.state.requests.filter((q) => q.path.endsWith('proposals-a.json:/content')).length;
    const before = reads();
    const again = await e.run();
    expect(again.status).toBe('nothing-new');
    expect(reads()).toBe(before);
    expect(e.rows('Intake')).toHaveLength(1);
  });

  it('does not duplicate rows when a file is replaced by one with the same proposal ids', async () => {
    const e = await setup();
    e.drive.put(P('proposals-a.json'), 'not json');
    await e.run();
    e.drive.put(P('proposals-a.json'), v2(task()));
    const r = await e.run();
    expect(r.counts.created).toBe(1);
    e.drive.put(P('proposals-b.json'), v2(task()));
    const r2 = await e.run();
    expect(r2.counts).toMatchObject({ created: 0, skipped: { alreadyIngested: 1 } });
    expect(e.rows('Intake')).toHaveLength(1);
  });

  it('records an invalid file once, with a reason and no file text, and retries it only when it changes', async () => {
    const e = await setup();
    e.drive.put(P('proposals-bad.json'), '{"schemaVersion":3,"note":"Avery Placeholder asked for $500"}');
    const r = await e.run();
    expect(r).toMatchObject({ status: 'ok', filesInvalid: 1 });
    expect(JSON.stringify(r)).not.toMatch(/Avery|\$500/);
    expect(e.rows('Intake')).toHaveLength(0);
    const reads = () => e.drive.state.requests.filter((q) => q.path.endsWith('proposals-bad.json:/content')).length;
    const n = reads();
    await e.run();
    expect(reads()).toBe(n); // unchanged file, not read again
    e.drive.put(P('proposals-bad.json'), v2(task()));
    const fixed = await e.run();
    expect(fixed.counts.created).toBe(1);
    expect(e.rows('Settings').filter((s) => s.Key === `${LEDGER_PREFIX}proposals-bad.json`)).toHaveLength(1); // one row per file
  });

  it('reads only routine/proposals, only matching names, oldest first, and writes nothing to the library', async () => {
    const e = await setup();
    e.drive.put(P('proposals-2.json'), v2(task({ proposalId: 'b' })));
    e.drive.put(P('proposals-1.json'), v2(task({ proposalId: 'a' })));
    e.drive.put(P('notes.txt'), 'ignore');
    e.drive.put('routine/export-2026-12-05.json', '{}');
    e.drive.put('09 Pitch and Investors/plan.json', '{}');
    await e.run();
    const lib = e.drive.state.requests.filter((q) => q.path.startsWith('/v1.0/drives/'));
    expect(lib.length).toBeGreaterThan(0);
    expect(lib.every((q) => q.method === 'GET')).toBe(true);
    expect(lib.every((q) => q.path.includes('routine/proposals'))).toBe(true);
    const order = lib.filter((q) => q.path.endsWith(':/content')).map((q) => /(proposals-[^/:]+\.json):\/content$/.exec(q.path)![1]);
    expect(order).toEqual(['proposals-1.json', 'proposals-2.json']);
  });

  it('does nothing when the proposals folder does not exist', async () => {
    const e = await setup();
    expect(await e.run()).toMatchObject({ status: 'nothing-new', filesSeen: 0 });
  });

  it('writes nothing and says why when the lifecycle columns are not applied yet', async () => {
    const old = ALL_LISTS.map((l) => l.name !== 'Intake' ? l : { ...l, columns: l.columns.filter((c) => c.name !== 'ProposalId') });
    const e = await setup({ lists: old });
    e.drive.put(P('proposals-a.json'), v2(task()));
    const r = await e.run();
    expect(r.status).toBe('columns-missing');
    expect(describeReport(r)).toMatch(/ProposalId column/);
    expect(e.drive.state.requests.filter((q) => q.path.startsWith('/v1.0/drives/') && q.path.includes('proposals-a.json'))).toHaveLength(0);
    expect(e.rows('Intake')).toHaveLength(0);
    expect(e.rows('Settings')).toHaveLength(0);
  });

  it('fills blanks on the row a proposal targets and leaves what a founder wrote', async () => {
    const e = await setup();
    const id = e.fake.seed('Intake', { Title: 'Captured link', Raw: 'https://example.com/a', TriageState: 'New', RawSource: 'quick add', Rationale: 'Founder note.' });
    e.drive.put(P('proposals-a.json'), v2(task({ intakeId: id })));
    const r = await e.run();
    expect(r.counts).toMatchObject({ updated: 1, created: 0 });
    expect(e.rows('Intake')[0]).toMatchObject({ Title: 'Captured link', Raw: 'https://example.com/a', Rationale: 'Founder note.', Category: 'task', ProposalId: 'p1', TriageState: 'Proposed' });
  });

  it('never moves a row a founder rejected, and suppresses its key', async () => {
    const e = await setup();
    const key = `u:${'c'.repeat(32)}`;
    const id = e.fake.seed('Intake', { Title: 'Old find', TriageState: 'Rejected', DedupeKey: key, RawSource: 'routine find' });
    const other = e.fake.seed('Intake', { Title: 'Captured', TriageState: 'Rejected', RawSource: 'quick add' });
    e.drive.put(P('proposals-a.json'), v2(task({ proposalId: 'x', dedupeKey: key }), task({ proposalId: 'y', intakeId: other })));
    const r = await e.run();
    expect(r.counts.skipped.suppressed).toBe(1);
    expect(e.rows('Intake').find((i) => i.id === id)!.TriageState).toBe('Rejected');
    expect(e.rows('Intake').find((i) => i.id === other)!.TriageState).toBe('Rejected');
  });

  it('flags a task as Looks done once, and never closes it', async () => {
    const e = await setup();
    const t = e.fake.seed('Tasks', { Title: 'Send the agenda', Status: 'In progress', Owner: 'Santiago' });
    e.drive.put(P('proposals-a.json'), v2({ proposalId: 'd1', type: 'looks done', category: 'task', domain: 'BlueHealer', title: 'Send the agenda', taskId: t, rationale: 'Sent.' }));
    await e.run();
    expect(e.rows('Tasks')[0]).toMatchObject({ LooksDone: true, Status: 'In progress' });
    expect(e.rows('Tasks')[0]).not.toHaveProperty('ClosedBy');
  });

  it('keeps stubs free of content and counts personal items', async () => {
    const e = await setup();
    e.drive.put(P('proposals-a.json'), v2({ proposalId: 's', domain: 'JHU', date: '2026-12-01', handle: 'h-1' }, { domain: 'personal', note: 'private' }));
    const r = await e.run();
    expect(r.counts).toMatchObject({ created: 1, personal: 1 });
    expect(JSON.stringify(e.rows('Intake'))).not.toMatch(/private/);
    expect(e.rows('Intake')[0]).toMatchObject({ Title: 'JHU item', Domain: 'JHU', Rationale: 'Handle h-1' });
  });

  it('leaves a file unrecorded when a write fails, and the retry creates nothing twice', async () => {
    const e = await setup();
    e.drive.put(P('proposals-a.json'), v2(task(), task({ proposalId: 'p2', title: 'Order parts' })));
    let failNext = 1;
    const real = e.client.batch.bind(e.client);
    e.client.batch = (async (reqs: Parameters<typeof real>[0]) => {
      const res = await real(reqs);
      if (failNext-- > 0) res[1] = { ...res[1]!, status: 500, body: null };
      return res;
    }) as typeof e.client.batch;
    const first = await e.run();
    expect(first.status).toBe('error');
    expect(e.rows('Settings').filter((s) => String(s.Key).startsWith(LEDGER_PREFIX))).toHaveLength(0);
    const rowsAfterFirst = e.rows('Intake').length;
    expect(rowsAfterFirst).toBe(2); // the fake wrote both; the second reported failure, so a retry must not add a third
    const second = await e.run();
    expect(e.rows('Intake')).toHaveLength(rowsAfterFirst);
    expect(second.counts.created).toBe(0);
  });

  it(`reads at most ${MAX_FILES_PER_RUN} files per run`, async () => {
    const e = await setup();
    for (let i = 0; i < MAX_FILES_PER_RUN + 2; i++) e.drive.put(P(`proposals-${String(i).padStart(3, '0')}.json`), v2(task({ proposalId: `id${i}` })));
    const r = await e.run();
    expect(r).toMatchObject({ filesRead: MAX_FILES_PER_RUN, filesLeftForNextRun: 2 });
    expect((await e.run()).counts.created).toBe(2);
  });

  it('describes a report in one line without file text', async () => {
    const e = await setup();
    e.drive.put(P('proposals-a.json'), v2(task()));
    expect(describeReport(await e.run())).toBe('Proposals checked: 1 new.');
    expect(describeReport(await e.run())).toBe('No new proposals.');
  });
});

describe('existingFields', () => {
  it('keeps lookup fields, keeps Title, and drops columns that do not exist', async () => {
    const e = await setup();
    const out = await e.store.existingFields('Tasks', { Title: 't', MilestoneLookupId: 3, NoSuchColumn: 1, Status: 'Inbox' });
    expect(out).toEqual({ Title: 't', MilestoneLookupId: 3, Status: 'Inbox' });
  });
});

describe('errors', () => {
  it('surfaces a library that cannot be found', async () => {
    const e = await setup();
    await expect(runIngest({ store: e.store, client: e.client, site: SITE, library: 'Missing library' })).rejects.toThrow(/not found/);
    expect(GraphError).toBeDefined();
  });
});
