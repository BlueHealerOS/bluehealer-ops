// Exports are built in memory and handed to the browser as downloads. The app never uploads them.
import type { CrmInteraction, CrmOrg, CrmPerson } from './model/types.ts';
import type { CrmData } from './service.ts';
import type { MergeLogEntry, WithEtag } from './graph/mappers.ts';
import { parseSnapshot } from './model/merge.ts';
import { dropNoteLinesFor, nameVariants } from './model/connections.ts';

/** RFC 4180 quoting, and a leading quote on cells a spreadsheet could read as a formula. */
export function csvCell(v: string | number | boolean | undefined | null): string {
  let s = v === undefined || v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (headers: string[], rows: (string | number | boolean | undefined | null)[][]): string =>
  [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export interface CsvOptions { includeRestricted?: boolean; /** Adds the personal columns (see PERSONAL_PEOPLE_COLUMNS). Default off. */ includePersonal?: boolean }
const orgName = (d: Pick<CrmData, 'orgs'>, id: number | undefined) => d.orgs.find((o) => o.id === id)?.name ?? '';

type Cell = string | number | boolean | undefined | null;
interface PeopleColumn { header: string; personal?: boolean; value(p: CrmPerson, d: CrmData): Cell }
const lines = (v: string | undefined) => (v ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(' | ');
/** The weekly People CSV, in column order. Columns marked personal appear only with includePersonal. */
const PEOPLE_COLUMNS: PeopleColumn[] = [
  { header: 'id', value: (p) => p.id }, { header: 'name', value: (p) => p.name }, { header: 'organization', value: (p, d) => orgName(d, p.organizationId) },
  { header: 'relationship_type', value: (p) => p.relationshipType }, { header: 'owner', value: (p) => p.owner }, { header: 'email', value: (p) => p.email },
  { header: 'importance', value: (p) => p.importance }, { header: 'comfort', value: (p) => p.comfort }, { header: 'agreed_check_in', value: (p) => p.agreedCheckIn },
  { header: 'stage', value: (p) => p.stage }, { header: 'sensitivity', value: (p) => p.sensitivity }, { header: 'last_two_way_at', value: (p) => p.lastTwoWayAt },
  { header: 'last_touch_at', value: (p) => p.lastTouchAt }, { header: 'last_direction', value: (p) => p.lastDirection }, { header: 'source_id', value: (p) => p.sourceId },
  { header: 'honorific', value: (p) => p.honorific }, { header: 'first_name', value: (p) => p.firstName }, { header: 'middle_name', value: (p) => p.middleName },
  { header: 'last_name', value: (p) => p.lastName }, { header: 'suffix', value: (p) => p.suffix }, { header: 'goes_by', value: (p) => p.goesBy },
  { header: 'degrees', value: (p) => p.degrees }, { header: 'alma_mater', value: (p) => p.almaMater }, { header: 'job_title', value: (p) => p.jobTitle },
  { header: 'also_affiliated', value: (p) => lines(p.alsoAffiliated) }, { header: 'work_phone', value: (p) => p.workPhone },
  { header: 'preferred_channel', value: (p) => p.preferredChannel }, { header: 'linkedin', value: (p) => p.linkedIn }, { header: 'profile_links', value: (p) => lines(p.profileLinks) },
  { header: 'short_bio', value: (p) => p.shortBio }, { header: 'notes', value: (p) => p.notes },
  { header: 'mutual_connections', value: (p, d) => (p.mutualConnectionIds ?? []).map((id) => d.people.find((x) => x.id === id)?.name ?? '').filter(Boolean).join('; ') },
  { header: 'mutual_connections_note', value: (p) => lines(p.mutualConnectionsNote) }, { header: 'source', value: (p) => p.source }, { header: 'location', value: (p) => p.location },
  { header: 'time_zone', value: (p) => p.timeZone }, { header: 'preferred_language', value: (p) => p.preferredLanguage }, { header: 'last_verified', value: (p) => p.lastVerified },
  { header: 'specialty', value: (p) => (p.specialty ?? []).join('; ') }, { header: 'newsletter_status', value: (p) => p.newsletterStatus ?? 'not subscribed' },
  { header: 'last_contact_date', value: (p) => p.lastContactDate }, { header: 'last_contact_type', value: (p) => p.lastContactType }, { header: 'tags', value: (p) => (p.tags ?? []).join('; ') },
  { header: 'next_action', value: (p) => p.nextAction }, { header: 'next_action_date', value: (p) => p.nextActionDate }, { header: 'email_status', value: (p) => p.emailStatus },
  { header: 'country', value: (p) => p.country }, { header: 'hub_path', value: (p) => p.hubPath },
  { header: 'other_emails', personal: true, value: (p) => lines(p.otherEmails) }, { header: 'personal_phone', personal: true, value: (p) => p.personalPhone },
  { header: 'whatsapp', personal: true, value: (p) => p.whatsApp }, { header: 'assistant', personal: true, value: (p) => p.assistant },
  { header: 'birthday', personal: true, value: (p) => p.birthday }, { header: 'mailing_address', personal: true, value: (p) => p.mailingAddress },
  { header: 'personal_context', personal: true, value: (p) => p.personalContext },
  // Where a person is now is personal data (D35): behind includePersonal.
  { header: 'current_city', personal: true, value: (p) => p.currentCity }, { header: 'current_state', personal: true, value: (p) => p.currentState }, { header: 'current_country', personal: true, value: (p) => p.currentCountry },
];
/** Columns left out of the weekly People CSV unless "Include personal fields" is ticked. */
export const PERSONAL_PEOPLE_COLUMNS = PEOPLE_COLUMNS.filter((c) => c.personal).map((c) => c.header);
export const PEOPLE_HEADERS = PEOPLE_COLUMNS.filter((c) => !c.personal).map((c) => c.header);
export function peopleCsv(d: CrmData, o: CsvOptions = {}): string {
  const cols = PEOPLE_COLUMNS.filter((c) => !c.personal || o.includePersonal);
  const rows = d.people.filter((p) => o.includeRestricted || p.sensitivity !== 'Restricted').map((p) => cols.map((c) => c.value(p, d)));
  return toCsv(cols.map((c) => c.header), rows);
}
export const ORG_HEADERS = ['id', 'name', 'type', 'domain', 'relationship_to_bh', 'hub_path'];
export const organizationsCsv = (d: CrmData): string => toCsv(ORG_HEADERS, d.orgs.map((x: CrmOrg) => [x.id, x.name, x.orgType, x.domain, x.relationshipToBH, x.hubPath]));
export const INTERACTION_HEADERS = ['id', 'date', 'type', 'direction', 'summary', 'people', 'organization', 'follow_up_needed', 'source_link', 'sensitivity'];
/** An interaction is Restricted if it says so or any person in it is Restricted. */
export function isRestrictedInteraction(i: CrmInteraction, people: CrmPerson[]): boolean {
  return i.sensitivity === 'Restricted' || i.peopleIds.some((id) => people.find((p) => p.id === id)?.sensitivity === 'Restricted');
}
export function interactionsCsv(d: CrmData, o: CsvOptions = {}): string {
  const rows = d.interactions.filter((i) => o.includeRestricted || !isRestrictedInteraction(i, d.people))
    .map((i) => [i.id, i.date, i.type, i.direction, i.summary, i.peopleIds.map((id) => d.people.find((p) => p.id === id)?.name ?? '').join('; '), orgName(d, i.organizationId), i.followUpNeeded === true, i.sourceLink, i.sensitivity ?? 'Normal']);
  return toCsv(INTERACTION_HEADERS, rows);
}
export const csvFileName = (kind: 'people' | 'organizations' | 'interactions', today: string) => `crm-${kind}-${today}.csv`;

/** One person's data for an access request: the person, the organization and every interaction. Other participants are counted, not named. */
export function personExport(person: CrmPerson, d: CrmData, now: Date) {
  const { etag, ...p } = person as CrmPerson & { etag?: string };
  void etag;
  const org = d.orgs.find((o) => o.id === person.organizationId);
  return {
    exportedAt: now.toISOString(),
    person: p,
    organization: org ? { name: org.name, type: org.orgType, domain: org.domain, relationshipToBH: org.relationshipToBH } : null,
    interactions: d.interactions.filter((i) => i.peopleIds.includes(person.id)).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map((i) => ({ date: i.date, type: i.type, direction: i.direction, summary: i.summary, followUpNeeded: i.followUpNeeded === true, sourceLink: i.sourceLink, otherParticipants: i.peopleIds.length - 1 })),
  };
}
export const personExportFileName = (person: CrmPerson) => `crm-person-${person.id}.json`;

/** `others` are other people whose MutualConnections or connection note name the person: they are edited, not deleted. */
export interface DeletionPreview { solo: WithEtag<CrmInteraction>[]; shared: WithEtag<CrmInteraction>[]; mergeLogs: MergeLogEntry[]; others: WithEtag<CrmPerson>[] }
/** What deleting a person removes: interactions only they were in, their place in shared ones, merge log snapshots of them, and their place in other people's mutual connections. */
export function deletionPreview(personId: number, d: CrmData): DeletionPreview {
  const mine = d.interactions.filter((i) => i.peopleIds.includes(personId));
  const self = d.people.find((p) => p.id === personId);
  const names = self ? nameVariants(self) : [];
  const others = d.people.filter((p) => p.id !== personId && (p.mutualConnectionIds?.includes(personId) || (self && dropNoteLinesFor(p.mutualConnectionsNote, names).removed > 0))) as WithEtag<CrmPerson>[];
  return {
    others,
    solo: mine.filter((i) => i.peopleIds.length === 1),
    shared: mine.filter((i) => i.peopleIds.length > 1),
    mergeLogs: d.mergeLog.filter((e) => e.mergedIntoId === personId || parseSnapshot(e.snapshot)?.lose.id === personId),
  };
}

export interface OrgDeletionPreview { people: CrmPerson[]; children: WithEtag<CrmOrg>[]; interactions: WithEtag<CrmInteraction>[] }
/** What deleting an organization touches: people who still belong to it (these block the delete), child organizations that lose their parent, and interactions that lose the link. */
export function deletionPreviewOrg(orgId: number, d: Pick<CrmData, 'orgs' | 'people' | 'interactions'>): OrgDeletionPreview {
  return {
    people: d.people.filter((p) => p.organizationId === orgId),
    children: d.orgs.filter((o) => o.parentOrganizationId === orgId) as WithEtag<CrmOrg>[],
    interactions: d.interactions.filter((i) => i.organizationId === orgId),
  };
}
