import { mostRestrictive } from './defaults.ts';
import { normalizeEmail } from './dedupe.ts';
import type { CrmPerson, NewsletterStatus } from './types.ts';

/** Fields a founder can choose between when merging two people. System fields are recomputed, never chosen. */
export const MERGE_FIELDS = ['name', 'organizationId', 'relationshipType', 'owner', 'email', 'importance', 'comfort', 'agreedCheckIn', 'stage', 'sensitivity'] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];
export type MergeChoice = 'keep' | 'lose';
export type MergeChoices = Partial<Record<MergeField, MergeChoice>>;

const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** D34 survivorship. Name parts follow the chosen name. These single values keep the kept record's value and fill a blank from the other record. */
export const FILL_FIELDS = ['degrees', 'almaMater', 'jobTitle', 'workPhone', 'personalPhone', 'whatsApp', 'preferredChannel', 'linkedIn', 'profileLinks', 'shortBio', 'notes', 'birthday', 'source', 'location', 'timeZone', 'preferredLanguage', 'lastVerified', 'assistant', 'mailingAddress', 'personalContext', 'nextAction', 'nextActionDate', 'country', 'hubPath', 'currentCity', 'currentState', 'currentCountry'] as const;
export const NAME_PART_FIELDS = ['honorific', 'firstName', 'middleName', 'lastName', 'suffix', 'goesBy'] as const;
/** Combined by union, never overwritten. */
export const UNION_FIELDS = ['otherEmails', 'alsoAffiliated', 'mutualConnectionsNote', 'mutualConnectionIds', 'specialty'] as const;
/** Every field a person merge can write on the surviving record. */
export type MergePatchField = MergeField | (typeof FILL_FIELDS)[number] | (typeof NAME_PART_FIELDS)[number] | (typeof UNION_FIELDS)[number] | 'newsletterStatus' | 'tags' | 'lastContactDate' | 'lastContactType' | 'emailStatus';
export type MergePatch = { [K in MergePatchField]?: CrmPerson[K] | null };

const NEWSLETTER_RANK: Record<NewsletterStatus, number> = { 'not subscribed': 0, subscribed: 1, unsubscribed: 2 };
/** The stricter status wins: unsubscribed over subscribed over not subscribed. A missing status counts as not subscribed. */
export function stricterNewsletter(a: NewsletterStatus | undefined, b: NewsletterStatus | undefined): NewsletterStatus {
  const x = a ?? 'not subscribed', y = b ?? 'not subscribed';
  return NEWSLETTER_RANK[x] >= NEWSLETTER_RANK[y] ? x : y;
}
/** Lines of a note, trimmed, without blanks. */
export const noteLines = (v: string | undefined): string[] => (v ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
/** Union of lines, keeping the first spelling and the first position, compared without case. */
export function unionLines(...parts: (string | undefined)[]): string | undefined {
  const seen = new Set<string>(), out: string[] = [];
  for (const l of parts.flatMap(noteLines)) { const k = l.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(l); } }
  return out.length ? out.join('\n') : undefined;
}

/** The record that survives keeps its values, except a blank field takes the other record's value. Founders can override each field. */
export function defaultChoices(keep: CrmPerson, lose: CrmPerson): MergeChoices {
  const out: MergeChoices = {};
  for (const f of MERGE_FIELDS) out[f] = blank(keep[f]) && !blank(lose[f]) ? 'lose' : 'keep';
  return out;
}

const sameValue = (a: unknown, b: unknown) => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a ?? []) === JSON.stringify(b ?? []) : (blank(a) && blank(b)) || a === b);

/**
 * The values to write on the surviving record: only fields whose resulting value differs. A merged record is never less restrictive than
 * either record. D34 fields: name parts follow the chosen name; the other record's Email goes into OtherEmails; OtherEmails, AlsoAffiliated,
 * MutualConnectionsNote, MutualConnections and Specialty are unions (MutualConnections never includes either merged person); NewsletterStatus
 * keeps the stricter value; the remaining new fields keep the kept record's value and fill a blank from the other record.
 * `cfg` is only needed to ignore placeholder addresses when moving an email to OtherEmails.
 */
