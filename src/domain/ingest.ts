// Turns one parsed proposals file into the writes that ingest may make (docs/intake-loop/STAGE0-REPORT.md section 5). Pure: no network.
// Rules: create Intake rows and fill blank fields only, never overwrite a value; move a row's state forward only, never out of a founder's
// decision; drop anything already proposed, parked, rejected or accepted; keep Vector Control and JHU items as stubs with no content.
import type { ParsedProposals, FullProposal, StubProposal } from './proposal';
import { isStub } from './proposal';
import { maturity } from './maturity';
import type { IntakeItem, Task } from './types';

export type ExistingIntake = Pick<IntakeItem, 'id' | 'Title' | 'TriageState' | 'ProposalId' | 'DedupeKey' | 'ProposalJson' | 'ProposedType' | 'Rationale' | 'Category' | 'Domain' | 'ProposalFile'>;
export type ExistingTask = Pick<Task, 'id' | 'Status' | 'LooksDone'>;
export interface IngestExisting {
  intake: ExistingIntake[]; tasks: ExistingTask[];
  /** Keys of every known CRM person (from EmailKeys). A candidate whose key is here is already known. */
  knownKeys?: Set<string>;
  /** No dedupe salt exists yet: a candidate cannot be checked against known people, so it is not created. */
  noSalt?: boolean;
}

export interface IngestCounts {
  created: number; updated: number; looksDone: number; personal: number; invalid: number;
  /** Not written because something already covers it. */
  skipped: { alreadyIngested: number; suppressed: number; duplicateOpen: number; alreadyProposed: number; unknownIntake: number; unknownTask: number; taskClosedOrFlagged: number; knownPerson: number; noSalt: number };
}
export interface IngestPlan {
  creates: Record<string, unknown>[];
  updates: { id: number; fields: Record<string, unknown> }[];
  taskUpdates: { id: number; fields: Record<string, unknown> }[];
  counts: IngestCounts;
}

export const emptyCounts = (): IngestCounts => ({ created: 0, updated: 0, looksDone: 0, personal: 0, invalid: 0, skipped: { alreadyIngested: 0, suppressed: 0, duplicateOpen: 0, alreadyProposed: 0, unknownIntake: 0, unknownTask: 0, taskClosedOrFlagged: 0, knownPerson: 0, noSalt: 0 } });

/** States in which a founder has decided. A key that matches one of these is suppressed. */
const DECIDED = new Set(['Accepted', 'Converted', 'Rejected', 'Parked']);
/** Ingest may move a row only along this order. */
const ORDER = ['New', 'Triaged', 'Registered', 'Proposed'];

export const STUB_TITLE: Record<StubProposal['domain'], string> = { 'Vector Control': 'Vector Control item', JHU: 'JHU item' };

