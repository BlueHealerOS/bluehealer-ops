import type { GraphClient } from '../graph/client.ts';
import type { ListDef } from '../schema/lists.ts';
import { planProvision } from './provision.ts';

export interface ListStatus {
  name: string;
  exists: boolean;
  /** Columns the schema has and the list lacks (all columns when the list does not exist). */
  missingColumns: number;
  /** Choice columns that lack some schema values. */
  missingChoices: number;
  /** Lookup columns pointing at a different list than the schema names. */
  lookupMismatches: string[];
  itemCount?: number;
  /** Key names and value shapes of the lookup fields of one item read with a plain `$expand=fields`. Never values. */
  lookupShapes?: string[];
  error?: string;
}

/**
 * Read-only readiness check: GET requests only, ids only for counts, no item content is read.
 * Versioning is not exposed by Microsoft Graph, so it is never reported here; the Admin page keeps the manual checklist.
 */
export async function activationCheck(client: GraphClient, siteId: string, lists: ListDef[]): Promise<ListStatus[]> {
  const plan = await planProvision(client, siteId, lists);
  const out: ListStatus[] = [];
  for (const p of plan.lists) {
    const s: ListStatus = { name: p.list.name, exists: !p.create, missingColumns: p.missingColumns.length, missingChoices: p.missingChoices.length, lookupMismatches: p.lookupMismatches ?? [] };
    if (p.listId) {
      try { s.itemCount = (await client.getAll<{ id: string }>(`/sites/${siteId}/lists/${p.listId}/items?$select=id&$top=200`)).length; } catch (e) {
        s.error = friendlyListError(p.list.name, e);
      }
      const lookups = p.list.columns.filter((c) => c.type === 'lookup');
      if (lookups.length && s.itemCount) {
        try {
          const one = await client.request<{ value?: { fields?: Record<string, unknown> }[] }>('GET', `/sites/${siteId}/lists/${p.listId}/items?$expand=fields&$top=1`);
          const f = one.value?.[0]?.fields ?? {};
          s.lookupShapes = lookups.flatMap((c) => [c.name, `${c.name}LookupId`].map((k) => `${k}: ${k in f ? shapeOf(f[k]) : 'absent'}`));
        } catch { /* the check stays read-only and best effort */ }
      }
    }
    out.push(s);
  }
  return out;
}

/** The type of a value, never the value itself. */
export function shapeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `array(${v.length}) of ${v.length ? shapeOf(v[0]) : 'nothing'}`;
  return typeof v === 'object' ? `object with keys ${Object.keys(v as object).join('/')}` : typeof v;
}

/** Plain wording for a list-level failure, without Graph's raw text. */
export function friendlyListError(list: string, e: unknown): string {
  const status = (e as { status?: number } | undefined)?.status;
  if (status === 403) return `This account cannot open the list "${list}" (403). Check the site role and the list permissions; nothing was changed.`;
  if (status === 404) return `The list "${list}" was not found (404). Provision the lists first.`;
  return (e as Error)?.message ?? 'Unknown error';
}

/** Wording for any Graph failure shown to a founder. 403 and 404 get plain text; other messages pass through. */
export function describeGraphError(e: unknown): string {
  const status = (e as { status?: number } | undefined)?.status;
  if (status === 403) return 'SharePoint refused this request (403). The account may lack rights on a list; nothing was changed. Check the site role and list permissions.';
  if (status === 404) return 'SharePoint could not find what was asked for (404). A list may not exist yet: run the Activation check, then provisioning.';
  return (e as Error)?.message ?? 'Unknown error';
}
