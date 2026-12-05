// Sheet import planning. Pure: parsed sheet rows and the current records in, a report and the writes to make out. Writes nothing.
// Rule for every automated write: create new records and fill blanks, never overwrite a value that is already set. Manual edits in the app can.
import { dealDataProblem } from '../../domain/guards.ts';
import { findPersonDuplicates, normalizeDomain, normalizeName, personEmails } from '../model/dedupe.ts';
import { isTeam } from '../model/team.ts';
import { displayName } from '../model/names.ts';
import type { CrmOrg, CrmPerson, RankingConfig } from '../model/types.ts';
import { CRM_PEOPLE, crmListDef, EMAIL_STATUSES, LANGUAGES, LAST_CONTACT_TYPES, TEAM_TAG, NEWSLETTER_STATUSES, ORG_TYPES, OWNERS, PREFERRED_CHANNELS, RELATIONSHIP_TYPES, REL_TO_BH, SENSITIVITIES, SPECIALTIES, STAGES, TIME_ZONES } from '../schema.ts';
import { cleanTags, realDate, validBirthday } from '../service.ts';
import { planHash } from './plan.ts';

/** One parsed sheet row: header text to trimmed cell text. File reading is a separate step. */
export type SheetRow = Record<string, string>;
export interface SheetInput { orgs: SheetRow[]; people: SheetRow[] }
export interface SheetCurrent { orgs: CrmOrg[]; people: CrmPerson[] }

export const SHEET_PREFIX = 'sheet:';
const EXAMPLE_PREFIX = 'example-';

type Fields = Partial<CrmPerson>;
export type SheetStatus = 'new' | 'update' | 'unchanged' | 'conflict' | 'skipped' | 'invalid';
export interface SheetPlanRow { kind: 'person' | 'organization'; key: string; status: SheetStatus; reason?: string; filled?: string[]; kept?: string[] }
export interface OrgCreate { name: string; orgType: string; domain?: string; relationshipToBH?: string; parentName?: string }
export interface PersonCreate { key: string; sourceId: string; orgName: string; fields: Fields & { name: string; relationshipType: string; owner: CrmPerson['owner'] } }
export interface PersonUpdate { key: string; personId: number; fill: Fields }
/** A MutualConnections link by sheet key or existing person id. Applied in the second pass, after every person exists. */
export type PersonRef = { key: string } | { id: number };
export interface MutualLink { from: PersonRef; to: PersonRef }
export interface SheetPlan {
  version: 1; configVersion: string;
  rows: SheetPlanRow[];
  creates: { orgs: OrgCreate[]; people: PersonCreate[] };
  updates: { people: PersonUpdate[]; orgParents: { orgName: string; parentName: string }[] };
  mutual: MutualLink[];
  /** Organizations named in the sheet that are not confirmed (not Y) and do not exist yet. Listed for Santiago, never created. */
  orgsToConfirm: string[];
  unresolvedMutual: { key: string; target: string }[];
  hash: string;
}

const col = (n: string) => crmListDef(CRM_PEOPLE).columns.find((c) => c.name === n);
const max = (n: string) => col(n)?.max;
const clean = (s: string | undefined) => (s ?? '').replace(/\r\n?/g, '\n').trim();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const lines = (v: string) => [...new Set(v.split(/[\r\n;]+/).map((x) => x.trim()).filter(Boolean))];
const oneOf = <T extends string>(v: string, list: readonly T[]): T | undefined => list.find((x) => x.toLowerCase() === v.toLowerCase());

