// Roadmap import: plans how the roadmap model's files become Milestones, CostEstimates and BurnLines rows. Pure: text and current rows in, a plan out.
// Model-owned fields (estimates, dependencies, wave, gate, workstream) follow the file and every change is logged in MilestoneHistory.
// Founder-owned fields (title, owner, status, dates, description) are filled only when blank, so an import never overwrites an edit.
import { parseCsv } from '../crm/model/csv.ts';

export type CsvRow = Record<string, string>;

export function readCsv(text: string): CsvRow[] {
  const table = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const head = (table[0] ?? []).map((h) => h.trim());
  return table.slice(1).filter((c) => c.some((x) => x.trim())).map((cells) => Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()])));
}

export interface CurrentMilestone {
  id: number; ModelId?: string; Title?: string; Owner?: string; Status?: string; StartDate?: string; TargetDate?: string; BaselineDate?: string; Description?: string;
  DependsOnSpec?: string; DurOptDays?: number; DurLikelyDays?: number; DurPessDays?: number; Certainty?: string; EstimateBasis?: string;
  Wave?: string; IsGate?: boolean; WorkstreamId?: number;
}
export interface CurrentCost { id: number; ModelId?: string; MilestoneId?: number; CostLowK?: number; CostLikelyK?: number; CostHighK?: number; Basis?: string; [k: string]: unknown }
export interface CurrentBurn { id: number; LineId?: string; [k: string]: unknown }
export interface Workstream { id: number; name: string }

export interface Change { field: string; from: string; to: string }
export interface MilestoneWrite { modelId: string; id?: number; fields: Record<string, unknown>; changes: Change[]; deps: Dep[] }
export interface Dep { modelId: string; kind: 'FS' | 'SS'; lagDays: number }
export interface RowWrite { key: string; id?: number; fields: Record<string, unknown>; changes: Change[] }

export interface RoadmapPlan {
  workstreamsToCreate: string[];
  milestones: MilestoneWrite[];
  costs: RowWrite[];
  burn: RowWrite[];
  problems: string[];
  report: Record<string, number>;
}

const REQUIRED = ['ModelId', 'Title', 'Workstream', 'DurOptDays', 'DurLikelyDays', 'DurPessDays', 'Certainty'];
const CERTAINTY = new Set(['low', 'medium', 'high']);
const OWNERS = new Set(['Santiago', 'Jay', 'Both', 'Unassigned']);
const MODEL_FIELDS = ['DurOptDays', 'DurLikelyDays', 'DurPessDays', 'Certainty', 'EstimateBasis', 'Wave', 'IsGate', 'WorkstreamId'] as const;
const FOUNDER_FIELDS = ['Title', 'Owner', 'Status', 'StartDate', 'TargetDate', 'BaselineDate', 'Description'] as const;

const num = (s: string | undefined): number | undefined => (s === undefined || s === '' ? undefined : Number(s));
const show = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export function parseDeps(spec: string): Dep[] {
  return spec.split(';').filter(Boolean).map((p) => {
    const [modelId, kind, lag] = p.split(':');
    if (!modelId || (kind !== 'FS' && kind !== 'SS') || Number.isNaN(Number(lag ?? '0'))) throw new Error(`bad dependency "${p}"`);
    return { modelId, kind, lagDays: Number(lag ?? '0') };
  });
}

/** Dependencies with item ids, as stored in DependsOnSpec: ";12:FS:0;45:SS:14;". */
export const depSpec = (deps: Dep[], idOf: (m: string) => number | undefined) =>
  deps.length ? `;${deps.map((d) => `${idOf(d.modelId)}:${d.kind}:${d.lagDays}`).join(';')};` : '';
export const depIds = (deps: Dep[], idOf: (m: string) => number | undefined) => (deps.length ? `;${deps.map((d) => idOf(d.modelId)).join(';')};` : '');

