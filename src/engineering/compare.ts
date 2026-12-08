import type { Bundle, Graph, TraceItem } from './types';
import { childrenOf } from './status';

type Gap = Graph['gaps'][number]['reason'];
export interface Changed { id: string; title: string; type: TraceItem['type']; fields: ('title' | 'status' | 'links' | 'body')[] }
export interface GapChange { id: string; from: Gap | null; to: Gap | null }
export interface Diff { added: TraceItem[]; removed: TraceItem[]; changed: Changed[]; gaps: GapChange[]; recheck: TraceItem[] }

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/**
 * What differs between two bundles of one product, by item id. `before` and `after` are bundles, not revisions: the caller says
 * which is older. Items to re-check are the requirements that changed or added items serve, and the verifications and risks
 * traced from those requirements. The list tells a reviewer where to look; it decides nothing.
 */
export function diffBundles(before: Bundle, after: Bundle): Diff {
  const b = new Map(before.trace.map((t) => [t.id, t])), a = new Map(after.trace.map((t) => [t.id, t]));
  const added = after.trace.filter((t) => !b.has(t.id));
  const removed = before.trace.filter((t) => !a.has(t.id));
  const changed: Changed[] = [];
  for (const t of after.trace) {
    const o = b.get(t.id);
    if (!o) continue;
    const fields: Changed['fields'] = [];
    if (o.title !== t.title) fields.push('title');
    if (o.status !== t.status) fields.push('status');
    if (!same(o.links, t.links)) fields.push('links');
    if (o.body.trim() !== t.body.trim()) fields.push('body');
    if (fields.length) changed.push({ id: t.id, title: t.title, type: t.type, fields });
  }
  const gb = new Map((before.graph?.gaps ?? []).map((g) => [g.id, g.reason])), ga = new Map((after.graph?.gaps ?? []).map((g) => [g.id, g.reason]));
  const gaps: GapChange[] = [];
  for (const id of new Set([...gb.keys(), ...ga.keys()])) {
    const from = gb.get(id) ?? null, to = ga.get(id) ?? null;
    if (from !== to) gaps.push({ id, from, to });
  }
  const touched = new Set([...added.map((t) => t.id), ...changed.map((c) => c.id)]);
  const recheck = new Map<string, TraceItem>();
  for (const id of touched) {
    const item = a.get(id);
    if (!item) continue;
    const upstream = item.links.map((l) => a.get(l)).filter((x): x is TraceItem => !!x);
    for (const req of upstream) {
      if (touched.has(req.id)) continue;
      recheck.set(req.id, req);
      for (const c of childrenOf(req.id, after.trace)) if (!touched.has(c.id) && (c.type === 'verification' || c.type === 'risk' || c.type === 'risk_control')) recheck.set(c.id, c);
    }
  }
  return { added, removed, changed, gaps, recheck: [...recheck.values()] };
}
