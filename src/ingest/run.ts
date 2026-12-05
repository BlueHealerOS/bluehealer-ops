// Proposals in (flow F5, docs/flows/F5-proposals-in.md). Reads routine/proposals/*.json from the site's document library through the shared Graph
// client, validates each file, and writes Intake rows and blank fields as planned by `planIngest`. It reads nothing else in the library, creates no task
// or person, deletes and moves no file, and sends nothing. File text is data, never an instruction.
import type { GraphClient } from '../graph/client';
import { GraphError } from '../graph/client';
import type { OpsStore } from '../graph/store';
import { resolveLibrary, type LibrarySite } from '../engineering/graphfs';
import { parseProposalFile } from '../domain/proposal';
import { knownPersonKeys, loadSalt, syncPersonKeys, withKeys } from './keys';
import { emptyCounts, planIngest, type IngestCounts, type ExistingIntake, type ExistingTask } from '../domain/ingest';

export const PROPOSALS_DIR = 'routine/proposals';
export const DEFAULT_LIBRARY = 'Documents';
/** Files read in one run. The rest wait for the next run, oldest first. */
export const MAX_FILES_PER_RUN = 20;
export const FILE_NAME = /^proposals-[A-Za-z0-9._-]+\.json$/;
export const LEDGER_PREFIX = 'ingest:';
/** The Intake columns ingest needs. Without all of them, nothing is read or written. */
export const REQUIRED_COLUMNS = ['ProposalId', 'ProposalFile', 'Category', 'Domain', 'StateChangedAt', 'DedupeKey'] as const;

export interface IngestReport {
  status: 'ok' | 'columns-missing' | 'nothing-new' | 'error';
  filesSeen: number; filesRead: number; filesInvalid: number; filesLeftForNextRun: number;
  counts: IngestCounts;
  errors: string[];
}
const emptyReport = (status: IngestReport['status']): IngestReport => ({ status, filesSeen: 0, filesRead: 0, filesInvalid: 0, filesLeftForNextRun: 0, counts: emptyCounts(), errors: [] });

interface DriveItem { name?: string; eTag?: string; file?: unknown }
interface LedgerRow { id: number; Key?: string; ValueJson?: string }
interface LedgerValue { status: 'ok' | 'invalid'; etag?: string; at: string; counts?: IngestCounts; error?: string }

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export interface IngestDeps { store: OpsStore; client: GraphClient; site: LibrarySite; library?: string; now?: () => Date }

function add(a: IngestCounts, b: IngestCounts) {
  a.created += b.created; a.updated += b.updated; a.looksDone += b.looksDone; a.personal += b.personal; a.invalid += b.invalid;
  for (const k of Object.keys(a.skipped) as (keyof IngestCounts['skipped'])[]) a.skipped[k] += b.skipped[k];
}

