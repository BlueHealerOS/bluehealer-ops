// Reads the template's People and Organizations sheets, each saved as CSV, into rows for the sheet planner. Pure text in, rows out.
import { parseCsv } from '../model/csv.ts';
import { CRM_ORGANIZATIONS, CRM_PEOPLE, crmListDef } from '../schema.ts';
import type { SheetRow } from './sheet.ts';

/** Headers the template uses besides the list columns. */
const EXTRA = { people: ['Key'], orgs: ['Name', 'Confirmed'] } as const;

export interface CsvRows { rows: SheetRow[]; /** Headers that are not template columns. Their cells are ignored. */ unknownHeaders: string[] }

function canonical(kind: 'people' | 'orgs'): Map<string, string> {
  const cols = crmListDef(kind === 'people' ? CRM_PEOPLE : CRM_ORGANIZATIONS).columns.map((c) => c.name);
  const m = new Map<string, string>();
  for (const h of [...cols, ...EXTRA[kind]]) m.set(h.toLowerCase(), h);
  return m;
}

/**
 * One sheet saved as CSV (Excel: Save As, CSV UTF-8). The first row is the header. Header matching ignores case and surrounding spaces.
 * Empty rows are dropped. A sheet without its identifying column (Key for people, Name for organizations) is refused.
 */
export function rowsFromCsv(text: string, kind: 'people' | 'orgs'): CsvRows {
  const table = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const head = table[0];
  if (!head) throw new Error('The file is empty.');
  const canon = canonical(kind);
  const names = head.map((h) => canon.get(h.trim().toLowerCase()));
  const id = kind === 'people' ? 'Key' : 'Name';
  if (!names.includes(id)) throw new Error(`This does not look like the ${kind === 'people' ? 'People' : 'Organizations'} sheet: there is no ${id} column in the first row.`);
  const unknownHeaders = head.filter((h, i) => h.trim() && !names[i]);
  const rows: SheetRow[] = [];
  for (const cells of table.slice(1)) {
    if (!cells.some((c) => c.trim())) continue;
    const r: SheetRow = {};
    names.forEach((n, i) => { if (n) r[n] = (cells[i] ?? '').trim(); });
    rows.push(r);
  }
  return { rows, unknownHeaders };
}
