import { describe, expect, it } from 'vitest';
import { decodeItem, expandFields } from '../src/graph/codec.ts';
import { crmListDef } from '../src/crm/schema.ts';

const def = crmListDef('CRM Interactions');
const raw = (fields: Record<string, unknown>) => ({ id: '7', eTag: '"e"', fields });

describe('lookup decoding', () => {
  it('accepts strings, numbers and { LookupId } objects, under the Id key or the plain name', () => {
    expect(decodeItem<{ PeopleLookupId?: number[] }>(def, raw({ PeopleLookupId: ['3', '4'] })).PeopleLookupId).toEqual([3, 4]);
    expect(decodeItem<{ PeopleLookupId?: number[] }>(def, raw({ PeopleLookupId: [3] })).PeopleLookupId).toEqual([3]);
    expect(decodeItem<{ PeopleLookupId?: number[] }>(def, raw({ People: [{ LookupId: 5, LookupValue: 'x' }, { LookupId: 6, LookupValue: 'y' }] })).PeopleLookupId).toEqual([5, 6]);
    expect(decodeItem<{ OrganizationLookupId?: number }>(def, raw({ OrganizationLookupId: '2' })).OrganizationLookupId).toBe(2);
    expect(decodeItem<{ OrganizationLookupId?: number }>(def, raw({ Organization: { LookupId: 2 } })).OrganizationLookupId).toBe(2);
  });
  it('leaves an absent lookup unset', () => {
    expect('PeopleLookupId' in decodeItem(def, raw({ Title: 'x' }))).toBe(false);
  });
  it('names every column key, lookup ids included, in the expand clause', () => {
    const q = expandFields(def);
    expect(q).toContain('PeopleLookupId');
    expect(q).toContain('OrganizationLookupId');
    expect(q.startsWith('$expand=fields($select=Title,')).toBe(true);
  });
});
