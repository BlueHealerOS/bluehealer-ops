import type { CompanySnapshot, CompanySource } from './types';

/** Fictional sample data only. This repository is public. */
export const FIXTURE_SNAPSHOT: CompanySnapshot = {
  domains: [
    { id: 'regulatory', name: 'Regulatory', lastVerified: '2026-12-10', reviewDue: '2026-12-24', openCommissions: 1, registerRows: 0, summary: 'Sample: position summary of two to ten lines, with sources.' },
    { id: 'engineering', name: 'Engineering', lastVerified: '2026-12-10', reviewDue: '2026-12-24', openCommissions: 0, registerRows: 1, summary: 'Sample: design status in two to ten lines, with sources.' },
    { id: 'commercial', name: 'Commercial', lastVerified: null, reviewDue: null, openCommissions: 0, registerRows: 0, summary: 'Sample: project not created yet.' },
    { id: 'lead', name: 'Lead', lastVerified: '2026-12-10', reviewDue: '2026-12-17', openCommissions: 0, registerRows: 0, summary: 'Sample: priorities and triage; no CURRENT file of its own.' },
  ],
  current: [
    { domainId: 'regulatory', openQuestions: ['Sample question one.'], sources: ['Sample source note A'] },
    { domainId: 'engineering', openQuestions: [], sources: ['Sample source note B'] },
    { domainId: 'lead', openQuestions: [], sources: ['Sample source note C'] },
  ],
  commissions: [
    { id: 'C-SAM-001', domainId: 'engineering', goal: 'Scope a formative session (sample)', date: '2026-12-10', state: 'verified' },
    { id: 'C-SAM-002', domainId: 'regulatory', goal: 'Read wording for a funding application (sample)', date: '2026-12-10', state: 'commissioned' },
  ],
  interfaces: [{ id: 'IR-SAM-001', from: 'engineering', to: 'regulatory', request: 'Sample: read wording before outside use.', status: 'open' }],
  conflicts: [{ id: 'X-SAM-001', conflict: 'Sample: two notes disagree on one fact.', status: 'awaiting founder' }],
};

export const fixtureSource: CompanySource = { load: async () => FIXTURE_SNAPSHOT };
/** The one place a real source would be swapped in later. Today it is the fixture, so there is no network and no hub access. */
export const companySource: CompanySource = fixtureSource;
