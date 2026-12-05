import type { CrmOrg, CrmPerson, RankingConfig } from './types.ts';

/** Lowercased email, or undefined for blanks and placeholders (so they never match each other). */
export function normalizeEmail(e: string | undefined, cfg: Pick<RankingConfig, 'placeholderEmailPatterns'>): string | undefined {
  const v = (e ?? '').trim().toLowerCase();
  if (!v) return undefined;
  if (cfg.placeholderEmailPatterns.some((p) => new RegExp(p, 'i').test(v))) return undefined;
  return v.includes('@') ? v : undefined;
}

const TITLES = new Set(['dr', 'prof', 'mr', 'mrs', 'ms', 'md', 'phd', 'jr', 'sr', 'ii', 'iii', 'mba', 'mph']);
/** Lowercase, no accents or punctuation, "Last, First" reordered, titles and suffixes dropped. */
export function normalizeName(n: string): string {
  let s = n.trim();
  const comma = s.split(',');
  if (comma.length === 2 && comma[0]!.trim() && comma[1]!.trim()) s = `${comma[1]!.trim()} ${comma[0]!.trim()}`;
  s = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ');
  return s.split(/\s+/).filter((t) => t && !TITLES.has(t)).join(' ');
}

export function normalizeDomain(d: string | undefined): string | undefined {
  const v = (d ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] ?? '';
  return v || undefined;
}

/**
 * Every address of a person: Email and each line of OtherEmails, normalized. Blanks and placeholders are left out. An Email whose
 * EmailStatus is "Role address" (a shared mailbox such as info@) is never a key, so two people may share it without a duplicate flag (D35).
 */
export function personEmails(p: Pick<CrmPerson, 'email' | 'otherEmails'> & { emailStatus?: string }, cfg: Pick<RankingConfig, 'placeholderEmailPatterns'>): Set<string> {
  const out = new Set<string>();
  for (const raw of [p.emailStatus === 'Role address' ? undefined : p.email, ...(p.otherEmails ?? '').split(/[\r\n;,]+/)]) { const e = normalizeEmail(raw, cfg); if (e) out.add(e); }
  return out;
}
/** Names a person can be matched on: Title, first and last name, and the name they go by with their last name. */
export function personNameKeys(p: Pick<CrmPerson, 'name' | 'firstName' | 'lastName' | 'goesBy'>): Set<string> {
  const out = new Set<string>();
  const add = (n: string) => { const k = normalizeName(n); if (k) out.add(k); };
  add(p.name);
  if (p.firstName || p.lastName) add(`${p.firstName ?? ''} ${p.lastName ?? ''}`);
  if (p.goesBy && p.lastName) add(`${p.goesBy} ${p.lastName}`);
  return out;
}
const shares = <T>(a: Set<T>, b: Set<T>) => [...a].some((x) => b.has(x));

export interface PersonDuplicate { id: number; name: string; reason: 'email' | 'name and organization' }

/** Duplicate check for a person about to be created: exact normalized email, then same normalized name in the same organization. */
export function findPersonDuplicates(cand: Pick<CrmPerson, 'name'> & Partial<Pick<CrmPerson, 'email' | 'otherEmails' | 'emailStatus' | 'firstName' | 'lastName' | 'goesBy' | 'organizationId' | 'id'>>, people: CrmPerson[], cfg: RankingConfig): PersonDuplicate[] {
  const emails = personEmails(cand, cfg), names = personNameKeys(cand);
  const out: PersonDuplicate[] = [];
  for (const p of people) {
    if (p.id === cand.id) continue; // a person is never a duplicate of itself, whatever their MutualConnections say
    if (shares(emails, personEmails(p, cfg))) out.push({ id: p.id, name: p.name, reason: 'email' });
    else if (cand.organizationId !== undefined && p.organizationId === cand.organizationId && shares(names, personNameKeys(p))) out.push({ id: p.id, name: p.name, reason: 'name and organization' });
  }
  return out;
}

export interface DuplicatePair<T> { a: T; b: T; reason: string; suggestionOnly: boolean }

/** Every possible duplicate pair among existing people. One pair per two records, email first. */
export function duplicatePeople(people: CrmPerson[], cfg: RankingConfig): DuplicatePair<CrmPerson>[] {
  const out: DuplicatePair<CrmPerson>[] = [];
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const a = people[i]!, b = people[j]!;
    if (shares(personEmails(a, cfg), personEmails(b, cfg))) out.push({ a, b, reason: 'same email', suggestionOnly: false });
    else if (a.organizationId === b.organizationId && shares(personNameKeys(a), personNameKeys(b))) out.push({ a, b, reason: 'same name in the same organization', suggestionOnly: false });
  }
  return out;
}

/** Organizations sharing a domain are shown as a suggestion only, never for the shared domains listed in config. */
export function duplicateOrgs(orgs: CrmOrg[], cfg: RankingConfig): DuplicatePair<CrmOrg>[] {
  const shared = new Set(cfg.sharedDomains.map((d) => normalizeDomain(d)));
  const out: DuplicatePair<CrmOrg>[] = [];
  for (let i = 0; i < orgs.length; i++) for (let j = i + 1; j < orgs.length; j++) {
    const a = orgs[i]!, b = orgs[j]!, da = normalizeDomain(a.domain);
    if (da && da === normalizeDomain(b.domain) && !shared.has(da)) out.push({ a, b, reason: 'same domain', suggestionOnly: true });
  }
  return out;
}
