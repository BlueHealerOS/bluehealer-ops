import { useMemo, useState } from 'react';
import type { Bundle, TraceItem } from './types';
import { useHashRoute } from '../ui/router';
import { GAP_TEXT, childrenOf, evidenceOf, gapMap, isActiveReview } from './status';

const DOT = { gap: 'bg-danger', attention: 'bg-signal', ok: 'bg-primary-strong' } as const;
const FILTERS = [['all', 'All'], ['gaps', 'Gaps'], ['draft', 'Draft']] as const;
type Filter = (typeof FILTERS)[number][0];
const partHref = (id: string) => `#/engineering/parts?part=${encodeURIComponent(id)}`;
const itemHref = (id: string) => `#/engineering/trace?item=${encodeURIComponent(id)}`;

/** Every part of the revision with what it serves, the constraints that bear on it and the review items on it. */
export function PartsPage({ bundle }: { bundle: Bundle }) {
  const { query } = useHashRoute();
  const wanted = new URLSearchParams(query).get('part');
  const [filter, setFilter] = useState<Filter>('all');
  const gaps = useMemo(() => gapMap(bundle), [bundle]);
  const byId = useMemo(() => new Map(bundle.trace.map((t) => [t.id, t])), [bundle.trace]);
  const parts = bundle.trace.filter((t) => t.type === 'part');
  const shown = parts.filter((p) => filter === 'all' || (filter === 'gaps' ? gaps.has(p.id) : p.status === 'draft'));
  const part = (wanted && byId.get(wanted)?.type === 'part' ? byId.get(wanted) : null) ?? null;

  const upstream = (p: TraceItem): TraceItem[] => {
    const seen = new Set<string>(); const out: TraceItem[] = [];
    const walk = (t: TraceItem) => t.links.forEach((l) => { const n = byId.get(l); if (n && !seen.has(n.id)) { seen.add(n.id); out.push(n); walk(n); } });
    walk(p); return out;
  };
  const reqs = part ? upstream(part) : [];
  const reqIds = new Set(reqs.map((r) => r.id));
  const constraints = part ? bundle.trace.filter((t) => t.type === 'constraint' && t.links.some((l) => reqIds.has(l))) : [];
  const reviews = part ? bundle.reviews.filter((r) => isActiveReview(r.status) && (r.anchor.trace_id === part.id || r.anchor.part === part.id.replace(/^PT-/, '') || reqIds.has(r.anchor.trace_id ?? ''))) : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section aria-labelledby="pt-h" className="card space-y-2">
        <h2 id="pt-h" className="text-title">Parts <span className="text-sm font-normal text-ink-muted">{parts.length}</span></h2>
        <div className="seg" role="group" aria-label="Filter parts">
          {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        </div>
        {parts.length === 0 && <p className="text-sm text-ink-muted">This bundle has no part items. The Rev 0.04 register-layer bundle has them.</p>}
        <ul className="max-h-[60vh] overflow-y-auto">
          {shown.map((p) => (
            <li key={p.id}>
              <a href={partHref(p.id)} aria-current={part?.id === p.id ? 'true' : undefined}
                className={`flex items-center gap-2 rounded-control px-2 py-1.5 text-sm hover:bg-primary-soft/20 ${part?.id === p.id ? 'bg-primary-soft/35 font-semibold text-primary-strong' : ''}`}>
                <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[evidenceOf(p, gaps)]}`} />
                <span className="w-24 shrink-0 truncate font-mono text-xs text-ink-muted">{p.id}</span>
                <span className="truncate">{p.title}</span>
                <span className="sr-only">{evidenceOf(p, gaps) === 'gap' ? 'gap' : p.status}</span>
              </a>
            </li>
          ))}
          {parts.length > 0 && shown.length === 0 && <li className="px-2 py-2 text-sm text-ink-muted">Nothing matches this filter.</li>}
        </ul>
      </section>
      <section aria-labelledby="pd-h" className="card space-y-3">
        {!part ? <p className="text-sm text-ink-muted">{wanted ? `${wanted} is not a part in this bundle.` : 'Choose a part on the left.'}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-1.5"><span className="chip">Part</span><span className={`chip ${part.status === 'draft' ? '' : 'chip-on'}`}>{part.status === 'draft' ? 'Draft' : 'Approved'}</span>{gaps.has(part.id) && <span className="chip chip-danger">{GAP_TEXT[gaps.get(part.id)!]}</span>}</div>
            <h2 id="pd-h" className="text-title">{part.id}: {part.title}</h2>
            {part.body.trim() && <pre className="whitespace-pre-wrap rounded-control bg-canvas p-3 font-sans text-sm">{part.body.trim()}</pre>}
            <div><h3 className="text-sm font-semibold">Requirements it serves</h3>
              {reqs.length === 0 ? <p className="text-sm text-ink-muted">None linked. That is a gap: link a design output in the trace.</p>
                : <ul className="mt-1 space-y-1 text-sm">{reqs.map((r) => <li key={r.id}><a className="font-medium text-primary-strong underline" href={itemHref(r.id)}>{r.id}</a> {r.title}</li>)}</ul>}
            </div>
            {constraints.length > 0 && <div><h3 className="text-sm font-semibold">Constraints that bear on it</h3>
              <ul className="mt-1 space-y-1 text-sm">{constraints.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-1.5"><a className="font-medium text-primary-strong underline" href={itemHref(c.id)}>{c.id}</a> {c.title}{gaps.get(c.id) === 'constraint_violated' && <span className="chip chip-danger">fails in the register</span>}</li>)}</ul></div>}
            <div><h3 className="text-sm font-semibold">Review items</h3>
              {reviews.length === 0 ? <p className="text-sm text-ink-muted">None open for this part or its requirements.</p>
                : <ul className="mt-1 space-y-1 text-sm">{reviews.map((r) => <li key={r.id}><a className="text-primary-strong underline" href="#/engineering/review">{r.id}</a> {r.title}</li>)}</ul>}
            </div>
            <p className="text-xs text-ink-muted">Open <a className="text-primary-strong underline" href="#/engineering/review">Review</a> to see the model and drop a pin; a pin can name the requirement it is about.</p>
            {childrenOf(part.id, bundle.trace).length > 0 && <p className="text-xs text-ink-muted">Traced from: {childrenOf(part.id, bundle.trace).map((c) => c.id).join(', ')}</p>}
          </>
        )}
      </section>
    </div>
  );
}
