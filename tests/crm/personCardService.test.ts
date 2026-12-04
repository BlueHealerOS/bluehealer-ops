// D34 person card through the service, on the fixture repo and on the Graph repo over the in-memory fake. Invented values only.
import { describe, expect, it } from 'vitest';
import { ConflictError, CrmValidationError } from '../../src/crm/graph/repo.ts';
import { deletionPreview, deletionPreviewOrg } from '../../src/crm/export.ts';
import { CRM_INTERACTIONS, CRM_MERGE_LOG, CRM_ORGANIZATIONS, CRM_PEOPLE } from '../../src/crm/schema.ts';
import { loadCrm, validBirthday, type NewPerson } from '../../src/crm/service.ts';
import { harnesses, seed } from './repoHelpers.ts';

const base: NewPerson = { relationshipType: 'advisor', owner: 'Santiago', firstName: 'Robin', lastName: 'Vega Fixture' };
const strip = <T extends { etag?: string }>(x: T) => { const { etag, ...rest } = x; void etag; return rest; };

describe.each(harnesses)('person card on the %s', (_n, make) => {
  async function fresh() {
    const h = await make();
    await seed(h.repo);
    return { h, data: () => loadCrm(h.repo) };
  }
  const named = (d: Awaited<ReturnType<typeof loadCrm>>, n: string) => d.people.find((p) => p.name === n)!;

  it('builds the stored name from the parts, defaults NewsletterStatus, and keeps every field through a save and reload', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const avery = named(d, 'Avery Fixture');
    const { person } = await h.service.addPerson({
      ...base, goesBy: 'Rob', honorific: 'Dr.', email: 'Robin@Example.com', otherEmails: 'rob.home@example.net, ROB.work@example.net', jobTitle: 'Director', specialty: ['legal', 'quality'],
      mutualConnectionIds: [avery.id], mutualConnectionsNote: 'Avery Fixture: invented', birthday: '02-29', lastVerified: '2026-11-01', linkedIn: 'https://www.example.com/in/robin-fixture', timeZone: 'America/Bogota', preferredChannel: 'WhatsApp',
    }, d);
    expect(person).toMatchObject({ name: 'Rob Vega Fixture', firstName: 'Robin', lastName: 'Vega Fixture', email: 'robin@example.com', otherEmails: 'rob.home@example.net\nrob.work@example.net', newsletterStatus: 'not subscribed', specialty: ['legal', 'quality'], mutualConnectionIds: [avery.id], birthday: '02-29' });
    const back = (await data()).people.find((p) => p.id === person!.id)!;
    expect(strip(back)).toEqual(strip(person!));
  });

  it('needs both a first and a last name when parts are used, or a typed name for records without parts', async () => {
    const { h, data } = await fresh();
    const d = await data();
    await expect(h.service.addPerson({ ...base, lastName: undefined }, d)).rejects.toThrow(/both a first name and a last name/);
    await expect(h.service.addPerson({ relationshipType: 'advisor', owner: 'Jay' }, d)).rejects.toThrow(/Please enter a name/);
    const typed = await h.service.addPerson({ relationshipType: 'advisor', owner: 'Jay', name: 'Imported Only Name' }, d);
    expect(typed.person).toMatchObject({ name: 'Imported Only Name' });
    expect(typed.person!.firstName).toBeUndefined();
  });

  it('validates the new fields with messages a founder can act on', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const bad = (o: Partial<NewPerson>) => h.service.addPerson({ ...base, ...o }, d);
    await expect(bad({ otherEmails: 'fine@example.net\nnot an email' })).rejects.toThrow(/other email address "not an email"/);
    await expect(bad({ otherEmails: Array.from({ length: 30 }, (_, i) => `someone${i}@example.net`).join('\n') })).rejects.toThrow(/limited to 500/);
    await expect(bad({ workPhone: '5'.repeat(41) })).rejects.toThrow(/work phone is limited to 40 characters/);
    await expect(bad({ firstName: 'x'.repeat(81) })).rejects.toThrow(/first name is limited to 80/);
    await expect(bad({ shortBio: 'x'.repeat(501) })).rejects.toThrow(/short bio is limited to 500/);
    await expect(bad({ source: 'x'.repeat(301) })).rejects.toThrow(/source is limited to 300/);
    await expect(bad({ birthday: '13-01' })).rejects.toThrow(/birthday must be MM-DD/);
    await expect(bad({ birthday: '2001-02-29' })).rejects.toThrow(/birthday/);
    await expect(bad({ lastVerified: '2026-11-24' })).rejects.toThrow(/cannot be in the future/);
    await expect(bad({ lastVerified: '11/20/2026' })).rejects.toThrow(/must be a date/);
    await expect(bad({ preferredChannel: 'carrier pigeon' })).rejects.toThrow(/preferred channel/);
    await expect(bad({ timeZone: 'Mars/Base' })).rejects.toThrow(/time zone/);
    await expect(bad({ preferredLanguage: 'Klingon' })).rejects.toThrow(/preferred language/);
    await expect(bad({ specialty: ['astrology'] })).rejects.toThrow(/specialty/);
    await expect(bad({ newsletterStatus: 'maybe' as never })).rejects.toThrow(/newsletter status/);
    await expect(bad({ linkedIn: 'javascript:alert(1)' })).rejects.toThrow(/web address/);
    await expect(bad({ mutualConnectionIds: [9999] })).rejects.toThrow(/no longer exists/);
    await expect(bad({ personalContext: 'x'.repeat(201) })).rejects.toBeInstanceOf(CrmValidationError);
  });

  it('keeps deal data out of the free-text fields', async () => {
    const { h, data } = await fresh();
    const d = await data();
    for (const f of ['notes', 'source', 'shortBio', 'alsoAffiliated', 'mutualConnectionsNote', 'personalContext'] as const)
      await expect(h.service.addPerson({ ...base, [f]: 'Mentioned a $50,000 commitment' }, d)).rejects.toThrow(/currency figure/);
  });

  it('accepts and rejects birthdays as documented', () => {
    for (const ok of ['01-01', '02-29', '12-31', '1990-05-17', '2000-02-29']) expect(validBirthday(ok), ok).toBe(true);
    for (const no of ['', '1-1', '00-10', '04-31', '2001-02-29', '1850-01-01', '03/14', 'March 14']) expect(validBirthday(no), no).toBe(false);
  });

  it('flags a duplicate through OtherEmails in either direction when adding', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const a = await h.service.addPerson({ ...base, email: 'robin@example.com', otherEmails: 'robin.alt@example.net' }, d);
    d = await data();
    const viaOther = await h.service.addPerson({ relationshipType: 'advisor', owner: 'Jay', name: 'Someone Else', email: 'robin.alt@example.net' }, d);
    expect(viaOther.duplicates).toEqual([{ id: a.person!.id, name: 'Robin Vega Fixture', reason: 'email' }]);
    expect(viaOther.person).toBeUndefined();
    const viaEmail = await h.service.addPerson({ relationshipType: 'advisor', owner: 'Jay', name: 'Another One', otherEmails: 'ROBIN@example.com' }, d);
    expect(viaEmail.duplicates).toHaveLength(1);
  });

  it('recomputes the name when the parts change, guards a typed name over parts, and clears with null', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const sage = named(d, 'Sage Example'); // Saoirse, goes by Sage
    let p = await h.service.updatePerson(sage, { goesBy: null });
    expect(p.name).toBe('Saoirse Example');
    p = await h.service.updatePerson(p, { lastName: 'Vega Example' });
    expect(p.name).toBe('Saoirse Vega Example');
    await expect(h.service.updatePerson(p, { name: 'Typed Over Parts' })).rejects.toThrow(/built from the first and last name/);
    const same = await h.service.updatePerson(p, { name: p.name }); // an unchanged name is ignored, so an older form still saves
    expect(same.name).toBe(p.name);
    await expect(h.service.updatePerson(p, { firstName: null })).rejects.toBeInstanceOf(CrmValidationError); // last name remains
    p = await h.service.updatePerson(p, { firstName: null, lastName: null, name: 'Typed Again' });
    expect(p).toMatchObject({ name: 'Typed Again' });
    expect(p.firstName).toBeUndefined();
    p = await h.service.updatePerson(p, { jobTitle: 'Chair', shortBio: 'Invented.' });
    expect(p).toMatchObject({ jobTitle: 'Chair', shortBio: 'Invented.' });
    p = await h.service.updatePerson(p, { jobTitle: null, shortBio: '' });
    expect(p.jobTitle).toBeUndefined();
    expect(p.shortBio).toBeUndefined();
  });

  it('a hub-style record without parts keeps its Title when other fields change', async () => {
    const { h, data } = await fresh();
    const kai = named(await data(), 'Kai Sample');
    const p = await h.service.updatePerson(kai, { jobTitle: 'Dean' });
    expect(p.name).toBe('Kai Sample');
  });

  it('drops a person from their own MutualConnections and rejects unknown people on edit', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const avery = named(d, 'Avery Fixture');
    const p = await h.service.updatePerson(avery, { mutualConnectionIds: [avery.id, named(d, 'Blake Sample').id] }, { data: d });
    expect(p.mutualConnectionIds).toEqual([named(d, 'Blake Sample').id]);
    await expect(h.service.updatePerson(p, { mutualConnectionIds: [9999] }, { data: d })).rejects.toThrow(/no longer exists/);
    const cleared = await h.service.updatePerson(p, { mutualConnectionIds: [] }, { data: d });
    expect(cleared.mutualConnectionIds).toBeUndefined();
  });

  it('never moves an unsubscribed person back to subscribed without an explicit confirmation', async () => {
    const { h, data } = await fresh();
    const indigo = named(await data(), 'Indigo Example');
    expect(indigo.newsletterStatus).toBe('unsubscribed');
    await expect(h.service.updatePerson(indigo, { newsletterStatus: 'subscribed' })).rejects.toThrow(/asked to stop receiving the newsletter/);
    const again = await h.service.updatePerson(indigo, { newsletterStatus: 'subscribed' }, { resubscribeConfirmed: true });
    expect(again.newsletterStatus).toBe('subscribed');
    const stop = await h.service.updatePerson(again, { newsletterStatus: 'unsubscribed' }); // stricter is always allowed
    expect(stop.newsletterStatus).toBe('unsubscribed');
  });

  it('merge: other people mutual connections follow the survivor, fields union, Undo restores both records and the references exactly', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const avery = named(d, 'Avery Fixture'), devon = named(d, 'Devon Example'), blake = named(d, 'Blake Sample');
    const dupNew = await h.service.addPerson({ relationshipType: 'investor', owner: 'Jay', firstName: 'Avery', lastName: 'F.', email: 'avery.f@example.net', otherEmails: 'avery.third@example.net', alsoAffiliated: 'Example Lab (advisor)', newsletterStatus: 'unsubscribed', mutualConnectionIds: [blake.id], organizationId: avery.organizationId }, d, { allowDuplicate: true });
    d = await data();
    const dup = dupNew.person!;
    await h.service.updatePerson(named(d, 'Casey Placeholder'), { mutualConnectionIds: [dup.id, devon.id] }, { data: d }); // someone who lists the duplicate
    d = await data();
    const before = { keep: strip(d.people.find((p) => p.id === avery.id)!), lose: strip(d.people.find((p) => p.id === dup.id)!), casey: strip(named(d, 'Casey Placeholder')) };

    const { keep, log } = await h.service.mergePeople(avery.id, dup.id, {}, d, 'Santiago');
    expect(keep.otherEmails!.split('\n').sort()).toEqual(['avery.f@example.net', 'avery.fixture.alt@example.net', 'avery.third@example.net']);
    expect(keep.mutualConnectionIds!.sort()).toEqual([devon.id, blake.id].sort());
    expect(keep.newsletterStatus).toBe('unsubscribed'); // subscribed vs unsubscribed: the stricter wins
    expect(keep.alsoAffiliated).toBe('Example Lab (advisor)');
    d = await data();
    expect(named(d, 'Casey Placeholder').mutualConnectionIds).toEqual([avery.id, devon.id]); // the duplicate became the survivor

    await h.service.undoMerge(log.id, d);
    d = await data();
    const restored = d.people.find((p) => p.name === before.lose.name)!;
    const { id: _a, ...restoredFields } = strip(restored); void _a;
    const { id: _b, ...loseFields } = before.lose; void _b;
    expect(restoredFields).toEqual(loseFields);
    expect(strip(d.people.find((p) => p.id === avery.id)!)).toEqual(before.keep);
    expect(named(d, 'Casey Placeholder').mutualConnectionIds!.sort()).toEqual([restored.id, devon.id].sort());
    expect(strip(named(d, 'Casey Placeholder')).name).toBe(before.casey.name);
  });

  it('merge refuses when someone who lists the losing person changed since loading, and writes nothing', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const avery = named(d, 'Avery Fixture');
    const dup = (await h.service.addPerson({ ...base, organizationId: avery.organizationId }, d)).person!;
    d = await data();
    const casey = named(d, 'Casey Placeholder');
    await h.service.updatePerson(casey, { mutualConnectionIds: [dup.id] }, { data: d });
    d = await data();
    h.touch(CRM_PEOPLE, casey.id);
    await expect(h.service.mergePeople(avery.id, dup.id, {}, d, 'Jay')).rejects.toBeInstanceOf(ConflictError);
    expect(await h.repo.listAll(CRM_MERGE_LOG)).toHaveLength(0);
  });

  it('delete removes the person from other people mutual connections and their notes, and previews who is edited', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const avery = named(d, 'Avery Fixture'), devon = named(d, 'Devon Example');
    const pv = deletionPreview(devon.id, d);
    expect(pv.others.map((p) => p.name)).toEqual(['Avery Fixture']); // Avery lists Devon as a mutual connection and in the note
    const r = await h.service.deletePerson(devon.id, d);
    expect(r.peopleUpdated).toBe(1);
    const after = await data();
    expect(after.people.find((p) => p.id === devon.id)).toBeUndefined();
    const a = after.people.find((p) => p.id === avery.id)!;
    expect(a.mutualConnectionIds).toBeUndefined();
    expect(a.mutualConnectionsNote).toBeUndefined();
    expect(JSON.stringify(after.people)).not.toContain('Devon Example: invented');
  });

  it('delete writes nothing when a person who must be edited changed since loading', async () => {
    const { h, data } = await fresh();
    const d = await data();
    const devon = named(d, 'Devon Example');
    h.touch(CRM_PEOPLE, named(d, 'Avery Fixture').id);
    await expect(h.service.deletePerson(devon.id, d)).rejects.toBeInstanceOf(ConflictError);
    expect((await data()).people.some((p) => p.id === devon.id)).toBe(true);
  });

  it('parent organizations: set, clear, refuse cycles, and clear the children when a parent goes', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const parent = d.orgs.find((o) => o.name === 'Example Device Co')!, child = d.orgs.find((o) => o.name === 'Example Sensors Ltd')!;
    expect(child.parentOrganizationId).toBe(parent.id);
    await expect(h.service.setParentOrganization(parent, child.id, d)).rejects.toThrow(/own parent/);
    await expect(h.service.setParentOrganization(parent, parent.id, d)).rejects.toThrow(/own parent/);
    await expect(h.service.setParentOrganization(child, 9999, d)).rejects.toThrow(/no longer exists/);
    const third = await h.service.addOrganization({ name: 'Example Parts Inc', orgType: 'industry', parentOrganizationId: child.id }, d);
    expect(third.parentOrganizationId).toBe(child.id);
    await expect(h.service.addOrganization({ name: 'Orphan', orgType: 'other', parentOrganizationId: 9999 }, d)).rejects.toThrow(/no longer exists/);
    d = await data();
    expect(await h.service.clearParentLinks(parent.id, d)).toBe(1);
    d = await data();
    expect(d.orgs.find((o) => o.id === child.id)!.parentOrganizationId).toBeUndefined();
    expect(d.orgs.find((o) => o.id === third.id)!.parentOrganizationId).toBe(child.id); // other links are untouched
    const moved = await h.service.setParentOrganization(d.orgs.find((o) => o.id === child.id)!, parent.id, d);
    expect(moved.parentOrganizationId).toBe(parent.id);
    expect((await h.service.setParentOrganization(moved, null, d)).parentOrganizationId).toBeUndefined();
    expect(await h.repo.get(CRM_ORGANIZATIONS, child.id)).toBeTruthy();
  });

  it('deletes an organization: refuses Independent and organizations with people, clears links, then removes it', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const independent = d.orgs.find((o) => o.name === 'Independent')!, capital = d.orgs.find((o) => o.name === 'Example Capital')!;
    await expect(h.service.deleteOrganization(independent.id, d)).rejects.toThrow(/Independent/);
    await expect(h.service.deleteOrganization(capital.id, d)).rejects.toThrow(/5 people still belong to Example Capital/);
    await expect(h.service.deleteOrganization(9999, d)).rejects.toThrow(/no longer exists/);
    const parent = await h.service.addOrganization({ name: 'Example Holdings', orgType: 'industry' }, d);
    d = await data();
    const kid = await h.service.addOrganization({ name: 'Example Holdings West', orgType: 'industry', parentOrganizationId: parent.id }, d);
    d = await data();
    const avery = named(d, 'Avery Fixture');
    await h.repo.update(CRM_INTERACTIONS, d.interactions[0]!.id, undefined, { OrganizationLookupId: parent.id });
    d = await data();
    const pv = deletionPreviewOrg(parent.id, d);
    expect([pv.people.length, pv.children.map((c) => c.id), pv.interactions.length]).toEqual([0, [kid.id], 1]);
    const r = await h.service.deleteOrganization(parent.id, d);
    expect(r).toEqual({ interactionsUpdated: 1, childrenCleared: 1 });
    d = await data();
    expect(d.orgs.some((o) => o.id === parent.id)).toBe(false);
    expect(d.orgs.find((o) => o.id === kid.id)!.parentOrganizationId).toBeUndefined();
    expect(d.interactions.filter((i) => i.organizationId === parent.id)).toHaveLength(0);
    expect(d.interactions).toHaveLength(40); // the interactions stay
    expect(avery).toBeTruthy();
  });

  it('delete organization writes nothing when a record it must change was edited by someone else', async () => {
    const { h, data } = await fresh();
    let d = await data();
    const parent = await h.service.addOrganization({ name: 'Example Holdings', orgType: 'industry' }, d);
    d = await data();
    const kid = await h.service.addOrganization({ name: 'Example Holdings West', orgType: 'industry', parentOrganizationId: parent.id }, d);
    d = await data();
    h.touch(CRM_ORGANIZATIONS, kid.id);
    await expect(h.service.deleteOrganization(parent.id, d)).rejects.toBeInstanceOf(ConflictError);
    expect((await data()).orgs.some((o) => o.id === parent.id)).toBe(true);
  });
});
