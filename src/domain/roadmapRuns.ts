// Roadmap tracker: reading and comparing the weekly model runs. Pure functions, no I/O.
// A run file is written by the weekly scheduled model run into the founders-only roadmap/runs folder, named
// <YYYY-MM-DD>-<scenario>.json. The app only reads these files; it never writes a run.
import { diffDays } from './time.ts';
import type { MilestoneFull } from './types.ts';

export interface RunNode { name?: string; p10?: string; p50?: string; p80?: string; crit_submit?: number; slack_wk?: number }
export interface RunTarget { target: string; probability: number }
export interface Pctl { p20?: number; p50?: number; p80?: number; mean?: number }
export interface RunFile {
  scenario: string; label?: string; runs?: number;
  nodes: Record<string, RunNode>;
  targets?: Record<string, RunTarget>;
  /** Thousands of US dollars, founders-only. Shown, never stored by the app. */
  cost_k?: Record<string, Pctl>;
  cashout?: { p20?: string; p50?: string; p80?: string };
}

export interface RunName { name: string; date: string; scenario: string }
const RUN_NAME = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9_]+)\.json$/;

/** Run files in a folder listing, newest first. Other files are ignored. */
export function runNames(names: string[]): RunName[] {
  return names.flatMap((name) => { const m = RUN_NAME.exec(name); return m ? [{ name, date: m[1]!, scenario: m[2]! }] : []; })
    .sort((a, b) => b.date.localeCompare(a.date) || a.scenario.localeCompare(b.scenario));
}

/** The latest run of a scenario and the one before it. */
export function latestPair(names: RunName[], scenario: string): { cur?: RunName; prev?: RunName } {
  const of = names.filter((n) => n.scenario === scenario);
  return { cur: of[0], prev: of[1] };
}

/** A run file read as data. Anything that is not the expected shape is refused with a plain message. */
export function parseRun(text: string): RunFile {
  let d: unknown;
  try { d = JSON.parse(text); } catch { throw new Error('The run file is not valid JSON.'); }
  const r = d as RunFile;
  if (!r || typeof r !== 'object' || typeof r.scenario !== 'string' || !r.nodes || typeof r.nodes !== 'object') throw new Error('The run file has no scenario or nodes.');
  return r;
}

const shift = (a?: string, b?: string) => (a && b ? diffDays(b, a) : undefined);
const isCritical = (n?: RunNode) => !!n && (n.slack_wk ?? 1) <= 0;

export interface NodeMove { id: string; name: string; p50From?: string; p50To?: string; p80From?: string; p80To?: string; p80Shift?: number; critFrom: boolean; critTo: boolean; change: 'moved' | 'new' | 'removed' | 'critical' }
export interface TargetMove { id: string; target: string; probFrom?: number; probTo: number; p80From?: string; p80To?: string }
export interface CostMove { key: string; fromK?: number; toK?: number }
export interface RunDiff {
  nodes: NodeMove[]; targets: TargetMove[]; costs: CostMove[];
  cashout?: { from?: string; to?: string; shift?: number };
}

/**
 * What moved between two runs. A node is listed when its 80% date moved by at least `minDays`, when it joined or left the
 * critical path, or when it is new or removed. Largest slips first.
 */
export function compareRuns(prev: RunFile | undefined, cur: RunFile, minDays = 7): RunDiff {
  const ids = [...new Set([...Object.keys(cur.nodes), ...Object.keys(prev?.nodes ?? {})])];
  const nodes: NodeMove[] = [];
  for (const id of ids) {
    const a = prev?.nodes[id], b = cur.nodes[id];
    const base = { id, name: b?.name ?? a?.name ?? id, p50From: a?.p50, p50To: b?.p50, p80From: a?.p80, p80To: b?.p80, critFrom: isCritical(a), critTo: isCritical(b) };
    if (!prev) continue;
    if (!a) { nodes.push({ ...base, change: 'new' }); continue; }
    if (!b) { nodes.push({ ...base, change: 'removed' }); continue; }
    const s = shift(a.p80, b.p80);
    if (s !== undefined && Math.abs(s) >= minDays) nodes.push({ ...base, p80Shift: s, change: 'moved' });
    else if (base.critFrom !== base.critTo) nodes.push({ ...base, p80Shift: s, change: 'critical' });
  }
  nodes.sort((x, y) => Math.abs(y.p80Shift ?? 0) - Math.abs(x.p80Shift ?? 0) || x.id.localeCompare(y.id));
  const targets = Object.entries(cur.targets ?? {}).map(([id, t]) => ({
    id, target: t.target, probTo: t.probability, probFrom: prev?.targets?.[id]?.probability, p80From: prev?.nodes[id]?.p80, p80To: cur.nodes[id]?.p80,
  }));
  const costs = Object.keys({ ...prev?.cost_k, ...cur.cost_k }).map((key) => ({ key, fromK: prev?.cost_k?.[key]?.p50, toK: cur.cost_k?.[key]?.p50 }));
  const cashout = cur.cashout || prev?.cashout ? { from: prev?.cashout?.p50, to: cur.cashout?.p50, shift: shift(prev?.cashout?.p50, cur.cashout?.p50) } : undefined;
  return { nodes, targets, costs, cashout };
}

export interface Conflict { milestone: MilestoneFull; kind: 'target before P80' | 'not in run'; days?: number; p80?: string }

/**
 * Founder-owned dates the latest run does not support: a target earlier than the model's 80% date, or a roadmap
 * milestone the run does not know (the snapshot has not reached the model yet). Done milestones are skipped.
 */
export function runConflicts(ms: MilestoneFull[], run: RunFile): Conflict[] {
  const out: Conflict[] = [];
  for (const m of ms) {
    if (!m.ModelId || m.Status === 'done') continue;
    const n = run.nodes[m.ModelId];
    if (!n) { out.push({ milestone: m, kind: 'not in run' }); continue; }
    const t = m.TargetDate?.slice(0, 10);
    if (t && n.p80 && t < n.p80) out.push({ milestone: m, kind: 'target before P80', days: diffDays(n.p80, t), p80: n.p80 });
  }
  return out.sort((a, b) => (b.days ?? 0) - (a.days ?? 0));
}

/** "+21 d", "-7 d", or "" for no value. */
export function fmtShift(d?: number): string { return d === undefined ? '' : `${d > 0 ? '+' : ''}${d} d`; }