export function mergedPatch(keep: CrmPerson, lose: CrmPerson, choices: MergeChoices, cfg: Parameters<typeof normalizeEmail>[1] = { placeholderEmailPatterns: [] }): MergePatch {
  const patch: MergePatch = {};
  const set = (f: MergePatchField, v: unknown) => { if (!sameValue(v, keep[f])) (patch as Record<string, unknown>)[f] = blank(v) ? null : v; };
  const chosen = (f: MergeField) => ((choices[f] ?? 'keep') === 'lose' ? lose[f] : keep[f]);
  for (const f of MERGE_FIELDS) set(f, f === 'sensitivity' ? mostRestrictive([keep.sensitivity, lose.sensitivity]) : chosen(f));

  const nameFrom = (choices.name ?? 'keep') === 'lose' ? lose : keep;
  for (const f of NAME_PART_FIELDS) set(f, nameFrom[f]);
  for (const f of FILL_FIELDS) set(f, blank(keep[f]) ? lose[f] : keep[f]);

  const email = (chosen('email') as string | undefined)?.toLowerCase();
  // D35: a role address (a shared mailbox) is never moved into OtherEmails, where it would become a duplicate key. The snapshot still holds it.
  const asOther = (r: CrmPerson) => (r.emailStatus === 'Role address' ? undefined : r.email);
  const otherEmail = [asOther(keep), asOther(lose)].find((e) => e && e.toLowerCase() !== email && normalizeEmail(e, cfg));
  const others = noteLines(unionLines(keep.otherEmails, lose.otherEmails, otherEmail)).filter((l) => l.toLowerCase() !== email);
  set('otherEmails', others.length ? others.join('\n') : undefined);
  set('alsoAffiliated', unionLines(keep.alsoAffiliated, lose.alsoAffiliated));
  set('mutualConnectionsNote', unionLines(keep.mutualConnectionsNote, lose.mutualConnectionsNote));
  const mutual = [...new Set([...(keep.mutualConnectionIds ?? []), ...(lose.mutualConnectionIds ?? [])])].filter((id) => id !== keep.id && id !== lose.id);
  set('mutualConnectionIds', mutual);
  set('specialty', [...new Set([...(keep.specialty ?? []), ...(lose.specialty ?? [])])]);
  const tags = [...(keep.tags ?? [])];
  for (const t of lose.tags ?? []) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t); // case-insensitive union, first spelling kept
  set('tags', tags);
  // LastContactDate keeps the later date and LastContactType follows the record that supplied it (the kept record's type on a tie, a blank type filled).
  const loseLater = !!lose.lastContactDate && (!keep.lastContactDate || lose.lastContactDate > keep.lastContactDate);
  const lcFrom = loseLater ? lose : keep, lcOther = loseLater ? keep : lose;
  set('lastContactDate', lcFrom.lastContactDate);
  set('lastContactType', blank(lcFrom.lastContactType) && lcFrom.lastContactDate === lcOther.lastContactDate ? lcOther.lastContactType : lcFrom.lastContactType);
  // EmailStatus follows the surviving Email: the chosen record's status, or the other record's when both hold the same address and the chosen one has none.
  const emailFrom = (choices.email ?? 'keep') === 'lose' ? lose : keep, emailOther = emailFrom === keep ? lose : keep;
  const sameAddress = !!emailFrom.email && emailFrom.email.toLowerCase() === (emailOther.email ?? '').toLowerCase();
  set('emailStatus', !email ? undefined : emailFrom.emailStatus ?? (sameAddress ? emailOther.emailStatus : undefined));
  const status = stricterNewsletter(keep.newsletterStatus, lose.newsletterStatus);
  if (status !== (keep.newsletterStatus ?? 'not subscribed')) patch.newsletterStatus = status;
  return patch;
}

/** What Undo merge needs: the whole losing record, the surviving record's values before the merge, and each re-pointed interaction's people. */
export interface MergeSnapshot {
  v: 1;
  kind: 'person';
  lose: Omit<CrmPerson, 'etag'>;
  /** Values of the fields the merge changed on the surviving record; null means the field was empty. */
  keepBefore: MergePatch;
  links: { interactionId: number; peopleIds: number[] }[];
  /** D34: other people whose MutualConnections named the losing person, with their list before the merge. Absent in older log entries. */
  mutualLinks?: { personId: number; before: number[] }[];
}

export function parseSnapshot(json: string | undefined): MergeSnapshot | null {
  try {
    const s = JSON.parse(json ?? '') as Partial<MergeSnapshot>;
    return s && s.v === 1 && s.kind === 'person' && s.lose && typeof s.lose.id === 'number' && Array.isArray(s.links) && s.keepBefore ? (s as MergeSnapshot) : null;
  } catch { return null; }
}

/** Replace one person id by another in an interaction's people, keeping order and removing duplicates. */
export function repoint(peopleIds: number[], from: number, to: number): number[] {
  const out: number[] = [];
  for (const id of peopleIds) { const x = id === from ? to : id; if (!out.includes(x)) out.push(x); }
  return out;
}
