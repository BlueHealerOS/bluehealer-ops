// Parent and child organizations (D34). Pure, with a guard against cycles in bad data.
import type { CrmOrg } from './types.ts';

/** All organizations below `rootId`, any depth, nearest first. Safe on cycles. */
export function descendantIds(orgs: Pick<CrmOrg, 'id' | 'parentOrganizationId'>[], rootId: number): number[] {
  const out: number[] = [], seen = new Set<number>([rootId]);
  let level = [rootId];
  while (level.length) {
    const next: number[] = [];
    for (const o of orgs) if (o.parentOrganizationId !== undefined && level.includes(o.parentOrganizationId) && !seen.has(o.id)) { seen.add(o.id); out.push(o.id); next.push(o.id); }
    level = next;
  }
  return out;
}

/** True when making `parentId` the parent of `orgId` would make an organization its own ancestor. */
export function wouldCycle(orgs: Pick<CrmOrg, 'id' | 'parentOrganizationId'>[], orgId: number, parentId: number): boolean {
  return orgId === parentId || descendantIds(orgs, orgId).includes(parentId);
}
