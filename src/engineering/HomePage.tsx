import type { Bundle } from './types';
import { GAP_TEXT, countsOf, isActiveReview } from './status';
import { TYPE_LABEL } from './TraceGraph';

const Kpi = ({ n, label, tone }: { n: number; label: string; tone?: 'danger' | 'warn' }) => (
  <div className="card"><div className={`text-[1.75rem] font-semibold leading-none ${tone === 'danger' && n > 0 ? 'text-danger' : ''}`}>{n}</div><div className="mt-1 text-sm text-ink-muted">{label}</div></div>
);

/** Where are we, what needs me. Counted from the bundle only; nothing here is a regulatory assessment. */
export function HomePage({ bundle }: { bundle: Bundle }) {
  const c = countsOf(bundle);
  const byId = new Map(bundle.trace.map((t) => [t.id, t]));
  const gaps = bundle.graph?.gaps ?? [];
  const reviews = bundle.reviews.filter((r) => isActiveReview(r.status));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi n={c.items} label={`trace items, ${c.drafts} draft`} />
        <Kpi n={c.gaps} label="gaps" tone="danger" />
        <Kpi n={c.violated} label="failing constraints" tone="danger" />
        <Kpi n={c.reviews} label="open review items" />
      </div>
      {!bundle.graph && <p className="card text-sm">This bundle has no graph.json, so gaps cannot be counted. Regenerate the bundle.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="home-gaps" className="card space-y-2">
          <h2 id="home-gaps" className="text-title">Needs attention</h2>
          {gaps.length === 0 ? <p className="text-sm text-ink-muted">No gaps in this bundle.</p> : (
            <ul className="divide-y divide-hairline">
              {gaps.slice(0, 25).map((g) => {
                const t = byId.get(g.id);
                return (
                  <li key={g.id + g.reason} className="flex items-start gap-2 py-2 text-sm">
                    <span className="chip chip-danger shrink-0">Gap</span>
                    <span className="min-w-0 flex-1"><a className="font-medium text-primary-strong hover:underline" href={`#/engineering/trace?item=${encodeURIComponent(g.id)}`}>{g.id}</a> {t?.title}<br /><span className="text-xs text-ink-muted">{t ? `${TYPE_LABEL[t.type]}. ` : ''}{GAP_TEXT[g.reason]}</span></span>
                  </li>
                );
              })}
            </ul>
          )}
          {gaps.length > 25 && <p className="text-xs text-ink-muted">{gaps.length - 25} more in the trace graph.</p>}
        </section>
        <section aria-labelledby="home-rev" className="card space-y-2">
          <h2 id="home-rev" className="text-title">Open review items</h2>
          {reviews.length === 0 ? <p className="text-sm text-ink-muted">Nothing open.</p> : (
            <ul className="divide-y divide-hairline">{reviews.slice(0, 15).map((r) => (
              <li key={r.id} className="py-2 text-sm"><a className="font-medium text-primary-strong hover:underline" href="#/engineering/review">{r.id}</a> {r.title}<br /><span className="text-xs text-ink-muted">{r.status === 'agent_replied' ? 'Claude replied, waiting for you' : r.status.replace('_', ' ')}{r.anchor.trace_id ? ` · on ${r.anchor.trace_id}` : r.anchor.part ? ` · on ${r.anchor.part}` : ''}</span></li>
            ))}</ul>
          )}
        </section>
      </div>
      <p className="text-xs text-ink-muted">Status follows the files in the bundle: a gap is what graph.json reports, a draft is an item that is not approved. Approval happens in the source records, never in this tab.</p>
    </div>
  );
}
