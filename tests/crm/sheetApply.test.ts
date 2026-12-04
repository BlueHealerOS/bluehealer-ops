import { describe, expect, it } from 'vitest';
import { planSheetImport, type SheetInput, type SheetRow } from '../../src/crm/import/sheet.ts';
import { applySheetPlan } from '../../src/crm/import/sheetApply.ts';
import { rowsFromCsv } from '../../src/crm/import/sheetCsv.ts';
import { CRM_PEOPLE } from '../../src/crm/schema.ts';
import { loadCrm } from '../../src/crm/service.ts';
import { cfg } from './helpers.ts';
import { harnesses, type Harness } from './repoHelpers.ts';

// All values are invented.
const P = (o: SheetRow): SheetRow => ({ Organization: 'Example Device Co', RelationshipType: 'advisor', Owner: 'Santiago', ...o });
const orgRows: SheetRow[] = [
  { Name: 'Example Device Co', OrgType: 'industry', Domain: 'example.com', Confirmed: 'Y' },
  { Name: 'Example Sensors Ltd', OrgType: 'vendor', ParentOrganization: 'Example Device Co', Confirmed: 'Y' },
  { Name: 'Example Payer Group', OrgType: 'payer', Confirmed: 'N' },
];
const sheet: SheetInput = {
  orgs: orgRows,
  people: [
    P({ Key: 'arivera', FirstName: 'Alex', LastName: 'Rivera Gomez', Email: 'alex@example.com', JobTitle: 'Surgeon', MutualConnections: 'slee', Specialty: 'orthopedics' }),
    P({ Key: 'slee', Organization: 'Example Sensors Ltd', FirstName: 'Sam', LastName: 'Lee', GoesBy: 'Sammy', MutualConnections: 'arivera; ghost' }),
    P({ Key: 'pkim', Organization: 'Example Payer Group', FirstName: 'Pat', LastName: 'Kim' }),
  ],
};
const planNow = async (h: Harness, input: SheetInput = sheet) => { const d = await loadCrm(h.repo); return planSheetImport(input, { orgs: d.orgs, people: d.people }, cfg); };

describe('sheet CSV reader', () => {
  it('reads quoted multi-line cells, ignores case, spaces, BOM, empty rows and unknown columns', () => {
    const text = '﻿key , FirstName,otherEmails,Mystery\r\nk1,Alex,"a@example.com\nb@example.com",x\r\n,,,\r\n';
    const r = rowsFromCsv(text, 'people');
    expect(r.rows).toEqual([{ Key: 'k1', FirstName: 'Alex', OtherEmails: 'a@example.com\nb@example.com' }]);
    expect(r.unknownHeaders).toEqual(['Mystery']);
  });
  it('refuses a file without its identifying column and an empty file', () => {
    expect(() => rowsFromCsv('FirstName,LastName\nA,B\n', 'people')).toThrow(/no Key column/);
    expect(() => rowsFromCsv('Key,OrgType\nk,vendor\n', 'orgs')).toThrow(/no Name column/);
    expect(() => rowsFromCsv('', 'people')).toThrow(/empty/);
  });
});

