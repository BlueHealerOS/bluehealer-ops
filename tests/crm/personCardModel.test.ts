// D34 person card: pure model functions. Invented values only.
import { describe, expect, it } from 'vitest';
import { completeness, parseCompletenessConfig, profileGaps, verifyList } from '../../src/crm/model/completeness.ts';
import { dropNoteLinesFor, nameVariants } from '../../src/crm/model/connections.ts';
import { duplicatePeople, findPersonDuplicates, personEmails } from '../../src/crm/model/dedupe.ts';
import { defaultChoices, mergedPatch, noteLines, stricterNewsletter, unionLines } from '../../src/crm/model/merge.ts';
import { displayName, greeting, splitName } from '../../src/crm/model/names.ts';
import { descendantIds, wouldCycle } from '../../src/crm/model/orgTree.ts';
import { cfg, completenessCfg, fx, person } from './helpers.ts';

const byName = (n: string) => fx.people.find((p) => p.name === n)!;

describe('names', () => {
  it('builds the stored name from the name used in greetings, otherwise the first name, plus the whole last name', () => {
    expect(displayName({ firstName: 'Saoirse', goesBy: 'Sage', lastName: 'Example' })).toBe('Sage Example');
    expect(displayName({ firstName: 'Tatum', lastName: 'Vega Fixture' })).toBe('Tatum Vega Fixture');
    expect(displayName({ firstName: '  Casey ', lastName: ' Sample  ' })).toBe('Casey Sample');
    expect(displayName({ honorific: 'Dr.', suffix: 'Jr.' })).toBeUndefined(); // no first or last name: a hub-imported Title is kept
    expect(displayName({})).toBeUndefined();
  });
  it('greets by first name or formally', () => {
    const p = { name: 'Sage Example', honorific: 'Dr.', firstName: 'Saoirse', goesBy: 'Sage', lastName: 'Example' };
    expect(greeting(p, 'first')).toBe('Sage');
    expect(greeting(p, 'formal')).toBe('Dr. Example');
    expect(greeting({ name: 'Imported Name' }, 'formal')).toBe('Imported Name');
    expect(greeting({ name: 'Imported Name' }, 'first')).toBe('Imported');
  });
  it('only suggests a split: honorific, suffix, "Last, First", and everything after the first word as the last name', () => {
    expect(splitName('Dr. Avery Fixture Jr.')).toEqual({ honorific: 'Dr.', firstName: 'Avery', lastName: 'Fixture', suffix: 'Jr.' });
    expect(splitName('Vega Fixture, Tatum')).toEqual({ firstName: 'Tatum', lastName: 'Vega Fixture' });
    expect(splitName('Fixture, Avery')).toEqual({ firstName: 'Avery', lastName: 'Fixture' });
    expect(splitName('Tatum Vega Fixture')).toEqual({ firstName: 'Tatum', lastName: 'Vega Fixture' });
    expect(splitName('Mononym')).toEqual({ firstName: 'Mononym' });
    expect(splitName('')).toEqual({});
  });
});

describe('completeness (Importance 4 or 5, seven core fields)', () => {
  const today = '2026-11-23';
  it('the shipped settings are valid and separate from the ranking config', () => {
    expect(completenessCfg).toMatchObject({ version: '1.0.0', minImportance: 4, staleDays: 365 });
    expect(completenessCfg.coreFields).toHaveLength(7);
    expect(() => parseCompletenessConfig({ ...completenessCfg, coreFields: ['email', 'nope'] })).toThrow(/coreFields/);
    expect(() => parseCompletenessConfig({ ...completenessCfg, changelog: [] })).toThrow(/changelog/);
    expect(() => parseCompletenessConfig({ ...completenessCfg, minImportance: 9 })).toThrow(/minImportance/);
    expect(cfg.version).toBe('1.0.0');
  });
  it('a fixture person with exactly 3 of 7 core fields is a gap; a full profile is not', () => {
    const blake = completeness(byName('Blake Sample'), today, completenessCfg);
    expect(blake).toMatchObject({ tracked: true, filled: 3, total: 7, gap: true, stale: true });
    expect(blake.missing).toEqual(['preferredChannel', 'source', 'shortBio', 'lastVerified']);
    expect(completeness(byName('Avery Fixture'), today, completenessCfg)).toMatchObject({ filled: 7, gap: false, stale: false, daysSinceVerified: 53 });
  });
  it('a person with Importance 3 is never tracked, however empty the profile', () => {
    const harper = byName('Harper Fixture');
    expect(harper.importance).toBe(3);
    expect(completeness(harper, today, completenessCfg)).toMatchObject({ tracked: false, filled: 1, gap: false, stale: false });
    expect(completeness(person({ importance: undefined }), today, completenessCfg).tracked).toBe(false); // the default importance is 3
    expect(profileGaps(fx.people, today, completenessCfg).every((x) => (x.person.importance ?? 3) >= 4)).toBe(true);
  });
  it('is stale when LastVerified is empty or older than 365 days', () => {
    const p = (lastVerified?: string) => person({ importance: 5, lastVerified });
    expect(completeness(p(), today, completenessCfg).stale).toBe(true);
    expect(completeness(p('2025-11-23'), today, completenessCfg).stale).toBe(false); // exactly 365 days
    expect(completeness(p('2025-11-22'), today, completenessCfg).stale).toBe(true);
    expect(completeness(p(today), today, completenessCfg).stale).toBe(false);
  });
  it('lists the gaps and the verify list, most important first', () => {
    const gaps = profileGaps(fx.people, today, completenessCfg).map((x) => x.person.name);
    expect(gaps).toContain('Blake Sample');
    expect(gaps).not.toContain('Avery Fixture');
    expect(verifyList(fx.people, today, completenessCfg).map((x) => x.person.name)).toContain('Blake Sample');
  });
});

