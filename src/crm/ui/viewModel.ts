// Pure helpers for the CRM views. No React, no network, no storage, so they are unit tested.
import { daysSinceTwoWay, eligibleForToday, nextCheckIn } from '../model/ranking.ts';
import { staleSystemFields } from '../model/derived.ts';
import { normalizeEmail } from '../model/dedupe.ts';
import { isTeam } from '../model/team.ts';
import { descendantIds } from '../model/orgTree.ts';
import type { CrmInteraction, CrmOrg, CrmPerson, Owner, RankingConfig } from '../model/types.ts';

export interface PeopleFilters { search: string; organizationId?: number; relationshipType?: string; owner?: Owner; stage?: string; importance?: number; newsletterStatus?: string; tag?: string; emailStatus?: string; currentCity?: string; currentCountry?: string }
export const emptyFilters = (): PeopleFilters => ({ search: '' });

export const orgNameOf = (orgs: CrmOrg[], id: number | undefined): string => orgs.find((o) => o.id === id)?.name ?? '';
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Search covers name, the name used in greetings, organization, every email address, tags, country and current city. Filters combine with AND. Sorted by name. A blank newsletter status counts as not subscribed. */
export function filterPeople(people: CrmPerson[], orgs: CrmOrg[], f: PeopleFilters): CrmPerson[] {
  const q = f.search.trim().toLowerCase();
  return people
    .filter((p) => (f.organizationId === undefined || p.organizationId === f.organizationId)
      && (!f.relationshipType || p.relationshipType === f.relationshipType)
      && (!f.owner || p.owner === f.owner)
      && (!f.stage || p.stage === f.stage)
      && (f.importance === undefined || (p.importance ?? 3) === f.importance)
      && (!f.newsletterStatus || (p.newsletterStatus ?? 'not subscribed') === f.newsletterStatus)
      && (!f.tag || (p.tags ?? []).some((t) => t.toLowerCase() === f.tag!.toLowerCase()))
      && (!f.emailStatus || p.emailStatus === f.emailStatus)
      && (!f.currentCity || (p.currentCity ?? '').toLowerCase() === f.currentCity.toLowerCase())
      && (!f.currentCountry || (p.currentCountry ?? '').toLowerCase() === f.currentCountry.toLowerCase())
      && (!q || `${p.name} ${p.goesBy ?? ''} ${p.firstName ?? ''} ${p.lastName ?? ''} ${orgNameOf(orgs, p.organizationId)} ${p.email ?? ''} ${p.otherEmails ?? ''} ${(p.tags ?? []).join(' ')} ${p.country ?? ''} ${p.currentCity ?? ''}`.toLowerCase().includes(q)))
    .sort(byName);
}

/** The distinct non-blank values people hold for one field, for a filter list: case-insensitive, first spelling kept, sorted. */
export function distinctValues(people: CrmPerson[], pick: (p: CrmPerson) => string | string[] | undefined): string[] {
  const seen = new Map<string, string>();
  for (const p of people) { const v = pick(p); for (const s of Array.isArray(v) ? v : [v]) { const t = s?.trim(); if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t); } }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Parses the legacy redirect query (for example "relationship=investor") into filters. Unknown keys are ignored. */
export function filtersFromQuery(query: string): PeopleFilters {
  const q = new URLSearchParams(query);
  const f = emptyFilters();
  if (q.get('relationship')) f.relationshipType = q.get('relationship')!;
  if (q.get('newsletter')) f.newsletterStatus = q.get('newsletter')!;
  if (q.get('tag')) f.tag = q.get('tag')!;
  return f;
}

