import { describe, expect, it } from 'vitest';
import { countSheetPlan, planSheetImport, renderSheetReport, type SheetCurrent, type SheetRow } from '../../src/crm/import/sheet.ts';
import type { CrmOrg, CrmPerson } from '../../src/crm/model/types.ts';
import { cfg, person } from './helpers.ts';

// All values are invented. No real people, organizations or addresses.
const orgs: CrmOrg[] = [{ id: 10, name: 'Example Device Co' }, { id: 11, name: 'Example Sensors Ltd', parentOrganizationId: undefined }];
const current = (people: CrmPerson[] = [], o: CrmOrg[] = orgs): SheetCurrent => ({ orgs: o, people });
const row = (o: SheetRow): SheetRow => ({ Organization: 'Example Device Co', RelationshipType: 'advisor', Owner: 'Santiago', FirstName: 'Alex', LastName: 'Rivera Gomez', ...o });
const plan = (people: SheetRow[], cur: SheetCurrent = current(), orgRows: SheetRow[] = []) => planSheetImport({ orgs: orgRows, people }, cur, cfg);
const status = (p: ReturnType<typeof plan>, key: string) => p.rows.find((r) => r.key === key)!;

describe('sheet import: new people', () => {
  it('creates a person with the display name built from the name parts and a sheet source id', () => {
    const p = plan([row({ Key: 'arivera', GoesBy: 'Lex', JobTitle: 'Surgeon', Email: 'Alex@Example.com', Specialty: 'orthopedics; clinical research' })]);
    expect(p.creates.people).toHaveLength(1);
    const c = p.creates.people[0]!;
    expect(c.sourceId).toBe('sheet:arivera');
    expect(c.fields.name).toBe('Lex Rivera Gomez');
    expect(c.fields.email).toBe('alex@example.com');
    expect(c.fields.specialty).toEqual(['orthopedics', 'clinical research']);
    expect(status(p, 'arivera').status).toBe('new');
  });
  it('ignores the template example rows and empty rows', () => {
    const p = plan([row({ Key: 'example-1' }), { Key: '' }]);
    expect(p.rows).toHaveLength(0);
  });
  it('marks a row invalid when a required field is missing for a new person', () => {
    const p = plan([row({ Key: 'a', LastName: '' })]);
    expect(status(p, 'a')).toMatchObject({ status: 'invalid' });
    expect(status(p, 'a').reason).toContain('LastName');
  });
  it('rejects duplicate keys and badly formed keys', () => {
    const p = plan([row({ Key: 'a' }), row({ Key: 'a', FirstName: 'Sam', LastName: 'Lee' }), row({ Key: 'Bad Key!' })]);
    expect(p.rows.map((r) => r.status)).toEqual(['new', 'invalid', 'invalid']);
  });
  it('validates values: choices, 1 to 5, email, link, birthday, dates, length and currency in free text', () => {
    const bad = (o: SheetRow) => plan([row({ Key: 'v', ...o })]).rows[0]!;
    expect(bad({ Importance: '6' }).status).toBe('invalid');
    expect(bad({ Owner: 'Pat' }).status).toBe('invalid');
    expect(bad({ OtherEmails: 'nope' }).status).toBe('invalid');
    expect(bad({ LinkedIn: 'linkedin.com/in/x' }).status).toBe('invalid');
    expect(bad({ Birthday: '02-30' }).status).toBe('invalid');
    expect(bad({ LastVerified: '12/01/2026' }).status).toBe('invalid');
    expect(bad({ Honorific: 'x'.repeat(21) }).status).toBe('invalid');
    expect(bad({ Notes: 'They offered $250,000 for a stake' }).reason).toContain('Notes');
    expect(bad({ Specialty: 'astrology' }).status).toBe('invalid');
    expect(bad({ Birthday: '02-29', Importance: '4' }).status).toBe('new');
  });
});