describe('duplicates by email and name', () => {
  it('flags a person when any of their addresses matches another record Email or OtherEmails, in either direction', () => {
    const a = person({ id: 1, name: 'Pat One', email: 'pat@example.com', otherEmails: 'pat.home@example.net\nsecond@example.net' });
    const b = person({ id: 2, name: 'Someone Else', email: 'pat.home@example.net' }); // matches a's OtherEmails
    const c = person({ id: 3, name: 'Another Person', email: 'other@example.com', otherEmails: 'PAT@example.com' }); // matches a's Email
    expect(duplicatePeople([a, b, c], cfg).map((x) => [x.a.id, x.b.id, x.reason])).toEqual([[1, 2, 'same email'], [1, 3, 'same email']]);
    expect(findPersonDuplicates({ name: 'New', otherEmails: 'second@example.net' }, [a, b, c], cfg).map((d) => d.id)).toEqual([1]);
    expect(findPersonDuplicates({ name: 'New', email: 'pat.home@example.net' }, [a, b, c], cfg).map((d) => d.id)).toEqual([1, 2]);
  });
  it('ignores placeholder and blank addresses on any line', () => {
    expect([...personEmails({ email: 'noreply@example.com', otherEmails: 'tbd@example.com\n\nreal@example.net' }, cfg)]).toEqual(['real@example.net']);
  });
  it('matches names on first and last name, the name they go by, and the Title, within an organization', () => {
    const sage = person({ id: 1, name: 'Sage Example', firstName: 'Saoirse', goesBy: 'Sage', lastName: 'Example', organizationId: 2 });
    expect(findPersonDuplicates({ name: 'Saoirse Example', organizationId: 2 }, [sage], cfg)).toHaveLength(1);
    expect(findPersonDuplicates({ name: 'Sage Example', organizationId: 2 }, [sage], cfg)).toHaveLength(1);
    expect(findPersonDuplicates({ name: 'Sage Example', organizationId: 3 }, [sage], cfg)).toHaveLength(0);
    expect(findPersonDuplicates({ name: 'X', firstName: 'Saoirse', lastName: 'Example', organizationId: 2 }, [sage], cfg)).toHaveLength(1);
  });
  it('is never a duplicate of itself, and mutual connections do not count', () => {
    const a = person({ id: 1, name: 'Pat One', email: 'pat@example.com', mutualConnectionIds: [1] });
    expect(findPersonDuplicates({ id: 1, name: 'Pat One', email: 'pat@example.com' }, [a], cfg)).toEqual([]);
    expect(duplicatePeople([a, person({ id: 2, name: 'Quinn Two', mutualConnectionIds: [1] })], cfg)).toEqual([]);
  });
  it('the shipped fixtures hold no duplicate pair', () => { expect(duplicatePeople(fx.people, cfg)).toEqual([]); });
});

