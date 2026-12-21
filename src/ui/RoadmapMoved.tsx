// What moved: the latest weekly model run against the one before it, the founder dates the run does not support, and
// the estimate changes logged this fortnight. Reads the founders-only run files; writes nothing.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MilestoneFull } from '../domain/types';
import { compareRuns, fmtShift, latestPair, parseRun, runConflicts, runNames, type RunFile } from '../domain/roadmapRuns';
import { addDays } from '../domain/time';
import { resolveLibrary } from '../engineering/graphfs';
import { describeGraphError } from '../provision/activation';
import { GraphError } from '../graph/client';
import { useOps } from './ctx';
import { useItems } from './data';
import { ROADMAP_LIBRARY } from './RoadmapViews';

export const RUNS_FOLDER = 'roadmap/runs';
const COST_LABEL: Record<string, string> = { to_seed: 'Spend to seed', to_submit: 'Spend to submission', to_clear: 'Spend to clearance', phase1_all: 'Phase 1, all', phase2_all: 'Phase 2, all' };

interface HistoryRow { id: number; MilestoneId?: number; Field?: string; FromValue?: string; ToValue?: string; ChangedBy?: string; ChangedOn?: string; Reason?: string }

function useRuns() {
  const { store } = useOps();
  return useQuery({
    queryKey: ['roadmap-runs'],
    staleTime: 60_000,
    queryFn: async () => {
      const drive = await resolveLibrary(store.client, store.site, ROADMAP_LIBRARY);
      try {
        const items = await store.client.getAll<{ name?: string; file?: unknown }>(`/drives/${drive}/root:/${RUNS_FOLDER}:/children?$select=name,file&$top=200`, { maxRetries: 1 });
        return { drive, names: runNames(items.filter((i) => i.file && i.name).map((i) => i.name!)) };
      } catch (e) { if (e instanceof GraphError && e.status === 404) return { drive, names: [] }; throw e; }
    },
  });
}

function useRunFile(drive: string | undefined, name: string | undefined) {
  const { store } = useOps();
  return useQuery({
    queryKey: ['roadmap-run', name],
    enabled: !!drive && !!name,
    staleTime: Infinity,
    queryFn: async (): Promise<RunFile> => parseRun(await store.client.request<string>('GET', `/drives/${drive}/root:/${RUNS_FOLDER}/${encodeURIComponent(name!)}:/content`, { responseType: 'text', maxRetries: 1 })),
  });
}

const pct = (p?: number) => (p === undefined ? 'none' : `${Math.round(p * 100)}%`);
const k = (v?: number) => (v === undefined ? 'none' : `$${v.toLocaleString('en-US')}K`);

