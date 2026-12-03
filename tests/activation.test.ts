import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { activationCheck, describeGraphError } from '../src/provision/activation';
import { applyProvision, planProvision } from '../src/provision/provision';
import { ALL_LISTS } from '../src/schema/all';
import { GraphError } from '../src/graph/client';
import { sha256Hex } from '../src/crm/import/plan';
import { makeEnv, provisioned } from './helpers';

describe('activation check', () => {
  it('reports every list as missing on an empty site and writes nothing', async () => {
    const { client, store, fake } = makeEnv();
    const rows = await activationCheck(client, await store.siteId(), ALL_LISTS);
    expect(rows).toHaveLength(ALL_LISTS.length);
    expect(rows.every((r) => !r.exists && r.missingColumns > 0 && r.itemCount === undefined)).toBe(true);
    expect(fake.state.requests.every((r) => r.method === 'GET')).toBe(true);
  });
  it('reports a provisioned site as complete with item counts, using GET only', async () => {
    const { client, store, fake } = await provisioned();
    fake.seed('Tasks', { Title: 'One', Status: 'Next' });
    fake.seed('Tasks', { Title: 'Two', Status: 'Next' });
    const start = fake.state.requests.length;
    const rows = await activationCheck(client, await store.siteId(), ALL_LISTS);
    expect(rows.every((r) => r.exists && r.missingColumns === 0 && r.missingChoices === 0 && r.lookupMismatches.length === 0)).toBe(true);
    expect(rows.find((r) => r.name === 'Tasks')!.itemCount).toBe(2);
    expect(rows.find((r) => r.name === 'CRM People')!.itemCount).toBe(0);
    expect(fake.state.requests.slice(start).every((r) => r.method === 'GET')).toBe(true);
  });
  it('reports lookup field names and types, never values', async () => {
    const { client, store, fake } = await provisioned({ multiLookupAsObjects: true });
    fake.seed('CRM Interactions', { Title: 'Private summary', PeopleLookupId: [1, 2] });
    const rows = await activationCheck(client, await store.siteId(), ALL_LISTS);
    const shapes = rows.find((r) => r.name === 'CRM Interactions')!.lookupShapes!;
    expect(shapes).toContain('PeopleLookupId: absent');
    expect(shapes.some((x) => x.startsWith('People: array(2) of object'))).toBe(true);
    expect(JSON.stringify(shapes)).not.toMatch(/Private summary/);
  });
  it('flags a lookup that still points at a different list, without counting it as a change', async () => {
    const { client, store, fake } = await provisioned();
    const tasks = fake.state.lists.find((l) => l.displayName === 'Tasks')!;
    (tasks.columns.find((c) => c.name === 'Person')!.lookup as { listId: string }).listId = 'some-old-list';
    const plan = await planProvision(client, await store.siteId(), ALL_LISTS);
    expect(plan.changes).toBe(0);
    const rows = await activationCheck(client, await store.siteId(), ALL_LISTS);
    expect(rows.find((r) => r.name === 'Tasks')!.lookupMismatches).toEqual(['Person']);
  });
  it('provisioning twice changes nothing (CRM family first, then the core lists)', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, ALL_LISTS));
    const before = JSON.stringify(fake.state.lists);
    const again = await planProvision(client, sid, ALL_LISTS);
    expect(again.changes).toBe(0);
    await applyProvision(client, again);
    expect(JSON.stringify(fake.state.lists)).toBe(before);
  });
});

describe('error wording', () => {
  it('explains 403 and 404 in plain text and passes other messages through', () => {
    expect(describeGraphError(new GraphError(403, 'accessDenied', 'raw graph text'))).toMatch(/refused.*403/);
    expect(describeGraphError(new GraphError(404, 'itemNotFound', 'raw'))).toMatch(/404/);
    expect(describeGraphError(new Error('Something specific'))).toBe('Something specific');
  });
});

describe('browser-safe confirmation hash', () => {
  it('matches node SHA-256 for short, long and non-ASCII input', () => {
    for (const s of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'Zoë and Ångström']) {
      expect(sha256Hex(s)).toBe(createHash('sha256').update(s).digest('hex'));
    }
  });
});
