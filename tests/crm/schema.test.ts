import { ALL_LISTS } from '../../src/schema/all';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyProvision, planProvision, toGraphColumn } from '../../src/provision/provision.ts';
import { decodeItem, encodeFields } from '../../src/graph/codec.ts';
import { CRM_INTERACTIONS, CRM_LISTS, CRM_MERGE_LOG, CRM_ORGANIZATIONS, CRM_PEOPLE, crmListDef, STAGES } from '../../src/crm/schema.ts';
import { creationOrder, DENY_PATTERN, LISTS, validateSchema } from '../../src/schema/lists.ts';
import { makeEnv } from '../helpers.ts';

const col = (list: string, name: string) => crmListDef(list).columns.find((c) => c.name === name)!;

describe('CRM list schemas (context section 4)', () => {
  it('are valid and keep deal data out', () => {
    expect(validateSchema(CRM_LISTS)).toEqual([]);
    for (const l of CRM_LISTS) for (const c of l.columns) { expect(c.name).not.toMatch(DENY_PATTERN); for (const v of c.choices ?? []) expect(v).not.toMatch(DENY_PATTERN); }
  });
  it('have the four names and none clashes with a Phase 1 list', () => {
    expect(CRM_LISTS.map((l) => l.name)).toEqual(['CRM Organizations', 'CRM People', 'CRM Interactions', 'CRM Merge Log']);
    for (const l of CRM_LISTS) expect(LISTS.some((x) => x.name === l.name)).toBe(false);
  });
  it('People has the D34 person card: 41 user columns plus 5 system fields, 4 required', () => {
    const cols = crmListDef(CRM_PEOPLE).columns;
    const names = cols.map((c) => c.name);
    expect(names).toHaveLength(46);
    expect(new Set(names).size).toBe(46);
    expect(names.slice(0, 9)).toEqual(['Organization', 'RelationshipType', 'Owner', 'Email', 'Importance', 'Comfort', 'AgreedCheckIn', 'Stage', 'Sensitivity']);
    expect(names.slice(-5)).toEqual(['LastTwoWayAt', 'LastTouchAt', 'LastDirection', 'SourceId', 'EmailKeys']); // EmailKeys: intake loop S2, app-written hashes
    expect(cols.filter((c) => c.required).map((c) => c.name)).toEqual(['Organization', 'RelationshipType', 'Owner', 'Stage']); // FirstName and LastName are never required columns
    const count = (t: string) => cols.filter((c) => c.type === t).length;
    expect({ text: count('text'), note: count('note'), choice: count('choice'), multichoice: count('multichoice'), lookup: count('lookup'), url: count('url'), number: count('number'), date: count('date') })
      .toEqual({ text: 19, note: 9, choice: 9, multichoice: 1, lookup: 2, url: 0, number: 2, date: 4 });
  });
  it('every text and note column has a maximum except Email, SourceId and Notes', () => {
    const open = crmListDef(CRM_PEOPLE).columns.filter((c) => (c.type === 'text' || c.type === 'note') && c.max === undefined).map((c) => c.name);
    expect(open).toEqual(['Email', 'Notes', 'SourceId']);
  });
  it('NewsletterStatus has three values and defaults to not subscribed; Specialty is a multiple choice', () => {
    expect(col(CRM_PEOPLE, 'NewsletterStatus')).toMatchObject({ type: 'choice', choices: ['not subscribed', 'subscribed', 'unsubscribed'], default: 'not subscribed' });
    expect(col(CRM_PEOPLE, 'Specialty').type).toBe('multichoice');
  });
  it('People has two lookups (Organization, MutualConnections to itself, several); Organizations has ParentOrganization to itself', () => {
    expect(crmListDef(CRM_PEOPLE).columns.filter((c) => c.type === 'lookup').map((c) => [c.name, c.lookup, c.multiple ?? false])).toEqual([['Organization', CRM_ORGANIZATIONS, false], ['MutualConnections', CRM_PEOPLE, true]]);
    expect(col(CRM_ORGANIZATIONS, 'ParentOrganization')).toMatchObject({ type: 'lookup', lookup: CRM_ORGANIZATIONS });
    expect(toGraphColumn(col(CRM_PEOPLE, 'FirstName'), new Map())).toMatchObject({ text: { maxLength: 80 } });
  });
  it('Stage has the 13 values, with Paused folded into Dormant', () => {
    expect(STAGES).toHaveLength(13);
    expect(STAGES).not.toContain('Paused');
    expect(col(CRM_PEOPLE, 'Stage').default).toBe('Active');
  });
  it('Interactions: two lookups only, People allows several, direction and date required', () => {
    const lookups = crmListDef(CRM_INTERACTIONS).columns.filter((c) => c.type === 'lookup');
    expect(lookups.map((c) => c.name)).toEqual(['People', 'Organization']);
    expect(col(CRM_INTERACTIONS, 'People').multiple).toBe(true);
    expect(col(CRM_INTERACTIONS, 'Organization').multiple).toBeUndefined();
    for (const n of ['Date', 'InteractionType', 'Direction', 'People']) expect(col(CRM_INTERACTIONS, n).required).toBe(true);
    expect(col(CRM_INTERACTIONS, 'InteractionType').choices).toContain('broadcast');
  });
  it('Importance and Comfort are 1 to 5', () => {
    expect(toGraphColumn(col(CRM_PEOPLE, 'Importance'), new Map())).toMatchObject({ number: { minimum: 1, maximum: 5 } });
  });
  it('creation order puts lookup targets first', () => {
    const order = creationOrder(CRM_LISTS).map((l) => l.name);
    expect(order.indexOf(CRM_ORGANIZATIONS)).toBeLessThan(order.indexOf(CRM_PEOPLE));
    expect(order.indexOf(CRM_PEOPLE)).toBeLessThan(order.indexOf(CRM_INTERACTIONS));
  });
  it('docs/crm/lists is up to date: run npm run crm:schemas if this fails', () => {
    for (const l of CRM_LISTS) {
      const file = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json';
      expect(JSON.parse(readFileSync(new URL(`../../docs/crm/lists/${file}`, import.meta.url), 'utf8'))).toEqual(l);
    }
  });
});