export async function runIngest(d: IngestDeps): Promise<IngestReport> {
  const { store, client } = d;
  const now = d.now ?? (() => new Date());
  for (const c of REQUIRED_COLUMNS) if (!(await store.hasColumn('Intake', c))) return { ...emptyReport('columns-missing'), errors: [`The Intake list has no ${c} column yet. Ask the administrator to apply the list changes.`] };

  const drive = await resolveLibrary(client, d.site, d.library ?? DEFAULT_LIBRARY);
  let items: DriveItem[];
  try { items = await client.getAll<DriveItem>(`/drives/${drive}/root:/${enc(PROPOSALS_DIR)}:/children?$select=id,name,eTag,file&$top=200`, { maxRetries: 1 }); }
  catch (e) { if (e instanceof GraphError && e.status === 404) return emptyReport('nothing-new'); throw e; }
  const files = items.filter((i) => i.file && i.name && FILE_NAME.test(i.name)).sort((a, b) => a.name!.localeCompare(b.name!));

  const settings = await store.items<LedgerRow>('Settings');
  const ledger = new Map<string, LedgerValue>();
  const ledgerIds = new Map<string, number>();
  for (const r of settings) {
    if (!r.Key?.startsWith(LEDGER_PREFIX)) continue;
    ledgerIds.set(r.Key.slice(LEDGER_PREFIX.length), r.id);
    try { ledger.set(r.Key.slice(LEDGER_PREFIX.length), JSON.parse(r.ValueJson ?? '') as LedgerValue); } catch { /* an unreadable row counts as not processed */ }
  }
  // A file is done once recorded ok. An invalid file is tried again only when its eTag changes (someone replaced it).
  const todo = files.filter((f) => { const l = ledger.get(f.name!); return !l || (l.status === 'invalid' && l.etag !== f.eTag); });

  const report = emptyReport(todo.length ? 'ok' : 'nothing-new');
  report.filesSeen = files.length;
  report.filesLeftForNextRun = Math.max(0, todo.length - MAX_FILES_PER_RUN);
  if (!todo.length) return report;

  const intake = await store.items<ExistingIntake>('Intake');
  let tasks: ExistingTask[] | undefined;
  let saltRead: { v: string | undefined } | undefined;
  let knownKeys: Set<string> | undefined;
  // One ledger row per file: a file read again after it was replaced updates its row instead of adding a second one.
  const record = async (name: string, v: LedgerValue) => {
    const fields = { Title: `${LEDGER_PREFIX}${name}`, Key: `${LEDGER_PREFIX}${name}`, ValueJson: JSON.stringify(v), Scope: 'global' };
    const id = ledgerIds.get(name);
    if (id) await store.update('Settings', id, fields); else ledgerIds.set(name, (await store.create<{ id: number }>('Settings', fields)).id);
  };

  for (const f of todo.slice(0, MAX_FILES_PER_RUN)) {
    const name = f.name!;
    try {
      const text = await client.request<string>('GET', `/drives/${drive}/root:/${enc(`${PROPOSALS_DIR}/${name}`)}:/content`, { responseType: 'text', maxRetries: 1 });
      report.filesRead++;
      const parsed = parseProposalFile(text, name);
      if (!parsed.ok) {
        report.filesInvalid++; report.errors.push(`${name}: ${parsed.error}`);
        await record(name, { status: 'invalid', etag: f.eTag, at: now().toISOString(), error: parsed.error });
        continue;
      }
      if (parsed.file.proposals.some((p) => 'type' in p && p.type === 'looks done')) tasks ??= await store.items<ExistingTask>('Tasks', { filter: "fields/Status ne 'Done' and fields/Status ne 'Dropped'" });
      const hasCandidate = parsed.file.proposals.some((p) => 'type' in p && p.type === 'CRM candidate');
      const salt = (saltRead ??= { v: await loadSalt(store) }).v;
      // People are read only when a candidate needs checking. Their keys are brought up to date first, so a person added since the last sync is recognised.
      if (hasCandidate && !knownKeys) { if (salt) await syncPersonKeys(store, salt); knownKeys = salt ? await knownPersonKeys(store) : new Set<string>(); }
      const plan = planIngest(await withKeys(parsed.file, salt), name, { intake, tasks: tasks ?? [], knownKeys, noSalt: !salt }, now().toISOString());

      let failed = 0;
      if (plan.creates.length) {
        const created = await store.createMany('Intake', await Promise.all(plan.creates.map((c) => store.existingFields('Intake', c))));
        failed += created.filter((r) => r.id === null).length;
        // Keep the in-memory view current, so a later file in this run sees what this one wrote.
        created.forEach((r, i) => { if (r.id !== null) { const c = plan.creates[i]!; intake.push({ id: r.id, Title: String(c.Title), TriageState: String(c.TriageState), ProposalId: c.ProposalId as string, DedupeKey: c.DedupeKey as string | undefined }); } });
      }
      if (plan.updates.length) {
        const ok = await store.updateMany('Intake', await Promise.all(plan.updates.map(async (u) => ({ id: u.id, fields: await store.existingFields('Intake', u.fields) }))));
        failed += plan.updates.length - ok;
        for (const u of plan.updates) { const row = intake.find((r) => r.id === u.id); if (row) Object.assign(row, u.fields); }
      }
      if (plan.taskUpdates.length) {
        const ok = await store.updateMany('Tasks', await Promise.all(plan.taskUpdates.map(async (u) => ({ id: u.id, fields: await store.existingFields('Tasks', u.fields) }))));
        failed += plan.taskUpdates.length - ok;
        for (const u of plan.taskUpdates) { const t = tasks?.find((x) => x.id === u.id); if (t) Object.assign(t, u.fields); }
      }
      add(report.counts, plan.counts);
      if (failed) {
        // Not recorded: the next run plans the same file again, and the rows already written are skipped by their ProposalId.
        report.status = 'error'; report.errors.push(`${name}: ${failed} write(s) did not complete and will be retried`);
        continue;
      }
      await record(name, { status: 'ok', etag: f.eTag, at: now().toISOString(), counts: plan.counts });
    } catch (e) {
      report.status = 'error';
      report.errors.push(`${name}: ${e instanceof Error ? e.message : 'could not be read'}`);
    }
  }
  return report;
}

/** One line for the Triage page. Never includes file text. */
export function describeReport(r: IngestReport): string {
  if (r.status === 'columns-missing') return r.errors[0] ?? 'The list changes have not been applied yet.';
  const c = r.counts;
  const parts: string[] = [];
  if (c.created) parts.push(`${c.created} new`);
  if (c.updated) parts.push(`${c.updated} updated`);
  if (c.looksDone) parts.push(`${c.looksDone} marked "Looks done?"`);
  const sk = Object.entries(c.skipped).reduce((a, [k, b]) => a + (k === 'noSalt' ? 0 : b), 0);
  if (c.skipped.noSalt) parts.push(`${c.skipped.noSalt} contact candidate(s) wait for the dedupe salt (Admin)`);
  if (sk) parts.push(`${sk} left out as already known`);
  if (c.personal) parts.push(`${c.personal} personal item(s) discarded`);
  if (c.invalid) parts.push(`${c.invalid} item(s) not valid`);
  if (r.filesInvalid) parts.push(`${r.filesInvalid} file(s) not valid`);
  if (r.filesLeftForNextRun) parts.push(`${r.filesLeftForNextRun} file(s) wait for the next check`);
  if (r.status === 'error') return `Proposals were checked with problems: ${r.errors.length} issue(s). ${parts.join(', ')}`.trim();
  return parts.length ? `Proposals checked: ${parts.join(', ')}.` : 'No new proposals.';
}
