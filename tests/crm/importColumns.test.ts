// D35 import columns: model, service, dedupe, merge, eligibility, sheet planner, CSV round trip. Invented values only (example.com).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planSheetImport, type SheetRow } from '../../src/crm/import/sheet.ts';
import { rowsFromCsv } from '../../src/crm/import/sheetCsv.ts';
import { planImport } from '../../src/crm/import/plan.ts';
import { toCsv } from '../../src/crm/export.ts';
import { parseCsv } from '../../src/crm/model/csv.ts';
import { completeness, profileGaps, verifyList } from '../../src/crm/model/completeness.ts';
import { duplicatePeople, findPersonDuplicates, personEmails } from '../../src/crm/model/dedupe.ts';
import { mergedPatch } from '../../src/crm/model/merge.ts';
import { eligibleForToday, rankToday, waitingLists } from '../../src/crm/model/ranking.ts';
import { indicators } from '../../src/crm/model/indicators.ts';
import { isTeam, newsletterAudience } from '../../src/crm/model/team.ts';
import type { CrmPerson } from '../../src/crm/model/types.ts';
import { CRM_PEOPLE, crmListDef, EMAIL_STATUSES, LAST_CONTACT_TYPES } from '../../src/crm/schema.ts';
import { cleanTags, loadCrm, realDate, type NewPerson } from '../../src/crm/service.ts';
import { attention } from '../../src/crm/ui/viewModel.ts';
import { CrmValidationError } from '../../src/crm/graph/repo.ts';
import { cfg, completenessCfg, fx, person } from './helpers.ts';
import { harnesses, seed } from './repoHelpers.ts';

const extra = JSON.parse(readFileSync(new URL('../../fixtures/crm/people-d35.json', import.meta.url), 'utf8')) as (CrmPerson & { _comment?: string })[];
const [team, roleA, roleB] = extra as [CrmPerson, CrmPerson, CrmPerson];
const T = '2026-11-23';

describe('D35 fixtures', () => {
  it('cover each last contact type, a differing country, a team person and a shared role address', () => {
    expect(new Set(fx.people.map((p) => p.lastContactType).filter(Boolean))).toEqual(new Set(LAST_CONTACT_TYPES));
    const away = fx.people.find((p) => p.country && p.currentCountry && p.country !== p.currentCountry);
    expect(away).toBeTruthy();
    expect(isTeam(team)).toBe(true);
    expect(roleA.email).toBe(roleB.email);
    for (const p of [...fx.people, ...extra]) for (const v of [p.email, p.otherEmails]) if (v) expect(v).toMatch(/example\.(com|net)/);
    expect(fx.people.every((p) => !p.tags)).toBe(true); // people.json is unchanged for Today
  });
});

describe('team members (point 2)', () => {
  it('a team-tagged Active person never appears in Today, Upcoming, Waiting on or the indicators, and the ranking of everyone else is unchanged', () => {
    const base = rankToday(fx.people, T, cfg);
    const withTeam = rankToday([...fx.people, team], T, cfg);
    expect(eligibleForToday(team)).toBe(false);
    expect(withTeam.due.map((r) => r.person.id)).toEqual(base.due.map((r) => r.person.id));
    expect(withTeam.upcoming.map((r) => r.person.id)).toEqual(base.upcoming.map((r) => r.person.id));
    expect(withTeam.due.concat(withTeam.upcoming).some((r) => r.person.id === team.id)).toBe(false);
    const aged = { ...team, lastTwoWayAt: '2026-01-01', relationshipType: 'investor' };
    expect(indicators([aged], T, cfg)).toEqual({ investors: [], advisors: [] });
    expect(waitingLists([{ ...aged, lastDirection: 'outbound' }], T, cfg).waitingOnThem).toHaveLength(0);
    expect(fx.expected.due.map((d) => d.id)).toEqual(base.due.map((r) => r.person.id)); // expected-today.json holds
  });
  it('is true by tag (any case) or by the team relationship type', () => {
    expect(isTeam(person({ tags: ['partner', 'bluehealer TEAM'] }))).toBe(true);
    expect(isTeam(person({ relationshipType: 'BlueHealer team' }))).toBe(true);
    expect(isTeam(person({ tags: ['partner'] }))).toBe(false);
  });
  it('is left out of Profile gaps, Verify, no interaction, missing email and the newsletter audience', () => {
    const t = { ...team, importance: 5, email: undefined };
    expect(completeness(t, T, completenessCfg).tracked).toBe(false);
    expect(profileGaps([t], T, completenessCfg)).toHaveLength(0);
    expect(verifyList([t], T, completenessCfg)).toHaveLength(0);
    expect(profileGaps([{ ...t, tags: undefined, relationshipType: 'advisor' }], T, completenessCfg)).toHaveLength(1);
    const a = attention([t], [], T, cfg);
    expect(a.noInteraction).toHaveLength(0);
    expect(a.missingEmail).toHaveLength(0);
    const subscriber = person({ id: 7, newsletterStatus: 'subscribed', email: 'sub@example.com' });
    expect(newsletterAudience([team, subscriber]).map((p) => p.id)).toEqual([7]);
  });
  it('stays visible to duplicate checks', () => {
    expect(duplicatePeople([team, { ...team, id: 150, name: 'Rowan Teammate' }], cfg)).toHaveLength(1);
  });
});

