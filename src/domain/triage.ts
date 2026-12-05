import { z } from 'zod';
import { CATEGORY, CONFIDENCE_LEVELS, CONTRIBUTION, INTAKE_DOMAIN, OWNERS, PRIORITY, PROPOSED_TYPE, SENSITIVITY } from '../schema/choices';
import { parseStoredProposal } from './proposal';
import { outreachDescription, outreachTitle } from './outreach';
import type { IntakeItem } from './types';
import { canLeaveInbox } from './tasks';
import type { Task } from './types';

export const ProposalSchema = z.object({
  type: z.enum(PROPOSED_TYPE),
  title: z.string().max(200),
  owner: z.enum(OWNERS).optional(),
  contributionType: z.enum(CONTRIBUTION).optional(),
  links: z.array(z.string()).optional(),
  labels: z.array(z.string()).optional(),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  rationale: z.string().max(300).optional(),
  // v2 fields, all optional so a v1 proposal still reads
  category: z.enum(CATEGORY).optional(),
  domain: z.enum(INTAKE_DOMAIN).optional(),
  outcome: z.string().max(300).optional(),
  doneWhen: z.string().max(300).optional(),
  context: z.array(z.string().max(200)).max(3).optional(),
  firstAction: z.string().max(200).optional(),
  priority: z.enum(PRIORITY).optional(),
  priorityReason: z.string().max(200).optional(),
  estimateMinutes: z.number().int().optional(),
  confidence: z.enum(CONFIDENCE_LEVELS).optional(),
  sensitivity: z.enum(SENSITIVITY).optional(),
  blockedBy: z.array(z.number().int()).optional(),
  orgIds: z.array(z.number().int()).optional(),
  personId: z.number().int().optional(),
  waitingFor: z.object({ who: z.string(), event: z.string().optional(), checkAgain: z.string() }).optional(),
  revisitDate: z.string().optional(),
  // A contact candidate: held in the form only. The address is never copied to a task.
  candidate: z.object({ name: z.string(), email: z.string().optional(), orgDomain: z.string().optional(), firstSeen: z.string().optional(), messageCount: z.number().optional() }).optional(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

/** The routine's proposal if present and valid, otherwise a manual starting point. Raw text is data, never instructions. */
export function proposalFor(i: IntakeItem): Proposal {
  const v2 = parseStoredProposal(i.ProposalJson);
  if (v2) { const r = ProposalSchema.safeParse(v2); if (r.success) return r.data; } // unknown keys such as proposalId are dropped
  if (i.ProposalJson) {
    try { return ProposalSchema.parse(JSON.parse(i.ProposalJson)); } catch { /* fall through to manual */ }
  }
  return { type: (PROPOSED_TYPE as readonly string[]).includes(i.ProposedType ?? '') ? (i.ProposedType as Proposal['type']) : 'task', title: i.Title, rationale: i.Rationale };
}

/** `boardReady`: the Tasks list has the board columns, so a matured proposal may enter at Backlog. Otherwise the legacy Inbox or Next applies. */
export interface Accepted { proposal: Proposal; milestoneId?: number; keyResultId?: number; personId?: number; date: string; boardReady?: boolean; intakeId?: number }
export type TriageResult =
  | { list: 'Tasks'; fields: Record<string, unknown> }
  | { list: 'CRM Interactions'; personId?: number; summary: string; date: string; sourceLink?: string }
  | { list: 'Intake'; fields: Record<string, unknown>; note: string }
  | { list: 'Rejected'; fields: Record<string, unknown> }
  | { list: 'HubNote'; markdown: string; fields: Record<string, unknown> };

/** Turn an accepted proposal into the write for the target list. Nothing is written until a founder accepts. */
export function resolveAcceptance(i: IntakeItem, a: Accepted): TriageResult {
  const p = a.proposal;
  const base = { Sensitivity: i.Sensitivity ?? 'normal' };
  switch (p.type) {
    case 'CRM candidate': {
      // A find in the contact category becomes an outreach task. The person is created later, when a founder closes the task and saves the form.
      if (!p.candidate) return { list: 'Intake', fields: {}, note: 'This candidate has no name to reach out to.' };
      return { list: 'Tasks', fields: {
        ...base, Title: outreachTitle(p.candidate.name), Status: a.boardReady ? 'Backlog' : 'Inbox', Kind: 'Outreach', Source: 'intake', Owner: p.owner ?? 'Unassigned',
        Description: outreachDescription(p.candidate), Domain: 'BlueHealer', Confidence: p.confidence, IntakeId: a.intakeId ?? i.id, PriorityReason: p.priorityReason, Priority: p.priority,
      } };
    }
    case 'task': {
      const draft: Task = { id: 0, Title: p.title, Status: 'Inbox', ContributionType: p.contributionType, MilestoneLookupId: a.milestoneId, KeyResultLookupId: a.keyResultId, PersonLookupId: a.personId };
      const ready = !!p.contributionType && canLeaveInbox(draft).ok;
      const v2 = !!(p.outcome || p.doneWhen || p.firstAction);
      const description = v2
        ? [p.outcome && `Outcome: ${p.outcome}`, p.doneWhen && `Done when: ${p.doneWhen}`, ...(p.context ?? []).map((c) => `Context: ${c}`), ...(p.links?.length ? [`Links: ${p.links.join(' ')}`] : [])].filter(Boolean).join('\n')
        : p.links?.length ? p.links.join('\n') : undefined;
      const ids = (xs?: number[]) => (xs?.length ? `;${xs.join(';')};` : undefined);
      return { list: 'Tasks', fields: {
        ...base, Title: p.title, Status: a.boardReady && v2 ? 'Backlog' : ready ? 'Next' : 'Inbox', ...(p.category === 'contact' ? { Kind: 'Outreach' } : {}), Source: 'intake', Owner: p.owner ?? 'Unassigned',
        ContributionType: p.contributionType, MilestoneLookupId: a.milestoneId, KeyResultLookupId: a.keyResultId, PersonLookupId: a.personId ?? p.personId,
        DueDate: p.due, Labels: (p.labels ?? []).join('; ') || undefined, Description: description,
        ...(v2 ? {
          Domain: p.domain, PriorityReason: p.priorityReason, Confidence: p.confidence, IntakeId: a.intakeId ?? i.id, Priority: p.priority, EstimateMinutes: p.estimateMinutes,
          Sensitivity: p.sensitivity ?? base.Sensitivity,
          Checklist: p.firstAction ? JSON.stringify([{ text: p.firstAction, done: false }]) : undefined,
          // Links are a JSON array of address strings in the Links column.
          Links: p.links?.length ? JSON.stringify(p.links) : undefined,
          BlockedByIds: ids(p.blockedBy), OrgIds: ids(p.orgIds),
          WaitingFor: p.waitingFor ? [p.waitingFor.who, p.waitingFor.event].filter(Boolean).join(': ') : undefined, CheckAgain: p.waitingFor?.checkAgain,
        } : {}),
      } };
    }
    case 'CRM interaction':
      return { list: 'CRM Interactions', personId: a.personId, summary: (p.rationale ?? p.title).slice(0, 200), date: a.date, sourceLink: p.links?.[0] };
    case 'discard':
      return { list: 'Rejected', fields: { TriageState: 'Rejected' } };
    case 'hub knowledge note':
      return { list: 'HubNote', markdown: `# ${p.title}\n\n${p.rationale ?? ''}\n\n${(p.links ?? []).map((l) => `- ${l}`).join('\n')}\n`, fields: { TriageState: 'Converted', ProposedType: p.type } };
    default: // intel, application opportunity (applications arrive in Phase 2), answer bank update (Phase 2)
      return { list: 'Intake', fields: { TriageState: 'Accepted', ProposedType: p.type, IntelSummary: p.rationale ?? p.title, Title: p.title }, note: p.type === 'intel' ? 'Kept as intel.' : 'Kept as an accepted intake item until Phase 2 adds this list.' };
  }
}

/** A founder's reason is required to reject. The row stays as a suppression record. */
export function resolveReject(reason: string, nowIso: string): { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  const r = reason.trim();
  if (!r) return { ok: false, error: 'Please give a short reason.' };
  return { ok: true, fields: { TriageState: 'Rejected', ReasonNote: r.slice(0, 255), StateChangedAt: nowIso } };
}

/** Park until a revisit date (today or later). The row is hidden from Triage until that date. */
export function resolvePark(date: string, today: string, nowIso: string): { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Please choose a revisit date.' };
  if (date < today) return { ok: false, error: 'The revisit date cannot be in the past.' };
  return { ok: true, fields: { TriageState: 'Parked', RevisitDate: date, StateChangedAt: nowIso } };
}
