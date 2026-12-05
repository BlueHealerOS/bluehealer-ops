import { describe, expect, it } from 'vitest';
import { planIngest, type IngestExisting } from '../src/domain/ingest';
import { maturity } from '../src/domain/maturity';
import { parseProposalFile, type ProposalV2 } from '../src/domain/proposal';

// Invented data only.
const NOW = '2026-12-06T23:00:00.000Z';
const key = (c: string) => `u:${c.repeat(32)}`;
const full = (o: Record<string, unknown> = {}) => ({ proposalId: 'p1', type: 'task', category: 'task', domain: 'BlueHealer', title: 'Draft the test protocol outline', rationale: 'The note asks for it.', ...o });
const MATURE = { outcome: 'An outline exists.', doneWhen: 'Jay has read it.', firstAction: 'Copy the headings.', owner: 'Santiago', estimateMinutes: 60 };
const file = (...proposals: unknown[]) => {
  const r = parseProposalFile(JSON.stringify({ schemaVersion: 2, generated: 'x', proposals }), 'proposals-a.json');
  if (!r.ok) throw new Error(r.error);
  return r.file;
};
const none: IngestExisting = { intake: [], tasks: [] };
const plan = (f: ReturnType<typeof file>, e: IngestExisting = none) => planIngest(f, 'proposals-a.json', e, NOW);

describe('maturity', () => {
  const m = (o: Record<string, unknown>) => maturity(file(full(o)).proposals[0] as ProposalV2);
  it('is Proposed when a task meets the standard', () => expect(m(MATURE)).toMatchObject({ state: 'Proposed', matured: true, missing: [] }));
  it('names what a task still needs, and stays Triaged without a key', () => {
    expect(m({})).toEqual({ state: 'Triaged', matured: false, missing: ['the outcome', 'the definition of done', 'the first next action', 'an owner', 'a size'] });
  });
  it('is Registered when it carries a dedupe key but is not mature', () => expect(m({ dedupeKey: key('a') }).state).toBe('Registered'));
  it('asks for a verb-first title', () => expect(m({ ...MATURE, title: 'Protocol outline' }).missing).toEqual(['a title that starts with a verb']));
  it('treats other types as complete once the contract accepts them', () => {
    expect(m({ type: 'intel', category: 'tool or plugin' })).toMatchObject({ state: 'Proposed', matured: true });
  });
  it('treats a stub as Proposed with nothing to mature', () => {
    expect(maturity(file({ proposalId: 's', domain: 'JHU', date: '2026-12-01', handle: 'h1' }).proposals[0]!).state).toBe('Proposed');
  });
});

describe('planIngest: creating rows', () => {
  it('creates an Intake row for a find with no intakeId, at the state its maturity earns', () => {
    const p = plan(file(full(MATURE), full({ proposalId: 'p2' })));
    expect(p.creates).toHaveLength(2);
    expect(p.creates[0]).toMatchObject({ Title: 'Draft the test protocol outline', RawSource: 'routine find', Source: 'agent', TriageState: 'Proposed', ProposalId: 'p1', ProposalFile: 'proposals-a.json', Category: 'task', Domain: 'BlueHealer', StateChangedAt: NOW, Sensitivity: 'normal' });
    expect(p.creates[1]).toMatchObject({ TriageState: 'Triaged' });
    expect(p.counts.created).toBe(2);
  });
  it('keeps the whole proposal in ProposalJson and no raw text', () => {
    const p = plan(file(full(MATURE)));
    expect(JSON.parse(p.creates[0]!.ProposalJson as string)).toMatchObject({ proposalId: 'p1', outcome: 'An outline exists.' });
    expect(p.creates[0]).not.toHaveProperty('Raw');
  });
  it('keeps a stub free of content: only domain, date and the handle', () => {
    const p = plan(file({ proposalId: 's1', domain: 'Vector Control', date: '2026-12-01', handle: 'item-7' }));
    expect(p.creates[0]).toEqual({
      Title: 'Vector Control item', Domain: 'Vector Control', RawSource: 'routine find', Source: 'agent', ReceivedAt: '2026-12-01T12:00:00.000Z', TriageState: 'Proposed',
      ProposalId: 's1', ProposalFile: 'proposals-a.json', StateChangedAt: NOW, Sensitivity: 'normal', Rationale: 'Handle item-7',
    });
  });
  it('keeps a candidate address inside ProposalJson only', () => {
    const p = plan(file(full({ proposalId: 'c1', type: 'CRM candidate', category: 'contact', title: 'Possible new contact', candidate: { name: 'Avery Placeholder', email: 'avery.placeholder@example.com', firstSeen: '2026-12-01', messageCount: 2 } })));
    const row = p.creates[0]!;
    expect(row.Title).toBe('Possible new contact');
    for (const [k, v] of Object.entries(row)) if (k !== 'ProposalJson') expect(String(v), k).not.toMatch(/avery|example\.com/i);
    expect(row.ProposalJson).toContain('avery.placeholder@example.com');
  });
  it('carries a restricted flag and an owner suggestion', () => {
    expect(plan(file(full({ sensitivity: 'restricted', owner: 'Jay' }))).creates[0]).toMatchObject({ Sensitivity: 'restricted', Owner: 'Jay' });
  });
  it('counts personal and invalid items and writes nothing for them', () => {
    const r = parseProposalFile(JSON.stringify({ schemaVersion: 2, generated: 'x', proposals: [{ domain: 'personal' }, { nonsense: 1 }, full()] }), 'f.json');
    if (!r.ok) throw new Error('expected ok');
    const p = planIngest(r.file, 'f.json', none, NOW);
    expect(p.counts).toMatchObject({ personal: 1, invalid: 1, created: 1 });
  });
});