export function RoadmapMoved({ ms, today, onOpen }: { ms: MilestoneFull[]; today: string; onOpen: (m: MilestoneFull) => void }) {
  const runs = useRuns();
  const scenarios = [...new Set((runs.data?.names ?? []).map((n) => n.scenario))].sort();
  const [picked, setPicked] = useState<string>();
  const scenario = picked ?? (scenarios.includes('A_recommended') ? 'A_recommended' : scenarios[0]);
  const { cur, prev } = latestPair(runs.data?.names ?? [], scenario ?? '');
  const curQ = useRunFile(runs.data?.drive, cur?.name);
  const prevQ = useRunFile(runs.data?.drive, prev?.name);
  const hist = useItems<HistoryRow>('MilestoneHistory');
  const byId = new Map(ms.map((m) => [m.id, m]));
  const byModel = new Map(ms.filter((m) => m.ModelId).map((m) => [m.ModelId!, m]));
  const since = addDays(today, -14);
  const recent = (hist.data ?? []).filter((h) => (h.ChangedOn ?? '').slice(0, 10) >= since).sort((a, b) => (b.ChangedOn ?? '').localeCompare(a.ChangedOn ?? ''));

  if (runs.isLoading) return <p className="text-sm text-ink-muted">Reading the model runs.</p>;
  if (runs.error) return <p role="alert" className="rounded-md bg-danger-soft p-2 text-danger">The model runs could not be read. {describeGraphError(runs.error)}</p>;
  if (!cur) return <p className="text-sm text-ink-muted">No model run yet. The weekly run writes one to {RUNS_FOLDER} in the {ROADMAP_LIBRARY} library after it reads the snapshot.</p>;
  const err = curQ.error ?? prevQ.error;
  const diff = curQ.data ? compareRuns(prevQ.data, curQ.data) : undefined;
  const conflicts = curQ.data ? runConflicts(ms, curQ.data) : [];
  const open = (id: string) => { const m = byModel.get(id); if (m) onOpen(m); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">Scenario
          <select className="input !w-auto" value={scenario} onChange={(e) => setPicked(e.target.value)}>
            {scenarios.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
        </label>
        <span>Run of {cur.date}{prev ? `, compared with ${prev.date}` : ', the first run of this scenario'}.</span>
      </div>
      {curQ.data?.label && <p className="text-sm text-ink-muted">{curQ.data.label}</p>}
      {err && <p role="alert" className="rounded-md bg-danger-soft p-2 text-danger">{err instanceof Error ? err.message : describeGraphError(err)}</p>}
      {(curQ.isLoading || prevQ.isLoading) && <p className="text-sm text-ink-muted">Reading the run files.</p>}

      {diff && (
        <>
          <section aria-labelledby="rm-targets" className="card space-y-2">
            <h2 id="rm-targets" className="font-semibold">Targets</h2>
            {diff.targets.length === 0 ? <p className="text-sm text-ink-muted">This run has no targets.</p> : (
              <ul className="space-y-1 text-sm">
                {diff.targets.map((t) => (
                  <li key={t.id}>
                    <button className="text-left underline-offset-2 hover:underline" onClick={() => open(t.id)}>{byModel.get(t.id)?.Title ?? t.id}</button>: target {t.target}, chance {pct(t.probTo)}
                    {t.probFrom !== undefined && t.probFrom !== t.probTo ? ` (was ${pct(t.probFrom)})` : ''}; 80% date {t.p80To ?? 'none'}
                    {t.p80From && t.p80To && t.p80From !== t.p80To ? ` (was ${t.p80From})` : ''}
                  </li>
                ))}
              </ul>
            )}
            {diff.cashout && <p className="text-sm">Cash-out date, median: {diff.cashout.to ?? 'none'}{diff.cashout.shift ? ` (${fmtShift(diff.cashout.shift)} against the previous run)` : ''}.</p>}
          </section>

          <section aria-labelledby="rm-moved" className="card space-y-2">
            <h2 id="rm-moved" className="font-semibold">Milestones that moved</h2>
            {!prev ? <p className="text-sm text-ink-muted">Nothing to compare yet: this is the first run of the scenario.</p>
              : diff.nodes.length === 0 ? <p className="text-sm text-ink-muted">No 80% date moved by a week or more, and the critical path is unchanged.</p> : (
                <table className="w-full text-sm" aria-label="Milestones that moved">
                  <thead><tr className="text-left text-ink-muted"><th>Milestone</th><th>80% date</th><th>Shift</th><th>Critical path</th></tr></thead>
                  <tbody>
                    {diff.nodes.map((n) => (
                      <tr key={n.id} className="border-t border-hairline">
                        <td><button className="text-left underline-offset-2 hover:underline" onClick={() => open(n.id)}>{byModel.get(n.id)?.Title ?? n.name}</button></td>
                        <td>{n.change === 'new' ? `new, ${n.p80To}` : n.change === 'removed' ? `removed (was ${n.p80From})` : `${n.p80From} to ${n.p80To}`}</td>
                        <td className={n.p80Shift && n.p80Shift > 0 ? 'text-danger' : ''}>{fmtShift(n.p80Shift)}</td>
                        <td>{n.critFrom === n.critTo ? (n.critTo ? 'on' : '') : n.critTo ? 'joined' : 'left'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </section>

          {diff.costs.length > 0 && (
            <section aria-labelledby="rm-costs" className="card space-y-2">
              <h2 id="rm-costs" className="font-semibold">Spend, median (founders only)</h2>
              <ul className="space-y-1 text-sm">
                {diff.costs.map((c) => <li key={c.key}>{COST_LABEL[c.key] ?? c.key}: {k(c.toK)}{prev && c.fromK !== c.toK ? ` (was ${k(c.fromK)})` : ''}</li>)}
              </ul>
            </section>
          )}
        </>
      )}

      {curQ.data && (
        <section aria-labelledby="rm-conflicts" className="card space-y-2">
          <h2 id="rm-conflicts" className="font-semibold">Dates the run does not support</h2>
          {conflicts.length === 0 ? <p className="text-sm text-ink-muted">Every open target date is on or after the model's 80% date.</p> : (
            <ul className="space-y-1 text-sm">
              {conflicts.map((c) => (
                <li key={c.milestone.id}>
                  <button className="text-left underline-offset-2 hover:underline" onClick={() => onOpen(c.milestone)}>{c.milestone.Title}</button>
                  {c.kind === 'not in run' ? ': not in this run yet. Save a snapshot so the next run includes it.' : `: target ${c.milestone.TargetDate!.slice(0, 10)} is ${c.days} days before the 80% date ${c.p80}.`}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-muted">A founder decides whether to move the target or change the plan. The app never changes a target date on its own.</p>
        </section>
      )}

      <section aria-labelledby="rm-history" className="card space-y-2">
        <h2 id="rm-history" className="font-semibold">Estimate changes, last 14 days</h2>
        {recent.length === 0 ? <p className="text-sm text-ink-muted">No changes logged since {since}.</p> : (
          <ul className="space-y-1 text-sm">
            {recent.slice(0, 50).map((h) => {
              const m = h.MilestoneId ? byId.get(h.MilestoneId) : undefined;
              return <li key={h.id}>{(h.ChangedOn ?? '').slice(0, 10)}: {m ? <button className="underline-offset-2 hover:underline" onClick={() => onOpen(m)}>{m.Title}</button> : `item ${h.MilestoneId}`}, {h.Field} {h.FromValue || 'blank'} to {h.ToValue || 'blank'}{h.ChangedBy ? `, by ${h.ChangedBy}` : ''}{h.Reason ? ` (${h.Reason})` : ''}</li>;
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
