// Writes a sheet import plan through the CRM service, so every value is validated again. Creates and fills blanks only: it never
// overwrites, deletes or merges. Mutual connections are linked in a second pass, after every person exists.
import { ConflictError, CrmValidationError, type CrmRepo } from '../graph/repo.ts';
import { personFromRow, personToFields, type WithEtag } from '../graph/mappers.ts';
import type { CrmPerson, RankingConfig } from '../model/types.ts';
import { CRM_PEOPLE } from '../schema.ts';
import { CrmService, loadCrm, type CrmData } from '../service.ts';
import { assertConfirm } from './plan.ts';
import { planSheetImport, type PersonRef, type SheetInput, type SheetPlan } from './sheet.ts';

export interface SheetApplyResult { orgs: number; parentsSet: number; people: number; updated: number; links: number; failures: { key: string; message: string }[] }

const msg = (e: unknown) => (e instanceof CrmValidationError || e instanceof ConflictError || e instanceof Error ? e.message : String(e));

/**
 * Checks the typed confirmation code, then plans again against the Lists as they are now. If that plan differs from the one that was
 * read (someone edited the Lists, or the file changed), nothing is written. A row that fails is reported and the rest continue, so running
 * the same import again plans against what now exists and does only what is left.
 */
export async function applySheetPlan(plan: SheetPlan, input: SheetInput, repo: CrmRepo, cfg: RankingConfig, confirm: string | undefined, onProgress: (m: string) => void = () => {}): Promise<SheetApplyResult> {
  assertConfirm(plan, confirm);
  const svc = new CrmService(repo, cfg);
  const data: CrmData = await loadCrm(repo);
  const fresh = planSheetImport(input, { orgs: data.orgs, people: data.people }, cfg);
  if (fresh.hash !== plan.hash) throw new Error('The Lists changed since the dry run. Nothing was written. Choose the files again and read the new report.');

  const res: SheetApplyResult = { orgs: 0, parentsSet: 0, people: 0, updated: 0, links: 0, failures: [] };
  const fail = (key: string, e: unknown) => res.failures.push({ key, message: msg(e) });

  // 1. Organizations, then parent links.
  onProgress('Creating confirmed organizations');
  const orgId = new Map(data.orgs.map((o) => [o.name.toLowerCase(), o.id]));
  const made = new Map<string, number>();
  for (const o of plan.creates.orgs) {
    try { const c = await svc.addOrganization({ name: o.name, orgType: o.orgType, domain: o.domain, relationshipToBH: o.relationshipToBH }, data); data.orgs.push(c); orgId.set(o.name.toLowerCase(), c.id); made.set(o.name.toLowerCase(), c.id); res.orgs++; }
    catch (e) { fail(o.name, e); }
  }
  const parents = [...plan.creates.orgs.filter((o) => o.parentName).map((o) => ({ orgName: o.name, parentName: o.parentName! })), ...plan.updates.orgParents];
  for (const p of parents) {
    try {
      const org = data.orgs.find((o) => o.id === orgId.get(p.orgName.toLowerCase())), parentId = orgId.get(p.parentName.toLowerCase());
      if (!org || parentId === undefined) { fail(p.orgName, new Error(`parent organization ${p.parentName} was not found`)); continue; }
      if (org.parentOrganizationId !== undefined) continue; // never replace an existing parent
      Object.assign(org, await svc.setParentOrganization(org, parentId, data)); res.parentsSet++;
    } catch (e) { fail(p.orgName, e); }
  }

  // 2. People: create, then fill blanks.
  onProgress('Creating people');
  const personId = new Map<string, number>();
  for (const p of data.people) if (p.sourceId?.startsWith('sheet:')) personId.set(p.sourceId.slice(6), p.id);
  for (const c of plan.creates.people) {
    try {
      const organizationId = orgId.get(c.orgName.toLowerCase());
      if (organizationId === undefined) { fail(c.key, new Error(`organization ${c.orgName} was not created`)); continue; }
      const { person, duplicates } = await svc.addPerson({ ...c.fields, organizationId, sourceId: c.sourceId }, data);
      if (!person) { fail(c.key, new Error(`possible duplicate of ${duplicates.map((d) => d.name).join(', ')}: nothing written`)); continue; }
      data.people.push(person); personId.set(c.key, person.id); res.people++;
    } catch (e) { fail(c.key, e); }
  }
  onProgress('Filling blank fields');
  for (const u of plan.updates.people) {
    try {
      const cur = data.people.find((p) => p.id === u.personId);
      if (!cur) { fail(u.key, new Error('the person no longer exists')); continue; }
      const { sourceId, ...patch } = u.fill;
      let next: WithEtag<CrmPerson> = cur;
      if (Object.keys(patch).length) next = await svc.updatePerson(cur, patch as Parameters<CrmService['updatePerson']>[1], { data });
      if (sourceId) next = personFromRow(await repo.update(CRM_PEOPLE, next.id, next.etag, personToFields({ sourceId })));
      Object.assign(cur, next); personId.set(u.key, cur.id); res.updated++;
    } catch (e) { fail(u.key, e); }
  }

  // 3. Mutual connections, second pass. Links only add; existing links are kept.
  onProgress('Linking mutual connections');
  const resolve = (r: PersonRef) => ('id' in r ? r.id : personId.get(r.key));
  const wanted = new Map<number, Set<number>>();
  for (const l of plan.mutual) {
    const from = resolve(l.from), to = resolve(l.to);
    if (from === undefined || to === undefined || from === to) continue;
    (wanted.get(from) ?? wanted.set(from, new Set()).get(from)!).add(to);
  }
  for (const [from, tos] of wanted) {
    try {
      const cur = data.people.find((p) => p.id === from);
      if (!cur) continue;
      const have = cur.mutualConnectionIds ?? [], add = [...tos].filter((t) => !have.includes(t));
      if (!add.length) continue;
      Object.assign(cur, await svc.updatePerson(cur, { mutualConnectionIds: [...have, ...add] }, { data })); res.links += add.length;
    } catch (e) { fail(`id ${from}`, e); }
  }
  return res;
}
