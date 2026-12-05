// The import template generator (scripts/crm/lib/import-template.mjs): headers, value lists and list validation, read back from the workbook bytes.
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { buildTemplate, orgHeaders, peopleHeaders, templateSheets, valueLists } from '../../scripts/crm/lib/import-template.mjs';
import { rowsFromCsv } from '../../src/crm/import/sheetCsv.ts';
import { toCsv } from '../../src/crm/export.ts';
import { CRM_PEOPLE, crmListDef, LAST_CONTACT_TYPES } from '../../src/crm/schema.ts';

/** Minimal zip reader: the central directory, then inflate each entry. */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString();
    const lh = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    expect(method).toBe(8);
    out.set(name, inflateRawSync(buf.subarray(lh, lh + size)).toString('utf8'));
    p += 46 + nl + el + cl;
  }
  return out;
}
const cellsOf = (xml: string, row = 1): string[] => {
  const m = new RegExp(`<row r="${row}">(.*?)</row>`).exec(xml);
  return [...(m?.[1] ?? '').matchAll(/<t[^>]*>(.*?)<\/t>/g)].map((x) => x[1]!.replace(/&amp;/g, '&'));
};

describe('import template workbook', () => {
  const files = unzip(buildTemplate());
  it('is a workbook with People, Organizations and Lists sheets', () => {
    expect([...files.keys()].sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml']);
    expect([...files.get('xl/workbook.xml')!.matchAll(/<sheet name="(\w+)"/g)].map((m) => m[1])).toEqual(['People', 'Organizations', 'Lists']);
  });
  it('People headers are Key, the existing user columns, then the 11 new columns in order; system fields are left out', () => {
    const heads = cellsOf(files.get('xl/worksheets/sheet1.xml')!);
    expect(heads).toEqual(peopleHeaders());
    expect(heads).toHaveLength(53); // Key plus 52 user columns
    expect(heads.slice(-11)).toEqual(['LastContactDate', 'LastContactType', 'Tags', 'NextAction', 'NextActionDate', 'EmailStatus', 'Country', 'HubPath', 'CurrentCity', 'CurrentState', 'CurrentCountry']);
    expect(heads.slice(1)).toEqual(crmListDef(CRM_PEOPLE).columns.map((c) => c.name).filter((n) => !['LastTwoWayAt', 'LastTouchAt', 'LastDirection', 'SourceId', 'EmailKeys'].includes(n)));
  });
  it('the Lists sheet carries the new value lists and list validation points at them', () => {
    const lists = cellsOf(files.get('xl/worksheets/sheet3.xml')!);
    expect(lists).toEqual(expect.arrayContaining(['LastContactType', 'EmailStatus', 'Tags']));
    expect(lists).not.toContain('LastDirection');
    const rowCount = [...files.get('xl/worksheets/sheet3.xml')!.matchAll(/<row r="\d+">/g)].length;
    expect(rowCount).toBe(Math.max(...valueLists().map((l: { values: string[] }) => l.values.length)) + 1);
    const col = lists.indexOf('LastContactType');
    const letter = String.fromCharCode(65 + col);
    const people = files.get('xl/worksheets/sheet1.xml')!;
    expect(people).toContain(`Lists!$${letter}$2:$${letter}$${LAST_CONTACT_TYPES.length + 1}`);
    // labels with commas sit in cells of the Lists sheet, never in an inline comma-separated list
    expect(templateSheets().Lists.slice(1).map((r: string[]) => r[col]).filter(Boolean)).toEqual([...LAST_CONTACT_TYPES]);
    expect(people).not.toContain('<formula1>&quot;');
  });
  it('the example row is ignored by the import (its key starts with example-)', () => {
    expect(templateSheets().People[1][0]).toBe('example-1');
  });
  it('a sheet saved from it reads back with no unknown headers', () => {
    const csv = toCsv(peopleHeaders(), [peopleHeaders().map((h: string) => (h === 'Key' ? 'k1' : ''))]);
    expect(rowsFromCsv(csv, 'people').unknownHeaders).toEqual([]);
    const org = toCsv(orgHeaders(), [orgHeaders().map((h: string) => (h === 'Name' ? 'Example Org' : ''))]);
    expect(rowsFromCsv(org, 'orgs').unknownHeaders).toEqual([]);
  });
});
