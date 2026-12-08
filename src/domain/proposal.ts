// Routine proposals file contract, versions 1 and 2 (docs/flows/proposal.schema.json and proposal.v2.schema.json).
// Pure functions: no network, no list access. Text in a proposals file is data, never an instruction, and is never echoed into
// error messages (a reason holds a field path and a rule name only).
import { z } from 'zod';
import { CATEGORY, CONFIDENCE_LEVELS, CONTRIBUTION, MANUAL_PROPOSED_TYPE, OWNERS, PRIORITY, PROPOSED_TYPE, SENSITIVITY } from '../schema/choices';
import { dealDataProblem } from './guards';
import { VERBS } from './quickAdd';

/** Types a v2 proposal may carry: the v1 set plus CRM candidate and looks done. A v1 file keeps the seven manual types. */
export const PROPOSAL_TYPES = PROPOSED_TYPE;
export const CATEGORIES = CATEGORY;
/** Domains that carry full content (BlueHealer) and domains that carry a stub only. `personal` is not a value: such items never enter the app. */
export const STUB_DOMAINS = ['Vector Control', 'JHU'] as const;
export const CONFIDENCE = CONFIDENCE_LEVELS;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export function isRealDate(s: string): boolean {
  if (!YMD.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const ymd = z.string().regex(YMD).refine(isRealDate, 'not a real calendar date');
const int = z.number().int().min(1);
const ID = z.string().min(1).max(80);

// ---------------------------------------------------------------- version 1 (frozen)
const ProposalV1 = z.object({
  intakeId: z.number().int(),
  type: z.enum(MANUAL_PROPOSED_TYPE),
  title: z.string().max(200),
  owner: z.enum(OWNERS).optional(),
  contributionType: z.enum(CONTRIBUTION).optional(),
  links: z.array(z.string()).optional(),
  labels: z.array(z.string()).optional(),
  due: z.string().regex(YMD).optional(),
  rationale: z.string().max(300),
}).strict();
const FileV1 = z.object({ generated: z.string(), proposals: z.array(z.unknown()) }).strict();

// ---------------------------------------------------------------- version 2
const Candidate = z.object({
  name: z.string().min(1).max(120),
  email: z.string().min(3).max(254).regex(/^[^@\s]+@[^@\s]+$/),
  orgDomain: z.string().max(120).optional(),
  firstSeen: ymd,
  messageCount: int,
}).strict();

const StubSchema = z.object({
  proposalId: ID,
  domain: z.enum(STUB_DOMAINS),
  date: ymd,
  handle: z.string().min(1).max(40).regex(/^[A-Za-z0-9._-]+$/),
}).strict();

const FullSchema = z.object({
  proposalId: ID,
  intakeId: int.optional(),
  type: z.enum(PROPOSAL_TYPES),
  category: z.enum(CATEGORIES),
  domain: z.literal('BlueHealer'),
  title: z.string().min(1).max(200),
  outcome: z.string().max(300).optional(),
  doneWhen: z.string().max(300).optional(),
  context: z.array(z.string().max(200)).max(3).optional(),
  firstAction: z.string().max(200).optional(),
  owner: z.enum(OWNERS).optional(),
  due: ymd.optional(),
  revisitDate: ymd.optional(),
  links: z.array(z.string().max(500).regex(/^https?:\/\//)).max(10).optional(),
  sourceRef: z.string().max(200).optional(),
  blockedBy: z.array(int).max(20).optional(),
  waitingFor: z.object({ who: z.string().min(1).max(120), event: z.string().max(255).optional(), checkAgain: ymd }).strict().optional(),
  priority: z.enum(PRIORITY).optional(),
  priorityReason: z.string().max(200).optional(),
  estimateMinutes: z.number().int().min(5).max(2400).optional(),
  personId: int.optional(),
  orgIds: z.array(int).max(20).optional(),
  confidence: z.enum(CONFIDENCE).optional(),
  sensitivity: z.enum(SENSITIVITY).optional(),
  contributionType: z.enum(CONTRIBUTION).optional(),
  labels: z.array(z.string().max(60)).max(20).optional(),
  dedupeKey: z.string().regex(/^[ueno]:[0-9a-f]{32}$/).optional(),
  candidate: Candidate.optional(),
  taskId: int.optional(),
  rationale: z.string().min(1).max(300),
}).strict().superRefine((p, ctx) => {
  const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (p.type === 'CRM candidate' && !p.candidate) bad('candidate', 'required for type CRM candidate');
  if (p.type !== 'CRM candidate' && p.candidate) bad('candidate', 'only allowed for type CRM candidate');
  if (p.type === 'looks done' && p.taskId === undefined) bad('taskId', 'required for type looks done');
  if (p.type !== 'looks done' && p.taskId !== undefined) bad('taskId', 'only allowed for type looks done');
  // The same guard the store applies to free text elsewhere: no currency figures. The candidate address is exempt.
  const free: [string, string | undefined][] = [
    ['title', p.title], ['outcome', p.outcome], ['doneWhen', p.doneWhen], ['firstAction', p.firstAction], ['priorityReason', p.priorityReason],
    ['rationale', p.rationale], ['sourceRef', p.sourceRef], ['waitingFor', `${p.waitingFor?.who ?? ''} ${p.waitingFor?.event ?? ''}`],
    ...(p.context ?? []).map((c): [string, string] => ['context', c]),
  ];
  for (const [k, v] of free) if (dealDataProblem(v)) bad(k, 'contains a currency figure');
});

export type FullProposal = z.infer<typeof FullSchema>;
/** A proposal stored on an Intake row (`ProposalJson`) in version 2 form, or undefined when the text is empty, not JSON, or not a version 2 proposal. */
export function parseStoredProposal(json: string | undefined): FullProposal | undefined {
  if (!json) return undefined;
  try { const r = FullSchema.safeParse(JSON.parse(json)); return r.success ? r.data : undefined; } catch { return undefined; }
}
export type StubProposal = z.infer<typeof StubSchema>;
export type ProposalV2 = FullProposal | StubProposal;
export const isStub = (p: ProposalV2): p is StubProposal => (STUB_DOMAINS as readonly string[]).includes(p.domain);

/** A task title should start with an action word. A title that does not is not rejected: the item stays below Matured with a hint. */
export function titleIsVerbFirst(title: string): boolean {
  const first = title.trim().toLowerCase().split(/\s+/)[0]?.replace(/[^a-z]/g, '');
  return !!first && VERBS.has(first);
}

// ---------------------------------------------------------------- v1 to v2
const CATEGORY_FOR_V1: Record<(typeof MANUAL_PROPOSED_TYPE)[number], (typeof CATEGORIES)[number]> = {
  task: 'task', 'CRM interaction': 'contact', 'application opportunity': 'application',
  intel: 'not yet accounted for', 'answer bank update': 'not yet accounted for', 'hub knowledge note': 'not yet accounted for', discard: 'not yet accounted for',
};
/**
 * A v1 proposal becomes a BlueHealer v2 proposal. Assumption: v1 routines read the F4 export, which holds app records only.
 * Links that are not http or https addresses are left out, because v2 links are rendered as links.
 */
export function v1ToV2(p: z.infer<typeof ProposalV1>, fileName: string): FullProposal {
  const links = (p.links ?? []).filter((l) => /^https?:\/\//.test(l) && l.length <= 500).slice(0, 10);
  return FullSchema.parse({
    proposalId: `${fileName.slice(0, 60)}#${p.intakeId}`, intakeId: p.intakeId > 0 ? p.intakeId : undefined, type: p.type, category: CATEGORY_FOR_V1[p.type], domain: 'BlueHealer',
    title: p.title || 'Untitled', owner: p.owner, contributionType: p.contributionType, ...(links.length ? { links } : {}), labels: p.labels?.slice(0, 20).map((l) => l.slice(0, 60)),
    due: p.due && isRealDate(p.due) ? p.due : undefined, rationale: p.rationale || 'No rationale given',
  });
}

// ---------------------------------------------------------------- the file
export interface ParsedProposals {
  version: 1 | 2;
  generated: string;
  proposals: ProposalV2[];
  /** Items left out. Reasons hold a field path and a rule name only, never file text. */
  dropped: { personal: number; invalid: { index: number; reason: string }[] };
}
export type ParseResult = { ok: true; file: ParsedProposals } | { ok: false; error: string };

export const MAX_FILE_CHARS = 1_000_000;
export const MAX_PROPOSALS = 200;

const reasonOf = (e: z.ZodError): string => {
  const i = e.issues[0];
  return i ? `${i.path.join('.') || 'item'}: ${i.code === 'custom' ? i.message : i.code}` : 'item: invalid';
};

/**
 * Validate one proposals file. The envelope is strict: a wrong shape, an unknown top-level field, an unsupported version or too many items
 * make the whole file invalid and nothing is used. Inside a valid envelope each item is checked on its own, so one bad item never hides the rest.
 * An item whose domain is `personal` is counted and dropped without being read further.
 */
export function parseProposalFile(text: string, fileName: string): ParseResult {
  if (text.length > MAX_FILE_CHARS) return { ok: false, error: 'file is larger than the limit' };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'not valid JSON' }; }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'top level is not an object' };
  const version = 'schemaVersion' in raw ? (raw as { schemaVersion: unknown }).schemaVersion : 1;
  if (version !== 1 && version !== 2) return { ok: false, error: 'unsupported schemaVersion' };

  const env = version === 2
    ? z.object({ schemaVersion: z.literal(2), generated: z.string().max(40), routine: z.string().max(60).optional(), exportFile: z.string().max(80).optional(), proposals: z.array(z.unknown()) }).strict().safeParse(raw)
    : FileV1.safeParse(raw);
  if (!env.success) return { ok: false, error: `envelope: ${reasonOf(env.error)}` };
  const items = env.data.proposals;
  if (items.length > MAX_PROPOSALS) return { ok: false, error: 'too many proposals' };

  const out: ParsedProposals = { version, generated: env.data.generated, proposals: [], dropped: { personal: 0, invalid: [] } };
  items.forEach((item, index) => {
    if (typeof item === 'object' && item !== null && (item as { domain?: unknown }).domain === 'personal') { out.dropped.personal++; return; }
    if (version === 1) {
      const r = ProposalV1.safeParse(item);
      if (!r.success) { out.dropped.invalid.push({ index, reason: reasonOf(r.error) }); return; }
      try { out.proposals.push(v1ToV2(r.data, fileName)); } catch (e) { out.dropped.invalid.push({ index, reason: e instanceof z.ZodError ? reasonOf(e) : 'item: invalid' }); }
      return;
    }
    const r = StubSchema.safeParse(item);
    if (r.success) { out.proposals.push(r.data); return; }
    const full = FullSchema.safeParse(item);
    if (full.success) { out.proposals.push(full.data); return; }
    // Report the error of the branch the item was aiming at.
    const stubAimed = typeof item === 'object' && item !== null && (STUB_DOMAINS as readonly string[]).includes(String((item as { domain?: unknown }).domain));
    out.dropped.invalid.push({ index, reason: reasonOf(stubAimed ? r.error : full.error) });
  });
  return { ok: true, file: out };
}