describe('Today with about 200 Active people and no Interactions (point 1 report)', () => {
  it('lists every one as due: a flood whose order is only Importance, then name', () => {
    const people = Array.from({ length: 200 }, (_, i) => person({ id: i + 1, name: `Person ${String(i).padStart(3, '0')}`, importance: ((i % 5) + 1) }));
    const r = rankToday(people, T, cfg);
    expect(r.due).toHaveLength(200);
    expect(r.upcoming).toHaveLength(0);
    expect(r.top.map((x) => x.person.importance)).toEqual([5, 5, 5, 5, 5]);
    expect(r.top[0]!.score).toBe(80); // 8 x 5 + 20 (one cadence) + 20 (due)
    expect(indicators(people, T, cfg)).toEqual({ investors: [], advisors: [] });
    // typed last contact (D35) is not read by ranking
    const typed = people.map((p) => ({ ...p, lastContactDate: '2026-11-20', lastContactType: 'Two-way call or meeting' }));
    expect(rankToday(typed, T, cfg).due).toHaveLength(200);
  });
});

describe('dedupe (point 6)', () => {
  it('a Role address Email is never a duplicate key, in either direction', () => {
    expect(personEmails(roleA, cfg).size).toBe(0);
    expect(findPersonDuplicates(roleA, [roleB], cfg)).toEqual([]);
    expect(duplicatePeople([roleA, roleB], cfg)).toEqual([]);
    expect(duplicatePeople([{ ...roleA, emailStatus: undefined }, { ...roleB, emailStatus: undefined }], cfg)).toHaveLength(1); // without the status it is flagged as before
    expect(duplicatePeople([{ ...roleA, otherEmails: 'info@example.com' }, { ...roleB, otherEmails: 'info@example.com' }], cfg)).toHaveLength(1); // an address stated as an other email still counts
  });
});

describe('merge survivorship (D35)', () => {
  const keep = person({ id: 1, email: 'a@example.com', emailStatus: 'Verified', lastContactDate: '2026-10-01', lastContactType: 'Our outreach', tags: ['alpha'], country: 'Spain', nextAction: 'Call' });
  const lose = person({ id: 2, email: 'b@example.com', emailStatus: 'Unverified', lastContactDate: '2026-11-01', lastContactType: 'Unknown', tags: ['Alpha', 'beta'], country: 'France', hubPath: 'registers/People/example-x.md', currentCity: 'Lyon', nextActionDate: '2026-12-01' });
  it('keeps values, fills blanks, unions tags, keeps the later contact date with its type, and EmailStatus follows the kept Email', () => {
    const p = mergedPatch(keep, lose, {}, cfg);
    expect(p).toMatchObject({ tags: ['alpha', 'beta'], lastContactDate: '2026-11-01', lastContactType: 'Unknown', hubPath: 'registers/People/example-x.md', currentCity: 'Lyon', nextActionDate: '2026-12-01' });
    expect(p.country).toBeUndefined(); // kept value wins
    expect(p.nextAction).toBeUndefined();
    expect(p.emailStatus).toBeUndefined(); // kept Email, kept status
    expect(mergedPatch(keep, lose, { email: 'lose' }, cfg)).toMatchObject({ email: 'b@example.com', emailStatus: 'Unverified' });
  });
  it('an earlier date on the losing record changes nothing, and a tie keeps the kept type', () => {
    expect(mergedPatch(lose, keep, {}, cfg).lastContactDate).toBeUndefined();
    expect(mergedPatch({ ...keep, lastContactType: undefined }, { ...lose, lastContactDate: keep.lastContactDate, lastContactType: 'Unknown' }, {}, cfg)).toMatchObject({ lastContactType: 'Unknown' });
  });
  it('a role address of the losing record is not moved into OtherEmails', () => {
    const p = mergedPatch(person({ id: 1, email: 'a@example.com' }), roleA, {}, cfg);
    expect(p.otherEmails).toBeUndefined();
    expect(mergedPatch(person({ id: 1, email: 'a@example.com' }), { ...roleA, emailStatus: 'Verified' }, {}, cfg).otherEmails).toBe('info@example.com');
  });
});

