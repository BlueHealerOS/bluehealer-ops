import { addDays, etToday } from '../domain/time.ts';
import { dealDataProblem } from '../domain/guards.ts';
import { defaultDirection, mostRestrictive, DIRECTIONS, INTERACTION_TYPES } from './model/defaults.ts';
import { deriveSystemFields, staleSystemFields, type SystemFields } from './model/derived.ts';
import { findPersonDuplicates, normalizeDomain, type PersonDuplicate } from './model/dedupe.ts';
import { displayName } from './model/names.ts';
import { dropNoteLinesFor, nameVariants } from './model/connections.ts';
import { wouldCycle } from './model/orgTree.ts';
import type { CrmInteraction, CrmOrg, CrmPerson, Direction, InteractionType, Owner, RankingConfig, Sensitivity, Stage } from './model/types.ts';
import { interactionFromRow, interactionToFields, mergeLogFromRow, mergeLogToFields, orgFromRow, orgToFields, personFromRow, personToFields, type MergeLogEntry, type WithEtag } from './graph/mappers.ts';
import { mergedPatch, parseSnapshot, repoint, type MergeChoices, type MergeSnapshot } from './model/merge.ts';
import { deletionPreview, deletionPreviewOrg } from './export.ts';
import { ConflictError, CrmValidationError, assertNoDealData, type CrmRepo } from './graph/repo.ts';
import { CRM_INTERACTIONS, CRM_MERGE_LOG, CRM_ORGANIZATIONS, CRM_PEOPLE, crmListDef, EMAIL_STATUSES, LANGUAGES, LAST_CONTACT_TYPES, TAG_MAX, TAGS, TEAM_TAG, NEWSLETTER_STATUSES, ORG_TYPES, OWNERS, PREFERRED_CHANNELS, RELATIONSHIP_TYPES, SPECIALTIES, STAGES, TIME_ZONES } from './schema.ts';

export interface CrmData { orgs: WithEtag<CrmOrg>[]; people: WithEtag<CrmPerson>[]; interactions: WithEtag<CrmInteraction>[]; mergeLog: MergeLogEntry[] }

/** Everything for the session, read in one pass. Held in memory by the caller; nothing is stored. */
export async function loadCrm(repo: CrmRepo): Promise<CrmData> {
  const [o, p, i, m] = await Promise.all([repo.listAll(CRM_ORGANIZATIONS), repo.listAll(CRM_PEOPLE), repo.listAll(CRM_INTERACTIONS), repo.listAll(CRM_MERGE_LOG)]);
  return { orgs: o.map(orgFromRow), people: p.map(personFromRow), interactions: i.map(interactionFromRow), mergeLog: m.map(mergeLogFromRow) };
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const bad = (m: string, f?: string): never => { throw new CrmValidationError(m, f); };
const oneOf = <T extends string>(v: unknown, set: readonly T[], label: string): T => (set.includes(v as T) ? (v as T) : bad(`Please choose a valid ${label}.`, label));
const score = (v: unknown, label: string): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 ? (v as number) : bad(`${label} must be a whole number from 1 to 5.`, label);
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const text = (v: unknown, label: string, max: number, required = false): string | undefined => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return required ? bad(`Please enter ${label}.`, label) : undefined;
  if (s.length > max) bad(`${cap(label)} is limited to ${max} characters.`, label);
  const p = dealDataProblem(s);
  if (p) bad(p, label);
  return s;
};

/** The D34 person card fields a founder may enter. Everything is optional. */
export type CardInput = Partial<Pick<CrmPerson, 'honorific' | 'firstName' | 'middleName' | 'lastName' | 'suffix' | 'goesBy' | 'degrees' | 'almaMater' | 'jobTitle' | 'alsoAffiliated' | 'otherEmails' | 'workPhone' | 'personalPhone' | 'whatsApp' | 'preferredChannel' | 'linkedIn' | 'profileLinks' | 'shortBio' | 'notes' | 'mutualConnectionIds' | 'mutualConnectionsNote' | 'birthday' | 'source' | 'location' | 'timeZone' | 'preferredLanguage' | 'lastVerified' | 'assistant' | 'specialty' | 'newsletterStatus' | 'mailingAddress' | 'personalContext' | 'lastContactDate' | 'lastContactType' | 'tags' | 'nextAction' | 'nextActionDate' | 'emailStatus' | 'country' | 'hubPath' | 'currentCity' | 'currentState' | 'currentCountry'>>;
export interface NewPerson extends CardInput {
  /** Required unless a first and last name are given: then the stored name is built from the parts. */
  name?: string; relationshipType: string; owner: Owner; organizationId?: number; email?: string; importance?: number; comfort?: number;
  agreedCheckIn?: string; stage?: Stage; sensitivity?: Sensitivity; sourceId?: string;
}
/** The fields a founder may edit. System fields are never in a patch. */
export type PersonPatch = Partial<Omit<NewPerson, 'sourceId'>>;