// header -> field, for the free text columns that are filled only when blank
const TEXT: [header: string, key: keyof CrmPerson][] = [
  ['Honorific', 'honorific'], ['MiddleName', 'middleName'], ['Suffix', 'suffix'], ['GoesBy', 'goesBy'], ['Degrees', 'degrees'], ['AlmaMater', 'almaMater'],
  ['JobTitle', 'jobTitle'], ['WorkPhone', 'workPhone'], ['PersonalPhone', 'personalPhone'], ['WhatsApp', 'whatsApp'], ['ShortBio', 'shortBio'], ['Notes', 'notes'],
  ['MutualConnectionsNote', 'mutualConnectionsNote'], ['Source', 'source'], ['Location', 'location'], ['Assistant', 'assistant'], ['MailingAddress', 'mailingAddress'], ['PersonalContext', 'personalContext'],
  ['NextAction', 'nextAction'], ['Country', 'country'], ['HubPath', 'hubPath'], ['CurrentCity', 'currentCity'], ['CurrentState', 'currentState'], ['CurrentCountry', 'currentCountry'],
];
const DEAL_GUARDED = new Set(['NextAction', 'Notes', 'Source', 'ShortBio', 'AlsoAffiliated', 'MutualConnectionsNote', 'PersonalContext']);
// list-like columns where new lines are added to existing ones and nothing is removed
const UNION: [header: string, key: 'otherEmails' | 'alsoAffiliated' | 'profileLinks'][] = [['OtherEmails', 'otherEmails'], ['AlsoAffiliated', 'alsoAffiliated'], ['ProfileLinks', 'profileLinks']];

interface Parsed { fields: Fields; errors: string[] }

/** Validates one People row into typed fields. Only non-blank cells produce a value. */
function parsePerson(r: SheetRow): Parsed {
  const f: Fields = {}, errors: string[] = [];
  const get = (h: string) => clean(r[h]);
  const guard = (h: string, v: string) => { const p = DEAL_GUARDED.has(h) ? dealDataProblem(v) : null; if (p) errors.push(`${h}: contains a currency figure`); };
  const limit = (h: string, v: string) => { const m = max(h); if (m && v.length > m) errors.push(`${h}: longer than ${m} characters`); };

  for (const [h, k] of [['FirstName', 'firstName'], ['LastName', 'lastName']] as const) { const v = get(h); if (v) { limit(h, v); (f as Record<string, unknown>)[k] = v; } }
  for (const [h, k] of TEXT) { const v = get(h); if (!v) continue; limit(h, v); guard(h, v); (f as Record<string, unknown>)[k] = v; }
  for (const [h, k] of UNION) {
    const v = get(h); if (!v) continue;
    const ls = lines(v).map((x) => (k === 'otherEmails' ? x.toLowerCase() : x));
    if (k === 'otherEmails') for (const l of ls) if (!EMAIL_RE.test(l)) errors.push(`${h}: "${l}" does not look like an email address`);
    guard(h, v); f[k] = ls.join('\n'); limit(h, f[k]!);
  }
  const email = get('Email').toLowerCase();
  if (email) { if (!EMAIL_RE.test(email)) errors.push('Email: does not look right'); else f.email = email; }
  const li = get('LinkedIn'); if (li) { if (!/^https?:\/\/\S+$/i.test(li)) errors.push('LinkedIn: needs a full http or https address'); else { limit('LinkedIn', li); f.linkedIn = li; } }
  const bd = get('Birthday'); if (bd) { if (!validBirthday(bd)) errors.push('Birthday: use MM-DD or YYYY-MM-DD'); else f.birthday = bd; }
  for (const [h, k] of [['AgreedCheckIn', 'agreedCheckIn'], ['LastVerified', 'lastVerified']] as const) {
    const v = get(h); if (v) { if (!DATE_RE.test(v) || Number.isNaN(Date.parse(v))) errors.push(`${h}: use YYYY-MM-DD`); else f[k] = v; }
  }
  // D35: full dates only. A partial source date (year, or year and month) is left blank in the sheet, so a partial value here is an error.
  for (const [h, k] of [['LastContactDate', 'lastContactDate'], ['NextActionDate', 'nextActionDate']] as const) {
    const v = get(h); if (v) { if (!realDate(v)) errors.push(`${h}: use a full date, YYYY-MM-DD`); else f[k] = v; }
  }
  const hp = f.hubPath; if (hp && /^sheet:/i.test(hp)) errors.push('HubPath: a hub note path, never a sheet key (SourceId holds the key)');
  for (const [h, k] of [['Importance', 'importance'], ['Comfort', 'comfort']] as const) {
    const v = get(h); if (v) { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 5) errors.push(`${h}: whole number from 1 to 5`); else f[k] = n; }
  }
  const choose = <T extends string>(h: string, list: readonly T[], set: (v: T) => void) => { const v = get(h); if (!v) return; const m = oneOf(v, list); if (!m) errors.push(`${h}: "${v}" is not one of the allowed values`); else set(m); };
  choose('RelationshipType', RELATIONSHIP_TYPES, (v) => { f.relationshipType = v; });
  choose('Owner', OWNERS, (v) => { f.owner = v; });
  choose('Stage', STAGES, (v) => { f.stage = v; });
  choose('Sensitivity', SENSITIVITIES, (v) => { f.sensitivity = v; });
  choose('PreferredChannel', PREFERRED_CHANNELS, (v) => { f.preferredChannel = v; });
  choose('TimeZone', TIME_ZONES, (v) => { f.timeZone = v; });
  choose('PreferredLanguage', LANGUAGES, (v) => { f.preferredLanguage = v; });
  choose('NewsletterStatus', NEWSLETTER_STATUSES, (v) => { f.newsletterStatus = v; });
  choose('LastContactType', LAST_CONTACT_TYPES, (v) => { f.lastContactType = v; });
  choose('EmailStatus', EMAIL_STATUSES, (v) => { f.emailStatus = v; });
  if (f.emailStatus && !f.email) errors.push('EmailStatus: needs an Email on the same row');
  const tg = get('Tags');
  if (tg) { try { const t = cleanTags(lines(tg)); if (t.length) f.tags = t; } catch (e) { errors.push(`Tags: ${e instanceof Error ? e.message : 'not valid'}`); } }
  const sp = get('Specialty');
  if (sp) {
    const out: string[] = [];
    for (const s of lines(sp)) { const m = oneOf(s, SPECIALTIES); if (!m) errors.push(`Specialty: "${s}" is not one of the allowed values`); else if (!out.includes(m)) out.push(m); }
    if (out.length) f.specialty = out;
  }
  return { fields: f, errors };
}