describe.each(harnesses)('service validation on the %s', (_n, make) => {
  const base: NewPerson = { relationshipType: 'advisor', owner: 'Santiago', firstName: 'Robin', lastName: 'Vega Fixture' };
  async function fresh() { const h = await make(); await seed(h.repo); return { h, d: await loadCrm(h.repo) }; }
  const refuses = async (p: Promise<unknown>, field?: string) => { const e = await p.then(() => null, (x: unknown) => x); expect(e).toBeInstanceOf(CrmValidationError); if (field) expect((e as CrmValidationError).field).toBe(field); };

  it('saves every new column and reads it back', async () => {
    const { h, d } = await fresh();
    const { person: p } = await h.service.addPerson({
      ...base, email: 'robin@example.com', emailStatus: 'Unverified', lastContactDate: '2026-11-10', lastContactType: 'Their message, reply needed', tags: ['BlueHealer team', 'conference'],
      nextAction: 'Send the agenda', nextActionDate: '2026-12-15', country: 'Colombia', hubPath: 'registers/People/example-robin.md', currentCity: 'Bogota', currentState: 'Cundinamarca', currentCountry: 'Colombia',
    }, d);
    const back = (await loadCrm(h.repo)).people.find((x) => x.id === p!.id)!;
    expect(back).toMatchObject({ emailStatus: 'Unverified', lastContactDate: '2026-11-10', lastContactType: 'Their message, reply needed', tags: ['BlueHealer team', 'conference'], nextAction: 'Send the agenda', nextActionDate: '2026-12-15', country: 'Colombia', hubPath: 'registers/People/example-robin.md', currentCity: 'Bogota', currentState: 'Cundinamarca', currentCountry: 'Colombia' });
  });
  it('refuses bad dates, choices, lengths, tags and a currency figure in NextAction', async () => {
    const { h, d } = await fresh();
    await refuses(h.service.addPerson({ ...base, lastContactDate: '2026-02-30' }, d), 'lastContactDate');
    await refuses(h.service.addPerson({ ...base, lastContactDate: '2026-03' }, d), 'lastContactDate');
    await refuses(h.service.addPerson({ ...base, lastContactDate: '2099-01-01' }, d), 'lastContactDate');
    await refuses(h.service.addPerson({ ...base, nextActionDate: '12/01/2026' }, d), 'nextActionDate');
    await refuses(h.service.addPerson({ ...base, lastContactType: 'Maybe' }, d));
    await refuses(h.service.addPerson({ ...base, email: 'r@example.com', emailStatus: 'Guessed' }, d));
    await refuses(h.service.addPerson({ ...base, emailStatus: 'Verified' }, d), 'emailStatus'); // no email
    await refuses(h.service.addPerson({ ...base, nextAction: 'x'.repeat(201) }, d));
    await refuses(h.service.addPerson({ ...base, country: 'x'.repeat(81) }, d));
    await refuses(h.service.addPerson({ ...base, hubPath: 'x'.repeat(261) }, d));
    await refuses(h.service.addPerson({ ...base, nextAction: 'Discuss the $250,000 round' }, d), 'the next action');
    await refuses(h.service.addPerson({ ...base, tags: ['a;b'] }, d), 'tags');
    await refuses(h.service.addPerson({ ...base, tags: ['x'.repeat(61)] }, d), 'tags');
  });
  it('a team-tagged person needs no relationship type, anyone else does', async () => {
    const { h, d } = await fresh();
    const { person: t } = await h.service.addPerson({ owner: 'Jay', firstName: 'Tess', lastName: 'Teammate', tags: ['BlueHealer team'], relationshipType: '' }, d);
    expect(t).toMatchObject({ relationshipType: 'BlueHealer team', tags: ['BlueHealer team'] });
    await refuses(h.service.addPerson({ owner: 'Jay', firstName: 'Una', lastName: 'Untagged', relationshipType: '' }, d));
  });
  it('clearing the Email clears EmailStatus, and an EmailStatus without an Email is refused on edit', async () => {
    const { h, d } = await fresh();
    const { person: p } = await h.service.addPerson({ ...base, email: 'robin@example.com', emailStatus: 'Role address' }, d);
    const cleared = await h.service.updatePerson(p!, { email: null });
    expect(cleared.emailStatus).toBeUndefined();
    await refuses(h.service.updatePerson(cleared, { emailStatus: 'Verified' }), 'emailStatus');
    const empty = await h.service.updatePerson(cleared, { lastContactDate: null, tags: null });
    expect(empty.tags).toBeUndefined();
  });
  it('a role address does not raise the possible duplicate sheet on create', async () => {
    const { h, d } = await fresh();
    const a = await h.service.addPerson({ ...base, firstName: 'Ann', lastName: 'One', email: 'info@example.com', emailStatus: 'Role address' }, d);
    expect(a.person).toBeTruthy();
    const d2 = await loadCrm(h.repo);
    const b = await h.service.addPerson({ ...base, firstName: 'Bo', lastName: 'Two', email: 'info@example.com', emailStatus: 'Role address' }, d2);
    expect(b.duplicates).toEqual([]);
    expect(b.person).toBeTruthy();
  });
});

