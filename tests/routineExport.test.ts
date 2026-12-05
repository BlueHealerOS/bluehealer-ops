import Ajv2020 from 'ajv/dist/2020.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRoutineExport, parseKeyList, type ExportIntake } from '../src/reminders/rules';
import type { Person, Task } from '../src/domain/types';

// Invented data only. Keys are 32 hex characters.
const SALT = 'a'.repeat(32);
const k = (p: string, c: string) => `${p}:${c.repeat(32)}`;
const person = (o: Partial<Person> & { id: number }): Person => ({ Title: `Fixture Person ${o.id}`, Owner: 'Jay', ...o });
const row = (o: Partial<ExportIntake> & { id: number }): ExportIntake => ({ Title: `Row ${o.id}`, ...o });
const build = (o: Parameters<typeof buildRoutineExport>[0]) => buildRoutineExport({ today: '2026-12-06', ...o });
const schema = JSON.parse(readFileSync(new URL('../docs/flows/export.v2.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: true, allErrors: true, strictRequired: false });
const validate = ajv.compile(schema);
const asFile = (e: unknown) => ({ ...(e as object), generated: '2026-12-06T22:45:00Z' });

describe('routine export v2', () => {
  it('matches the JSON Schema, with and without a salt', () => {
    const e = build({ tasks: [{ id: 1, Title: 'T', Status: 'Next' } as Task], salt: SALT, people: [person({ id: 1, EmailKeys: k('e', 'b') })], intake: [row({ id: 1, TriageState: 'New', Raw: 'x' }), row({ id: 2, TriageState: 'Rejected', DedupeKey: k('u', 'c') })] });
    expect(validate(asFile(e)), JSON.stringify(validate.errors)).toBe(true);
    expect(validate(asFile(build({ tasks: [] })))).toBe(true);
  });
  it('exports a person\'s keys only when a salt exists, and only well-formed email keys', () => {
    const p = person({ id: 1, EmailKeys: `${k('e', 'b')} ${k('e', 'd')} avery@example.com e:short ${k('u', 'f')} ${k('e', 'b')}` });
    expect(build({ tasks: [], salt: SALT, people: [p] }).people[0]!.emailKeys).toEqual([k('e', 'b'), k('e', 'd')]);
    expect(build({ tasks: [], people: [p] }).people[0]!.emailKeys).toEqual([]);
    expect(build({ tasks: [], salt: 'not hex!', people: [p] }).salt).toBeNull();
    expect(parseKeyList(undefined)).toEqual([]);
  });
  it('suppresses rejected, parked and pushed finds by key and drops everything else about them', () => {
    const e = build({ tasks: [], intake: [
      row({ id: 1, Title: 'SECRET title', TriageState: 'Rejected', DedupeKey: k('u', '1'), Raw: 'SECRET raw' }),
      row({ id: 2, TriageState: 'Parked', DedupeKey: k('e', '2'), RevisitDate: '2027-02-01T00:00:00Z' }),
      row({ id: 3, TriageState: 'Accepted', DedupeKey: k('n', '3') }),
      row({ id: 4, TriageState: 'Converted', DedupeKey: k('o', '4') }),
      row({ id: 5, TriageState: 'Proposed', DedupeKey: k('u', '5') }),
      row({ id: 6, TriageState: 'Rejected', DedupeKey: 'avery@example.com' }),
      row({ id: 7, TriageState: 'Rejected' }),
      row({ id: 8, TriageState: 'Rejected', DedupeKey: k('u', '1') }),
    ] });
    expect(e.suppressed).toEqual([
      { key: k('e', '2'), state: 'Parked', revisitDate: '2027-02-01' }, { key: k('n', '3'), state: 'Pushed' }, { key: k('o', '4'), state: 'Pushed' }, { key: k('u', '1'), state: 'Rejected' },
    ]);
    expect(JSON.stringify(e)).not.toMatch(/SECRET|example\.com/);
  });
  it('lets a parked find return once its revisit date has passed', () => {
    const r = row({ id: 1, TriageState: 'Parked', DedupeKey: k('u', '1'), RevisitDate: '2026-12-06' });
    expect(build({ tasks: [], intake: [r] }).suppressed).toEqual([]);
    expect(build({ tasks: [], intake: [{ ...r, RevisitDate: '2026-12-07' }] }).suppressed).toHaveLength(1);
  });
  it('leaves restricted rows out of both intake and suppressed, unless opted in', () => {
    const e = build({ tasks: [], intake: [row({ id: 1, TriageState: 'New', Sensitivity: 'restricted', Title: 'SECRET' }), row({ id: 2, TriageState: 'Rejected', DedupeKey: k('u', '2'), Sensitivity: 'restricted' }), row({ id: 3, TriageState: 'Rejected', DedupeKey: k('u', '3'), Sensitivity: 'restricted', ReminderOptIn: true })] });
    expect(e.intake).toEqual([]);
    expect(e.suppressed.map((s) => s.key)).toEqual([k('u', '3')]);
  });
  it('exports open BlueHealer rows with category and domain, and never rows of another domain', () => {
    const e = build({ tasks: [], intake: [
      row({ id: 1, TriageState: 'New', Raw: 'a' }), row({ id: 2, TriageState: 'Triaged', Category: 'contact', Domain: 'BlueHealer' }), row({ id: 3, TriageState: 'Registered', Category: 'task' }),
      row({ id: 4, TriageState: 'Proposed' }), row({ id: 5, TriageState: 'Proposed', Domain: 'JHU' }), row({ id: 6, TriageState: 'New', Domain: 'Vector Control', Title: 'SECRET stub' }),
    ] });
    expect(e.intake.map((i) => [i.id, i.state, i.category, i.domain])).toEqual([[1, 'New', 'not yet accounted for', 'BlueHealer'], [2, 'Triaged', 'contact', 'BlueHealer'], [3, 'Registered', 'task', 'BlueHealer']]);
    expect(JSON.stringify(e)).not.toContain('SECRET');
  });
  it('is stable: the same input gives the same file', () => {
    const input = { tasks: [], salt: SALT, intake: [row({ id: 1, TriageState: 'Rejected', DedupeKey: k('u', '9') }), row({ id: 2, TriageState: 'Rejected', DedupeKey: k('u', '1') })] };
    expect(JSON.stringify(build(input))).toBe(JSON.stringify(build({ ...input, intake: [...input.intake].reverse() })));
  });
});