export interface OrgSummary { org: CrmOrg; people: number; lastContact?: string }
export function orgSummaries(orgs: CrmOrg[], people: CrmPerson[], type?: string, search = ''): OrgSummary[] {
  const q = search.trim().toLowerCase();
  return orgs
    .filter((o) => (!type || o.orgType === type) && (!q || `${o.name} ${o.domain ?? ''}`.toLowerCase().includes(q)))
    .map((org) => {
      const mine = people.filter((p) => p.organizationId === org.id);
      return { org, people: mine.length, lastContact: mine.map((p) => p.lastTwoWayAt).filter((d): d is string => !!d).sort().at(-1) };
    })
    .sort((a, b) => a.org.name.localeCompare(b.org.name));
}

/** An organization's people: most important first, then most recent contact. */
export function orgPeople(org: CrmOrg, people: CrmPerson[]): CrmPerson[] {
  return people.filter((p) => p.organizationId === org.id).sort((a, b) => (b.importance ?? 3) - (a.importance ?? 3) || (b.lastTwoWayAt ?? '').localeCompare(a.lastTwoWayAt ?? '') || byName(a, b));
}

export interface OrgTree { parent?: CrmOrg; children: CrmOrg[]; own: CrmPerson[]; below: { org: CrmOrg; people: CrmPerson[] }[] }
/** An organization page: its parent, its child organizations, its own people, and the people of every organization below it (any depth). */
export function orgTree(org: CrmOrg, orgs: CrmOrg[], people: CrmPerson[]): OrgTree {
  const below = descendantIds(orgs, org.id).map((id) => orgs.find((o) => o.id === id)!).map((o) => ({ org: o, people: orgPeople(o, people) })).filter((x) => x.people.length);
  return {
    parent: orgs.find((o) => o.id === org.parentOrganizationId),
    children: orgs.filter((o) => o.parentOrganizationId === org.id).sort(byName),
    own: orgPeople(org, people), below,
  };
}

const newest = (a: CrmInteraction, b: CrmInteraction) => b.date.localeCompare(a.date) || b.id - a.id;
export const interactionsOf = (personId: number, all: CrmInteraction[]) => all.filter((i) => i.peopleIds.includes(personId)).sort(newest);
export function interactionsOfOrg(orgId: number, people: CrmPerson[], all: CrmInteraction[]) {
  const ids = new Set(people.filter((p) => p.organizationId === orgId).map((p) => p.id));
  return all.filter((i) => i.organizationId === orgId || i.peopleIds.some((id) => ids.has(id))).sort(newest);
}

/** Only web links become links. Anything else is shown as plain text. */
export function safeHttpUrl(s: string | undefined): string | undefined {
  if (!s) return undefined;
  try { const u = new URL(s); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined; } catch { return undefined; }
}

export interface Attention {
  stale: ReturnType<typeof staleSystemFields>;
  noInteraction: CrmPerson[];
  noCheckInDate: CrmPerson[];
  missingEmail: CrmPerson[];
  restricted: CrmPerson[];
}
/** The Needs attention lists. Possible duplicates and merge arrive with the data hygiene stage. */
export function attention(people: CrmPerson[], interactions: CrmInteraction[], today: string, cfg: RankingConfig): Attention {
  const touched = new Set(interactions.flatMap((i) => i.peopleIds));
  const important = (a: CrmPerson, b: CrmPerson) => (b.importance ?? 3) - (a.importance ?? 3) || byName(a, b);
  return {
    stale: staleSystemFields(people, interactions),
    noInteraction: people.filter((p) => !isTeam(p) && !touched.has(p.id)).sort(important),
    noCheckInDate: people.filter((p) => eligibleForToday(p) && nextCheckIn(p, today, cfg) === undefined).sort(important),
    missingEmail: people.filter((p) => !isTeam(p) && !normalizeEmail(p.email, cfg)).sort(important),
    restricted: people.filter((p) => p.sensitivity === 'Restricted').sort(byName),
  };
}

export const nextCheckInOf = (p: CrmPerson, today: string, cfg: RankingConfig) => nextCheckIn(p, today, cfg);
export const daysSinceOf = (p: CrmPerson, today: string) => daysSinceTwoWay(p, today);