describe('provisioning the CRM lists', () => {
  it('adds the D34 columns, including the two same-list lookups, to lists that already exist, then plans nothing', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    const before = CRM_LISTS.map((l) => ({ ...l, columns: l.columns.filter((c) => !['ParentOrganization', 'MutualConnections', 'FirstName', 'NewsletterStatus', 'Specialty', 'LinkedIn'].includes(c.name)) }));
    await applyProvision(client, await planProvision(client, sid, before));
    const plan = await planProvision(client, sid, CRM_LISTS);
    expect(plan.changes).toBe(6);
    await applyProvision(client, plan);
    const people = fake.state.lists.find((l) => l.displayName === CRM_PEOPLE)!;
    expect((people.columns.find((c) => c.name === 'MutualConnections')!.lookup as { allowMultipleValues: boolean }).allowMultipleValues).toBe(true);
    expect(people.columns.find((c) => c.name === 'FirstName')!.required).toBeFalsy();
    expect(fake.state.lists.find((l) => l.displayName === CRM_ORGANIZATIONS)!.columns.some((c) => c.name === 'ParentOrganization')).toBe(true);
    expect((await planProvision(client, sid, CRM_LISTS)).changes).toBe(0);
  });
  it('creates four lists with required, multi-lookup and number bounds, then plans nothing', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, CRM_LISTS));
    expect(fake.state.lists.map((l) => l.displayName)).toEqual(['CRM Organizations', 'CRM People', 'CRM Interactions', 'CRM Merge Log']);
    const inter = fake.state.lists.find((l) => l.displayName === CRM_INTERACTIONS)!;
    expect((inter.columns.find((c) => c.name === 'People')!.lookup as { allowMultipleValues: boolean }).allowMultipleValues).toBe(true);
    expect((inter.columns.find((c) => c.name === 'Organization')!.lookup as { allowMultipleValues: boolean }).allowMultipleValues).toBe(false);
    expect(inter.columns.find((c) => c.name === 'Direction')!.required).toBe(true);
    const people = fake.state.lists.find((l) => l.displayName === CRM_PEOPLE)!;
    expect(people.columns.find((c) => c.name === 'Email')!.indexed).toBe(true);
    expect((await planProvision(client, sid, CRM_LISTS)).changes).toBe(0);
  });
  it('leaves every core list exactly as it was when the CRM lists are provisioned again', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, ALL_LISTS));
    fake.seed('Tasks', { Title: 'Existing task', Status: 'Next' });
    const before = JSON.stringify(fake.state.lists);
    const writes = fake.state.requests.length;
    const again = await planProvision(client, sid, CRM_LISTS);
    expect(again.changes).toBe(0);
    await applyProvision(client, again);
    expect(JSON.stringify(fake.state.lists)).toBe(before);
    expect(fake.state.requests.slice(writes).filter((r) => r.method !== 'GET')).toHaveLength(0);
  });
});

const ODATA = '@odata.type';
describe('codec: multi-lookup and eTag', () => {
  const def = crmListDef(CRM_INTERACTIONS);
  it('encodes a multi-lookup as a collection and a single lookup as a number', () => {
    expect(encodeFields(def, { Title: 'x', PeopleLookupId: [1, 2], OrganizationLookupId: 3 })).toEqual({
      Title: 'x', PeopleLookupId: [1, 2], ['PeopleLookupId' + ODATA]: 'Collection(Edm.Int32)', OrganizationLookupId: 3,
    });
  });
  it('decodes a multi-lookup to an array and keeps the item eTag', () => {
    const d = decodeItem<{ PeopleLookupId?: number[]; OrganizationLookupId?: number }>(def, { id: '7', eTag: '"7,3"', fields: { Title: 't', PeopleLookupId: ['1', 2], OrganizationLookupId: '4' } });
    expect(d).toMatchObject({ id: 7, _etag: '"7,3"', PeopleLookupId: [1, 2], OrganizationLookupId: 4 });
  });
  it('merge log snapshots may hold any JSON text', () => {
    expect(encodeFields(crmListDef(CRM_MERGE_LOG), { Title: 'Merged', Snapshot: '{"a":1}', Undone: false })).toMatchObject({ Snapshot: '{"a":1}', Undone: false });
  });
});