const sameText = (a: unknown, b: unknown) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** What an existing record would receive: blanks filled, list columns extended, nothing overwritten. */
function mergeInto(existing: CrmPerson, incoming: Fields, key: string): { fill: Fields; filled: string[]; kept: string[] } {
  const fill: Record<string, unknown> = {}, filled: string[] = [], kept: string[] = [];
  const cur = existing as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(incoming)) {
    if (blank(v)) continue;
    const have = cur[k];
    if (k === 'otherEmails' || k === 'alsoAffiliated' || k === 'profileLinks') {
      const old = lines(String(have ?? '')), add = lines(String(v)).filter((l) => !old.some((o) => sameText(o, l)));
      if (add.length) { fill[k] = [...old, ...add].join('\n'); filled.push(k); }
      continue;
    }
    if (k === 'specialty' || k === 'tags') {
      const old = (have as string[] | undefined) ?? [], add = (v as string[]).filter((s) => !old.some((o) => o.toLowerCase() === s.toLowerCase()));
      if (add.length) { fill[k] = [...old, ...add]; filled.push(k); }
      continue;
    }
    // EmailStatus describes one address: it is filled only when the stored Email is the sheet's Email (or is being filled with it now).
    if (k === 'emailStatus') {
      const sheetEmail = incoming.email, storedEmail = existing.email;
      if (blank(have) && sheetEmail && (blank(storedEmail) || storedEmail!.toLowerCase() === sheetEmail)) { fill[k] = v; filled.push(k); }
      continue;
    }
    // The hub path of a person matched on SourceId is already stored there: the same value is never written to both fields.
    if (k === 'hubPath' && existing.sourceId === v) continue;
    // the default "not subscribed" means no choice was made yet, so it may be filled; any other stored choice is kept
    const empty = blank(have) || (k === 'newsletterStatus' && have === 'not subscribed');
    if (empty) { if (!(k === 'newsletterStatus' && v === 'not subscribed')) { fill[k] = v; filled.push(k); } }
    else if (!sameText(have, v)) kept.push(k);
  }
  // The stored name (Title) is rebuilt from the name parts. If filling parts would change it, the parts are kept out and the name is reported as kept.
  const partKeys = ['firstName', 'lastName', 'goesBy'] as const;
  if (partKeys.some((k) => k in fill)) {
    const merged = { firstName: (fill.firstName as string | undefined) ?? existing.firstName, lastName: (fill.lastName as string | undefined) ?? existing.lastName, goesBy: (fill.goesBy as string | undefined) ?? existing.goesBy };
    const built = displayName(merged);
    if (built && !sameText(built, existing.name)) {
      for (const k of partKeys) if (k in fill) { delete fill[k]; filled.splice(filled.indexOf(k), 1); }
      kept.push('name');
    }
  }
  if (blank(existing.sourceId)) { fill.sourceId = `${SHEET_PREFIX}${key}`; filled.push('sourceId'); }
  return { fill: fill as Fields, filled, kept };
}

