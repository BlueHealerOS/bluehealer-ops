// Builds "BlueHealer CRM Import Template.xlsx" from src/crm/schema.ts with no dependencies (Node's zlib only).
// Sheets: People, Organizations, Lists. Headers equal the list column names, so the sheet import reads them as they are.
// The workbook holds no real data: one invented example row per sheet, ignored by the import (keys start with "example-").
import { Buffer } from 'node:buffer';
import { crc32, deflateRawSync } from 'node:zlib';
import { CRM_LISTS, CRM_ORGANIZATIONS, CRM_PEOPLE } from '../../../src/crm/schema.ts';

/** System fields are written by the app and never typed, so the template leaves them out. */
export const SYSTEM_PEOPLE_COLUMNS = ['LastTwoWayAt', 'LastTouchAt', 'LastDirection', 'SourceId', 'EmailKeys'];

const list = (name) => CRM_LISTS.find((l) => l.name === name);

/** The People sheet header: Key, then every user column in schema order (the D35 columns last). */
export const peopleHeaders = () => ['Key', ...list(CRM_PEOPLE).columns.map((c) => c.name).filter((n) => !SYSTEM_PEOPLE_COLUMNS.includes(n))];
export const orgHeaders = () => ['Name', ...list(CRM_ORGANIZATIONS).columns.map((c) => c.name), 'Confirmed'];

/** Value lists for the Lists sheet, one column each, in this order. Choice columns validate against them; Tags and Specialty are free lists. */
export function valueLists() {
  const out = [];
  for (const listName of [CRM_PEOPLE, CRM_ORGANIZATIONS]) {
    for (const c of list(listName).columns) if (!SYSTEM_PEOPLE_COLUMNS.includes(c.name) && (c.type === 'choice' || c.type === 'multichoice') && c.choices) out.push({ list: listName, name: c.name, values: c.choices, multi: c.type === 'multichoice', fillIn: c.fillIn === true });
  }
  out.push({ list: CRM_ORGANIZATIONS, name: 'Confirmed', values: ['Y', 'N'], multi: false, fillIn: false });
  return out;
}

const colLetter = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cellXml = (r, c, v, style) => `<c r="${colLetter(c)}${r}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;

function sheetXml(rows, { validations = [], widths = [], freeze = true } = {}) {
  const body = rows.map((cells, r) => `<row r="${r + 1}">${cells.map((v, c) => (v === '' || v === undefined ? '' : cellXml(r + 1, c, v, r === 0 ? 1 : 0))).join('')}</row>`).join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const pane = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  const dv = validations.length
    ? `<dataValidations count="${validations.length}">${validations.map((v) => `<dataValidation type="list" allowBlank="1" showErrorMessage="${v.strict ? 1 : 0}" sqref="${v.sqref}"><formula1>${esc(v.formula)}</formula1></dataValidation>`).join('')}</dataValidations>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${body}</sheetData>${dv}</worksheet>`;
}

/** The three sheets as arrays of rows (strings). Exposed for tests. */
export function templateSheets() {
  const lists = valueLists();
  const listCol = new Map(lists.map((l, i) => [`${l.list}.${l.name}`, i]));
  const height = Math.max(...lists.map((l) => l.values.length));
  const listRows = [lists.map((l) => l.name), ...Array.from({ length: height }, (_, r) => lists.map((l) => l.values[r] ?? ''))];
  const validation = (listName, headers) => lists.filter((l) => l.list === listName || l.name === 'Confirmed').flatMap((l) => {
    const h = headers.indexOf(l.name);
    if (h < 0 || l.multi) return []; // multiple choice columns (Tags, Specialty) hold several values separated by semicolons: no single-value check
    const lc = colLetter(listCol.get(`${l.list}.${l.name}`));
    return [{ sqref: `${colLetter(h)}2:${colLetter(h)}2000`, formula: `Lists!$${lc}$2:$${lc}$${l.values.length + 1}`, strict: true }];
  });
  const ph = peopleHeaders(), oh = orgHeaders();
  const example = (headers, vals) => headers.map((h) => vals[h] ?? '');
  const people = [ph, example(ph, { Key: 'example-1', Organization: 'Example Device Co', RelationshipType: 'advisor', Owner: 'Santiago', FirstName: 'Example', LastName: 'Person', Email: 'example.person@example.com', EmailStatus: 'Unverified', LastContactDate: '2026-01-15', LastContactType: 'Unknown', Tags: 'example tag' })];
  const orgs = [oh, example(oh, { Name: 'Example Device Co', OrgType: 'industry', Domain: 'example.com', Confirmed: 'N' })];
  return { People: people, Organizations: orgs, Lists: listRows, validations: { People: validation(CRM_PEOPLE, ph), Organizations: validation(CRM_ORGANIZATIONS, oh) } };
}

function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8'), comp = deflateRawSync(data), nm = Buffer.from(name), crc = crc32(data);
    const head = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0x21), u32(crc), u32(comp.length), u32(data.length), u16(nm.length), u16(0), nm]);
    parts.push(head, comp);
    central.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0x21), u32(crc), u32(comp.length), u32(data.length), u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nm]));
    offset += head.length + comp.length;
  }
  const cd = Buffer.concat(central);
  return Buffer.concat([...parts, cd, u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cd.length), u32(offset), u16(0)]);
}

/** The workbook as a Buffer. */
export function buildTemplate() {
  const s = templateSheets();
  const names = ['People', 'Organizations', 'Lists'];
  const widths = (rows) => rows[0].map((h) => Math.min(40, Math.max(12, String(h).length + 4)));
  const xml = (n) => sheetXml(s[n], { validations: s.validations[n] ?? [], widths: widths(s[n]) });
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ...names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, xml(n)]),
  ];
  return zip(files);
}