describe.each(harnesses)('sheet import apply: %s', (_n, make) => {
  it('creates organizations and parents, creates people, links mutual connections, and a second run shows nothing new', async () => {
    const h = await make();
    const plan = await planNow(h);
    expect(plan.orgsToConfirm).toEqual(['Example Payer Group']);
    const r = await applySheetPlan(plan, sheet, h.repo, cfg, plan.hash);
    expect(r).toMatchObject({ orgs: 2, parentsSet: 1, people: 2, links: 2, failures: [] });
    const d = await loadCrm(h.repo);
    const by = (k: string) => d.people.find((p) => p.sourceId === `sheet:${k}`)!;
    expect(d.orgs.find((o) => o.name === 'Example Sensors Ltd')!.parentOrganizationId).toBe(d.orgs.find((o) => o.name === 'Example Device Co')!.id);
    expect(by('slee').name).toBe('Sammy Lee');
    expect(by('arivera').mutualConnectionIds).toEqual([by('slee').id]);
    expect(by('slee').mutualConnectionIds).toEqual([by('arivera').id]);
    expect(d.people.some((p) => p.sourceId === 'sheet:pkim')).toBe(false); // organization not confirmed
    const again = await planNow(h);
    expect(again.creates.people).toHaveLength(0);
    expect(again.creates.orgs).toHaveLength(0);
    expect(again.updates.people).toHaveLength(0);
    expect(again.mutual).toHaveLength(0);
  });

  it('never overwrites a stored value, fills blanks, and a manual edit can still overwrite', async () => {
    const h = await make();
    const first = await planNow(h); await applySheetPlan(first, sheet, h.repo, cfg, first.hash);
    const d0 = await loadCrm(h.repo);
    const alex = d0.people.find((p) => p.sourceId === 'sheet:arivera')!;
    await h.service.updatePerson(alex, { jobTitle: 'Chief of Surgery' }); // a manual edit
    const next: SheetInput = { orgs: orgRows, people: [P({ Key: 'arivera', FirstName: 'Alex', LastName: 'Rivera Gomez', JobTitle: 'Surgeon again', Location: 'Example City', OtherEmails: 'alt@example.org' })] };
    const plan = await planNow(h, next);
    const r = await applySheetPlan(plan, next, h.repo, cfg, plan.hash);
    expect(r.updated).toBe(1);
    const alex2 = (await loadCrm(h.repo)).people.find((p) => p.sourceId === 'sheet:arivera')!;
    expect(alex2.jobTitle).toBe('Chief of Surgery'); // kept
    expect(alex2.location).toBe('Example City'); // blank filled
    expect(alex2.otherEmails).toBe('alt@example.org');
    expect(alex2.mutualConnectionIds).toHaveLength(1); // links are never removed
    await h.service.updatePerson(alex2, { jobTitle: 'Surgeon again' }); // manual change may overwrite
    expect((await loadCrm(h.repo)).people.find((p) => p.id === alex2.id)!.jobTitle).toBe('Surgeon again');
  });

  it('keeps the stored name of a hub-style record when filling parts would change it, and fills the key from an email match', async () => {
    const h = await make();
    const org = await h.service.addOrganization({ name: 'Example Device Co', orgType: 'industry' });
    const d = await loadCrm(h.repo);
    await h.service.addPerson({ name: 'Dr Lex Rivera', organizationId: org.id, relationshipType: 'advisor', owner: 'Santiago', email: 'alex@example.com' }, d);
    const input: SheetInput = { orgs: [], people: [P({ Key: 'arivera', FirstName: 'Alex', LastName: 'Rivera Gomez', Email: 'alex@example.com', JobTitle: 'Surgeon' })] };
    const plan = await planNow(h, input);
    expect(plan.rows[0]).toMatchObject({ status: 'update', kept: ['name'] });
    await applySheetPlan(plan, input, h.repo, cfg, plan.hash);
    const p = (await loadCrm(h.repo)).people[0]!;
    expect(p).toMatchObject({ name: 'Dr Lex Rivera', jobTitle: 'Surgeon', sourceId: 'sheet:arivera' });
    expect(p.firstName).toBeUndefined();
  });

  it('writes nothing with a wrong code, and nothing when the Lists changed after the dry run', async () => {
    const h = await make();
    const plan = await planNow(h);
    await expect(applySheetPlan(plan, sheet, h.repo, cfg, 'wrong')).rejects.toThrow(/confirmation/i);
    await expect(applySheetPlan(plan, sheet, h.repo, cfg, undefined)).rejects.toThrow();
    expect((await h.repo.listAll(CRM_PEOPLE)).length).toBe(0);
    await h.service.addOrganization({ name: 'Example Device Co', orgType: 'industry' }); // the Lists change after the dry run
    await expect(applySheetPlan(plan, sheet, h.repo, cfg, plan.hash)).rejects.toThrow(/changed since the dry run/);
    expect((await h.repo.listAll(CRM_PEOPLE)).length).toBe(0);
  });
});
