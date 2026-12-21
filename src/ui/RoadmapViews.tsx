import { useMemo, useState } from 'react';
import type { MilestoneFull } from '../domain/types';
import { mapLevels, planNetwork, snapshotCsv, type Network } from '../domain/roadmap';
import { addDays, diffDays } from '../domain/time';
import { useWorkstreams } from './data';
import { useOps } from './ctx';
import { resolveLibrary } from '../engineering/graphfs';
import { describeGraphError } from '../provision/activation';

const STATUS_COLOR: Record<string, string> = { 'not started': '#64748b', 'on track': '#15803d', 'at risk': '#b45309', late: '#b91c1c', done: '#1d4ed8' };
const CRIT = '#b91c1c';
const FALLBACK = '#2f80c9';
/** The founders-only library and folder the weekly model run reads. */
export const ROADMAP_LIBRARY = 'Documents';
export const SNAPSHOT_FOLDER = 'roadmap/snapshot';

function useNetwork(ms: MilestoneFull[], today: string) {
  const nodes = useMemo(() => ms.filter((m) => m.ModelId), [ms]);
  const net = useMemo(() => planNetwork(nodes, today), [nodes, today]);
  const ws = useWorkstreams().data ?? [];
  const wsName = (id?: number) => ws.find((w) => w.id === id)?.name ?? 'No workstream';
  const wsColor = (id?: number) => ws.find((w) => w.id === id)?.color ?? FALLBACK;
  return { nodes, net, ws, wsName, wsColor };
}

function CycleOrEmpty({ net, count }: { net: Network; count: number }) {
  if (net.cycle) return <p role="alert" className="rounded-md bg-danger-soft p-2 text-danger">The dependencies form a cycle, so no plan can be drawn. Please open one of these milestones and remove a dependency: items {net.cycle.join(', ')}.</p>;
  if (!count) return <p className="text-sm text-ink-muted">No roadmap milestones yet. An administrator can import the roadmap model under Settings, in lists and imports.</p>;
  return null;
}

