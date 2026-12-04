import { describe, expect, it } from 'vitest';
import { GraphError, type GraphClient } from '../src/graph/client';
import { applyProvision, planProvision, toGraphColumn } from '../src/provision/provision';
import { LISTS, type ListDef } from '../src/schema/lists';
import { ALL_LISTS } from '../src/schema/all';
import { makeEnv } from './helpers';

describe('provisioning', () => {
  it('creates all lists with columns, lookups and indexes', async () => {
    const { client, store, fake } = makeEnv();
    const plan = await planProvision(client, await store.siteId(), ALL_LISTS);
    expect(plan.lists.every((l) => l.create)).toBe(true);
    await applyProvision(client, plan);
    expect(fake.state.lists).toHaveLength(ALL_LISTS.length);
    const tasks = fake.state.lists.find((l) => l.displayName === 'Tasks')!;
    const status = tasks.columns.find((c) => c.name === 'Status')!;
    expect(status.indexed).toBe(true);
    const milestone = tasks.columns.find((c) => c.name === 'Milestone')!;
    const milestonesId = fake.state.lists.find((l) => l.displayName === 'Milestones')!.id;
    expect(milestone.lookup).toMatchObject({ listId: milestonesId, columnName: 'Title' });
    const crmPeopleId = fake.state.lists.find((l) => l.displayName === 'CRM People')!.id;
    expect(tasks.columns.find((c) => c.name === 'Person')!.lookup).toMatchObject({ listId: crmPeopleId }); // contacts are the CRM lists
  });
  it('is idempotent: a second run plans and changes nothing', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, ALL_LISTS));
    const before = JSON.stringify(fake.state.lists);
    const plan2 = await planProvision(client, sid, ALL_LISTS);
    expect(plan2.changes).toBe(0);
    await applyProvision(client, plan2);
    expect(JSON.stringify(fake.state.lists)).toBe(before);
  });
  it('adds a new column and new choice values, and never removes anything', async () => {
    const { client, store, fake } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, ALL_LISTS));
    const grown: ListDef[] = ALL_LISTS.map((l) => l.name !== 'Tasks' ? l : {
      ...l,
      columns: [...l.columns.map((c) => c.name === 'Priority' ? { ...c, choices: [...c.choices!, 'P4'] } : c), { name: 'NewColumn', type: 'text' as const }],
    });
    const plan = await planProvision(client, sid, grown);
    expect(plan.changes).toBe(2);
    await applyProvision(client, plan);
    const tasks = fake.state.lists.find((l) => l.displayName === 'Tasks')!;
    expect(tasks.columns.some((c) => c.name === 'NewColumn')).toBe(true);
    expect((tasks.columns.find((c) => c.name === 'Priority')!.choice as { choices: string[] }).choices).toEqual(['P0', 'P1', 'P2', 'P3', 'P4']);
    expect(tasks.columns.length).toBe(LISTS.find((l) => l.name === 'Tasks')!.columns.length + 2);
  });
  it('maps column types to Graph definitions', () => {
    const ids = new Map([['Milestones', 'L1']]);
    expect(toGraphColumn({ name: 'D', type: 'date', indexed: true }, ids)).toMatchObject({ dateTime: { format: 'dateOnly' }, indexed: true });
    expect(toGraphColumn({ name: 'N', type: 'note' }, ids)).toMatchObject({ text: { allowMultipleLines: true } });
    expect(toGraphColumn({ name: 'M', type: 'multichoice', choices: ['a'] }, ids)).toMatchObject({ choice: { displayAs: 'checkBoxes' } });
    expect(toGraphColumn({ name: 'L', type: 'lookup', lookup: 'Milestones' }, ids)).toMatchObject({ lookup: { listId: 'L1' } });
    expect(() => toGraphColumn({ name: 'L', type: 'lookup', lookup: 'Nope' }, ids)).toThrow();
  });
  it('names the column Graph refused, and says earlier columns were kept', async () => {
    const { client, store } = makeEnv();
    const sid = await store.siteId();
    await applyProvision(client, await planProvision(client, sid, ALL_LISTS));
    const grown: ListDef[] = ALL_LISTS.map((l) => l.name !== 'Tasks' ? l : { ...l, columns: [...l.columns, { name: 'GoodColumn', type: 'text' as const }, { name: 'BadColumn', type: 'url' as const }] });
    const refusing = Object.create(client) as GraphClient;
    const real = client.request.bind(client);
    refusing.request = (async (method: string, path: string, opts?: { body?: unknown }) => {
      if (method === 'POST' && (opts?.body as { name?: string } | undefined)?.name === 'BadColumn') throw new GraphError(400, 'invalidRequest', 'Invalid request');
      return real(method, path, opts as never);
    }) as GraphClient['request'];
    const plan = await planProvision(client, sid, grown);
    await expect(applyProvision(refusing, plan)).rejects.toThrow(/Could not add Tasks\.BadColumn \(url\): Invalid request \[invalidRequest\]/);
    expect((await planProvision(client, sid, grown)).lists.find((l) => l.list.name === 'Tasks')!.missingColumns.map((c) => c.name)).toEqual(['BadColumn']);
  });
});