describe('sheet import: organizations', () => {
  it('creates only confirmed organizations and lists the rest for confirmation', () => {
    const p = plan([], current(), [
      { Name: 'Example Imaging Inc', OrgType: 'vendor', Domain: 'https://www.Example-Imaging.com/about', Confirmed: 'Y' },
      { Name: 'Example Payer Group', OrgType: 'payer', Confirmed: 'N' },
      { Name: 'Example Device Co', OrgType: 'industry', Confirmed: 'N' },
    ]);
    expect(p.creates.orgs.map((o) => o.name)).toEqual(['Example Imaging Inc']);
    expect(p.creates.orgs[0]!.domain).toBe('example-imaging.com');
    expect(p.orgsToConfirm).toEqual(['Example Payer Group']);
    expect(p.rows.map((r) => r.status)).toEqual(['new', 'skipped', 'unchanged']);
  });
  it('skips a person whose organization is unconfirmed or not listed, and lists both for confirmation', () => {
    const p = plan([row({ Key: 'a', Organization: 'Example Payer Group' }), row({ Key: 'b', FirstName: 'Sam', LastName: 'Lee', Organization: 'Unlisted Co' })], current(), [{ Name: 'Example Payer Group', OrgType: 'payer', Confirmed: 'N' }]);
    expect(p.rows.filter((r) => r.kind === 'person').map((r) => r.status)).toEqual(['skipped', 'skipped']);
    expect(p.orgsToConfirm).toEqual(['Example Payer Group', 'Unlisted Co']);
    expect(p.creates.people).toHaveLength(0);
  });
  it('lets a person join an organization confirmed in the same sheet', () => {
    const p = plan([row({ Key: 'a', Organization: 'Example Imaging Inc' })], current(), [{ Name: 'Example Imaging Inc', OrgType: 'vendor', Confirmed: 'Y' }]);
    expect(p.creates.people[0]!.orgName).toBe('Example Imaging Inc');
  });
  it('sets a parent only when the child has none, and only for confirmed rows', () => {
    const p = plan([], current([], [{ id: 10, name: 'Example Device Co' }, { id: 11, name: 'Example Sensors Ltd' }, { id: 12, name: 'Example Labs', parentOrganizationId: 10 }]), [
      { Name: 'Example Sensors Ltd', OrgType: 'vendor', ParentOrganization: 'Example Device Co', Confirmed: 'Y' },
      { Name: 'Example Labs', OrgType: 'vendor', ParentOrganization: 'Example Sensors Ltd', Confirmed: 'Y' },
    ]);
    expect(p.updates.orgParents).toEqual([{ orgName: 'Example Sensors Ltd', parentName: 'Example Device Co' }]);
  });
});

describe('sheet import: existing people are never overwritten', () => {
  const existing = person({ id: 5, name: 'Alex Rivera Gomez', organizationId: 10, sourceId: 'sheet:arivera', firstName: 'Alex', lastName: 'Rivera Gomez', jobTitle: 'Surgeon', email: 'alex@example.com', importance: 4, stage: 'Mapped' });
  it('fills blanks, keeps a different stored value, and reports both by field name only', () => {
    const p = plan([row({ Key: 'arivera', JobTitle: 'Chief of Surgery', Location: 'Example City', Importance: '2', Stage: 'Active', Owner: 'Jay' })], current([existing]));
    const r = status(p, 'arivera');
    expect(r.status).toBe('update');
    expect(r.filled).toEqual(['location']);
    expect(r.kept).toEqual(expect.arrayContaining(['jobTitle', 'importance', 'stage', 'owner']));
    expect(p.updates.people[0]!.fill).toEqual({ location: 'Example City' });
  });
  it('never erases a value with a blank cell and reports nothing new when the sheet adds nothing', () => {
    const p = plan([row({ Key: 'arivera', JobTitle: '', Location: '' })], current([existing]));
    expect(status(p, 'arivera').status).toBe('unchanged');
    expect(p.updates.people).toHaveLength(0);
  });
  it('adds new lines to list columns without removing existing ones', () => {
    const e = person({ ...existing, otherEmails: 'old@example.org', specialty: ['orthopedics'] });
    const p = plan([row({ Key: 'arivera', OtherEmails: 'old@example.org\nnew@example.org', Specialty: 'orthopedics;legal' })], current([e]));
    expect(p.updates.people[0]!.fill).toEqual({ otherEmails: 'old@example.org\nnew@example.org', specialty: ['orthopedics', 'legal'] });
  });
  it('never changes a stored newsletter choice, and fills only the default "not subscribed"', () => {
    const unsub = person({ ...existing, newsletterStatus: 'unsubscribed' });
    expect(plan([row({ Key: 'arivera', NewsletterStatus: 'subscribed' })], current([unsub])).updates.people).toHaveLength(0);
    const fresh = person({ ...existing, newsletterStatus: 'not subscribed' });
    expect(plan([row({ Key: 'arivera', NewsletterStatus: 'subscribed' })], current([fresh])).updates.people[0]!.fill).toEqual({ newsletterStatus: 'subscribed' });
  });
  it('matches an existing person by email, sets the sheet key when it was blank, and fills blanks only', () => {
    const hub = person({ id: 7, name: 'Alex Rivera', organizationId: 10, email: 'ALEX@example.com' });
    const p = plan([row({ Key: 'arivera', Email: 'alex@example.com', JobTitle: 'Surgeon' })], current([hub]));
    expect(p.creates.people).toHaveLength(0);
    expect(p.updates.people[0]).toMatchObject({ personId: 7, fill: { jobTitle: 'Surgeon', sourceId: 'sheet:arivera' } });
  });
  it('reports a conflict, and writes nothing, for the same name in the same organization without a key or email match', () => {
    const other = person({ id: 8, name: 'Alex Rivera Gomez', organizationId: 10 });
    const p = plan([row({ Key: 'arivera' })], current([other]));
    expect(status(p, 'arivera').status).toBe('conflict');
    expect(p.creates.people).toHaveLength(0);
    expect(p.updates.people).toHaveLength(0);
  });
  it('reports a conflict when an email is shared by two sheet rows or matches two existing people', () => {
    const two = plan([row({ Key: 'a', Email: 'shared@example.com' }), row({ Key: 'b', FirstName: 'Sam', LastName: 'Lee', Email: 'shared@example.com' })]);
    expect(two.rows.map((r) => r.status)).toEqual(['new', 'conflict']);
    const many = plan([row({ Key: 'a', Email: 'x@example.com' })], current([person({ id: 1, email: 'x@example.com' }), person({ id: 2, name: 'Other', otherEmails: 'x@example.com' })]));
    expect(many.rows[0]!.status).toBe('conflict');
  });
});

