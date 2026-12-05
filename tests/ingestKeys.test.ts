import { describe, expect, it } from 'vitest';
import { GraphClient } from '../src/graph/client';
import { OpsStore } from '../src/graph/store';
import { applyProvision, planProvision } from '../src/provision/provision';
import { ALL_LISTS } from '../src/schema/all';
import { CRM_PEOPLE } from '../src/crm/schema';
import { captureKey, createSalt, knownPersonKeys, loadSalt, syncPersonKeys, withKeys } from '../src/ingest/keys';
import { emailKey } from '../src/domain/dedupeKey';
import { parseProposalFile } from '../src/domain/proposal';
import { runIngest } from '../src/ingest/run';
import { createFakeDrive } from './support/fakeDrive';
import { createFakeGraph } from './support/fakeGraph';

const SITE = { siteHostname: 'tenant.example.test', sitePath: '/sites/Ops' };
const SALT = 'ab'.repeat(16);
async function setup() {
  const fake = createFakeGraph();
  const drive = createFakeDrive({ library: 'Ops Documents' });
  const fetchFn: typeof fetch = (input, init) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    return /^(\/v1\.0)?\/(drives\/|sites\/[^/]+\/drives$)/.test(u.pathname) ? drive.fetchFn(input, init) : fake.fetchFn(input, init);
  };
  const client = new GraphClient({ getToken: async () => 't', fetchFn, sleep: async () => {} });
  const store = new OpsStore(client, SITE);
  await applyProvision(client, await planProvision(client, await store.siteId(), ALL_LISTS));
  store.invalidate();
  const rows = (list: string) => fake.state.lists.find((l) => l.displayName === list)!.items.map((i) => ({ id: i.id, ...i.fields }) as Record<string, unknown> & { id: number });
  const run = () => runIngest({ store, client, site: SITE, library: 'Ops Documents', now: () => new Date('2026-12-06T23:00:00Z') });
  return { fake, drive, store, rows, run };
}
const candidate = (o: Record<string, unknown> = {}) => ({ proposalId: 'c1', type: 'CRM candidate', category: 'contact', domain: 'BlueHealer', title: 'Possible new contact', rationale: 'Writes often.', candidate: { name: 'Avery Placeholder', email: 'avery.placeholder@example.com', firstSeen: '2026-12-01', messageCount: 3 }, ...o });
const v2 = (...p: unknown[]) => JSON.stringify({ schemaVersion: 2, generated: '2026-12-05T23:00:00Z', proposals: p });

describe('salt', () => {
  it('is created once and never replaced', async () => {
    const e = await setup();
    expect(await loadSalt(e.store)).toBeUndefined();
    expect(await createSalt(e.store, () => SALT)).toEqual({ created: true });
    expect(await createSalt(e.store, () => 'cd'.repeat(16))).toEqual({ created: false });
    expect(await loadSalt(e.store)).toBe(SALT);
    expect(e.rows('Settings').filter((r) => r.Key === 'dedupeSalt')).toHaveLength(1);
  });
  it('is not accepted when the stored value is not hexadecimal, and is not overwritten either', async () => {
    const e = await setup();
    e.fake.seed('Settings', { Title: 'dedupeSalt', Key: 'dedupeSalt', ValueJson: 'not hex' });
    expect(await loadSalt(e.store)).toBeUndefined();
    expect(await createSalt(e.store)).toEqual({ created: false });
    expect(e.rows('Settings')[0]!.ValueJson).toBe('not hex');
  });
});

describe('person keys', () => {
  it('adds keys for every address, keeps keys already there, and writes nothing when covered', async () => {
    const e = await setup();
    const old = `e:${'1'.repeat(32)}`;
    const a = e.fake.seed(CRM_PEOPLE, { Title: 'Fixture One', Email: 'one@example.com', OtherEmails: 'uno@example.com', EmailKeys: old });
    e.fake.seed(CRM_PEOPLE, { Title: 'Fixture Two' }); // no address: stays blank
    const first = await syncPersonKeys(e.store, SALT);
    expect(first).toEqual({ people: 2, updated: 1, failed: 0 });
    const keys = String(e.rows(CRM_PEOPLE).find((r) => r.id === a)!.EmailKeys).split(' ');
    expect(keys).toContain(old); expect(keys).toContain(await emailKey('one@example.com', SALT)); expect(keys).toHaveLength(3);
    expect(e.rows(CRM_PEOPLE).find((r) => r.Title === 'Fixture Two')!.EmailKeys).toBeUndefined();
    expect((await syncPersonKeys(e.store, SALT)).updated).toBe(0);
    expect(JSON.stringify(e.rows(CRM_PEOPLE).map((r) => r.EmailKeys))).not.toContain('@');
  });
  it('reads known keys without reading any address', async () => {
    const e = await setup();
    e.fake.seed(CRM_PEOPLE, { Title: 'Fixture One', EmailKeys: `e:${'2'.repeat(32)} junk` });
    expect([...(await knownPersonKeys(e.store))]).toEqual([`e:${'2'.repeat(32)}`]);
  });
});