describe('helpers', () => {
  it('realDate accepts only real calendar days', () => {
    expect(realDate('2026-02-28')).toBe(true);
    expect(realDate('2028-02-29')).toBe(true);
    for (const v of ['2026-02-30', '2026-13-01', '2026-1-1', '2026-03', '', 5]) expect(realDate(v)).toBe(false);
  });
  it('cleanTags trims, collapses duplicates ignoring case and uses the listed spelling of a known tag', () => {
    expect(cleanTags([' bluehealer team ', 'BlueHealer team', 'Conference  Lead', 'conference lead', ''])).toEqual(['BlueHealer team', 'Conference Lead']);
  });
});

describe('sheet import: D35 columns', () => {
  const cur = { orgs: [{ id: 10, name: 'Example Device Co' }], people: [] as CrmPerson[] };
  const r = (o: SheetRow): SheetRow => ({ Organization: 'Example Device Co', RelationshipType: 'advisor', Owner: 'Santiago', FirstName: 'Alex', LastName: 'Rivera', ...o });
  const plan = (rows: SheetRow[], c = cur) => planSheetImport({ orgs: [], people: rows }, c, cfg);
  const st = (p: ReturnType<typeof plan>, k: string) => p.rows.find((x) => x.key === k)!;

  it('parses every column, in the template order, into typed fields', () => {
    const p = plan([r({ Key: 'a', Email: 'alex@example.com', LastContactDate: '2026-11-01', LastContactType: 'Two-way call or meeting', Tags: 'BlueHealer team; partner-event', NextAction: 'Send note', NextActionDate: '2026-12-02', EmailStatus: 'Role address', Country: 'Spain', HubPath: 'registers/People/example-a.md', CurrentCity: 'Lyon', CurrentState: 'Rhone', CurrentCountry: 'France' })]);
    expect(p.creates.people[0]!.fields).toMatchObject({ lastContactDate: '2026-11-01', lastContactType: 'Two-way call or meeting', tags: ['BlueHealer team', 'partner-event'], nextAction: 'Send note', nextActionDate: '2026-12-02', emailStatus: 'Role address', country: 'Spain', hubPath: 'registers/People/example-a.md', currentCity: 'Lyon', currentState: 'Rhone', currentCountry: 'France' });
    expect(p.creates.people[0]!.sourceId).toBe('sheet:a');
    expect(p.creates.people[0]!.sourceId).not.toBe(p.creates.people[0]!.fields.hubPath);
  });
  it('rejects partial dates, unknown labels, an EmailStatus without an Email, a currency figure and a sheet key in HubPath', () => {
    const bad = (o: SheetRow) => plan([r({ Key: 'v', ...o })]).rows[0]!;
    expect(bad({ LastContactDate: '2026-03' }).status).toBe('invalid');
    expect(bad({ NextActionDate: '2026-02-30' }).status).toBe('invalid');
    expect(bad({ LastContactType: 'Our outreach, twice' }).status).toBe('invalid');
    expect(bad({ EmailStatus: 'Verified' }).reason).toContain('EmailStatus');
    expect(bad({ NextAction: 'Close at $2m' }).reason).toContain('NextAction');
    expect(bad({ HubPath: 'sheet:v' }).status).toBe('invalid');
    expect(bad({ Tags: 'x'.repeat(61) }).status).toBe('invalid');
    expect(bad({ LastContactDate: '2026-03-04', LastContactType: 'Unknown', Email: 'a@example.com', EmailStatus: 'Unverified' }).status).toBe('new');
  });
  it('a team-tagged row needs no RelationshipType and gets the team type; an untagged row still does', () => {
    const p = plan([r({ Key: 't', RelationshipType: '', Tags: 'BlueHealer team' }), r({ Key: 'u', RelationshipType: '', FirstName: 'Sam', LastName: 'Lee' })]);
    expect(st(p, 't').status).toBe('new');
    expect(p.creates.people[0]!.fields.relationshipType).toBe('BlueHealer team');
    expect(st(p, 'u').status).toBe('invalid');
  });
  it('two rows sharing a Role address do not clash, and neither matches a stored person on it', () => {
    const stored = person({ id: 5, name: 'Stored Person', organizationId: 10, email: 'info@example.com' });
    const p = plan([r({ Key: 'a', FirstName: 'A', LastName: 'One', Email: 'info@example.com', EmailStatus: 'Role address' }), r({ Key: 'b', FirstName: 'B', LastName: 'Two', Email: 'info@example.com', EmailStatus: 'Role address' })], { ...cur, people: [stored] });
    expect(p.rows.map((x) => x.status)).toEqual(['new', 'new']);
    const withoutStatus = plan([r({ Key: 'a', FirstName: 'A', LastName: 'One', Email: 'info@example.com' }), r({ Key: 'b', FirstName: 'B', LastName: 'Two', Email: 'info@example.com' })]);
    expect(withoutStatus.rows.map((x) => x.status)).toEqual(['new', 'conflict']);
  });
  it('matches on HubPath after the key: a stored HubPath, or a stored SourceId equal to the path, and conflicts when the email points elsewhere', () => {
    const byHub = person({ id: 5, name: 'Alex Rivera', organizationId: 10, hubPath: 'registers/People/example-a.md' });
    const bySource = person({ id: 6, name: 'Pat Hubby', organizationId: 10, sourceId: 'registers/People/example-p.md' });
    const other = person({ id: 7, name: 'Someone Else', organizationId: 10, email: 'else@example.com' });
    const p = plan([
      r({ Key: 'a', HubPath: 'registers/People/example-a.md', JobTitle: 'Surgeon' }),
      r({ Key: 'p', FirstName: 'Pat', LastName: 'Hubby', HubPath: 'registers/People/example-p.md', JobTitle: 'Nurse' }),
      r({ Key: 'c', FirstName: 'Cy', LastName: 'Clash', HubPath: 'registers/People/example-a.md', Email: 'else@example.com' }),
    ], { ...cur, people: [byHub, bySource, other] });
    expect(p.updates.people.find((u) => u.key === 'a')!.personId).toBe(5);
    const pu = p.updates.people.find((u) => u.key === 'p')!;
    expect(pu.personId).toBe(6);
    expect(pu.fill.hubPath).toBeUndefined(); // the path is already stored as SourceId: never the same value in both
    expect(st(p, 'c').status).toBe('conflict');
  });
  it('fills blanks, unions Tags (ignoring case), never overwrites, and fills EmailStatus only for the same address', () => {
    const stored = person({ id: 5, name: 'Alex Rivera', firstName: 'Alex', lastName: 'Rivera', organizationId: 10, sourceId: 'sheet:a', email: 'alex@example.com', tags: ['partner'], country: 'Spain', lastContactDate: '2026-10-01' });
    const p = plan([r({ Key: 'a', Email: 'alex@example.com', EmailStatus: 'Verified', Tags: 'Partner; new-tag', Country: 'France', LastContactDate: '2026-11-01', CurrentCity: 'Lyon' })], { ...cur, people: [stored] });
    const u = p.updates.people[0]!;
    expect(u.fill).toMatchObject({ tags: ['partner', 'new-tag'], emailStatus: 'Verified', currentCity: 'Lyon' });
    expect(u.fill.country).toBeUndefined();
    expect(u.fill.lastContactDate).toBeUndefined();
    expect(st(p, 'a').kept).toEqual(expect.arrayContaining(['country', 'lastContactDate']));
    const other = plan([r({ Key: 'a', Email: 'new@example.com', EmailStatus: 'Verified' })], { ...cur, people: [{ ...stored, email: 'alex@example.com' }] });
    expect(other.updates.people[0]?.fill.emailStatus).toBeUndefined();
  });
  it('reports unknown columns and ignores extra sheets (only the People and Organizations CSV files are read)', () => {
    const csv = 'Key,FirstName,LastName,Review note,Provenance\r\nk1,Ann,One,checked,hub\r\n';
    const out = rowsFromCsv(csv, 'people');
    expect(out.unknownHeaders).toEqual(['Review note', 'Provenance']);
    expect(out.rows[0]).toEqual({ Key: 'k1', FirstName: 'Ann', LastName: 'One' });
  });
  it('reads the 11 new headers from a CSV, case and spacing aside, in template order', () => {
    const heads = ['LastContactDate', 'LastContactType', 'Tags', 'NextAction', 'NextActionDate', 'EmailStatus', 'Country', 'HubPath', 'CurrentCity', 'CurrentState', 'CurrentCountry'];
    const out = rowsFromCsv(`key, ${heads.map((h) => ` ${h.toLowerCase()} `).join(',')}\r\nk1,${heads.map(() => 'x').join(',')}\r\n`, 'people');
    expect(out.unknownHeaders).toEqual([]);
    expect(Object.keys(out.rows[0]!)).toEqual(['Key', ...heads]);
  });
});

