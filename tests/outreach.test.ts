import { describe, expect, it } from 'vitest';
import { candidateOf, draftFromCandidate, nameFromTitle, outreachDescription, outreachTitle } from '../src/domain/outreach';
import { proposalFor, resolveAcceptance } from '../src/domain/triage';
import type { IntakeItem } from '../src/domain/types';

// Invented data only.
const cand = { name: 'Avery Placeholder', email: 'avery.placeholder@example.com', orgDomain: 'example.org', firstSeen: '2026-12-01', messageCount: 3 };
const stored = (o: Record<string, unknown> = {}) => JSON.stringify({ proposalId: 'c1', type: 'CRM candidate', category: 'contact', domain: 'BlueHealer', title: 'Possible new contact', rationale: 'Writes often.', candidate: cand, ...o });
const row = (o: Partial<IntakeItem> = {}): IntakeItem => ({ id: 7, Title: 'Possible new contact', TriageState: 'Proposed', ProposedType: 'CRM candidate', ProposalJson: stored(), ...o });

describe('outreach helpers', () => {
  it('builds a title, with the reason after "about" and a length cap', () => {
    expect(outreachTitle('  Avery   Placeholder ')).toBe('Reach out to Avery Placeholder');
    expect(outreachTitle('Avery Placeholder', 'the pilot')).toBe('Reach out to Avery Placeholder about the pilot');
    expect(outreachTitle('x'.repeat(300))).toHaveLength(200);
  });
  it('describes the candidate without an address', () => {
    const d = outreachDescription(cand);
    expect(d).toBe('Possible new contact: Avery Placeholder. Organization: example.org. Seen in correspondence 3 times since 2026-12-01.');
    expect(d).not.toContain('@');
    expect(outreachDescription({ name: 'A B', messageCount: 1 })).toBe('Possible new contact: A B. Seen in correspondence 1 time.');
  });
  it('reads the candidate from stored JSON and ignores anything else', () => {
    expect(candidateOf(stored())?.name).toBe('Avery Placeholder');
    expect(candidateOf('not json')).toBeUndefined();
    expect(candidateOf(undefined)).toBeUndefined();
  });
  it('recovers a name from a title, and splits it for the form', () => {
    expect(nameFromTitle('Reach out to Avery Placeholder about the pilot')).toBe('Avery Placeholder');
    expect(nameFromTitle('Call the vendor')).toBeUndefined();
    expect(draftFromCandidate(cand, { id: 4, Title: 'Reach out to Avery Placeholder' })).toMatchObject({ firstName: 'Avery', lastName: 'Placeholder', email: 'avery.placeholder@example.com', taskId: 4 });
  });
});

describe('accepting a contact find', () => {
  it('turns a candidate into an outreach task with no address anywhere', () => {
    const r = resolveAcceptance(row(), { proposal: proposalFor(row()), date: '2026-12-06', boardReady: true });
    expect(r).toMatchObject({ list: 'Tasks', fields: { Title: 'Reach out to Avery Placeholder', Kind: 'Outreach', Status: 'Backlog', IntakeId: 7, Source: 'intake' } });
    expect(JSON.stringify((r as { fields: unknown }).fields)).not.toContain('@');
  });
  it('enters at Inbox when the board is not ready', () => {
    expect(resolveAcceptance(row(), { proposal: proposalFor(row()), date: '2026-12-06' })).toMatchObject({ fields: { Status: 'Inbox', Kind: 'Outreach' } });
  });
  it('makes a task proposal in the contact category an outreach task', () => {
    const json = JSON.stringify({ proposalId: 't1', type: 'task', category: 'contact', domain: 'BlueHealer', title: 'Reach out to Sam Fixture', rationale: 'r', outcome: 'Intro call booked', doneWhen: 'Booked', firstAction: 'Write the note', owner: 'Santiago', estimateMinutes: 15 });
    const it = row({ ProposedType: 'task', ProposalJson: json });
    expect(resolveAcceptance(it, { proposal: proposalFor(it), date: '2026-12-06', boardReady: true })).toMatchObject({ fields: { Kind: 'Outreach', Status: 'Backlog' } });
  });
  it('never gives other categories the Outreach kind', () => {
    const json = JSON.stringify({ proposalId: 't2', type: 'task', category: 'task', domain: 'BlueHealer', title: 'Draft the outline', rationale: 'r', outcome: 'o', doneWhen: 'd', firstAction: 'f', owner: 'Santiago', estimateMinutes: 15 });
    const it = row({ ProposedType: 'task', ProposalJson: json });
    expect((resolveAcceptance(it, { proposal: proposalFor(it), date: '2026-12-06', boardReady: true }) as { fields: Record<string, unknown> }).fields).not.toHaveProperty('Kind');
  });
  it('writes nothing for a candidate with no name', () => {
    const it = row({ ProposalJson: stored({ candidate: undefined }) });
    const r = resolveAcceptance(it, { proposal: { type: 'CRM candidate', title: 'Possible new contact' }, date: '2026-12-06' });
    expect(r).toMatchObject({ list: 'Intake', fields: {} });
  });
});
