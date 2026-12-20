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
import { depIds, depSpec, planRoadmapImport, readCsv, type Change, type CurrentBurn, type CurrentCost, type CurrentMilestone } from '../domain/roadmapImport';
import type { Founder } from '../domain/types';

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

/**
 * Roadmap import (milestones-import.csv, plus the model's activities.csv for costs and burn.csv for running costs).
 * Dry run first. The run creates missing workstreams, creates or updates milestones by ModelId, then writes dependencies with item ids,
 * then the restricted cost rows. Every change to a model-owned field or a cost is logged in MilestoneHistory with its earlier value.
 */
export async function planRoadmapCsvImport(store: OpsStore, files: { milestones: string; activities?: string; burn?: string }, who: Founder, today: string) {
  const [ms, costs, burn, labels] = await Promise.all([
    store.items<CurrentMilestone>('Milestones'), files.activities ? store.items<CurrentCost>('CostEstimates') : Promise.resolve([]),
    files.burn ? store.items<CurrentBurn>('BurnLines') : Promise.resolve([]), store.items<{ Title?: string; Facet?: string; Value?: string; Active?: boolean }>('Labels'),
  ]);
  const workstreams = labels.filter((l) => l.Facet === 'Workstream' && l.Active !== false).map((l) => ({ id: l.id, name: l.Value ?? l.Title ?? '' }));
  const plan = planRoadmapImport({ milestonesCsv: files.milestones, activitiesCsv: files.activities, burnCsv: files.burn, current: { milestones: ms, costs, burn, workstreams } });
  if (plan.problems.length) throw new Error(`Import blocked. Please fix the file first: ${plan.problems.slice(0, 8).join(' ')}${plan.problems.length > 8 ? ` (${plan.problems.length - 8} more)` : ''}`);
  const run = async (progress?: (m: string) => void) => {
    const hist: Record<string, unknown>[] = [];
    const log = (milestoneId: number, c: Change, restricted = false) => hist.push({ Title: `${c.field} changed`, MilestoneId: milestoneId, Field: c.field, FromValue: c.from.slice(0, 255), ToValue: c.to.slice(0, 255), ChangedBy: who, ChangedOn: today, Reason: 'Roadmap import', Sensitivity: restricted ? 'restricted' : 'normal' });
    // 1. Workstreams.
    const wsIds = new Map(workstreams.map((w) => [w.name.toLowerCase(), w.id]));
    if (plan.workstreamsToCreate.length) {
      progress?.(`Creating ${plan.workstreamsToCreate.length} workstreams.`);
      const res = await store.createMany('Labels', plan.workstreamsToCreate.map((n, i) => ({ Title: n, Facet: 'Workstream', Value: n, Color: '#2f80c9', SortOrder: workstreams.length + i + 1, Active: true, Sensitivity: 'normal' })));
      plan.workstreamsToCreate.forEach((n, i) => { const id = res[i]?.id; if (id) wsIds.set(n.toLowerCase(), id); });
    }
    const rows = readCsv(files.milestones);
    const wsOf = new Map(rows.map((r) => [r.ModelId, wsIds.get((r.Workstream ?? '').toLowerCase())]));
    // 2. Milestones.
    const idOf = new Map(ms.filter((m) => m.ModelId).map((m) => [m.ModelId!, m.id]));
    const creates = plan.milestones.filter((m) => m.id === undefined);
    progress?.(`Creating ${creates.length} milestones.`);
    const made = await store.createMany('Milestones', creates.map((m) => ({ ...m.fields, WorkstreamId: m.fields.WorkstreamId ?? wsOf.get(m.modelId) })));
    creates.forEach((m, i) => { const id = made[i]?.id; if (id) idOf.set(m.modelId, id); });
    const updates = plan.milestones.filter((m) => m.id !== undefined && Object.keys(m.fields).length);
    for (const m of plan.milestones) if (m.id !== undefined) for (const c of m.changes) log(m.id, c);
    if (updates.length) { progress?.(`Updating ${updates.length} milestones.`); await store.updateMany('Milestones', updates.map((m) => ({ id: m.id!, fields: m.fields }))); }
    // 3. Dependencies, now that every milestone has an item id.
    const ref = (x: string) => idOf.get(x);
    const depWrites = plan.milestones.filter((m) => idOf.has(m.modelId) && (m.id === undefined ? m.deps.length : m.changes.some((c) => c.field === 'DependsOn')))
      .map((m) => ({ id: idOf.get(m.modelId)!, fields: { DependsOnSpec: depSpec(m.deps, ref), DependsOnIds: depIds(m.deps, ref) } }));
    if (depWrites.length) { progress?.(`Writing ${depWrites.length} dependency sets.`); await store.updateMany('Milestones', depWrites); }
    // 4. Costs and running costs (restricted).
    const costCreates = plan.costs.filter((c) => c.id === undefined).map((c) => ({ ...c.fields, MilestoneId: idOf.get(c.key) }));
    const costUpdates = plan.costs.filter((c) => c.id !== undefined && Object.keys(c.fields).length);
    for (const c of costUpdates) { const mid = idOf.get(c.key); if (mid) for (const ch of c.changes) if (ch.field !== 'Basis') log(mid, ch, true); }
    if (costCreates.length) await store.createMany('CostEstimates', costCreates);
    if (costUpdates.length) await store.updateMany('CostEstimates', costUpdates.map((c) => ({ id: c.id!, fields: { ...c.fields, MilestoneId: idOf.get(c.key) } })));
    const burnCreates = plan.burn.filter((b) => b.id === undefined).map((b) => b.fields);
    const burnUpdates = plan.burn.filter((b) => b.id !== undefined && Object.keys(b.fields).length);
    if (burnCreates.length) await store.createMany('BurnLines', burnCreates);
    if (burnUpdates.length) await store.updateMany('BurnLines', burnUpdates.map((b) => ({ id: b.id!, fields: b.fields })));
    if (hist.length) await store.createMany('MilestoneHistory', hist);
    const failed = made.filter((r) => r.id === null).length;
    return `Roadmap imported: ${made.length - failed} milestones created, ${updates.length} updated, ${depWrites.length} dependency sets, ${costCreates.length + costUpdates.length} cost rows, ${burnCreates.length + burnUpdates.length} burn lines, ${hist.length} history entries.${failed ? ` ${failed} milestones failed to save; run the dry run again to see what is left.` : ''}`;
  };
  return { report: plan.report, run };
}
