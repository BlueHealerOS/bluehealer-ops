import type { OpsStore } from '../graph/store';
import type { IntakeItem } from '../domain/types';
import { mapCurated, mapTrello, type CuratedExport, type HubRecord, type TrelloExport } from '../domain/imports';
import crmRankingJson from '../../config/crm-ranking.json';
import { parseRankingConfig } from '../crm/model/config';
import type { Owner } from '../crm/model/types';
import type { CrmRepo } from '../crm/graph/repo';
import { orgFromRow, personFromRow } from '../crm/graph/mappers';
import { CRM_ORGANIZATIONS, CRM_PEOPLE } from '../crm/schema';
import { applyImportPlan } from '../crm/import/apply';
import { assertConfirm, countPlan, planImport, renderReport, type HubNote } from '../crm/import/plan';
import { countSheetPlan, planSheetImport, renderSheetReport } from '../crm/import/sheet';
import { applySheetPlan } from '../crm/import/sheetApply';
import { rowsFromCsv } from '../crm/import/sheetCsv';
import { loadCrm } from '../crm/service';
import { SEED_MILESTONES, FEBRUARY_TARGET } from '../domain/milestones';

export function parseHubExport(text: string): HubRecord[] {
  const j = JSON.parse(text) as unknown;
  if (!Array.isArray(j)) throw new Error('This file is not a hub export (expected a list of records).');
  return j.filter((r): r is HubRecord => !!r && typeof r === 'object' && 'kind' in r && 'file' in r && 'fields' in r);
}

export async function seedMilestones(store: OpsStore): Promise<number> {
  const have = new Set((await store.items<{ Title: string }>('Milestones')).map((m) => m.Title));
  const todo = SEED_MILESTONES.filter((m) => !have.has(m.Title));
  const res = await store.createMany('Milestones', todo.map((m) => ({ Title: m.Title, Owner: m.Owner, Track: m.Track, TargetDate: FEBRUARY_TARGET, BaselineDate: FEBRUARY_TARGET, Status: 'not started', Labels: 'draft seed', Source: 'manual', Sensitivity: 'normal' })));
  return res.filter((r) => r.id !== null).length;
}

export interface HubPlan {
  report: Record<string, number>;
  /** The hash a founder types to confirm, and the full report text (names real records: download only, never log). */
  hash: string; reportText: string;
  run: (confirm: string, onProgress?: (m: string) => void) => Promise<string>;
}

const CRM_CFG = parseRankingConfig(crmRankingJson);
const HUB_DIR = { person: 'People', company: 'Companies' } as const;

/**
 * Hub import into the CRM lists. Reads the current CRM lists, plans against them (no writes), and returns a report and a hash.
 * run() writes only after the typed hash equals the plan's hash, creates new rows only, and a second run plans zero new rows.
 */
export async function planHubImport(repo: CrmRepo, records: HubRecord[], opts: { today: string; sharedOwner: Owner }): Promise<HubPlan> {
  const notes: HubNote[] = records.map((r) => ({ kind: r.kind, path: `registers/${HUB_DIR[r.kind]}/${r.file}`, fields: r.fields }));
  const [orgRows, peopleRows] = await Promise.all([repo.listAll(CRM_ORGANIZATIONS), repo.listAll(CRM_PEOPLE)]);
  const orgs = orgRows.map(orgFromRow);
  const people = peopleRows.map(personFromRow);
  const current = {
    orgs: orgs.map((o) => ({ id: o.id, name: o.name, hubPath: o.hubPath })),
    people: people.map((p) => ({ id: p.id, name: p.name, email: p.email, sourceId: p.sourceId, orgName: orgs.find((o) => o.id === p.organizationId)?.name })),
  };
  const plan = planImport({ notes, current, today: opts.today, sharedOwner: opts.sharedOwner }, CRM_CFG);
  const c = countPlan(plan);
  const report: Record<string, number> = {
    'organizations new': c.organizations.new, 'organizations match': c.organizations.match, 'organizations conflict': c.organizations.conflict, 'organizations skipped': c.organizations.skipped,
    'people new': c.people.new, 'people match': c.people.match, 'people conflict': c.people.conflict, 'people skipped': c.people.skipped,
    'new people Active': c.peopleActive, 'new people Mapped': c.peopleMapped, 'new people Restricted': c.peopleRestricted, 'interactions to create': c.interactionsToCreate,
  };
  const run = async (confirm: string, onProgress: (m: string) => void = () => {}) => {
    assertConfirm(plan, confirm); // throws before any write
    onProgress('Writing new organizations and people');
    const r = await applyImportPlan(plan, repo, confirm, { independentId: orgs.find((o) => o.name === 'Independent')?.id });
    return `Import finished. Created ${r.orgs} organizations, ${r.people} people and ${r.interactions} interactions. Choose the file again: it should now show 0 new.`;
  };
  return { report, hash: plan.hash, reportText: renderReport(plan), run };
}

