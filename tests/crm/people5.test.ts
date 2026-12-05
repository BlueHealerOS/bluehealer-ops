// D35 pull request 2: People search and filters, export and the weekly CSV. Invented values only.
import { describe, expect, it } from 'vitest';
import { PEOPLE_HEADERS, PERSONAL_PEOPLE_COLUMNS, peopleCsv, personExport } from '../../src/crm/export.ts';
import { parseCsv } from '../../src/crm/model/csv.ts';
import type { CrmPerson } from '../../src/crm/model/types.ts';
import { distinctValues, emptyFilters, filterPeople, filtersFromQuery } from '../../src/crm/ui/viewModel.ts';
import type { CrmData } from '../../src/crm/service.ts';
import { fx, person } from './helpers.ts';

const data: CrmData = { orgs: fx.orgs, people: fx.people, interactions: fx.interactions, mergeLog: [] };
const people: CrmPerson[] = [
  person({ id: 1, name: 'Ana One', tags: ['BlueHealer team', 'Conference lead'], country: 'Spain', currentCity: 'Lyon', currentCountry: 'France', emailStatus: 'Role address', email: 'info@example.com' }),
  person({ id: 2, name: 'Bo Two', tags: ['conference lead'], country: 'Colombia', currentCity: 'Bogota', currentCountry: 'Colombia', emailStatus: 'Verified', email: 'bo@example.com' }),
  person({ id: 3, name: 'Cy Three', currentCity: 'lyon' }),
];
const names = (f: Partial<ReturnType<typeof emptyFilters>>) => filterPeople(people, fx.orgs, { ...emptyFilters(), ...f }).map((p) => p.name);

describe('People search and filters (D35)', () => {
  it('search finds tags, country and current city', () => {
    expect(names({ search: 'conference' })).toEqual(['Ana One', 'Bo Two']);
    expect(names({ search: 'colombia' })).toEqual(['Bo Two']);
    expect(names({ search: 'lyon' })).toEqual(['Ana One', 'Cy Three']);
    expect(names({ search: 'spain' })).toEqual(['Ana One']);
  });
  it('filters by tag, email status, current city and current country, ignoring case, and they combine', () => {
    expect(names({ tag: 'Conference lead' })).toEqual(['Ana One', 'Bo Two']);
    expect(names({ tag: 'BlueHealer team' })).toEqual(['Ana One']);
    expect(names({ emailStatus: 'Role address' })).toEqual(['Ana One']);
    expect(names({ currentCity: 'Lyon' })).toEqual(['Ana One', 'Cy Three']);
    expect(names({ currentCountry: 'France' })).toEqual(['Ana One']);
    expect(names({ currentCity: 'Lyon', currentCountry: 'France', tag: 'BlueHealer team' })).toEqual(['Ana One']);
    expect(names({ currentCity: 'Paris' })).toEqual([]);
  });
  it('filter lists hold each distinct value once', () => {
    expect(distinctValues(people, (p) => p.currentCity)).toEqual(['Bogota', 'Lyon']);
    expect(distinctValues(people, (p) => p.tags)).toEqual(['BlueHealer team', 'Conference lead']);
    expect(filtersFromQuery('tag=BlueHealer%20team').tag).toBe('BlueHealer team');
  });
});

describe('export (D35)', () => {
  const avery = fx.people.find((p) => p.name === 'Avery Fixture')!;
  it('export one person includes every new field, current location included', () => {
    const out = personExport({ ...avery, tags: ['BlueHealer team'], nextAction: 'Send note', nextActionDate: '2026-12-10', currentState: 'Massachusetts' }, data, new Date('2026-11-23T00:00:00Z')).person as Record<string, unknown>;
    for (const k of ['lastContactDate', 'lastContactType', 'tags', 'nextAction', 'nextActionDate', 'emailStatus', 'country', 'hubPath', 'currentCity', 'currentState', 'currentCountry']) expect(out[k], k).toBeDefined();
  });
  it('the weekly People CSV adds the columns; the current location is behind includePersonal, which is off by default', () => {
    for (const h of ['last_contact_date', 'last_contact_type', 'tags', 'next_action', 'next_action_date', 'email_status', 'country', 'hub_path']) expect(PEOPLE_HEADERS).toContain(h);
    expect(PERSONAL_PEOPLE_COLUMNS.slice(-3)).toEqual(['current_city', 'current_state', 'current_country']);
    for (const h of PERSONAL_PEOPLE_COLUMNS) expect(PEOPLE_HEADERS).not.toContain(h);
    const plain = peopleCsv(data);
    expect(plain).not.toContain('Massachusetts');
    expect(plain.split('\r\n')[0]).not.toContain('current_');
    const withPersonal = parseCsv(peopleCsv(data, { includePersonal: true }));
    const head = withPersonal[0]!;
    const row = withPersonal.find((r) => r[1] === 'Avery Fixture')!;
    expect(row[head.indexOf('current_city')]).toBe('Boston');
    expect(row[head.indexOf('last_contact_type')]).toBe('Two-way call or meeting');
    expect(row[head.indexOf('email_status')]).toBe('Verified');
  });
  it('a label with a comma stays one cell, and tags are joined with semicolons', () => {
    const d: CrmData = { ...data, people: [{ ...avery, tags: ['a', 'b, c'] }] };
    const t = parseCsv(peopleCsv(d));
    expect(t[1]![t[0]!.indexOf('tags')]).toBe('a; b, c');
    expect(t[1]![t[0]!.indexOf('last_contact_type')]).toBe('Two-way call or meeting');
    expect(t[1]).toHaveLength(t[0]!.length);
  });
});