/** Bars by workstream: most likely plan (from the network), baseline and model median, gates as diamonds, critical path outlined. */
export function RoadmapForecast({ ms, today, onOpen }: { ms: MilestoneFull[]; today: string; onOpen: (m: MilestoneFull) => void }) {
  const { nodes, net, ws, wsColor } = useNetwork(ms, today);
  const [filter, setFilter] = useState<'all' | 'critical' | 'gates' | 'detailed'>('all');
  if (net.cycle || !nodes.length) return <CycleOrEmpty net={net} count={nodes.length} />;
  const shown = nodes.filter((m) => filter === 'all' || (filter === 'critical' ? net.nodes.get(m.id)?.critical : filter === 'gates' ? m.IsGate : m.Wave === 'Detailed'));
  const groups = [...ws.map((w) => ({ id: w.id as number | undefined, name: w.name })), { id: undefined, name: 'No workstream' }]
    .map((g) => ({ ...g, rows: shown.filter((m) => (g.id === undefined ? !ws.some((w) => w.id === m.WorkstreamId) : m.WorkstreamId === g.id)).sort((a, b) => net.nodes.get(a.id)!.start.localeCompare(net.nodes.get(b.id)!.start)) }))
    .filter((g) => g.rows.length);
  const first = [...net.nodes.values()].reduce((a, p) => (p.start < a ? p.start : a), today);
  const start = addDays(first < today ? first : today, -14), end = addDays(net.end, 30);
  const span = Math.max(30, diffDays(end, start));
  const L = 230, W = 1000, RH = 24;
  const x = (d: string) => L + (Math.max(0, Math.min(span, diffDays(d, start))) / span) * (W - L - 10);
  const years: string[] = [];
  for (let y = +start.slice(0, 4) + 1; `${y}-01-01` <= end; y++) years.push(`${y}-01-01`);
  let y = 28;
  const layout = groups.map((g) => { const top = y; y += 20 + g.rows.length * RH; return { g, top }; });
  return (
    <div className="space-y-2">
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
        {([['all', 'All'], ['critical', 'Critical path'], ['gates', 'Gates'], ['detailed', 'Next six months']] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={filter === k} className={`chip cursor-pointer !px-3 !py-1 !text-sm ${filter === k ? 'chip-on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <div className="card overflow-x-auto" role="region" aria-label="Roadmap forecast" tabIndex={0}>
        <svg role="group" aria-label={`Forecast of ${shown.length} roadmap milestones by workstream, ending ${net.end}`} viewBox={`0 0 ${W} ${y + 10}`} className="min-w-[760px]">
          {years.map((d) => <g key={d}><line x1={x(d)} x2={x(d)} y1={18} y2={y} stroke="#cbd5e1" /><text x={x(d) + 3} y={12} fontSize="10" fill="#475569">{d.slice(0, 4)}</text></g>)}
          <line x1={x(today)} x2={x(today)} y1={18} y2={y} stroke="#1d4ed8" strokeDasharray="4 3" />
          {layout.map(({ g, top }) => (
            <g key={g.name}>
              <text x={4} y={top + 12} fontSize="11" fontWeight="700" fill={wsColor(g.id)}>{g.name.toUpperCase()}</text>
              {g.rows.map((m, i) => {
                const p = net.nodes.get(m.id)!;
                const ry = top + 20 + i * RH;
                const c = wsColor(m.WorkstreamId);
                const label = m.Title.length > 34 ? m.Title.slice(0, 33) + '…' : m.Title;
                return (
                  <g key={m.id} role="button" tabIndex={0} aria-label={`${m.Title}: planned ${p.start} to ${p.finish}, float ${p.floatDays} days${p.critical ? ', critical' : ''}`} className="cursor-pointer" onClick={() => onOpen(m)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(m); }}>
                    <text x={4} y={ry + 12} fontSize="11" fill="#0f172a" fontWeight={p.critical ? 600 : 400}>{label}</text>
                    {m.IsGate || p.start === p.finish
                      ? <rect x={x(p.finish) - 6} y={ry + 2} width={12} height={12} transform={`rotate(45 ${x(p.finish)} ${ry + 8})`} fill={c} stroke={p.critical ? CRIT : 'none'} strokeWidth="2" />
                      : <rect x={x(p.start)} y={ry + 3} width={Math.max(2, x(p.finish) - x(p.start))} height={11} rx={3} fill={p.actual ? '#1d4ed8' : c} opacity={m.Status === 'done' ? 0.4 : 0.9} stroke={p.critical ? CRIT : 'none'} strokeWidth="2" />}
                    {m.BaselineDate && <line x1={x(m.BaselineDate)} x2={x(m.BaselineDate)} y1={ry} y2={ry + 17} stroke="#334155" strokeDasharray="2 2" />}
                    {m.TargetDate && m.TargetDate !== p.finish && <circle cx={x(m.TargetDate)} cy={ry + 8} r={3} fill="#fff" stroke="#334155" />}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        <p className="mt-1 text-xs text-ink-muted">Bars: the most likely plan from today, using actual dates where a milestone has started or finished. Red outline: critical path (no float). Dashed tick: baseline. Small circle: the model median, when it differs. Diamonds: gates and zero-length milestones. Dashed blue line: today. Model dates are a plan, never a company position.</p>
      </div>
    </div>
  );
}

/** Top-down dependency map generated from the milestone data; critical path in red. */
export function RoadmapMap({ ms, today, onOpen }: { ms: MilestoneFull[]; today: string; onOpen: (m: MilestoneFull) => void }) {
  const { nodes, net, wsColor } = useNetwork(ms, today);
  const [critOnly, setCritOnly] = useState(false);
  if (net.cycle || !nodes.length) return <CycleOrEmpty net={net} count={nodes.length} />;
  const keep = (m: MilestoneFull) => !critOnly || net.nodes.get(m.id)!.critical;
  const rows = mapLevels(nodes, net).map((r) => r.filter(keep)).filter((r) => r.length);
  const BW = 190, BH = 54, GX = 16, GY = 44;
  const W = Math.max(...rows.map((r) => r.length)) * (BW + GX) + GX;
  const pos = new Map<number, { x: number; y: number }>();
  rows.forEach((r, i) => { const off = (W - r.length * (BW + GX) + GX) / 2; r.forEach((m, j) => pos.set(m.id, { x: off + j * (BW + GX), y: 10 + i * (BH + GY) })); });
  const H = 10 + rows.length * (BH + GY);
  const edges = nodes.flatMap((m) => net.nodes.get(m.id)!.deps.filter((d) => pos.has(d.id) && pos.has(m.id)).map((d) => {
    const a = pos.get(d.id)!, b = pos.get(m.id)!;
    const crit = net.nodes.get(d.id)!.critical && net.nodes.get(m.id)!.critical;
    return { key: `${d.id}-${m.id}`, crit, d: `M${a.x + BW / 2},${a.y + BH} C${a.x + BW / 2},${a.y + BH + GY / 2} ${b.x + BW / 2},${b.y - GY / 2} ${b.x + BW / 2},${b.y}`, ss: d.kind === 'SS' };
  }));
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={critOnly} onChange={(e) => setCritOnly(e.target.checked)} /> Critical path only</label>
      <div className="card overflow-auto" role="region" aria-label="Dependency map" tabIndex={0} style={{ maxHeight: '75vh' }}>
        <svg role="group" aria-label={`Dependency map of ${pos.size} milestones, top down`} width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <defs><marker id="rm-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#94a3b8" /></marker></defs>
          {edges.map((e) => <path key={e.key} d={e.d} fill="none" stroke={e.crit ? CRIT : '#94a3b8'} strokeWidth={e.crit ? 2.5 : 1.2} strokeDasharray={e.ss ? '4 3' : undefined} markerEnd="url(#rm-arrow)" />)}
          {nodes.filter((m) => pos.has(m.id)).map((m) => {
            const p = pos.get(m.id)!, n = net.nodes.get(m.id)!;
            const t = m.Title.length > 30 ? m.Title.slice(0, 29) + '…' : m.Title;
            return (
              <g key={m.id} role="button" tabIndex={0} aria-label={`${m.Title}, ${m.Status ?? 'not started'}, float ${n.floatDays} days${n.critical ? ', critical' : ''}`} className="cursor-pointer" onClick={() => onOpen(m)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(m); }}>
                <rect x={p.x} y={p.y} width={BW} height={BH} rx={m.IsGate ? 2 : 8} fill="#fff" stroke={n.critical ? CRIT : wsColor(m.WorkstreamId)} strokeWidth={n.critical ? 2.5 : 1.2} />
                <rect x={p.x} y={p.y} width={5} height={BH} fill={wsColor(m.WorkstreamId)} />
                <text x={p.x + 11} y={p.y + 17} fontSize="11" fontWeight="600" fill="#0f172a">{t}</text>
                <text x={p.x + 11} y={p.y + 33} fontSize="10" fill={STATUS_COLOR[m.Status ?? 'not started'] ?? '#64748b'}>{m.Status ?? 'not started'} · float {n.floatDays} d</text>
                <text x={p.x + 11} y={p.y + 47} fontSize="10" fill="#475569">{n.finish}{m.IsGate ? ' · gate' : ''}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-xs text-ink-muted">Generated from the milestone data, never drawn by hand. Each row waits on the rows above it. Red: critical path. Dashed arrow: may start together with its predecessor. Square corners: gates.</p>
    </div>
  );
}

/** Writes the node snapshot (no costs) to the founders-only roadmap folder, where the weekly model run reads it. */
export function SnapshotButton({ ms, today }: { ms: MilestoneFull[]; today: string }) {
  const { store } = useOps();
  const ws = useWorkstreams().data ?? [];
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const nodes = ms.filter((m) => m.ModelId);
  if (!nodes.length) return null;
  async function save() {
    setBusy(true); setMsg(undefined);
    try {
      const drive = await resolveLibrary(store.client, store.site, ROADMAP_LIBRARY);
      const csv = snapshotCsv(nodes, (id) => ws.find((w) => w.id === id)?.name ?? '');
      for (const name of [`nodes-${today}.csv`, 'nodes-latest.csv']) {
        await store.client.request('PUT', `/drives/${drive}/root:/${SNAPSHOT_FOLDER}/${name}:/content`, { rawBody: csv, headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
      }
      setMsg(`Snapshot of ${nodes.length} milestones saved to ${SNAPSHOT_FOLDER} for the weekly run.`);
    } catch (e) { setMsg(describeGraphError(e)); } finally { setBusy(false); }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn" disabled={busy} onClick={() => void save()}>Save snapshot for the weekly run</button>
      {msg && <span role="status" className="text-sm">{msg}</span>}
    </span>
  );
}
