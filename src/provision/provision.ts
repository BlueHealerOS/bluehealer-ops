import { GraphError, type GraphClient } from '../graph/client.ts';
import { creationOrder, type Column, type ListDef } from '../schema/lists.ts';

interface RemoteColumn { id: string; name: string; choice?: { choices?: string[] }; lookup?: { listId?: string } }

export interface ListPlan {
  list: ListDef;
  listId?: string;
  create: boolean;
  missingColumns: Column[];
  missingChoices: { column: Column; remoteId: string; values: string[]; all: string[] }[];
  /** Lookup columns that exist but point at a different list than the schema names. Reported only; provisioning never edits an existing column. */
  lookupMismatches?: string[];
}
export interface ProvisionPlan { siteId: string; lists: ListPlan[]; changes: number }

export function toGraphColumn(c: Column, listIds: Map<string, string>) {
  const base: Record<string, unknown> = { name: c.name, displayName: c.name, ...(c.indexed ? { indexed: true } : {}), ...(c.required ? { required: true } : {}) };
  switch (c.type) {
    case 'text': return { ...base, text: { allowMultipleLines: false, ...(c.max ? { maxLength: c.max } : {}) } };
    case 'note': return { ...base, text: { allowMultipleLines: true, textType: 'plain' } };
    case 'number': return { ...base, number: { ...(c.min !== undefined ? { minimum: c.min } : {}), ...(c.max !== undefined ? { maximum: c.max } : {}), ...(c.decimalPlaces ? { decimalPlaces: c.decimalPlaces } : {}) } };
    case 'boolean': return { ...base, boolean: {} };
    case 'date': return { ...base, dateTime: { format: 'dateOnly' } };
    case 'datetime': return { ...base, dateTime: { format: 'dateTime' } };
    case 'choice': return { ...base, choice: { allowTextEntry: false, choices: c.choices, displayAs: 'dropDownMenu' }, ...(c.default ? { defaultValue: { value: c.default } } : {}) };
    case 'multichoice': return { ...base, choice: { allowTextEntry: c.fillIn === true, choices: c.choices, displayAs: 'checkBoxes' } };
    case 'lookup': {
      const id = listIds.get(c.lookup!);
      if (!id) throw new Error(`Lookup target ${c.lookup} not created yet for ${c.name}`);
      return { ...base, lookup: { columnName: 'Title', listId: id, allowMultipleValues: c.multiple === true } };
    }
    case 'url': return { ...base, hyperlinkOrPicture: { isPicture: false } };
  }
}

/** Adds one column, and when Graph refuses, says which column and why (Graph's own message is often only "Invalid request"). */
async function addColumn(client: GraphClient, path: string, listName: string, c: Column, ids: Map<string, string>): Promise<void> {
  try {
    await client.request('POST', path, { body: toGraphColumn(c, ids) });
  } catch (e) {
    if (e instanceof GraphError) throw new GraphError(e.status, e.code, `Could not add ${listName}.${c.name} (${c.type}): ${e.message}${e.code ? ` [${e.code}]` : ''}. Columns before it were added; nothing was changed or removed.`);
    throw e;
  }
}

/** Read-only comparison of the schema with the site. Safe to run any number of times. */
export async function planProvision(client: GraphClient, siteId: string, lists: ListDef[]): Promise<ProvisionPlan> {
  const remote = await client.getAll<{ id: string; displayName: string }>(`/sites/${siteId}/lists?$select=id,displayName&$top=100`);
  const byName = new Map(remote.map((l) => [l.displayName, l.id]));
  const plans: ListPlan[] = [];
  let changes = 0;
  const idOf = (n: string) => byName.get(n);
  for (const list of creationOrder(lists)) {
    const listId = byName.get(list.name);
    if (!listId) {
      plans.push({ list, create: true, missingColumns: list.columns, missingChoices: [] });
      changes += 1 + list.columns.length;
      continue;
    }
    const cols = await client.getAll<RemoteColumn>(`/sites/${siteId}/lists/${listId}/columns?$top=200`);
    const have = new Map(cols.map((c) => [c.name, c]));
    const missingColumns = list.columns.filter((c) => !have.has(c.name));
    const missingChoices: ListPlan['missingChoices'] = [];
    for (const c of list.columns) {
      const r = have.get(c.name);
      if (!r || !c.choices) continue;
      const existing = r.choice?.choices ?? [];
      const values = c.choices.filter((v) => !existing.includes(v));
      if (values.length) missingChoices.push({ column: c, remoteId: r.id, values, all: [...existing, ...values] });
    }
    const lookupMismatches = list.columns.filter((c) => {
      const r = have.get(c.name);
      return c.type === 'lookup' && r?.lookup?.listId !== undefined && idOf(c.lookup!) !== undefined && r.lookup.listId !== idOf(c.lookup!);
    }).map((c) => c.name);
    plans.push({ list, listId, create: false, missingColumns, missingChoices, ...(lookupMismatches.length ? { lookupMismatches } : {}) });
    changes += missingColumns.length + missingChoices.length;
  }
  return { siteId, lists: plans, changes };
}

/** Create missing lists and columns, add missing choice values. Never deletes, renames or edits existing data. */
export async function applyProvision(client: GraphClient, plan: ProvisionPlan, log: (m: string) => void = () => {}): Promise<void> {
  const ids = new Map(plan.lists.filter((p) => p.listId).map((p) => [p.list.name, p.listId!]));
  for (const p of plan.lists) {
    const base = (id: string) => `/sites/${plan.siteId}/lists/${id}`;
    if (p.create) {
      const selfLookups = p.list.columns.filter((c) => c.type === 'lookup' && c.lookup === p.list.name);
      const columns = p.list.columns.filter((c) => !selfLookups.includes(c)).map((c) => toGraphColumn(c, ids));
      const made = await client.request<{ id: string }>('POST', `/sites/${plan.siteId}/lists`, {
        body: { displayName: p.list.name, description: p.list.description, list: { template: 'genericList' }, columns },
      });
      ids.set(p.list.name, made.id);
      log(`Created list ${p.list.name}`);
      for (const c of selfLookups) {
        await addColumn(client, `${base(made.id)}/columns`, p.list.name, c, ids);
        log(`Added column ${p.list.name}.${c.name}`);
      }
      continue;
    }
    const id = p.listId!;
    for (const c of p.missingColumns) {
      await addColumn(client, `${base(id)}/columns`, p.list.name, c, ids);
      log(`Added column ${p.list.name}.${c.name}`);
    }
    for (const m of p.missingChoices) {
      try {
        await client.request('PATCH', `${base(id)}/columns/${m.remoteId}`, { body: { choice: { allowTextEntry: m.column.fillIn === true, choices: m.all, displayAs: m.column.type === 'multichoice' ? 'checkBoxes' : 'dropDownMenu' } } });
      } catch (e) {
        if (e instanceof GraphError) throw new GraphError(e.status, e.code, `Could not add choices ${m.values.join(', ')} to ${p.list.name}.${m.column.name}: ${e.message}${e.code ? ` [${e.code}]` : ''}. Nothing was removed.`);
        throw e;
      }
      log(`Added choices ${m.values.join(', ')} to ${p.list.name}.${m.column.name}`);
    }
  }
}
