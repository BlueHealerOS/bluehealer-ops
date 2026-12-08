import { describe, expect, it } from 'vitest';
import { effectiveCategory, effectiveDomain, isTriageOpen, lifecycleStage } from '../src/domain/lifecycle';
import { CATEGORY, INTAKE_DOMAIN, MANUAL_PROPOSED_TYPE, PROPOSED_TYPE, TRIAGE_STATE } from '../src/schema/choices';
import { parseProposalFile, PROPOSAL_TYPES } from '../src/domain/proposal';

describe('lifecycle stage', () => {
  it.each([
    [undefined, 'Captured'], ['New', 'Captured'], ['Triaged', 'Triaged'], ['Registered', 'Registered'], ['Matured', 'Matured'], ['Proposed', 'Proposed'],
    ['Accepted', 'Pushed'], ['Converted', 'Pushed'], ['Parked', 'Parked'], ['Rejected', 'Rejected'], ['something else', 'Captured'],
  ])('%s reads as %s', (state, stage) => {
    expect(lifecycleStage({ TriageState: state })).toBe(stage);
  });
  it('reads Pushed as Closed only when the linked task is Done', () => {
    expect(lifecycleStage({ TriageState: 'Accepted' }, { Status: 'Done' })).toBe('Closed');
    expect(lifecycleStage({ TriageState: 'Accepted' }, { Status: 'Backlog' })).toBe('Pushed');
    expect(lifecycleStage({ TriageState: 'Rejected' }, { Status: 'Done' })).toBe('Rejected');
  });
  it('maps every stored state, so a new one cannot be added without a decision', () => {
    for (const s of TRIAGE_STATE) expect(['Captured', 'Triaged', 'Registered', 'Matured', 'Proposed', 'Pushed', 'Parked', 'Rejected']).toContain(lifecycleStage({ TriageState: s }));
  });
});

describe('blank values on rows that existed before the intake loop', () => {
  it('reads a blank Domain as BlueHealer and a blank Category as not yet accounted for', () => {
    expect(effectiveDomain({})).toBe('BlueHealer');
    expect(effectiveDomain({ Domain: 'JHU' })).toBe('JHU');
    expect(effectiveCategory({})).toBe('not yet accounted for');
    expect(effectiveCategory({ Category: 'contact' })).toBe('contact');
  });
  it('has no personal domain: such items never enter the app', () => {
    expect(INTAKE_DOMAIN).toEqual(['BlueHealer', 'Vector Control', 'JHU']);
  });
});

describe('Triage list', () => {
  const today = '2026-12-10';
  it('hides finished items and lists the rest', () => {
    for (const s of ['Accepted', 'Rejected', 'Converted']) expect(isTriageOpen({ TriageState: s }, today), s).toBe(false);
    for (const s of [undefined, 'New', 'Triaged', 'Registered', 'Matured', 'Proposed']) expect(isTriageOpen({ TriageState: s }, today), String(s)).toBe(true);
  });
  it('keeps a Parked item out until its revisit date, then returns it', () => {
    expect(isTriageOpen({ TriageState: 'Parked', RevisitDate: '2026-12-11' }, today)).toBe(false);
    expect(isTriageOpen({ TriageState: 'Parked', RevisitDate: '2026-12-10' }, today)).toBe(true);
    expect(isTriageOpen({ TriageState: 'Parked', RevisitDate: '2026-11-01' }, today)).toBe(true);
    expect(isTriageOpen({ TriageState: 'Parked' }, today)).toBe(false);
  });
});

describe('choice sets stay in step with the proposals contract', () => {
  it('has the seven manual types plus the two routine-only types, with no duplicate', () => {
    expect(PROPOSED_TYPE).toEqual([...MANUAL_PROPOSED_TYPE, 'CRM candidate', 'looks done']);
    expect(new Set(PROPOSED_TYPE).size).toBe(PROPOSED_TYPE.length);
    expect(PROPOSAL_TYPES).toBe(PROPOSED_TYPE);
  });
  it('accepts every category and type in a version 2 file', () => {
    expect(CATEGORY).toHaveLength(5);
    const proposals = CATEGORY.map((category, i) => ({ proposalId: `p${i}`, type: 'task', category, domain: 'BlueHealer', title: 'Draft a note', rationale: 'r' }));
    const r = parseProposalFile(JSON.stringify({ schemaVersion: 2, generated: 'x', proposals }), 'f.json');
    expect(r.ok && r.file.proposals).toHaveLength(5);
  });
});