describe('sheet import: mutual connections (second pass)', () => {
  it('links people by key, lists keys that are not found, and never links a person to themself', () => {
    const p = plan([row({ Key: 'a', MutualConnections: 'b; ghost; a' }), row({ Key: 'b', FirstName: 'Sam', LastName: 'Lee' })]);
    expect(p.mutual).toEqual([{ from: { key: 'a' }, to: { key: 'b' } }]);
    expect(p.unresolvedMutual).toEqual([{ key: 'a', target: 'ghost' }, { key: 'a', target: 'a (itself)' }]);
  });
  it('resolves keys of people imported earlier and skips links that already exist', () => {
    const early = person({ id: 3, name: 'Sam Lee', organizationId: 10, sourceId: 'sheet:b' });
    const a = person({ id: 4, name: 'Alex Rivera Gomez', organizationId: 10, sourceId: 'sheet:a', firstName: 'Alex', lastName: 'Rivera Gomez', mutualConnectionIds: [3] });
    expect(plan([row({ Key: 'a', MutualConnections: 'b' })], current([early, a])).mutual).toHaveLength(0);
    const a2 = person({ ...a, mutualConnectionIds: [] });
    expect(plan([row({ Key: 'a', MutualConnections: 'b' })], current([early, a2])).mutual).toEqual([{ from: { id: 4 }, to: { id: 3 } }]);
  });
});

describe('sheet import: repeatability and report', () => {
  const sheet = [row({ Key: 'a', JobTitle: 'Surgeon', Email: 'a@example.com' }), row({ Key: 'b', FirstName: 'Sam', LastName: 'Lee', Email: 'b@example.com' })];
  it('shows nothing new when the same sheet is planned again after its creates exist', () => {
    const first = plan(sheet);
    const made = first.creates.people.map((c, i) => person({ id: 100 + i, organizationId: 10, ...c.fields, sourceId: c.sourceId }));
    const again = plan(sheet, current(made));
    expect(again.creates.people).toHaveLength(0);
    expect(again.updates.people).toHaveLength(0);
    expect(again.rows.every((r) => r.status === 'unchanged')).toBe(true);
  });
  it('gives the same hash for the same input and a different one when the input changes', () => {
    expect(plan(sheet).hash).toBe(plan(sheet).hash);
    expect(plan(sheet).hash).not.toBe(plan([sheet[0]!]).hash);
  });
  it('writes a report with counts and field names but no cell values', () => {
    const p = plan([row({ Key: 'a', JobTitle: 'Zebra Wrangler', Email: 'zebra@example.com' })], current([person({ id: 9, name: 'Old', organizationId: 10, sourceId: 'sheet:a', jobTitle: 'Other title' })]));
    const text = renderSheetReport(p);
    expect(text).toContain(p.hash);
    expect(text).toContain('jobTitle');
    expect(text).not.toContain('Zebra Wrangler');
    expect(text).not.toContain('zebra@example.com');
    expect(countSheetPlan(p).people.update).toBe(1);
  });
});

describe('sheet import: broadened vocabulary', () => {
  it('accepts the added organization types, relationship types and the Bounced email status', () => {
    const o = (n: string, t: string): SheetRow => ({ Name: n, OrgType: t, Confirmed: 'Y' });
    const p = plan(
      [row({ Key: 'm1', Organization: 'Example Press', RelationshipType: 'media', Email: 'a@example.com', EmailStatus: 'Bounced' }), row({ Key: 'c1', Organization: 'Example Rival', RelationshipType: 'competitor' })],
      current(), [o('Example Press', 'media or publication'), o('Example Rival', 'competitor'), o('Example Association', 'association or nonprofit'), o('Example Self', 'internal')],
    );
    expect(p.creates.orgs).toHaveLength(4);
    expect(p.rows.filter((r) => r.kind === 'person').map((r) => r.status)).toEqual(['new', 'new']);
  });
});