describe('merge survivorship for the new fields', () => {
  const keep = person({ id: 1, name: 'Pat One', email: 'pat@example.com', firstName: 'Pat', lastName: 'One', jobTitle: 'Director', otherEmails: 'a@example.net', alsoAffiliated: 'Example Lab (advisor)', mutualConnectionIds: [5, 6], newsletterStatus: 'subscribed', specialty: ['legal'] });
  const lose = person({ id: 2, name: 'Patricia One', email: 'patricia@example.com', firstName: 'Patricia', lastName: 'One', jobTitle: 'Chair', shortBio: 'Invented bio.', otherEmails: 'A@example.net\nb@example.net', alsoAffiliated: 'example lab (advisor)\nExample Board (member)', mutualConnectionIds: [6, 7, 1, 2], newsletterStatus: 'unsubscribed', specialty: ['quality'], location: 'Denver, CO' });
  it('keeps the kept value, fills blanks, unions lines and connections, and moves the other email to OtherEmails', () => {
    const patch = mergedPatch(keep, lose, defaultChoices(keep, lose), cfg);
    expect(patch).toEqual({
      shortBio: 'Invented bio.', location: 'Denver, CO',
      otherEmails: 'a@example.net\nb@example.net\npatricia@example.com',
      alsoAffiliated: 'Example Lab (advisor)\nExample Board (member)',
      mutualConnectionIds: [5, 6, 7], // neither merged person is listed
      specialty: ['legal', 'quality'],
      newsletterStatus: 'unsubscribed',
    });
  });
  it('when the other record email is chosen, the kept email moves to OtherEmails and name parts follow the chosen name', () => {
    const patch = mergedPatch(keep, lose, { email: 'lose', name: 'lose' }, cfg);
    expect(patch).toMatchObject({ email: 'patricia@example.com', name: 'Patricia One', firstName: 'Patricia' });
    expect(patch.otherEmails).toBe('a@example.net\nb@example.net\npat@example.com');
  });
  it('the stricter newsletter status wins in every order', () => {
    const s = ['not subscribed', 'subscribed', 'unsubscribed'] as const;
    expect(stricterNewsletter('subscribed', 'not subscribed')).toBe('subscribed');
    expect(stricterNewsletter(undefined, 'subscribed')).toBe('subscribed');
    expect(stricterNewsletter(undefined, undefined)).toBe('not subscribed');
    for (const a of s) for (const b of s) expect(stricterNewsletter(a, b)).toBe(s[Math.max(s.indexOf(a), s.indexOf(b))]);
    expect(mergedPatch(person({ newsletterStatus: 'unsubscribed' }), person({ id: 2, newsletterStatus: 'subscribed' }), {}, cfg).newsletterStatus).toBeUndefined(); // already the strictest
  });
  it('line helpers drop blanks and repeats without case', () => {
    expect(noteLines(' a \r\n\r\nb\n')).toEqual(['a', 'b']);
    expect(unionLines('A\nb', 'a\nC')).toBe('A\nb\nC');
    expect(unionLines(undefined, '')).toBeUndefined();
  });
});

describe('connection notes and organization trees', () => {
  it('drops note lines about a person, matched on the words before the colon', () => {
    const note = 'Sage Example: invented\nAvery Fixture: other\nNo colon here\nsage example: again';
    expect(dropNoteLinesFor(note, ['Sage Example'])).toEqual({ note: 'Avery Fixture: other\nNo colon here', removed: 2 });
    expect(dropNoteLinesFor('Avery Fixture: x', ['Sage Example'])).toEqual({ note: 'Avery Fixture: x', removed: 0 });
    expect(dropNoteLinesFor(undefined, ['x'])).toEqual({ note: undefined, removed: 0 });
    expect(nameVariants({ name: 'Sage Example', firstName: 'Saoirse', goesBy: 'Sage', lastName: 'Example' })).toEqual(['Sage Example', 'Saoirse Example', 'Sage Example']);
  });
  const orgs = [{ id: 1 }, { id: 2, parentOrganizationId: 1 }, { id: 3, parentOrganizationId: 2 }, { id: 4 }];
  it('lists descendants at any depth and refuses cycles', () => {
    expect(descendantIds(orgs, 1)).toEqual([2, 3]);
    expect(descendantIds(orgs, 4)).toEqual([]);
    expect(wouldCycle(orgs, 1, 3)).toBe(true);
    expect(wouldCycle(orgs, 1, 1)).toBe(true);
    expect(wouldCycle(orgs, 3, 1)).toBe(false);
    expect(descendantIds([{ id: 1, parentOrganizationId: 2 }, { id: 2, parentOrganizationId: 1 }], 1)).toEqual([2]); // bad data does not loop
  });
});