export function planSheetImport(input: SheetInput, current: SheetCurrent, cfg: RankingConfig): SheetPlan {
  const rows: SheetPlanRow[] = [];
  const orgCreates: OrgCreate[] = [], orgParents: { orgName: string; parentName: string }[] = [];
  const orgsToConfirm: string[] = [];

  // Organizations first.
  const existingOrg = new Map(current.orgs.map((o) => [normalizeName(o.name), o]));
  const willExist = new Set(existingOrg.keys());
  const sheetOrgNames = new Map<string, string>();
  const seenOrg = new Set<string>();
  for (const r of input.orgs) {
    const name = clean(r.Name); if (!name) continue;
    const k = normalizeName(name);
    sheetOrgNames.set(k, name);
    if (seenOrg.has(k)) { rows.push({ kind: 'organization', key: name, status: 'conflict', reason: 'listed twice on the Organizations sheet' }); continue; }
    seenOrg.add(k);
    const confirmed = clean(r.Confirmed).toUpperCase() === 'Y';
    const ex = existingOrg.get(k);
    const type = oneOf(clean(r.OrgType), ORG_TYPES), rel = clean(r.RelationshipToBH) ? oneOf(clean(r.RelationshipToBH), REL_TO_BH) : undefined;
    const parentName = clean(r.ParentOrganization);
    if (ex) {
      if (parentName && ex.parentOrganizationId === undefined && confirmed) { orgParents.push({ orgName: ex.name, parentName }); rows.push({ kind: 'organization', key: name, status: 'update', reason: 'parent link will be set (it was blank)', filled: ['parentOrganization'] }); }
      else rows.push({ kind: 'organization', key: name, status: 'unchanged', reason: 'already exists' });
      continue;
    }
    if (!type) { rows.push({ kind: 'organization', key: name, status: 'invalid', reason: 'OrgType missing or not one of the allowed values' }); continue; }
    if (clean(r.RelationshipToBH) && !rel) { rows.push({ kind: 'organization', key: name, status: 'invalid', reason: 'RelationshipToBH is not one of the allowed values' }); continue; }
    if (!confirmed) { orgsToConfirm.push(name); rows.push({ kind: 'organization', key: name, status: 'skipped', reason: 'not confirmed (Confirmed is not Y)' }); continue; }
    orgCreates.push({ name, orgType: type, domain: normalizeDomain(r.Domain), relationshipToBH: rel, parentName: parentName || undefined });
    willExist.add(k);
    rows.push({ kind: 'organization', key: name, status: 'new' });
  }

  // People.
  const creates: PersonCreate[] = [], updates: PersonUpdate[] = [];
  const mutual: MutualLink[] = [], unresolved: { key: string; target: string }[] = [];
  const byKey = new Map<string, CrmPerson>();
  for (const p of current.people) if (p.sourceId?.startsWith(SHEET_PREFIX)) byKey.set(p.sourceId.slice(SHEET_PREFIX.length), p);
  const seenKey = new Set<string>(), seenEmail = new Map<string, string>();
  const sheetKeys = new Set<string>();
  const parsedRows: { key: string; row: SheetRow }[] = [];

  for (const r of input.people) {
    const key = clean(r.Key).toLowerCase();
    const label = key || '(no key)';
    const add = (status: SheetStatus, reason?: string, x: Partial<SheetPlanRow> = {}) => rows.push({ kind: 'person', key: label, status, reason, ...x });
    if (!key) { if (Object.values(r).some((v) => clean(v))) add('invalid', 'Key is missing'); continue; }
    if (key.startsWith(EXAMPLE_PREFIX)) continue; // invented example rows from the template are ignored
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(key)) { add('invalid', 'Key: lowercase letters, digits and hyphens, up to 40 characters'); continue; }
    if (seenKey.has(key)) { add('invalid', 'Key is used on more than one row'); continue; }
    seenKey.add(key);
    const { fields, errors } = parsePerson(r);
    if (errors.length) { add('invalid', errors.join('; ')); continue; }

    const orgName = clean(r.Organization);
    const existing = byKey.get(key);
    const orgKey = normalizeName(orgName);
    if (!existing) {
      // A person tagged "BlueHealer team" needs no RelationshipType (it is set to the team type).
      const team = isTeam({ tags: fields.tags, relationshipType: '' });
      const missing = ['Organization', 'RelationshipType', 'Owner', 'FirstName', 'LastName'].filter((h) => !clean(r[h]) && !(team && h === 'RelationshipType'));
      if (missing.length) { add('invalid', `required for a new person: ${missing.join(', ')}`); continue; }
    }
    if (orgName && !willExist.has(orgKey)) {
      const listed = sheetOrgNames.has(orgKey);
      if (!listed) orgsToConfirm.push(orgName);
      add('skipped', listed ? 'organization is not confirmed' : 'organization is not listed or confirmed'); continue;
    }
    const emails = personEmails({ email: fields.email, otherEmails: fields.otherEmails, emailStatus: fields.emailStatus }, cfg);
    const clash = [...emails].find((e) => seenEmail.has(e) && seenEmail.get(e) !== key);
    if (clash) { add('conflict', `email also used by row ${seenEmail.get(clash)}`); continue; }
    for (const e of emails) seenEmail.set(e, key);

    // Identity: key, then email, then name in the same organization (never auto-merged).
    let target = existing;
    if (!target && fields.hubPath) {
      const hub = current.people.filter((p) => p.hubPath === fields.hubPath || p.sourceId === fields.hubPath);
      if (hub.length > 1) { add('conflict', 'the hub path matches more than one existing person'); continue; }
      if (hub.length === 1) {
        if (hub[0]!.sourceId?.startsWith(SHEET_PREFIX) && hub[0]!.sourceId !== `${SHEET_PREFIX}${key}`) { add('conflict', 'the hub path belongs to a person imported under a different key'); continue; }
        const other = emails.size ? current.people.filter((p) => p.id !== hub[0]!.id && [...personEmails(p, cfg)].some((e) => emails.has(e))) : [];
        if (other.length) { add('conflict', 'the hub path and the email point to different people'); continue; }
        target = hub[0];
      }
    }
    if (!target && emails.size) {
      const hits = current.people.filter((p) => [...personEmails(p, cfg)].some((e) => emails.has(e)));
      if (hits.length > 1) { add('conflict', 'the email matches more than one existing person'); continue; }
      if (hits.length === 1) {
        if (hits[0]!.sourceId?.startsWith(SHEET_PREFIX) && hits[0]!.sourceId !== `${SHEET_PREFIX}${key}`) { add('conflict', 'the email belongs to a person imported under a different key'); continue; }
        target = hits[0];
      }
    }
    if (!target) {
      const orgId = existingOrg.get(orgKey)?.id;
      const nm = displayName({ firstName: fields.firstName, lastName: fields.lastName, goesBy: fields.goesBy }) ?? '';
      const dup = findPersonDuplicates({ name: nm, firstName: fields.firstName, lastName: fields.lastName, goesBy: fields.goesBy, organizationId: orgId }, current.people, cfg);
      if (dup.length) { add('conflict', 'same name in the same organization as an existing person: match it by hand, nothing was written'); continue; }
      sheetKeys.add(key); parsedRows.push({ key, row: r });
      creates.push({ key, sourceId: `${SHEET_PREFIX}${key}`, orgName, fields: { ...fields, name: nm || key, relationshipType: fields.relationshipType ?? TEAM_TAG, owner: fields.owner! } });
      add('new');
      continue;
    }
    sheetKeys.add(key); parsedRows.push({ key, row: r });
    const m = mergeInto(target, fields, key);
    const hasFill = m.filled.length > 0;
    const kept = m.kept.length ? m.kept : undefined;
    if (hasFill) { updates.push({ key, personId: target.id, fill: m.fill }); add('update', kept ? 'some values differ and were kept' : undefined, { filled: m.filled, kept }); }
    else add('unchanged', kept ? 'values differ and were kept' : 'nothing new', { kept });
  }

  // Second pass: MutualConnections by key (sheet rows that will exist, or existing sheet-keyed people).
  const known = (k: string): PersonRef | undefined => (byKey.get(k) ? { id: byKey.get(k)!.id } : sheetKeys.has(k) ? { key: k } : undefined);
  for (const { key, row } of parsedRows) {
    const v = clean(row.MutualConnections); if (!v) continue;
    const from: PersonRef = byKey.get(key) ? { id: byKey.get(key)!.id } : { key };
    for (const t of lines(v).map((x) => x.toLowerCase())) {
      const to = known(t);
      if (!to || t === key) { unresolved.push({ key, target: t === key ? `${t} (itself)` : t }); continue; }
      const have = byKey.get(key)?.mutualConnectionIds ?? [];
      if ('id' in to && 'id' in from && have.includes(to.id)) continue; // already linked
      mutual.push({ from, to });
    }
  }

  const uniqueOrgsToConfirm = [...new Set(orgsToConfirm)].sort();
  const body = { v: 1, config: cfg.version, creates: { orgs: orgCreates, people: creates }, updates: { people: updates, orgParents }, mutual };
  return {
    version: 1, configVersion: cfg.version, rows, creates: body.creates, updates: body.updates, mutual,
    orgsToConfirm: uniqueOrgsToConfirm, unresolvedMutual: unresolved, hash: planHash(JSON.stringify(body)),
  };
}