describe('commas in LastContactType labels (point 7)', () => {
  it('round trip through the CSV writer, the CSV reader and the planner', () => {
    expect(LAST_CONTACT_TYPES.filter((l) => l.includes(','))).toHaveLength(2);
    for (const l of LAST_CONTACT_TYPES) expect(l).not.toMatch(/[;\r\n"]/);
    const csv = toCsv(['Key', 'FirstName', 'LastName', 'Organization', 'RelationshipType', 'Owner', 'LastContactType'], LAST_CONTACT_TYPES.map((l, i) => [`k${i}`, 'A', 'B', 'Example Device Co', 'advisor', 'Jay', l]));
    expect(parseCsv(csv).slice(1).map((c) => c[6])).toEqual([...LAST_CONTACT_TYPES]);
    const { rows } = rowsFromCsv(csv, 'people');
    const p = planSheetImport({ orgs: [], people: rows }, { orgs: [{ id: 10, name: 'Example Device Co' }], people: [] }, cfg);
    expect(p.creates.people.map((c) => c.fields.lastContactType)).toEqual([...LAST_CONTACT_TYPES]);
  });
  it('email statuses are the four allowed values', () => { expect([...EMAIL_STATUSES]).toEqual(['Verified', 'Unverified', 'Role address', 'Bounced']); });
});

describe('identity keys (point 5)', () => {
  it('the hub import never writes HubPath on a person (it writes SourceId only)', () => {
    const src = readFileSync(new URL('../../src/crm/import/apply.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/crm/import/plan.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/hubPath[^;]*person|HubPath.*CRM_PEOPLE/i);
    expect(typeof planImport).toBe('function');
    expect(crmListDef(CRM_PEOPLE).columns.find((c) => c.name === 'HubPath')).toMatchObject({ type: 'text', max: 260 });
  });
});

describe('in-memory repositories load the new fields (mapper round trip)', () => {
  it.each(harnesses)('%s', async (_n, make) => {
    const h = await make();
    await seed(h.repo);
    const d = await loadCrm(h.repo);
    expect(d.people.find((p) => p.name === 'Avery Fixture')).toMatchObject({ lastContactType: 'Two-way call or meeting', currentCountry: 'United States', emailStatus: 'Verified' });
  });
});
