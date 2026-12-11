import { useMemo, useState } from 'react';
import type { Bundle } from './types';
import { useHashRoute } from '../ui/router';
import { ACCEPT_TEXT, FAMILIES, PROBABILITIES, SEVERITIES, acceptability, controlsOf, familyOf, hazardsOf, riskCounts, type Acceptability, type Hazard } from './risk';
import { GAP_TEXT, childrenOf, gapMap, isActiveReview } from './status';

const CELL: Record<Acceptability, string> = {
  acceptable: 'bg-primary-soft/20 text-primary-strong', alarp: 'bg-signal/25 text-signal-text', unacceptable: 'bg-danger-soft text-danger',
};
const FILTERS = [['all', 'All'], ['unacceptable', 'Unacceptable'], ['alarp', 'ALARP'], ['acceptable', 'Acceptable'], ['none', 'Not estimated'], ['population', 'Population']] as const;
type Filter = (typeof FILTERS)[number][0];
const hzHref = (id: string) => `#/engineering/risk?hazard=${encodeURIComponent(id)}`;
const itemHref = (id: string) => `#/engineering/trace?item=${encodeURIComponent(id)}`;

/** The hazard register of the bundle on the scales of the Risk Management Plan v0.1 section 6. The plan stays controlled; this page reads. */
export function RiskPage({ bundle }: { bundle: Bundle }) {
  const { query } = useHashRoute();
  const wanted = new URLSearchParams(query).get('hazard');
  const [filter, setFilter] = useState<Filter>('all');
  const [cell, setCell] = useState<{ s: string; p: string } | null>(null);
  const all = useMemo(() => hazardsOf(bundle), [bundle]);
  const counts = useMemo(() => riskCounts(all, bundle), [all, bundle]);
  const gaps = useMemo(() => gapMap(bundle), [bundle]);
  const byId = useMemo(() => new Map(bundle.trace.map((t) => [t.id, t])), [bundle.trace]);

  const inCell = (h: Hazard, s: string, p: string) => h.severity === s && h.probability === p;
  const shown = all.filter((h) => {
    if (cell) return inCell(h, cell.s, cell.p);
    if (filter === 'all') return true;
    if (filter === 'population') return h.population;
    if (filter === 'none') return !h.population && !h.accept;
    return h.accept === filter;
  });
  const families = [...new Set(shown.map((h) => familyOf(h.item.id)))].sort();
  const sel = all.find((h) => h.item.id === wanted) ?? null;

  const upstream = sel ? sel.item.links.map((l) => byId.get(l)).filter((x): x is NonNullable<typeof x> => !!x) : [];
  const bearing = sel ? childrenOf(sel.item.id, bundle.trace).filter((t) => t.type !== 'risk_control') : [];
  const controls = sel ? controlsOf(sel.item.id, bundle) : [];
  const reviews = sel ? bundle.reviews.filter((r) => isActiveReview(r.status) && r.anchor.trace_id === sel.item.id) : [];

  if (all.length === 0) return <section className="card"><p className="text-sm text-ink-muted">This bundle has no hazards. The Rev 0.04 register-layer bundle exported with the hub clone has them.</p></section>;

  return (
    <div className="space-y-4">
      <section aria-labelledby="rk-h" className="card space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="rk-h" className="text-title">Risk matrix</h2>
          <p className="text-sm text-ink-muted">Scales of the Risk Management Plan v0.1, section 6. Probabilities are preliminary; no hazard is closed as acceptable on them.</p>
        </div>
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Risk counts">
          <li className="chip chip-danger">{counts.unacceptable} unacceptable</li>
          <li className="chip">{counts.alarp} ALARP</li>
          <li className="chip">{counts.acceptable} acceptable</li>
          <li className="chip">{counts.unestimated} not estimated</li>
          <li className="chip">{counts.uncontrolled} of {counts.total} without a linked risk control</li>
          <li className="chip">{counts.population} population factors</li>
        </ul>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-center text-sm" aria-label="Severity by probability">
            <thead><tr><th scope="col" className="text-left text-xs font-medium text-ink-muted">Severity \ Probability</th>{PROBABILITIES.map((p) => <th key={p} scope="col" className="text-xs font-medium text-ink-muted">{p}</th>)}</tr></thead>
            <tbody>
              {SEVERITIES.map((s) => (
                <tr key={s}>
                  <th scope="row" className="text-left text-xs font-medium text-ink-muted">{s}</th>
                  {PROBABILITIES.map((p) => {
                    const n = all.filter((h) => inCell(h, s, p)).length; const a = acceptability(s, p); const on = cell?.s === s && cell?.p === p;
                    return (
                      <td key={p}>
                        <button type="button" disabled={n === 0} aria-pressed={on} aria-label={`${s}, ${p}: ${n} hazards, ${ACCEPT_TEXT[a]}`}
                          onClick={() => { setCell(on ? null : { s, p }); }}
                          className={`flex min-h-12 w-full flex-col items-center justify-center rounded-control px-1 py-1 ${CELL[a]} ${on ? 'ring-2 ring-primary-strong' : ''} ${n === 0 ? 'opacity-40' : 'hover:brightness-95'}`}>
                          <span className="text-base font-semibold">{n}</span><span className="text-[11px]">{ACCEPT_TEXT[a]}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section aria-labelledby="hz-h" className="card space-y-2">
          <h2 id="hz-h" className="text-title">Hazards <span className="text-sm font-normal text-ink-muted">{shown.length}</span></h2>
          <div className="seg" role="group" aria-label="Filter hazards">
            {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={!cell && filter === k} onClick={() => { setCell(null); setFilter(k); }}>{label}</button>)}
          </div>
          {cell && <p className="text-sm text-ink-muted">Showing {cell.s}, {cell.p}. <button type="button" className="underline" onClick={() => setCell(null)}>Clear</button></p>}
          <div className="max-h-[60vh] space-y-2 overflow-y-auto">
            {families.map((f) => (
              <div key={f}>
                <h3 className="px-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">{FAMILIES[f] ?? f}</h3>
                <ul>
                  {shown.filter((h) => familyOf(h.item.id) === f).map((h) => (
                    <li key={h.item.id}>
                      <a href={hzHref(h.item.id)} aria-current={sel?.item.id === h.item.id ? 'true' : undefined}
                        className={`flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-primary-soft/20 ${sel?.item.id === h.item.id ? 'bg-primary-soft/35 font-semibold text-primary-strong' : ''}`}>
                        <span className="w-14 shrink-0 font-mono text-xs text-ink-muted">{h.item.id}</span>
                        <span className="truncate">{h.item.title}</span>
                        <span className={`ml-auto shrink-0 rounded-full px-2 text-[11px] ${h.accept ? CELL[h.accept] : 'bg-canvas text-ink-muted'}`}>{h.accept ? ACCEPT_TEXT[h.accept] : h.population ? 'Population' : 'Not estimated'}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {shown.length === 0 && <p className="px-2 py-2 text-sm text-ink-muted">Nothing matches this filter.</p>}
          </div>
        </section>

        <section aria-labelledby="hd-h" className="card space-y-3">
          {!sel ? <p className="text-sm text-ink-muted">{wanted ? `${wanted} is not a hazard in this bundle.` : 'Choose a hazard on the left.'}</p> : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="chip">{FAMILIES[familyOf(sel.item.id)] ?? 'Hazard'}</span>
                <span className={`chip ${sel.item.status === 'draft' ? '' : 'chip-on'}`}>{sel.item.status === 'draft' ? 'Draft' : 'Approved'}</span>
                {sel.accept && <span className={`chip ${sel.accept === 'unacceptable' ? 'chip-danger' : ''}`}>{ACCEPT_TEXT[sel.accept]}</span>}
                {gaps.has(sel.item.id) && <span className="chip chip-danger">{GAP_TEXT[gaps.get(sel.item.id)!]}</span>}
              </div>
              <h2 id="hd-h" className="text-title">{sel.item.id}: {sel.item.title}</h2>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-xs text-ink-muted">Severity</dt><dd>{sel.severity ?? 'Not set'}</dd></div>
                <div><dt className="text-xs text-ink-muted">Probability (preliminary)</dt><dd>{sel.probability ?? 'Not set'}</dd></div>
                <div><dt className="text-xs text-ink-muted">Attribution</dt><dd>{sel.attribution ?? 'Not set'}</dd></div>
              </dl>
              <div className="space-y-2 text-sm text-ink-muted">{sel.item.body.split(/\n\s*\n/).filter(Boolean).map((para, i) => <p key={i}>{para}</p>)}</div>
              {upstream.length > 0 && <div><h3 className="text-sm font-semibold">Design inputs it cites</h3>
                <ul className="mt-1 space-y-1 text-sm">{upstream.map((u) => <li key={u.id}><a className="font-medium text-primary-strong underline" href={itemHref(u.id)}>{u.id}</a> {u.title}</li>)}</ul></div>}
              <div><h3 className="text-sm font-semibold">What bears on it</h3>
                {bearing.length === 0 ? <p className="mt-1 text-sm text-ink-muted">No constraint or design input links here yet.</p>
                  : <ul className="mt-1 space-y-1 text-sm">{bearing.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-1.5"><a className="font-medium text-primary-strong underline" href={itemHref(c.id)}>{c.id}</a> {c.title}{gaps.get(c.id) === 'constraint_violated' && <span className="chip chip-danger">fails in the register</span>}</li>)}</ul>}</div>
              <div><h3 className="text-sm font-semibold">Risk controls</h3>
                {controls.length === 0 ? <p className="mt-1 text-sm text-ink-muted">No risk control is linked yet. The hub holds none for this hazard.</p>
                  : <ul className="mt-1 space-y-1 text-sm">{controls.map((c) => <li key={c.id}><a className="font-medium text-primary-strong underline" href={itemHref(c.id)}>{c.id}</a> {c.title}</li>)}</ul>}</div>
              {reviews.length > 0 && <p className="text-sm">{reviews.length} open review {reviews.length === 1 ? 'item' : 'items'} on this hazard. <a className="underline" href="#/engineering/review">Open Review</a></p>}
              <p><a className="btn" href={itemHref(sel.item.id)}>Open in Trace to comment</a></p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