export function planRoadmapImport(input: {
  milestonesCsv: string; activitiesCsv?: string; burnCsv?: string;
  current: { milestones: CurrentMilestone[]; costs: CurrentCost[]; burn: CurrentBurn[]; workstreams: Workstream[] };
}): RoadmapPlan {
  const rows = readCsv(input.milestonesCsv);
  const problems: string[] = [];
  if (!rows.length) problems.push('The milestones file has no rows.');
  const missing = REQUIRED.filter((h) => rows[0] && !(h in rows[0]));
  if (missing.length) problems.push(`The milestones file has no column ${missing.join(', ')}. Use milestones-import.csv from the roadmap folder.`);
  const ids = new Set<string>();
  for (const r of rows) {
    if (!r.ModelId) problems.push('A row has no ModelId.');
    else if (ids.has(r.ModelId)) problems.push(`${r.ModelId}: appears twice.`);
    ids.add(r.ModelId ?? '');
    if (r.Certainty && !CERTAINTY.has(r.Certainty)) problems.push(`${r.ModelId}: Certainty must be low, medium or high.`);
    if (r.Owner && !OWNERS.has(r.Owner)) problems.push(`${r.ModelId}: Owner must be Santiago, Jay, Both or Unassigned.`);
    for (const k of ['DurOptDays', 'DurLikelyDays', 'DurPessDays']) if (Number.isNaN(Number(r[k]))) problems.push(`${r.ModelId}: ${k} is not a number.`);
  }
  const deps = new Map<string, Dep[]>();
  for (const r of rows) {
    try {
      const d = parseDeps(r.DependsOnSpec ?? '');
      for (const x of d) if (!ids.has(x.modelId)) problems.push(`${r.ModelId}: depends on ${x.modelId}, which is not in the file.`);
      deps.set(r.ModelId ?? '', d);
    } catch (e) { problems.push(`${r.ModelId}: ${(e as Error).message}.`); }
  }
  // A dependency cycle would make the model unschedulable (v2 plan, decision D9).
  const state = new Map<string, number>();
  const visit = (m: string, path: string[]): void => {
    if (state.get(m) === 2) return;
    if (state.get(m) === 1) { problems.push(`Dependency cycle: ${[...path, m].join(' to ')}.`); return; }
    state.set(m, 1);
    for (const d of deps.get(m) ?? []) visit(d.modelId, [...path, m]);
    state.set(m, 2);
  };
  for (const m of ids) visit(m, []);

  const wsByName = new Map(input.current.workstreams.map((w) => [w.name.toLowerCase(), w.id]));
  const workstreamsToCreate = [...new Set(rows.map((r) => r.Workstream).filter((w): w is string => !!w && !wsByName.has(w.toLowerCase())))];
  const byModel = new Map(input.current.milestones.filter((m) => m.ModelId).map((m) => [m.ModelId!, m]));
  const modelOfId = new Map(input.current.milestones.map((m) => [m.id, m.ModelId]));

  const milestones: MilestoneWrite[] = rows.map((r) => {
    const want: Record<string, unknown> = {
      Title: r.Title, Owner: r.Owner || 'Unassigned', Status: r.Status || 'not started', StartDate: r.StartDate || undefined, TargetDate: r.TargetDate || undefined,
      BaselineDate: r.BaselineDate || r.TargetDate || undefined,
      Description: [r.Party && `Party: ${r.Party}.`, r.NextAction && `To raise certainty: ${r.NextAction}`, r.SourceKeys && `Sources: ${r.SourceKeys}.`].filter(Boolean).join(' ') || undefined,
      DurOptDays: num(r.DurOptDays), DurLikelyDays: num(r.DurLikelyDays), DurPessDays: num(r.DurPessDays), Certainty: r.Certainty, EstimateBasis: r.EstimateBasis || undefined,
      Wave: r.Wave === 'Detailed' || r.Wave === 'Range' ? r.Wave : undefined, IsGate: r.IsGate === 'yes' || r.IsGate === 'true',
      WorkstreamId: wsByName.get((r.Workstream ?? '').toLowerCase()), // new workstreams are resolved when the import runs
    };
    const have = byModel.get(r.ModelId ?? '');
    const d = deps.get(r.ModelId ?? '') ?? [];
    if (!have) {
      const fields: Record<string, unknown> = { ModelId: r.ModelId, Sensitivity: 'normal', Source: 'manual', Labels: 'roadmap model' };
      for (const [k, v] of Object.entries(want)) if (v !== undefined) fields[k] = v;
      return { modelId: r.ModelId!, fields, changes: [], deps: d };
    }
    const fields: Record<string, unknown> = {};
    const changes: Change[] = [];
    for (const k of MODEL_FIELDS) {
      const to = want[k];
      if (to === undefined || show(to) === show(have[k])) continue;
      fields[k] = to; changes.push({ field: k, from: show(have[k]), to: show(to) });
    }
    for (const k of FOUNDER_FIELDS) if (want[k] !== undefined && (have[k] === undefined || have[k] === '')) fields[k] = want[k];
    // Compare dependencies by model id, so item ids need not be known yet.
    const haveDeps = (have.DependsOnSpec ?? '').split(';').filter(Boolean).map((p) => { const [i, k, l] = p.split(':'); return `${modelOfId.get(Number(i)) ?? `#${i}`}:${k}:${l}`; }).join(';');
    const wantDeps = d.map((x) => `${x.modelId}:${x.kind}:${x.lagDays}`).join(';');
    if (haveDeps !== wantDeps) changes.push({ field: 'DependsOn', from: haveDeps, to: wantDeps });
    return { modelId: r.ModelId!, id: have.id, fields, changes, deps: d };
  });

  const costs: RowWrite[] = [];
  if (input.activitiesCsv) {
    const haveCost = new Map(input.current.costs.filter((c) => c.ModelId).map((c) => [c.ModelId!, c]));
    for (const a of readCsv(input.activitiesCsv)) {
      if (!a.id || !ids.has(a.id)) { if (a.id) problems.push(`Cost row ${a.id} has no milestone in the milestones file.`); continue; }
      const want: Record<string, unknown> = { CostLowK: num(a.cost_lo) ?? 0, CostLikelyK: num(a.cost_ml) ?? 0, CostHighK: num(a.cost_hi) ?? 0, Basis: a.basis || undefined };
      if ([want.CostLowK, want.CostLikelyK, want.CostHighK].some((v) => Number.isNaN(v))) { problems.push(`Cost row ${a.id}: a cost is not a number.`); continue; }
      costs.push(rowWrite(a.id, haveCost.get(a.id), want, { Title: a.id, ModelId: a.id, Sensitivity: 'restricted' }));
    }
  }
  const burn: RowWrite[] = [];
  if (input.burnCsv) {
    const haveBurn = new Map(input.current.burn.filter((b) => b.LineId).map((b) => [String(b.LineId), b]));
    for (const b of readCsv(input.burnCsv)) {
      if (!b.id) continue;
      for (const n of [b.from_node, b.to_node]) if (n && n !== 'START' && !ids.has(n)) problems.push(`Burn line ${b.id}: ${n} is not in the milestones file.`);
      const want: Record<string, unknown> = {
        Title: b.label, Phase: b.phase, FromModelId: b.from_node, FromEdge: b.from_edge, ToModelId: b.to_node, ToEdge: b.to_edge,
        MonthlyLowK: num(b.monthly_lo), MonthlyLikelyK: num(b.monthly_ml), MonthlyHighK: num(b.monthly_hi), Basis: b.basis || undefined,
      };
      burn.push(rowWrite(b.id, haveBurn.get(b.id), want, { LineId: b.id, Sensitivity: 'restricted' }));
    }
  }

  const count = <T extends { id?: number; fields: Record<string, unknown> }>(xs: T[]) => ({
    create: xs.filter((x) => x.id === undefined).length,
    update: xs.filter((x) => x.id !== undefined && Object.keys(x.fields).length).length,
  });
  const m = count(milestones), c = count(costs), b = count(burn);
  const depChanges = milestones.filter((x) => x.id !== undefined && x.changes.some((y) => y.field === 'DependsOn')).length;
  return {
    workstreamsToCreate, milestones, costs, burn, problems,
    report: {
      'milestones to create': m.create, 'milestones to update': milestones.filter((x) => x.id !== undefined && (Object.keys(x.fields).length || x.changes.length)).length,
      'milestones unchanged': milestones.filter((x) => x.id !== undefined && !Object.keys(x.fields).length && !x.changes.length).length,
      'dependency changes': depChanges, 'gates': milestones.filter((x) => (x.fields.IsGate ?? byModel.get(x.modelId)?.IsGate) === true).length,
      'workstreams to create': workstreamsToCreate.length,
      'cost rows to create': c.create, 'cost rows to update': c.update, 'burn lines to create': b.create, 'burn lines to update': b.update,
    },
  };
}

function rowWrite(key: string, have: Record<string, unknown> | undefined, want: Record<string, unknown>, onCreate: Record<string, unknown>): RowWrite {
  if (!have) {
    const fields: Record<string, unknown> = { ...onCreate };
    for (const [k, v] of Object.entries(want)) if (v !== undefined) fields[k] = v;
    return { key, fields, changes: [] };
  }
  const fields: Record<string, unknown> = {};
  const changes: Change[] = [];
  for (const [k, v] of Object.entries(want)) {
    if (v === undefined || show(v) === show(have[k])) continue;
    fields[k] = v; changes.push({ field: k, from: show(have[k]), to: show(v) });
  }
  return { key, id: Number(have.id), fields, changes };
}
