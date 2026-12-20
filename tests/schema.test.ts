import { describe, expect, it } from 'vitest';
import { creationOrder, DENY_PATTERN, LISTS, validateSchema, type ListDef } from '../src/schema/lists';
import { ALL_LISTS } from '../src/schema/all';
import { CRM_PEOPLE, CRM_ORGANIZATIONS } from '../src/crm/schema';
import { CRM_PEOPLE_LIST, CRM_ORGANIZATIONS_LIST } from '../src/schema/lists';

describe('schema', () => {
  it('is valid with the CRM lists and has the 21 core lists', () => {
    expect(validateSchema(ALL_LISTS)).toEqual([]);
    expect(LISTS.map((l) => l.name).sort()).toEqual([
      'AnswerBank', 'Applications', 'BurnLines', 'Comments', 'CostEstimates', 'ImportStaging', 'Intake', 'KPIMeasurements', 'KPIs', 'KeyResults', 'Labels', 'Meetings',
      'MilestoneHistory', 'Milestones', 'Objectives', 'Programs', 'ReminderLog', 'Settings', 'Tasks', 'TractionClaims', 'TractionHistory',
    ]);
  });
  it('uses no column name that SharePoint reserves for its own fields', () => {
    const reserved = ['Author', 'Editor', 'Created', 'Modified', 'ID', 'Attachments', 'ContentType', 'Version', 'Id'];
    for (const l of ALL_LISTS) for (const c of l.columns) expect(reserved.includes(c.name), `${l.name}.${c.name}`).toBe(false);
  });
  it('carries Sensitivity on every list', () => {
    for (const l of LISTS) expect(l.columns.some((c) => c.name === 'Sensitivity'), l.name).toBe(true);
  });
  it('has no deal or personal-finance column anywhere (no amount field)', () => {
    for (const l of LISTS) for (const c of l.columns) {
      expect(DENY_PATTERN.test(c.name), `${l.name}.${c.name}`).toBe(false);
      for (const v of c.choices ?? []) expect(DENY_PATTERN.test(v), `${l.name}.${c.name}=${v}`).toBe(false);
    }
  });
  it('rejects a column that matches the deny list', () => {
    const bad: ListDef[] = [{ name: 'X', description: '', columns: [{ name: 'InvestmentAmount', type: 'number' }] }];
    expect(validateSchema(bad).join()).toMatch(/deny list/);
  });
  it('keeps at most 4 lookups per list', () => {
    for (const l of LISTS) expect(l.columns.filter((c) => c.type === 'lookup').length).toBeLessThanOrEqual(4);
  });
  it('orders lookup targets first', () => {
    const order = creationOrder(ALL_LISTS).map((l) => l.name);
    expect(order.indexOf('Milestones')).toBeLessThan(order.indexOf('Tasks'));
    const all = creationOrder(ALL_LISTS).map((l) => l.name);
    expect(all.indexOf('CRM People')).toBeLessThan(all.indexOf('Tasks'));
    expect(all.indexOf('CRM Organizations')).toBeLessThan(all.indexOf('Programs'));
  });
  it('keeps the contact list names in step with the CRM schema (one record family)', () => {
    expect(CRM_PEOPLE_LIST).toBe(CRM_PEOPLE);
    expect(CRM_ORGANIZATIONS_LIST).toBe(CRM_ORGANIZATIONS);
    expect(LISTS.map((l) => l.name)).not.toEqual(expect.arrayContaining(['People']));
  });
  it('indexes every column the app filters on', () => {
    const idx = (l: string, c: string) => LISTS.find((x) => x.name === l)!.columns.find((x) => x.name === c)?.indexed;
    for (const c of ['Status', 'DueDate', 'ThisWeek', 'CompletedAt', 'Owner', 'Sensitivity']) expect(idx('Tasks', c), c).toBe(true);
  });
});
