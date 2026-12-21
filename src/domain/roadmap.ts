// Roadmap tracker: the deterministic reading of the milestone network. Pure functions, no I/O.
// Durations are the most likely estimates; actual dates replace them where a milestone has started or finished.
// The Monte Carlo percentiles come from the weekly model run, not from here.
import { addDays, diffDays } from './time.ts';
import type { MilestoneFull } from './types.ts';

export interface DepRef { id: number; kind: 'FS' | 'SS'; lagDays: number }

/** ";12:FS:0;45:SS:14;" to references. Unknown parts are skipped, never guessed. */
export function parseDependsOn(spec: string | undefined): DepRef[] {
  return (spec ?? '').split(';').filter(Boolean).flatMap((p) => {
    const [id, kind, lag] = p.split(':');
    const n = Number(id), l = Number(lag ?? '0');
    return Number.isInteger(n) && (kind === 'FS' || kind === 'SS') && !Number.isNaN(l) ? [{ id: n, kind, lagDays: l }] : [];
  });
}

export interface Planned {
  id: number; start: string; finish: string; floatDays: number; critical: boolean; level: number; deps: DepRef[];
  /** True when the dates come from ActualStart or ActualFinish. */
  actual: boolean;
}

export interface Network { nodes: Map<number, Planned>; order: number[]; end: string; cycle?: number[] }

/**
 * Forward and backward pass over the milestones that carry a ModelId (the roadmap nodes).
 * A node with no predecessors starts at its ActualStart, else its StartDate (the model's median start, which already honours
 * "not before" dates), else today. A finished node ends at ActualFinish. Float is measured against the latest finish of the network.
 */
export function planNetwork(ms: MilestoneFull[], today: string): Network {
  const nodes = ms.filter((m) => m.ModelId);
  const byId = new Map(nodes.map((m) => [m.id, m]));
  const deps = new Map(nodes.map((m) => [m.id, parseDependsOn(m.DependsOnSpec).filter((d) => byId.has(d.id))]));
  const order: number[] = [];
  const state = new Map<number, 1 | 2>();
  let cycle: number[] | undefined;
  const visit = (id: number, path: number[]) => {
    if (state.get(id) === 2 || cycle) return;
    if (state.get(id) === 1) { cycle = [...path, id]; return; }
    state.set(id, 1);
    for (const d of deps.get(id)!) visit(d.id, [...path, id]);
    state.set(id, 2);
    order.push(id);
  };
  for (const m of nodes) visit(m.id, []);
  const out = new Map<number, Planned>();
  if (cycle) return { nodes: out, order: [], end: today, cycle };

  const dur = (m: MilestoneFull) => Math.max(0, Math.round(m.DurLikelyDays ?? 0));
  const level = new Map<number, number>();
  for (const id of order) {
    const m = byId.get(id)!;
    const ds = deps.get(id)!;
    let start = ds.length ? '' : (m.StartDate ?? today);
    for (const d of ds) {
      const p = out.get(d.id)!;
      const c = addDays(d.kind === 'SS' ? p.start : p.finish, d.lagDays);
      if (!start || c > start) start = c;
    }
    if (m.ActualStart) start = m.ActualStart;
    const finish = m.ActualFinish ?? addDays(start, dur(m));
    level.set(id, ds.length ? Math.max(...ds.map((d) => level.get(d.id)!)) + 1 : 0);
    out.set(id, { id, start, finish, floatDays: 0, critical: false, level: level.get(id)!, deps: ds, actual: !!(m.ActualStart || m.ActualFinish) });
  }
  const end = [...out.values()].reduce((a, p) => (p.finish > a ? p.finish : a), today);
  // Backward pass: latest finish that does not delay the end of the network.
  const succ = new Map<number, { id: number; kind: 'FS' | 'SS'; lagDays: number }[]>();
  for (const [id, ds] of deps) for (const d of ds) (succ.get(d.id) ?? succ.set(d.id, []).get(d.id)!).push({ id, kind: d.kind, lagDays: d.lagDays });
  const lateStart = new Map<number, string>();
  for (const id of [...order].reverse()) {
    const p = out.get(id)!;
    const len = diffDays(p.finish, p.start);
    let lf = end;
    for (const s of succ.get(id) ?? []) {
      const ls = lateStart.get(s.id)!;
      const bound = s.kind === 'SS' ? addDays(ls, len - s.lagDays) : addDays(ls, -s.lagDays);
      if (bound < lf) lf = bound;
    }
    lateStart.set(id, addDays(lf, -len));
    p.floatDays = Math.max(0, diffDays(lf, p.finish));
    p.critical = p.floatDays === 0 && !byId.get(id)!.ActualFinish;
  }
  return { nodes: out, order, end };
}

/** Rows of a top-down dependency map: one row per level, nodes sorted by workstream then title for a stable picture. */
export function mapLevels(ms: MilestoneFull[], net: Network): MilestoneFull[][] {
  const rows: MilestoneFull[][] = [];
  for (const m of ms) {
    const p = net.nodes.get(m.id);
    if (!p) continue;
    (rows[p.level] ??= []).push(m);
  }
  return rows.map((r) => r.sort((a, b) => (a.WorkstreamId ?? 0) - (b.WorkstreamId ?? 0) || a.Title.localeCompare(b.Title)));
}

/** The node snapshot the weekly model run reads: one row per roadmap milestone, no costs. Item ids are translated back to model ids. */
export function snapshotCsv(ms: MilestoneFull[], workstreamName: (id?: number) => string): string {
  const nodes = ms.filter((m) => m.ModelId);
  const modelOf = new Map(nodes.map((m) => [m.id, m.ModelId!]));
  const q = (v: unknown) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['ModelId', 'Title', 'Workstream', 'Owner', 'Status', 'DependsOn', 'DurOptDays', 'DurLikelyDays', 'DurPessDays', 'Certainty', 'Wave', 'IsGate', 'StartDate', 'TargetDate', 'BaselineDate', 'ActualStart', 'ActualFinish'];
  const rows = nodes.sort((a, b) => a.ModelId!.localeCompare(b.ModelId!)).map((m) => [
    m.ModelId, m.Title, workstreamName(m.WorkstreamId), m.Owner, m.Status,
    parseDependsOn(m.DependsOnSpec).map((d) => `${modelOf.get(d.id) ?? `#${d.id}`}:${d.kind}:${d.lagDays}`).join(';'),
    m.DurOptDays, m.DurLikelyDays, m.DurPessDays, m.Certainty, m.Wave, m.IsGate ? 'yes' : 'no', m.StartDate, m.TargetDate, m.BaselineDate, m.ActualStart, m.ActualFinish,
  ].map(q).join(','));
  return [head.join(','), ...rows].join('\n') + '\n';
}