/**
 * Sheet import (the People and Organizations sheets, each saved as CSV). Dry run first, no writes. run() checks the typed code, plans again
 * against the Lists as they are then, and writes only if nothing changed. It creates records and fills blanks; it never overwrites.
 */
export async function planSheetCsvImport(repo: CrmRepo, peopleCsv: string, orgsCsv?: string): Promise<HubPlan & { warnings: string[] }> {
  const people = rowsFromCsv(peopleCsv, 'people'), orgs = orgsCsv ? rowsFromCsv(orgsCsv, 'orgs') : { rows: [], unknownHeaders: [] };
  const input = { people: people.rows, orgs: orgs.rows };
  const data = await loadCrm(repo);
  const plan = planSheetImport(input, { orgs: data.orgs, people: data.people }, CRM_CFG);
  const c = countSheetPlan(plan);
  const report: Record<string, number> = {
    'organizations new': c.organizations.new, 'organizations skipped (not confirmed)': c.organizations.skipped, 'organizations invalid': c.organizations.invalid,
    'people new': c.people.new, 'people to fill blanks': c.people.update, 'people unchanged': c.people.unchanged, 'people conflict': c.people.conflict, 'people skipped': c.people.skipped, 'people invalid': c.people.invalid,
    'mutual links to add': c.mutualLinks, 'mutual keys not found': c.unresolvedMutual, 'organizations to confirm': c.orgsToConfirm,
  };
  const warnings = [...people.unknownHeaders.map((h) => `People sheet: column "${h}" is not a template column and was ignored.`), ...orgs.unknownHeaders.map((h) => `Organizations sheet: column "${h}" is not a template column and was ignored.`)];
  const run = async (confirm: string, onProgress: (m: string) => void = () => {}) => {
    assertConfirm(plan, confirm); // throws before any write
    const r = await applySheetPlan(plan, input, repo, CRM_CFG, confirm, onProgress);
    const bad = r.failures.length ? ` ${r.failures.length} row(s) failed and were not written: ${r.failures.slice(0, 5).map((f) => `${f.key} (${f.message})`).join('; ')}${r.failures.length > 5 ? '; and more' : ''}.` : '';
    return `Import finished. Created ${r.orgs} organizations and ${r.people} people, filled blanks on ${r.updated} people, set ${r.parentsSet} parent links, added ${r.links} mutual links.${bad} Choose the files again: it should now show nothing new.`;
  };
  return { report, hash: plan.hash, reportText: renderSheetReport(plan), run, warnings };
}

export async function planTrelloImport(store: OpsStore, x: TrelloExport) {
  const { items, skipped } = mapTrello(x);
  const have = new Set((await store.items<IntakeItem>('Intake')).map((i) => i.ExtId).filter(Boolean));
  const fresh = items.filter((i) => !have.has(i.ExtId as string));
  return {
    report: { toCreate: fresh.length, alreadyImported: items.length - fresh.length, skippedClosedOrDone: skipped },
    run: async () => { const r = await store.createMany('Intake', fresh); return `Imported ${r.filter((y) => y.id).length} cards into Intake.`; },
  };
}

/** Curated dataset: creates Intake items (Proposed) and ImportStaging rows. Creates only; never updates or deletes. */
export async function planCuratedImport(store: OpsStore, x: CuratedExport) {
  const m = mapCurated(x);
  if (m.problems.length) throw new Error(`Import blocked. Please fix these rows first: ${m.problems.join('; ')}`);
  const have = new Set((await store.items<IntakeItem>('Intake')).map((i) => i.ExtId).filter(Boolean));
  const fresh = m.intake.map((it, i) => ({ it, st: m.staging[i]! })).filter(({ it }) => !have.has(it.ExtId as string));
  const count = (key: string, rows: Record<string, unknown>[]) => { const o: Record<string, number> = {}; for (const r of rows) { const v = String(r[key] ?? 'none'); o[`${key} ${v}`] = (o[`${key} ${v}`] ?? 0) + 1; } return o; };
  const report: Record<string, number> = { toCreate: fresh.length, alreadyImported: m.intake.length - fresh.length, ...count('Sensitivity', fresh.map((f) => f.it)), ...count('TriageState', fresh.map((f) => f.it)), ...count('StatusSuggested', fresh.map((f) => f.st)) };
  const run = async () => {
    const res = await store.createMany('Intake', fresh.map((f) => f.it));
    const withIds = fresh.map((f, i) => ({ ...f.st, IntakeItemId: res[i]?.id ?? undefined })).filter((_, i) => res[i]?.id);
    const sres = await store.createMany('ImportStaging', withIds);
    const failed = res.filter((r) => r.id === null).length + sres.filter((r) => r.id === null).length;
    return `Imported ${res.filter((r) => r.id).length} Intake items and ${sres.filter((r) => r.id).length} staging rows.${failed ? ` ${failed} writes failed; run the dry run again to see what is left.` : ''}`;
  };
  return { report, run };
}