export function countSheetPlan(plan: SheetPlan) {
  const by = (kind: SheetPlanRow['kind']) => {
    const out: Record<SheetStatus, number> = { new: 0, update: 0, unchanged: 0, conflict: 0, skipped: 0, invalid: 0 };
    for (const r of plan.rows) if (r.kind === kind) out[r.status]++;
    return out;
  };
  return { organizations: by('organization'), people: by('person'), mutualLinks: plan.mutual.length, unresolvedMutual: plan.unresolvedMutual.length, orgsToConfirm: plan.orgsToConfirm.length };
}

/** The report a founder reads before applying. It names records and field names (never values), so it goes only to the gitignored import folder. */
export function renderSheetReport(plan: SheetPlan): string {
  const c = countSheetPlan(plan);
  const f = (o: Record<SheetStatus, number>) => `${o.new} new, ${o.update} fill blanks, ${o.unchanged} unchanged, ${o.conflict} conflict, ${o.skipped} skipped, ${o.invalid} invalid`;
  const out = [
    `# Sheet import report ${plan.hash}`, '',
    'Automated writes create records and fill blanks only. A value that is already set is never overwritten; change it by hand in the app.', '',
    '## Counts', '', `- Organizations: ${f(c.organizations)}`, `- People: ${f(c.people)}`, `- Mutual connection links to add: ${c.mutualLinks}`, `- Mutual connection keys not found: ${c.unresolvedMutual}`, '',
    '## Organizations to confirm', '', ...(plan.orgsToConfirm.length ? plan.orgsToConfirm.map((n) => `- ${n}`) : ['- none']), '',
    '## Mutual connection keys not found', '', ...(plan.unresolvedMutual.length ? plan.unresolvedMutual.map((u) => `- ${u.key}: ${u.target}`) : ['- none']), '',
    '## Rows', '', '| Kind | Key | Status | Note | Fields filled | Fields kept (differ) |', '| --- | --- | --- | --- | --- | --- |',
    ...plan.rows.map((r) => `| ${r.kind} | ${r.key} | ${r.status} | ${r.reason ?? ''} | ${(r.filled ?? []).join(', ')} | ${(r.kept ?? []).join(', ')} |`), '',
    `Conflicts, skipped and invalid rows are not written. Apply with the confirmation code ${plan.hash}.`, '',
  ];
  return out.join('\n');
}

