import { useMemo, useState } from 'react';
import type { Session } from './session';
import type { Bundle, TraceItem } from './types';
import { useHashRoute } from '../ui/router';
import { TYPE_LABEL } from './TraceGraph';
import { GAP_TEXT, childrenOf, evidenceOf, gapMap, isActiveReview, rootsOf } from './status';
import { createReview } from './reviewStore';

const DOT = { gap: 'bg-danger', attention: 'bg-signal', ok: 'bg-primary-strong' } as const;
const href = (id: string) => `#/engineering/trace?item=${encodeURIComponent(id)}`;

/** The trace as a tree (links read upward) and one page per item. Read-only for the record; comments become review items. */
export function TracePage({ session, bundle }: { session: Session; bundle: Bundle }) {
  const { query } = useHashRoute();
  const wanted = new URLSearchParams(query).get('item');
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const gaps = useMemo(() => gapMap(bundle), [bundle]);
  const byId = useMemo(() => new Map(bundle.trace.map((t) => [t.id, t])), [bundle.trace]);
  const item = (wanted && byId.get(wanted)) || null;

  const q = filter.trim().toLowerCase();
  const matches = (t: TraceItem) => !q || `${t.id} ${t.title}`.toLowerCase().includes(q);
  const roots = rootsOf(bundle.trace);

  const row = (t: TraceItem, depth: number, seen: Set<string>): React.ReactNode => {
    if (seen.has(t.id)) return null;
    const next = new Set(seen).add(t.id);
    const kids = depth < 6 ? childrenOf(t.id, bundle.trace) : [];
    return (
      <li key={t.id}>
        <a href={href(t.id)} aria-current={item?.id === t.id ? 'true' : undefined} style={{ paddingLeft: 8 + depth * 14 }}
          className={`flex items-center gap-2 rounded-control py-1.5 pr-2 text-sm hover:bg-primary-soft/20 ${item?.id === t.id ? 'bg-primary-soft/35 font-semibold text-primary-strong' : ''}`}>
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[evidenceOf(t, gaps)]}`} />
          <span className="w-24 shrink-0 truncate font-mono text-xs text-ink-muted">{t.id}</span>
          <span className="truncate">{t.title}</span>
          <span className="sr-only">{evidenceOf(t, gaps) === 'gap' ? 'gap' : t.status}</span>
        </a>
        {kids.length > 0 && <ul>{kids.map((k) => row(k, depth + 1, next))}</ul>}
      </li>
    );
  };

  const reviews = item ? bundle.reviews.filter((r) => r.anchor.trace_id === item.id && isActiveReview(r.status)) : [];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !session.fs) return;
    const r = await createReview(session.fs, { title: `Comment on ${item.id}`, text: text.trim(), anchor: { type: 'trace', file: item.file, part: null, point: null, camera: null, trace_id: item.id } });
    if (!r.ok) { setErr(r.message); return; }
    setErr(null); setText(''); setOpen(false); await session.reload();
  };
  const links = (ids: string[]) => ids.length === 0 ? <span className="text-ink-muted">none</span> : ids.map((id, i) => <span key={id}>{i > 0 && ', '}{byId.has(id) ? <a className="text-primary-strong underline" href={href(id)}>{id}</a> : <span>{id}</span>}</span>);
  const gap = item ? gaps.get(item.id) : undefined;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section aria-labelledby="tr-h" className="card space-y-2">
        <h2 id="tr-h" className="text-title">Items <span className="text-sm font-normal text-ink-muted">links read upward</span></h2>
        <label className="sr-only" htmlFor="tr-filter">Filter items</label>
        <input id="tr-filter" className="input" placeholder="Filter by id or title" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {q
          ? <ul className="max-h-[60vh] overflow-y-auto">{bundle.trace.filter(matches).slice(0, 80).map((t) => row(t, 0, new Set([...bundle.trace.map((x) => x.id)])))}</ul>
          : <ul className="max-h-[60vh] overflow-y-auto">{roots.map((t) => row(t, 0, new Set()))}</ul>}
        {bundle.trace.length === 0 && <p className="text-sm text-ink-muted">This bundle has no trace items.</p>}
      </section>
      <section aria-labelledby="it-h" className="card space-y-3">
        {!item ? <p className="text-sm text-ink-muted">{wanted ? `${wanted} is not in this bundle.` : 'Choose an item on the left.'}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-1.5"><span className="chip">{TYPE_LABEL[item.type]}</span><span className={`chip ${item.status === 'draft' ? '' : 'chip-on'}`}>{item.status === 'draft' ? 'Draft' : 'Approved'}</span>{gap && <span className="chip chip-danger">{GAP_TEXT[gap]}</span>}</div>
            <h2 id="it-h" className="text-title">{item.id}: {item.title}</h2>
            <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-sm"><dt className="text-ink-muted">Traces up to</dt><dd>{links(item.links)}</dd><dt className="text-ink-muted">Traced from</dt><dd>{links(childrenOf(item.id, bundle.trace).map((t) => t.id))}</dd></dl>
            {item.body.trim() && <pre className="whitespace-pre-wrap rounded-control bg-canvas p-3 font-sans text-sm">{item.body.trim()}</pre>}
            <div><h3 className="text-sm font-semibold">Review items on this item</h3>
              {reviews.length === 0 ? <p className="text-sm text-ink-muted">None.</p> : <ul className="mt-1 space-y-1 text-sm">{reviews.map((r) => <li key={r.id}><a className="text-primary-strong underline" href="#/engineering/review">{r.id}</a> {r.title}</li>)}</ul>}
            </div>
            {open ? (
              <form onSubmit={(e) => void save(e)} className="space-y-2" aria-label={`Comment on ${item.id}`}>
                <label className="block text-sm font-medium" htmlFor="tr-comment">Comment</label>
                <textarea id="tr-comment" className="input" rows={3} required value={text} onChange={(e) => setText(e.target.value)} autoFocus />
                {err && <p role="alert" className="text-sm text-danger">{err}</p>}
                <div className="flex gap-2"><button className="btn btn-primary" type="submit" disabled={!session.fs?.writable}>Save as review item</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
              </form>
            ) : <button className="btn" disabled={!session.fs?.writable} onClick={() => setOpen(true)}>Comment on this item</button>}
            {session.fs && !session.fs.writable && <p className="text-xs text-ink-muted">This bundle is read-only here, so comments are off.</p>}
          </>
        )}
      </section>
    </div>
  );
}