export function planIngest(file: ParsedProposals, fileName: string, existing: IngestExisting, nowIso: string): IngestPlan {
  const plan: IngestPlan = { creates: [], updates: [], taskUpdates: [], counts: emptyCounts() };
  const c = plan.counts;
  c.personal = file.dropped.personal;
  c.invalid = file.dropped.invalid.length;

  const byId = new Map(existing.intake.map((i) => [i.id, i]));
  const proposalIds = new Set(existing.intake.map((i) => i.ProposalId).filter((x): x is string => !!x));
  // Keys of rows in any state, so a find that was rejected or parked is never proposed again, and an open duplicate is not created twice.
  const keyRows = new Map<string, ExistingIntake[]>();
  for (const i of existing.intake) if (i.DedupeKey) keyRows.set(i.DedupeKey, [...(keyRows.get(i.DedupeKey) ?? []), i]);
  const tasks = new Map(existing.tasks.map((t) => [t.id, t]));
  const flagged = new Set<number>();

  for (const p of file.proposals) {
    if (proposalIds.has(p.proposalId)) { c.skipped.alreadyIngested++; continue; }
    proposalIds.add(p.proposalId); // the same id twice in one file counts once

    if (isStub(p)) {
      plan.creates.push({
        Title: STUB_TITLE[p.domain], Domain: p.domain, RawSource: 'routine find', Source: 'agent', ReceivedAt: `${p.date}T12:00:00.000Z`,
        TriageState: 'Proposed', ProposalId: p.proposalId, ProposalFile: fileName, StateChangedAt: nowIso, Sensitivity: 'normal',
        // The handle is the only pointer to the item. It is kept in the Rationale column, which is plain text and never exported.
        Rationale: `Handle ${p.handle}`,
      });
      c.created++;
      continue;
    }
    const full: FullProposal = p;

    if (full.type === 'looks done') {
      const t = full.taskId === undefined ? undefined : tasks.get(full.taskId);
      if (!t) { c.skipped.unknownTask++; continue; }
      if (t.LooksDone || t.Status === 'Done' || t.Status === 'Dropped' || flagged.has(t.id)) { c.skipped.taskClosedOrFlagged++; continue; }
      flagged.add(t.id);
      plan.taskUpdates.push({ id: t.id, fields: { LooksDone: true } });
      c.looksDone++;
      continue;
    }

    // A contact candidate is checked against the people already in CRM. Without a salt there is no way to check, so it waits.
    if (full.type === 'CRM candidate') {
      if (existing.noSalt) { c.skipped.noSalt++; continue; }
      if (full.dedupeKey && existing.knownKeys?.has(full.dedupeKey)) { c.skipped.knownPerson++; continue; }
    }

    // Suppression and duplicates by key. The row a proposal targets (by intakeId) never counts against itself.
    if (full.dedupeKey) {
      const hits = (keyRows.get(full.dedupeKey) ?? []).filter((r) => r.id !== full.intakeId);
      if (hits.some((r) => DECIDED.has(r.TriageState ?? ''))) { c.skipped.suppressed++; continue; }
      if (hits.length) { c.skipped.duplicateOpen++; continue; }
    }

    const m = maturity(full);
    const stored = {
      ProposedType: full.type, Rationale: full.rationale, Category: full.category, Domain: full.domain, ProposalFile: fileName, ProposalId: full.proposalId,
      ProposalJson: JSON.stringify(full), ...(full.dedupeKey ? { DedupeKey: full.dedupeKey } : {}),
    };

    if (full.intakeId !== undefined) {
      const row = byId.get(full.intakeId);
      if (!row) { c.skipped.unknownIntake++; continue; }
      if (row.ProposalJson || row.ProposalId) { c.skipped.alreadyProposed++; continue; }
      // Fill blanks only.
      const fields: Record<string, unknown> = {};
      const current = row as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(stored)) if (current[k] === undefined || current[k] === '') fields[k] = v;
      const from = ORDER.indexOf(row.TriageState ?? 'New');
      if (from >= 0 && ORDER.indexOf(m.state) > from) { fields.TriageState = m.state; fields.StateChangedAt = nowIso; }
      if (Object.keys(fields).length) { plan.updates.push({ id: row.id, fields }); c.updated++; if (full.dedupeKey) keyRows.set(full.dedupeKey, [...(keyRows.get(full.dedupeKey) ?? []), row]); }
      continue;
    }

    // A find with no Intake row. The candidate's address stays inside ProposalJson and is never copied to a title or another field.
    plan.creates.push({
      Title: full.type === 'CRM candidate' ? 'Possible new contact' : full.title, ...stored, RawSource: 'routine find', Source: 'agent', ReceivedAt: nowIso,
      TriageState: m.state, StateChangedAt: nowIso, Sensitivity: full.sensitivity ?? 'normal', ...(full.owner ? { Owner: full.owner } : {}),
    });
    c.created++;
    if (full.dedupeKey) keyRows.set(full.dedupeKey, [...(keyRows.get(full.dedupeKey) ?? []), { id: -1, Title: '', TriageState: m.state }]);
  }
  return plan;
}
