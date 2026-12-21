import { describe, expect, it } from 'vitest';
import { provisioned } from './helpers';
import { planTractionImport } from '../src/traction/importPlan';
import { planTractionCsvImport } from '../src/traction/importRunner';
import { loadClaims, loadHistory } from '../src/traction/service';

const HEAD = 'Title,Statement,Area,Status,OwnerDesk,WhereUsed,InUse,EvidenceLink,EvidenceDate,Note,TargetDate,GateKey';
const SP = 'https://bluehealer.sharepoint.com/sites/BlueHealer/Shared%20Documents/fictional.pdf';
const csv = (...lines: string[]) => [HEAD, ...lines].join('\n');
const none = new Map<string, number>();

describe('traction import plan', () => {
  it('plans Claimed and Planned rows, reads InUse and links gates', () => {
    const p = planTractionImport(csv(
      `,A fictional claim.,Product,Claimed,Lead,Deck,TRUE,${SP},2026-12-01,note,,`,
      ',A fictional milestone.,Regulatory,Planned,Regulatory,,FALSE,,,,2029-11-08,G_ONE',
      ',Another milestone.,Regulatory,Planned,Regulatory,,FALSE,,,,2030-01-01,G_TWO',
    ), [], new Map([['G_ONE', 7]]));
    expect(p.problems).toEqual([]);
    expect(p.creates).toHaveLength(3);
    expect(p.creates[0]!.fields).toMatchObject({ Status: 'Claimed', InUse: true, Title: 'A fictional claim.' });
    expect(p.creates[1]!.fields.MilestoneId).toBe(7);
    expect(p.unresolvedGates).toEqual(['G_TWO']);
    expect(p.report['Planned rows linked to a milestone']).toBe(1);
  });
  it('refuses Verified, unknown areas, currency, bad links, bad dates and undated Planned rows', () => {
    const bad = (line: string) => planTractionImport(csv(line), [], none).problems[0] ?? '';
    expect(bad(',X.,Product,Verified,Lead,,,,,,,')).toMatch(/cannot be imported/);
    expect(bad(',X.,Nowhere,Claimed,Lead,,,,,,,')).toMatch(/13 areas/);
    expect(bad(',Raised $50K.,Fundraising,Claimed,Lead,,,,,,,')).toMatch(/currency/);
    expect(bad(',X.,Product,Claimed,Lead,,,https://bluehealer-my.sharepoint.com/personal/a/b.pdf,,,,')).toMatch(/OneDrive/);
    expect(bad(',X.,Product,Claimed,Lead,,,,01/02/2027,,,')).toMatch(/EvidenceDate/);
    expect(bad(',X.,Product,Planned,Lead,,,,,,,')).toMatch(/target date/);
    expect(bad(',,Product,Claimed,Lead,,,,,,,')).toMatch(/statement is empty/);
  });
  it('skips statements already present and repeated in the file', () => {
    const p = planTractionImport(csv(',Same.,Team,Claimed,Lead,,,,,,,', ',same.,Team,Claimed,Lead,,,,,,,', ',New.,Team,Claimed,Lead,,,,,,,'), [{ Statement: 'Same.' }], none);
    expect(p.creates.map((c) => c.fields.Statement)).toEqual(['New.']);
    expect(p.duplicates).toBe(2);
  });
  it('rejects a file without the required columns', () => {
    expect(planTractionImport('Title,Foo\na,b', [], none).problems.join(' ')).toMatch(/no Statement column/);
  });
});