describe('planIngest: never proposes the same thing twice', () => {
  const row = (o: Record<string, unknown>) => ({ id: 1, Title: 't', ...o }) as IngestExisting['intake'][number];
  it('skips a proposalId that was already ingested', () => {
    const p = plan(file(full()), { intake: [row({ ProposalId: 'p1' })], tasks: [] });
    expect(p.creates).toEqual([]); expect(p.counts.skipped.alreadyIngested).toBe(1);
  });
  it('counts the same id twice in one file once', () => {
    expect(plan(file(full(), full())).creates).toHaveLength(1);
  });
  it.each(['Rejected', 'Parked', 'Accepted', 'Converted'])('suppresses a key held by a %s row', (state) => {
    const p = plan(file(full({ dedupeKey: key('a') })), { intake: [row({ DedupeKey: key('a'), TriageState: state })], tasks: [] });
    expect(p.creates).toEqual([]); expect(p.counts.skipped.suppressed).toBe(1);
  });
  it('does not create a second open row for the same key', () => {
    const p = plan(file(full({ dedupeKey: key('a') })), { intake: [row({ DedupeKey: key('a'), TriageState: 'Proposed' })], tasks: [] });
    expect(p.creates).toEqual([]); expect(p.counts.skipped.duplicateOpen).toBe(1);
  });
  it('lets a different key through', () => {
    expect(plan(file(full({ dedupeKey: key('b') })), { intake: [row({ DedupeKey: key('a'), TriageState: 'Rejected' })], tasks: [] }).creates).toHaveLength(1);
  });
  it('does not count a row against itself when the proposal targets it by intakeId', () => {
    const p = plan(file(full({ intakeId: 1, dedupeKey: key('a') })), { intake: [row({ DedupeKey: key('a'), TriageState: 'New' })], tasks: [] });
    expect(p.counts.skipped.suppressed + p.counts.skipped.duplicateOpen).toBe(0);
  });
});

describe('planIngest: updating a row a proposal targets', () => {
  const base = { id: 4, Title: 'Captured link', TriageState: 'New' };
  it('fills blank fields, moves New forward, and leaves Title alone', () => {
    const p = plan(file(full({ intakeId: 4, ...MATURE })), { intake: [base], tasks: [] });
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0]!.id).toBe(4);
    expect(p.updates[0]!.fields).toMatchObject({ ProposedType: 'task', Category: 'task', Domain: 'BlueHealer', ProposalId: 'p1', TriageState: 'Proposed', StateChangedAt: NOW });
    expect(p.updates[0]!.fields).not.toHaveProperty('Title');
    expect(p.counts.updated).toBe(1);
  });
  it('never overwrites a value that is already set', () => {
    const p = plan(file(full({ intakeId: 4, ...MATURE })), { intake: [{ ...base, Category: 'contact', Rationale: 'A founder wrote this.' }], tasks: [] });
    expect(p.updates[0]!.fields).not.toHaveProperty('Category');
    expect(p.updates[0]!.fields).not.toHaveProperty('Rationale');
  });
  it('never moves a row a founder has decided, or moves one backward', () => {
    for (const state of ['Accepted', 'Rejected', 'Parked', 'Converted']) {
      const p = plan(file(full({ intakeId: 4, ...MATURE })), { intake: [{ ...base, TriageState: state }], tasks: [] });
      expect(p.updates.every((u) => !('TriageState' in u.fields)), state).toBe(true);
    }
    const back = plan(file(full({ intakeId: 4 })), { intake: [{ ...base, TriageState: 'Proposed' }], tasks: [] });
    expect(back.updates.every((u) => !('TriageState' in u.fields))).toBe(true);
  });
  it('leaves a row that already holds a proposal, and skips an unknown row', () => {
    expect(plan(file(full({ intakeId: 4 })), { intake: [{ ...base, ProposalJson: '{}' }], tasks: [] }).counts.skipped.alreadyProposed).toBe(1);
    expect(plan(file(full({ intakeId: 99 })), { intake: [base], tasks: [] }).counts.skipped.unknownIntake).toBe(1);
  });
});

describe('planIngest: looks done', () => {
  const ld = (taskId: number, id = 'd1') => full({ proposalId: id, type: 'looks done', title: 'Send the agenda', taskId });
  it('sets the flag on an open task that has none, and writes no Intake row', () => {
    const p = plan(file(ld(7)), { intake: [], tasks: [{ id: 7, Status: 'In progress' }] });
    expect(p.taskUpdates).toEqual([{ id: 7, fields: { LooksDone: true } }]);
    expect(p.creates).toEqual([]);
  });
  it('never flags a closed or already flagged task, and never sets Done', () => {
    for (const t of [{ id: 7, Status: 'Done' as const }, { id: 7, Status: 'Dropped' as const }, { id: 7, Status: 'Backlog' as const, LooksDone: true }]) {
      expect(plan(file(ld(7)), { intake: [], tasks: [t] }).taskUpdates).toEqual([]);
    }
    const p = plan(file(ld(7), ld(7, 'd2')), { intake: [], tasks: [{ id: 7, Status: 'Backlog' }] });
    expect(p.taskUpdates).toHaveLength(1);
    expect(p.taskUpdates.every((u) => !('Status' in u.fields) && !('ClosedBy' in u.fields) && !('CompletedAt' in u.fields))).toBe(true);
  });
  it('skips a task that does not exist', () => {
    expect(plan(file(ld(8))).counts.skipped.unknownTask).toBe(1);
  });
});