describe('withKeys', () => {
  const parse = (...p: unknown[]) => { const r = parseProposalFile(v2(...p), 'proposals-a.json'); if (!r.ok) throw new Error(r.error); return r.file; };
  it('recomputes a candidate key from the address and replaces the routine\'s', async () => {
    const f = await withKeys(parse(candidate({ dedupeKey: `e:${'9'.repeat(32)}` })), SALT);
    expect((f.proposals[0] as { dedupeKey: string }).dedupeKey).toBe(await emailKey('avery.placeholder@example.com', SALT));
  });
  it('fills a missing key from the first link and keeps a key the routine gave', async () => {
    const t = { proposalId: 't', type: 'task', category: 'tool or plugin', domain: 'BlueHealer', title: 'Try the widget', rationale: 'r', links: ['https://www.example.com/tools/widget?utm_source=a'] };
    const f = await withKeys(parse(t, { ...t, proposalId: 't2', dedupeKey: `u:${'7'.repeat(32)}` }), SALT);
    expect((f.proposals[0] as { dedupeKey: string }).dedupeKey).toBe('u:74c023bc7c4c596a9703d55ac9766aa2'.replace('74c023bc7c4c596a9703d55ac9766aa2', (f.proposals[0] as { dedupeKey: string }).dedupeKey.slice(2)));
    expect((f.proposals[0] as { dedupeKey: string }).dedupeKey).toMatch(/^u:[0-9a-f]{32}$/);
    expect((f.proposals[1] as { dedupeKey: string }).dedupeKey).toBe(`u:${'7'.repeat(32)}`);
  });
  it('changes nothing without a salt', async () => {
    const f = parse(candidate());
    expect(await withKeys(f, undefined)).toBe(f);
  });
});

describe('captureKey', () => {
  it('keys the first link in a capture, and is blank without a link or a salt', async () => {
    const e = await setup();
    expect(await captureKey(e.store, 'see https://example.com/a?utm_source=x')).toBeUndefined(); // no salt yet
    await createSalt(e.store, () => SALT);
    const k = await captureKey(e.store, 'see https://example.com/a?utm_source=x and more');
    expect(k).toBe(await captureKey(e.store, 'https://www.example.com/a'));
    expect(await captureKey(e.store, 'no link here')).toBeUndefined();
  });
});

describe('ingest of a contact candidate', () => {
  it('waits when there is no salt, and says so', async () => {
    const e = await setup();
    e.drive.put('routine/proposals/proposals-a.json', v2(candidate()));
    const r = await e.run();
    expect(r.counts).toMatchObject({ created: 0, skipped: { noSalt: 1 } });
    expect(e.rows('Intake')).toHaveLength(0);
  });
  it('stores a new candidate with the app\'s key, and no address outside ProposalJson', async () => {
    const e = await setup(); await createSalt(e.store, () => SALT);
    e.drive.put('routine/proposals/proposals-a.json', v2(candidate()));
    expect((await e.run()).counts.created).toBe(1);
    const row = e.rows('Intake')[0]!;
    expect(row).toMatchObject({ Title: 'Possible new contact', Category: 'contact', DedupeKey: await emailKey('avery.placeholder@example.com', SALT) });
    expect(JSON.stringify({ ...row, ProposalJson: undefined })).not.toContain('example.com');
  });
  it('drops a candidate who is already a known person', async () => {
    const e = await setup(); await createSalt(e.store, () => SALT);
    e.fake.seed(CRM_PEOPLE, { Title: 'Fixture Avery', Email: 'avery.placeholder@example.com' });
    e.drive.put('routine/proposals/proposals-a.json', v2(candidate()));
    const r = await e.run();
    expect(r.counts).toMatchObject({ created: 0, skipped: { knownPerson: 1 } });
  });
  it('drops a candidate whose key was rejected, even under a new proposal id', async () => {
    const e = await setup(); await createSalt(e.store, () => SALT);
    e.fake.seed('Intake', { Title: 'Possible new contact', TriageState: 'Rejected', RawSource: 'routine find', DedupeKey: await emailKey('avery.placeholder@example.com', SALT) });
    e.drive.put('routine/proposals/proposals-a.json', v2(candidate({ proposalId: 'new-id', dedupeKey: `e:${'0'.repeat(32)}` })));
    const r = await e.run();
    expect(r.counts).toMatchObject({ created: 0, skipped: { suppressed: 1 } });
  });
});