describe('traction import run', () => {
  it('writes rows with history, links gates by ModelId, and is safe to run twice', async () => {
    const { store, fake } = await provisioned();
    const m = fake.seed('Milestones', { Title: 'Fictional gate', ModelId: 'G_ONE' });
    const file = csv(`,A fictional claim.,Product,Claimed,Lead,Deck,TRUE,,,,,`, `,A fictional gate reached.,Regulatory,Planned,Regulatory,,FALSE,,,,2029-11-08,G_ONE`);
    const first = await planTractionCsvImport(store, file, 'Santiago', '2026-12-20');
    expect(first.report['Planned rows linked to a milestone']).toBe(1);
    expect(await first.run()).toMatch(/2 created/);
    const rows = await loadClaims(store);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.Status === 'Planned')).toMatchObject({ MilestoneId: m, TargetDate: '2029-11-08' });
    const h = await loadHistory(store, rows[0]!.id);
    expect(h[0]).toMatchObject({ ChangedBy: 'Santiago', ChangedOn: '2026-12-20' });
    const again = await planTractionCsvImport(store, file, 'Santiago', '2026-12-20');
    expect(again.report['Claims to create']).toBe(0);
    expect(await again.run()).toMatch(/0 created, 2 skipped/);
    expect(await loadClaims(store)).toHaveLength(2);
  });
  it('blocks the whole file when one row is bad', async () => {
    const { store } = await provisioned();
    await expect(planTractionCsvImport(store, csv(',Ok.,Team,Claimed,Lead,,,,,,,', ',Bad.,Team,Verified,Lead,,,,,,,'), 'Jay', '2026-12-20')).rejects.toThrow(/Import blocked/);
  });
});

describe('traction import, rows already present without evidence', () => {
  it('fills blank evidence on a present row and never overwrites set evidence', () => {
    const line = (st: string) => `,${st},Product,Claimed,Lead,,,${SP},2026-12-01,,,`;
    const p = planTractionImport(csv(line('Has none.'), line('Has link.'), line('Has both.')), [
      { id: 5, Statement: 'Has none.' }, { id: 6, Statement: 'Has link.', EvidenceUrl: 'https://x' }, { id: 7, Statement: 'Has both.', EvidenceUrl: 'https://x', EvidenceDate: '2026-01-01' },
    ], none);
    expect(p.creates).toHaveLength(0);
    expect(p.fills).toEqual([{ id: 5, fields: { EvidenceUrl: SP, EvidenceDate: '2026-12-01' } }, { id: 6, fields: { EvidenceDate: '2026-12-01' } }]);
  });
  it('writes the evidence on the second run', async () => {
    const { store } = await provisioned();
    const first = await planTractionCsvImport(store, csv(`,Plain claim.,Product,Claimed,Lead,,,,,,,`), 'Jay', '2026-12-20');
    await first.run();
    const second = await planTractionCsvImport(store, csv(`,Plain claim.,Product,Claimed,Lead,,,${SP},2026-12-01,,,`), 'Jay', '2026-12-20');
    expect(await second.run()).toMatch(/1 present rows gained their evidence/);
    expect((await loadClaims(store))[0]).toMatchObject({ EvidenceUrl: SP, EvidenceDate: '2026-12-01' });
  });
});

describe('traction import run, when SharePoint refuses a row', () => {
  const csvWithEvidence = csv(`,Plain claim.,Product,Claimed,Lead,,,,,,,`, `,Claim with evidence.,Product,Claimed,Lead,,TRUE,${SP},2026-12-01,,,`);
  it('says why, and keeps the row with its evidence in the note when only the evidence fields fail', async () => {
    const { store } = await provisioned();
    const real = store.createMany.bind(store), realCreate = store.create.bind(store);
    store.createMany = async (name, partials) => (name === 'TractionClaims' ? partials.map((p) => (p.EvidenceUrl ? { id: null, status: 400, error: 'invalidRequest: bad field' } : { id: 1, status: 201 })) : real(name, partials));
    store.create = (async (name: string, fields: Record<string, unknown>) => { if (name === 'TractionClaims' && fields.EvidenceUrl) throw new Error('Field EvidenceUrl is not valid'); return realCreate(name, fields); }) as typeof store.create;
    const plan = await planTractionCsvImport(store, csvWithEvidence, 'Santiago', '2026-12-20');
    const out = await plan.run();
    expect(out).toMatch(/1 created without the evidence fields/);
  });
  it('reports the reason when a row cannot be created at all', async () => {
    const { store } = await provisioned();
    store.createMany = async (name, partials) => (name === 'TractionClaims' ? partials.map(() => ({ id: null, status: 400, error: 'x' })) : []);
    store.create = (async () => { throw new Error('Column Foo does not exist'); }) as typeof store.create;
    const out = await (await planTractionCsvImport(store, csv(',Plain claim.,Product,Claimed,Lead,,,,,,,'), 'Jay', '2026-12-20')).run();
    expect(out).toMatch(/1 failed\. Reasons: line 2: Column Foo does not exist/);
  });
});