const col = (n: string) => crmListDef(CRM_PEOPLE).columns.find((c) => c.name === n);
const NOTE_FALLBACK_MAX = 5000; // Notes has no stated maximum; this only stops absurd input
const TEXT_LABELS: Partial<Record<keyof CardInput, [column: string, label: string]>> = {
  honorific: ['Honorific', 'the honorific'], firstName: ['FirstName', 'the first name'], middleName: ['MiddleName', 'the middle name'], lastName: ['LastName', 'the last name'],
  suffix: ['Suffix', 'the suffix'], goesBy: ['GoesBy', 'the name used in greetings'], degrees: ['Degrees', 'the degrees'], almaMater: ['AlmaMater', 'the alma mater'],
  jobTitle: ['JobTitle', 'the job title'], alsoAffiliated: ['AlsoAffiliated', 'the other affiliations'], workPhone: ['WorkPhone', 'the work phone'],
  personalPhone: ['PersonalPhone', 'the personal phone'], whatsApp: ['WhatsApp', 'the WhatsApp number'], profileLinks: ['ProfileLinks', 'the profile links'],
  shortBio: ['ShortBio', 'the short bio'], notes: ['Notes', 'the notes'], mutualConnectionsNote: ['MutualConnectionsNote', 'the mutual connections note'],
  source: ['Source', 'the source'], location: ['Location', 'the location'], assistant: ['Assistant', 'the assistant'], mailingAddress: ['MailingAddress', 'the mailing address'],
  personalContext: ['PersonalContext', 'the personal context'],
  nextAction: ['NextAction', 'the next action'], country: ['Country', 'the country'], hubPath: ['HubPath', 'the hub path'],
  currentCity: ['CurrentCity', 'the current city'], currentState: ['CurrentState', 'the current state'], currentCountry: ['CurrentCountry', 'the current country'],
};
const CHOICES: Partial<Record<keyof CardInput, [readonly string[], string]>> = {
  preferredChannel: [PREFERRED_CHANNELS, 'preferred channel'], timeZone: [TIME_ZONES, 'time zone'], preferredLanguage: [LANGUAGES, 'preferred language'],
  lastContactType: [LAST_CONTACT_TYPES, 'last contact type'], emailStatus: [EMAIL_STATUSES, 'email status'],
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A real calendar date written YYYY-MM-DD (so 2026-02-30 is refused). */
export function realDate(v: unknown): v is string {
  if (!isDate(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
/** Tags: up to 20, each 1 to TAG_MAX characters with no semicolon or line break, no currency figure; duplicates ignoring case collapse, and a known tag takes its listed spelling. */
export function cleanTags(v: unknown): string[] {
  if (!Array.isArray(v)) return bad('Please enter valid tags.', 'tags');
  const out: string[] = [];
  for (const raw of v as unknown[]) {
    const t = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (!t) continue;
    if (t.length > TAG_MAX) bad(`A tag is limited to ${TAG_MAX} characters.`, 'tags');
    if (/[;\r\n]/.test(t)) bad('A tag cannot contain a semicolon or a line break.', 'tags');
    const p = dealDataProblem(t); if (p) bad(p, 'tags');
    const known = TAGS.find((k) => k.toLowerCase() === t.toLowerCase()) ?? t;
    if (!out.some((o) => o.toLowerCase() === known.toLowerCase())) out.push(known);
  }
  if (out.length > 20) bad('Please keep to 20 tags or fewer.', 'tags');
  return out;
}
/** MM-DD or YYYY-MM-DD, a real calendar date (29 February allowed without a year). Never used in ranking. */
export function validBirthday(v: string): boolean {
  const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const month = Number(m[2]), day = Number(m[3]), year = m[1] ? Number(m[1]) : 2000;
  if (year < 1900 || month < 1 || month > 12) return false;
  return day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}
const CARD_KEYS = [...Object.keys(TEXT_LABELS), ...Object.keys(CHOICES), 'otherEmails', 'linkedIn', 'birthday', 'lastVerified', 'mutualConnectionIds', 'specialty', 'newsletterStatus', 'lastContactDate', 'nextActionDate', 'tags'] as (keyof CardInput)[];
export interface NewInteraction {
  personIds: number[]; summary: string; date?: string; type?: InteractionType; direction?: Direction; followUpNeeded?: boolean; sourceLink?: string;
}
export interface LogResult {
  interaction: WithEtag<CrmInteraction>;
  people: WithEtag<CrmPerson>[];
  /** People whose system fields could not be updated (changed by someone else). Recompute repairs them. */
  failed: { personId: number; message: string }[];
  task: { id: number } | null;
  warnings: string[];
}

type Sys = Pick<CrmPerson, 'lastTwoWayAt' | 'lastTouchAt' | 'lastDirection'>;
const SYSTEM_KEYS = ['lastTwoWayAt', 'lastTouchAt', 'lastDirection'] as const;
/** Only the system fields that differ and have a value. */
const sysPatch = (e: SystemFields, p: CrmPerson): Sys => {
  const out: Sys = {};
  if (e.lastTwoWayAt !== undefined && e.lastTwoWayAt !== p.lastTwoWayAt) out.lastTwoWayAt = e.lastTwoWayAt;
  if (e.lastTouchAt !== undefined && e.lastTouchAt !== p.lastTouchAt) out.lastTouchAt = e.lastTouchAt;
  if (e.lastDirection !== undefined && e.lastDirection !== p.lastDirection) out.lastDirection = e.lastDirection;
  return out;
};

export class CrmService {
  private repo: CrmRepo; private cfg: RankingConfig; private now: () => Date;
  constructor(repo: CrmRepo, cfg: RankingConfig, now: () => Date = () => new Date()) { this.repo = repo; this.cfg = cfg; this.now = now; }
  private today() { return etToday(this.now()); }

  load() { return loadCrm(this.repo); }

  async addOrganization(i: { name: string; orgType: string; domain?: string; relationshipToBH?: string; hubPath?: string; parentOrganizationId?: number }, data?: Pick<CrmData, 'orgs'>): Promise<WithEtag<CrmOrg>> {
    if (i.parentOrganizationId !== undefined && data && !data.orgs.some((o) => o.id === i.parentOrganizationId)) bad('That parent organization no longer exists. Reload.', 'parentOrganization');
    const fields = orgToFields({
      name: text(i.name, 'a name', 255, true), orgType: oneOf(i.orgType, ORG_TYPES, 'organization type'),
      domain: normalizeDomain(i.domain), relationshipToBH: i.relationshipToBH, hubPath: text(i.hubPath, 'the hub path', 255), parentOrganizationId: i.parentOrganizationId,
    });
    assertNoDealData(CRM_ORGANIZATIONS, fields);
    return orgFromRow(await this.repo.create(CRM_ORGANIZATIONS, fields));
  }

  /** Sets or clears the parent organization (acquisitions, ownership). An organization can never be its own ancestor. */
  async setParentOrganization(org: WithEtag<CrmOrg>, parentId: number | null, data: Pick<CrmData, 'orgs'>): Promise<WithEtag<CrmOrg>> {
    if (parentId !== null) {
      if (!data.orgs.some((o) => o.id === parentId)) bad('That parent organization no longer exists. Reload.', 'parentOrganization');
      if (wouldCycle(data.orgs, org.id, parentId)) bad('An organization cannot be its own parent or sit below one of its own child organizations.', 'parentOrganization');
    }
    return orgFromRow(await this.repo.update(CRM_ORGANIZATIONS, org.id, org.etag, orgToFields({ parentOrganizationId: parentId })));
  }

  /**
   * Deletes one organization (to the SharePoint recycle bin). "Independent" and organizations that still have people are refused: move or
   * delete the people first. Interactions that point to it lose that link (the interactions stay), and its child organizations lose their parent.
   * Every record that must change is checked first, so nothing is written if one of them changed.
   */
  async deleteOrganization(orgId: number, data: CrmData): Promise<{ interactionsUpdated: number; childrenCleared: number }> {
    const org = data.orgs.find((o) => o.id === orgId) as WithEtag<CrmOrg> | undefined;
    if (!org) return bad('That organization no longer exists. Reload.');
    if (org.name === 'Independent') bad('Independent holds people without an organization, so it cannot be deleted.');
    const pv = deletionPreviewOrg(orgId, data);
    if (pv.people.length) bad(`${pv.people.length} ${pv.people.length === 1 ? 'person still belongs' : 'people still belong'} to ${org.name}. Please move or delete them first.`);
    const fresh = await this.repo.get(CRM_ORGANIZATIONS, orgId);
    if (!fresh) bad('That organization no longer exists. Reload.');
    if (org.etag && fresh!.etag !== org.etag) throw new ConflictError();
    for (const [list, rows] of [[CRM_ORGANIZATIONS, pv.children], [CRM_INTERACTIONS, pv.interactions]] as const) { // preflight: nothing is written if one changed
      for (const r of rows) { const f = await this.repo.get(list, r.id); if (!f || (r.etag && f.etag !== r.etag)) throw new ConflictError(); }
    }
    for (const i of pv.interactions) await this.repo.update(CRM_INTERACTIONS, i.id, i.etag, interactionToFields({ organizationId: null }));
    await this.clearParentLinks(orgId, data);
    await this.repo.remove(CRM_ORGANIZATIONS, orgId);
    return { interactionsUpdated: pv.interactions.length, childrenCleared: pv.children.length };
  }

  /** For when an organization that is a parent is deleted: clears the link on its children first. Returns how many children changed. */
  async clearParentLinks(orgId: number, data: Pick<CrmData, 'orgs'>): Promise<number> {
    const children = data.orgs.filter((o) => o.parentOrganizationId === orgId) as WithEtag<CrmOrg>[];
    for (const c of children) await this.repo.update(CRM_ORGANIZATIONS, c.id, c.etag, orgToFields({ parentOrganizationId: null }));
    return children.length;
  }

  /**
   * Validates the D34 card fields that are present in `i`. `null` clears a field (as `undefined` is skipped). Free text goes through the
   * deal-data guard. Self references in MutualConnections are dropped. Maximums come from the schema, so the two cannot drift.
   */
  private card(i: { [K in keyof CardInput]?: CardInput[K] | null }, data: Pick<CrmData, 'people'> | undefined, selfId?: number): { [K in keyof CardInput]?: CrmPerson[K] | null } {
    const out: Record<string, unknown> = {};
    for (const k of CARD_KEYS) {
      const v: unknown = i[k];
      if (v === undefined) continue;
      if (v === null) { out[k] = k === 'newsletterStatus' ? 'not subscribed' : null; continue; }
      const t = TEXT_LABELS[k];
      if (t) { out[k] = text(v, t[1], col(t[0])?.max ?? NOTE_FALLBACK_MAX) ?? null; continue; }
      const c = CHOICES[k];
      if (c) { out[k] = v === '' ? null : oneOf(v, c[0], c[1]); continue; }
      switch (k) {
        case 'otherEmails': {
          const lines = [...new Set(String(v).split(/[\r\n;,]+/).map((l) => l.trim().toLowerCase()).filter(Boolean))];
          for (const l of lines) if (!EMAIL_RE.test(l)) bad(`The other email address "${l}" does not look right.`, 'otherEmails');
          const joined = lines.join('\n');
          if (joined.length > (col('OtherEmails')?.max ?? 500)) bad(`The other email addresses are limited to ${col('OtherEmails')?.max ?? 500} characters.`, 'otherEmails');
          out[k] = joined || null; break;
        }
        case 'linkedIn': {
          const u = text(v, 'the LinkedIn link', 255);
          if (u) { try { if (!/^https?:$/.test(new URL(u).protocol)) throw new Error('scheme'); } catch { bad('The LinkedIn link must be a web address that starts with http or https.', 'linkedIn'); } }
          out[k] = u ?? null; break;
        }
        case 'birthday': { const b = text(v, 'the birthday', 10); if (b && !validBirthday(b)) bad('The birthday must be MM-DD or YYYY-MM-DD, for example 03-14.', 'birthday'); out[k] = b ?? null; break; }
        case 'lastVerified': {
          if (v === '') { out[k] = null; break; }
          if (!isDate(v)) bad('The date last verified must be a date.', 'lastVerified');
          if ((v as string) > this.today()) bad('The date last verified cannot be in the future.', 'lastVerified');
          out[k] = v; break;
        }
        case 'lastContactDate': {
          if (v === '') { out[k] = null; break; }
          if (!realDate(v)) bad('The last contact date must be a full date, for example 2026-03-14.', 'lastContactDate');
          if ((v as string) > this.today()) bad('The last contact date cannot be in the future.', 'lastContactDate');
          out[k] = v; break;
        }
        case 'nextActionDate': {
          if (v === '') { out[k] = null; break; }
          if (!realDate(v)) bad('The next action date must be a full date, for example 2026-03-14.', 'nextActionDate');
          out[k] = v; break;
        }
        case 'tags': { const t = cleanTags(v); out[k] = t.length ? t : null; break; }
        case 'specialty': {
          if (!Array.isArray(v)) bad('Please choose valid specialties.', 'specialty');
          const vals = [...new Set((v as unknown[]).map((x) => oneOf(x, SPECIALTIES, 'specialty')))];
          out[k] = vals.length ? vals : null; break;
        }
        case 'newsletterStatus': out[k] = oneOf(v, NEWSLETTER_STATUSES, 'newsletter status'); break;
        case 'mutualConnectionIds': {
          if (!Array.isArray(v) || (v as unknown[]).some((x) => !Number.isInteger(x))) bad('Please choose valid mutual connections.', 'mutualConnections');
          const ids = [...new Set(v as number[])].filter((id) => id !== selfId);
          if (data) for (const id of ids) if (!data.people.some((p) => p.id === id)) bad('A mutual connection no longer exists. Reload.', 'mutualConnections');
          out[k] = ids.length ? ids : null; break;
        }
      }
    }
    return out as { [K in keyof CardInput]?: CrmPerson[K] | null };
  }

  /** People without an organization belong to "Independent". */
  async ensureIndependent(data: Pick<CrmData, 'orgs'>): Promise<WithEtag<CrmOrg>> {
    return data.orgs.find((o) => o.name === 'Independent') ?? this.addOrganization({ name: 'Independent', orgType: 'other' });
  }

  /**
   * Creates a person unless a possible duplicate exists (exact normalized email, or same normalized name in the same organization).
   * With duplicates and no `allowDuplicate`, nothing is written and the duplicates are returned ("Open existing" or "Create anyway").
   */
  async addPerson(i: NewPerson, data: CrmData, opts: { allowDuplicate?: boolean } = {}): Promise<{ person?: WithEtag<CrmPerson>; duplicates: PersonDuplicate[] }> {
    const card = this.card(i, data);
    const parts = { firstName: card.firstName ?? undefined, lastName: card.lastName ?? undefined, goesBy: card.goesBy ?? undefined };
    if ((parts.firstName || parts.lastName) && !(parts.firstName && parts.lastName)) bad('Please enter both a first name and a last name.', parts.firstName ? 'lastName' : 'firstName');
    const name = displayName(parts) ?? text(i.name, 'a name', 255, true)!;
    const owner = oneOf(i.owner, OWNERS, 'owner');
    // A team-tagged person needs no relationship type: it is set to the team type (D35). Everyone else must choose one.
    const relationshipType = !i.relationshipType && card.tags?.includes(TEAM_TAG) ? TEAM_TAG : oneOf(i.relationshipType, RELATIONSHIP_TYPES, 'relationship type');
    const stage = i.stage === undefined ? 'Active' : oneOf(i.stage, STAGES, 'stage');
    const email = text(i.email, 'an email address', 255)?.toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('That email address does not look right.', 'email');
    if (i.agreedCheckIn !== undefined && !isDate(i.agreedCheckIn)) bad('The agreed check-in must be a date.', 'agreedCheckIn');
    if (card.emailStatus && !email) bad('An email status needs an email address.', 'emailStatus');
    const organizationId = i.organizationId ?? (await this.ensureIndependent(data)).id;
    if (i.organizationId !== undefined && !data.orgs.some((o) => o.id === i.organizationId)) bad('That organization no longer exists. Reload.', 'organization');
    const sensitivity = i.sensitivity ? oneOf(i.sensitivity, ['Normal', 'Restricted'] as const, 'sensitivity') : this.cfg.familyInvestorsRestricted && relationshipType === 'family and friends' ? 'Restricted' : 'Normal';
    const duplicates = findPersonDuplicates({ name, email, emailStatus: card.emailStatus ?? undefined, organizationId, otherEmails: card.otherEmails ?? undefined, ...parts }, data.people, this.cfg);
    if (duplicates.length && !opts.allowDuplicate) return { duplicates };
    const fields = personToFields({
      name, organizationId, relationshipType, owner, email, importance: score(i.importance, 'Importance') ?? this.cfg.defaultImportance, comfort: score(i.comfort, 'Comfort'),
      agreedCheckIn: i.agreedCheckIn, stage, sensitivity, sourceId: text(i.sourceId, 'the source id', 255),
      ...card, newsletterStatus: card.newsletterStatus ?? 'not subscribed',
    });
    assertNoDealData(CRM_PEOPLE, fields);
    return { person: personFromRow(await this.repo.create(CRM_PEOPLE, fields)), duplicates };
  }

  /** Edits founder-editable fields with the eTag the record was loaded with. `null` clears an optional field. */
  async updatePerson(p: WithEtag<CrmPerson>, patch: { [K in keyof PersonPatch]?: PersonPatch[K] | null }, ctx: { data?: Pick<CrmData, 'people'>; resubscribeConfirmed?: boolean } = {}): Promise<WithEtag<CrmPerson>> {
    const out: { [K in keyof CrmPerson]?: CrmPerson[K] | null } = {};
    const card = this.card(patch, ctx.data, p.id);
    if (card.newsletterStatus === 'subscribed' && p.newsletterStatus === 'unsubscribed' && !ctx.resubscribeConfirmed)
      bad('This person asked to stop receiving the newsletter. Please confirm that they have asked to be added again.', 'newsletterStatus');
    Object.assign(out, card);
    // EmailStatus describes the Email: it needs one, and it is cleared with it.
    const emailAfter = patch.email === undefined ? p.email : patch.email === null ? undefined : text(patch.email, 'an email address', 255);
    if (card.emailStatus && !emailAfter) bad('An email status needs an email address.', 'emailStatus');
    if (!emailAfter && p.emailStatus && !('emailStatus' in card)) out.emailStatus = null;
    const hadParts = !!(p.firstName || p.lastName);
    if ('firstName' in card || 'lastName' in card || 'goesBy' in card) {
      const merged = { firstName: 'firstName' in card ? card.firstName ?? undefined : p.firstName, lastName: 'lastName' in card ? card.lastName ?? undefined : p.lastName, goesBy: 'goesBy' in card ? card.goesBy ?? undefined : p.goesBy };
      if ((merged.firstName || merged.lastName) && !(merged.firstName && merged.lastName)) bad('Please enter both a first name and a last name.', merged.firstName ? 'lastName' : 'firstName');
      const built = displayName(merged);
      if (built) out.name = built;
      else if (patch.name !== undefined && patch.name !== null) out.name = text(patch.name, 'a name', 255, true)!; // every part cleared: back to a typed name
    } else if (patch.name !== undefined && patch.name !== null) {
      const typed = text(patch.name, 'a name', 255, true)!;
      if (!hadParts) out.name = typed;
      else if (typed !== p.name) bad('The name is built from the first and last name. Please edit those instead.', 'name');
    }
    if (patch.organizationId !== undefined && patch.organizationId !== null) out.organizationId = patch.organizationId;
    if (patch.relationshipType !== undefined && patch.relationshipType !== null) out.relationshipType = oneOf(patch.relationshipType, RELATIONSHIP_TYPES, 'relationship type');
    if (patch.owner !== undefined && patch.owner !== null) out.owner = oneOf(patch.owner, OWNERS, 'owner');
    if (patch.stage !== undefined && patch.stage !== null) out.stage = oneOf(patch.stage, STAGES, 'stage');
    if (patch.sensitivity !== undefined && patch.sensitivity !== null) out.sensitivity = oneOf(patch.sensitivity, ['Normal', 'Restricted'] as const, 'sensitivity');
    if (patch.email !== undefined) out.email = patch.email === null ? null : text(patch.email, 'an email address', 255)?.toLowerCase() ?? null;
    if (patch.importance !== undefined) out.importance = patch.importance === null ? null : score(patch.importance, 'Importance');
    if (patch.comfort !== undefined) out.comfort = patch.comfort === null ? null : score(patch.comfort, 'Comfort');
    if (patch.agreedCheckIn !== undefined) out.agreedCheckIn = patch.agreedCheckIn === null ? null : isDate(patch.agreedCheckIn) ? patch.agreedCheckIn : bad('The agreed check-in must be a date.', 'agreedCheckIn');
    const fields = personToFields(out);
    if (!Object.keys(fields).length) return p;
    return personFromRow(await this.repo.update(CRM_PEOPLE, p.id, p.etag, fields));
  }

  /** Snooze writes AgreedCheckIn. The date must be after today. */
  async snooze(p: WithEtag<CrmPerson>, date: string) {
    if (!isDate(date) || date <= this.today()) bad('Please choose a date after today.', 'agreedCheckIn');
    return this.updatePerson(p, { agreedCheckIn: date });
  }
  /** Mute is Stage = Dormant. The caller keeps `previousStage` for the 10-second Undo. */
  async mute(p: WithEtag<CrmPerson>): Promise<{ person: WithEtag<CrmPerson>; previousStage: Stage }> {
    return { previousStage: p.stage, person: await this.updatePerson(p, { stage: 'Dormant' }) };
  }
  async setStage(p: WithEtag<CrmPerson>, stage: Stage) { return this.updatePerson(p, { stage }); }

  /**
   * Log contact: writes the interaction, then each person's LastTwoWayAt, LastTouchAt and LastDirection (a broadcast moves only
   * LastTouchAt), then optionally a follow-up task. Before any write it checks that every person is unchanged since loaded; if one
   * changed it throws ConflictError and writes nothing.
   */
  async logContact(i: NewInteraction, data: CrmData): Promise<LogResult> {
    const today = this.today();
    const summary = text(i.summary, 'a short summary', 200, true)!;
    const type = oneOf(i.type ?? 'email', INTERACTION_TYPES, 'type');
    const direction = i.direction === undefined ? defaultDirection(type) : oneOf(i.direction, DIRECTIONS, 'direction');
    const date = i.date ?? today;
    if (!isDate(date)) bad('Please choose a valid date.', 'date');
    if (date > today) bad('The date cannot be in the future.', 'date');
    const sourceLink = text(i.sourceLink, 'the source link', 255);
    const ids = [...new Set(i.personIds)];
    if (!ids.length) bad('Please choose at least one person.', 'people');
    const people = ids.map((id) => data.people.find((p) => p.id === id) ?? bad('A person in this contact no longer exists. Reload.', 'people'));

    for (const p of people) { // preflight: nothing is written if anyone changed
      const fresh = await this.repo.get(CRM_PEOPLE, p.id);
      if (!fresh) bad('A person in this contact no longer exists. Reload.', 'people');
      if (p.etag && fresh!.etag !== p.etag) throw new ConflictError();
    }

    const organizationId = people[0]!.organizationId;
    const sensitivity = mostRestrictive(people.map((p) => p.sensitivity));
    const row = await this.repo.create(CRM_INTERACTIONS, interactionToFields({ summary, date, type, direction, peopleIds: ids, organizationId, followUpNeeded: i.followUpNeeded === true, sourceLink, sensitivity }));
    const interaction = interactionFromRow(row);
    const all = [...data.interactions, interaction];

    const updated: WithEtag<CrmPerson>[] = [], failed: LogResult['failed'] = [], warnings: string[] = [];
    for (const p of people) {
      const patch = sysPatch(deriveSystemFields(p.id, all), p);
      if (!Object.keys(patch).length) { updated.push(p); continue; }
      try { updated.push(personFromRow(await this.repo.update(CRM_PEOPLE, p.id, p.etag, personToFields(patch)))); } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        failed.push({ personId: p.id, message: `${e.message} Use Recompute in Needs attention to repair ${p.name}.` });
        updated.push(p);
      }
    }

    let task: { id: number } | null = null;
    if (i.followUpNeeded) {
      const p = people[0]!;
      try {
        task = await this.repo.createTask({
          Title: `Follow up with ${p.name}`, Status: 'Next', Priority: 'P2', DueDate: addDays(today, 7), ContributionType: 'Relationship',
          Owner: p.owner, ExtId: `crm-person:${p.id}`, Source: 'manual', Description: `Follow-up from a logged contact on ${date}.`,
        });
        if (!task) warnings.push('There is no Tasks list, so no follow-up task was created. The flag stays on the interaction.');
      } catch (e) { warnings.push(`The follow-up task could not be created: ${(e as Error).message}`); }
    }
    return { interaction, people: updated, failed, task, warnings };
  }

  /** Repairs system fields that no longer match the interactions (the Recompute action). */
  async recompute(data: CrmData): Promise<{ updated: number; failed: { personId: number; message: string }[] }> {
    let updated = 0;
    const failed: { personId: number; message: string }[] = [];
    for (const { person, expected } of staleSystemFields(data.people, data.interactions)) {
      const clear = Object.fromEntries(SYSTEM_KEYS.filter((k) => expected[k] === undefined && person[k] !== undefined).map((k) => [k, null])) as { [K in keyof Sys]?: null };
      try { await this.repo.update(CRM_PEOPLE, person.id, (person as WithEtag<CrmPerson>).etag, personToFields({ ...clear, ...sysPatch(expected, person) })); updated++; } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        failed.push({ personId: person.id, message: e.message });
      }
    }
    return { updated, failed };
  }
  private async freshOrConflict(p: WithEtag<CrmPerson>) {
    const fresh = await this.repo.get(CRM_PEOPLE, p.id);
    if (!fresh) bad('A person in this change no longer exists. Reload.');
    if (p.etag && fresh!.etag !== p.etag) throw new ConflictError();
  }

  /**
   * Merges `lose` into `keep`: writes the merge log first (with everything Undo needs), re-points the losing person's interactions,
   * updates the surviving person (chosen fields, recomputed system fields), then deletes the losing person to the SharePoint recycle bin.
   * Not transactional: if it stops part-way the log entry stays, the losing person is still there, and running the merge again finishes it.
   */
  async mergePeople(keepId: number, loseId: number, choices: MergeChoices, data: CrmData, by: string): Promise<{ keep: WithEtag<CrmPerson>; log: MergeLogEntry }> {
    if (keepId === loseId) bad('Choose two different people.');
    const keep = data.people.find((p) => p.id === keepId), lose = data.people.find((p) => p.id === loseId);
    if (!keep || !lose) return bad('A person in this merge no longer exists. Reload.');
    await this.freshOrConflict(keep);
    await this.freshOrConflict(lose);
    const patch = mergedPatch(keep, lose, choices, this.cfg);
    const refs = data.people.filter((p) => p.id !== keepId && p.id !== loseId && p.mutualConnectionIds?.includes(loseId)) as WithEtag<CrmPerson>[];
    for (const r of refs) await this.freshOrConflict(r);
    const links = data.interactions.filter((i) => i.peopleIds.includes(loseId)).map((i) => ({ interactionId: i.id, peopleIds: [...i.peopleIds] }));
    const { etag: _e, ...loseFields } = lose as WithEtag<CrmPerson>; void _e;
    const snapshot: MergeSnapshot = { v: 1, kind: 'person', lose: loseFields, keepBefore: Object.fromEntries(Object.keys(patch).map((k) => [k, (keep as unknown as Record<string, unknown>)[k] ?? null])), links,
      ...(refs.length ? { mutualLinks: refs.map((r) => ({ personId: r.id, before: [...r.mutualConnectionIds!] })) } : {}) };
    const log = mergeLogFromRow(await this.repo.create(CRM_MERGE_LOG, mergeLogToFields({
      title: `Merged ${lose.name} into ${keep.name}`, kind: 'person', snapshot: JSON.stringify(snapshot), mergedIntoId: keepId, mergedAt: this.now().toISOString(), mergedBy: by, undone: false,
    })));
    for (const l of links) {
      const i = data.interactions.find((x) => x.id === l.interactionId)!;
      await this.repo.update(CRM_INTERACTIONS, i.id, i.etag, interactionToFields({ peopleIds: repoint(i.peopleIds, loseId, keepId) }));
    }
    const after = data.interactions.map((i) => (i.peopleIds.includes(loseId) ? { ...i, peopleIds: repoint(i.peopleIds, loseId, keepId) } : i));
    const merged = personFromRow(await this.repo.update(CRM_PEOPLE, keepId, keep.etag, personToFields({ ...patch, ...sysPatch(deriveSystemFields(keepId, after), keep) })));
    for (const r of refs) { // people who listed the losing person as a mutual connection now list the surviving one
      const ids = repoint(r.mutualConnectionIds!, loseId, keepId).filter((id) => id !== r.id);
      await this.repo.update(CRM_PEOPLE, r.id, r.etag, personToFields({ mutualConnectionIds: ids.length ? ids : null }));
    }
    await this.repo.remove(CRM_PEOPLE, loseId);
    return { keep: merged, log };
  }

  /** Recreates the losing person from the log (with a new item id), puts the interactions and the surviving person's fields back, and blanks the snapshot. */
  async undoMerge(logId: number, data: CrmData): Promise<{ restored: WithEtag<CrmPerson>; keep: WithEtag<CrmPerson> }> {
    const entry = data.mergeLog.find((e) => e.id === logId);
    if (!entry) return bad('That merge was not found. Reload.');
    if (entry.undone) return bad('This merge was already undone.');
    const snap = parseSnapshot(entry.snapshot);
    if (!snap) return bad('This merge log entry cannot be read, so it cannot be undone.');
    const keep = data.people.find((p) => p.id === entry.mergedIntoId);
    if (!keep) return bad('The record it was merged into no longer exists, so it cannot be undone.');
    await this.freshOrConflict(keep);
    const oldId = snap.lose.id;
    const { id: _id, ...fields } = snap.lose; void _id;
    let restored = personFromRow(await this.repo.create(CRM_PEOPLE, personToFields(fields)));
    const restoredInteractions = data.interactions.map((i) => ({ ...i }));
    for (const l of snap.links) {
      const cur = restoredInteractions.find((i) => i.id === l.interactionId);
      if (!cur) continue; // deleted since
      const ids = l.peopleIds.map((x) => (x === oldId ? restored.id : x));
      await this.repo.update(CRM_INTERACTIONS, cur.id, (cur as WithEtag<CrmInteraction>).etag, interactionToFields({ peopleIds: ids }));
      cur.peopleIds = ids;
    }
    const keepRow = await this.repo.update(CRM_PEOPLE, keep.id, keep.etag, personToFields({ ...snap.keepBefore, ...sysPatch(deriveSystemFields(keep.id, restoredInteractions), { ...keep, ...Object.fromEntries(Object.entries(snap.keepBefore).filter(([, v]) => v !== null)) } as CrmPerson) }));
    const sys = sysPatch(deriveSystemFields(restored.id, restoredInteractions), restored);
    if (Object.keys(sys).length) restored = personFromRow(await this.repo.update(CRM_PEOPLE, restored.id, restored.etag, personToFields(sys)));
    for (const l of snap.mutualLinks ?? []) { // put the losing person back in other people's mutual connections
      const cur = await this.repo.get(CRM_PEOPLE, l.personId);
      if (!cur) continue; // deleted since
      const have = personFromRow(cur).mutualConnectionIds ?? [];
      const hadKeep = l.before.includes(keep.id);
      const ids = have.map((id) => (id === keep.id && !hadKeep ? restored.id : id));
      if (!ids.includes(restored.id)) ids.push(restored.id);
      await this.repo.update(CRM_PEOPLE, cur.id, cur.etag, personToFields({ mutualConnectionIds: ids }));
    }
    await this.repo.update(CRM_MERGE_LOG, entry.id, entry.etag, mergeLogToFields({ undone: true, snapshot: '' })); // no personal data kept for an undone merge
    return { restored, keep: personFromRow(keepRow) };
  }

  /** Deletes one person: interactions only they were in, their place in shared interactions, merge log snapshots of them, then the person. Everything goes to the SharePoint recycle bin. */
  async deletePerson(personId: number, data: CrmData): Promise<{ interactionsDeleted: number; interactionsUpdated: number; mergeLogsDeleted: number; peopleUpdated: number }> {
    const p = data.people.find((x) => x.id === personId);
    if (!p) return bad('That person no longer exists. Reload.');
    await this.freshOrConflict(p);
    const pv = deletionPreview(personId, data);
    for (const o of pv.others) await this.freshOrConflict(o); // nothing is deleted if someone else changed a record we must edit
    const names = nameVariants(p);
    for (const o of pv.others) { // other people's mutual connections and notes about this person
      const note = dropNoteLinesFor(o.mutualConnectionsNote, names).note;
      const ids = (o.mutualConnectionIds ?? []).filter((x) => x !== personId);
      await this.repo.update(CRM_PEOPLE, o.id, o.etag, personToFields({ mutualConnectionIds: ids.length ? ids : null, mutualConnectionsNote: note ?? null }));
    }
    for (const i of pv.solo) await this.repo.remove(CRM_INTERACTIONS, i.id);
    for (const i of pv.shared) await this.repo.update(CRM_INTERACTIONS, i.id, i.etag, interactionToFields({ peopleIds: i.peopleIds.filter((x) => x !== personId) }));
    for (const e of pv.mergeLogs) await this.repo.remove(CRM_MERGE_LOG, e.id);
    await this.repo.remove(CRM_PEOPLE, personId);
    return { interactionsDeleted: pv.solo.length, interactionsUpdated: pv.shared.length, mergeLogsDeleted: pv.mergeLogs.length, peopleUpdated: pv.others.length };
  }

}
