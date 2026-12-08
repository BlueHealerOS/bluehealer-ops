import { useEffect, useMemo, useState } from 'react';
import { useOps } from '../ui/ctx';
import { config } from '../config';
import type { Session } from './session';
import { LIBRARY_NAME } from './session';
import { GraphFS } from './graphfs';
import { loadBundle } from './load';
import { diffBundles } from './compare';
import { GAP_TEXT, TYPE_LABEL } from './status';
import type { Bundle } from './types';

type View = 'items' | 'gaps' | 'recheck';
const VIEWS: readonly (readonly [View, string])[] = [['items', 'Items'], ['gaps', 'Gaps'], ['recheck', 'To re-check']];
const itemHref = (id: string) => `#/engineering/trace?item=${encodeURIComponent(id)}`;

/** What changed between two bundles of one product, and which requirements and evidence now need a second look. */
export function ComparePage({ session, bundle }: { session: Session; bundle: Bundle }) {
  const { store } = useOps();
  const others = session.bundles.filter((b) => b !== session.bundleName);
  const [otherName, setOtherName] = useState('');
  const [other, setOther] = useState<Bundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('items');

  useEffect(() => {
    if (!otherName) { setOther(null); return; }
    let live = true;
    setOther(null); setError(null);
    loadBundle(new GraphFS({ client: store.client, siteHostname: config.siteHostname, sitePath: config.sitePath, libraryName: LIBRARY_NAME, bundle: otherName }))
      .then((b) => { if (live) setOther(b); })
      .catch((e: Error) => { if (live) setError(`${otherName} could not be read: ${e.message}`); });
    return () => { live = false; };
  }, [otherName, store.client]);

  const diff = useMemo(() => (other ? diffBundles(other, bundle) : null), [other, bundle]);
  const byAfter = new Map(bundle.trace.map((t) => [t.id, t]));
  const byBefore = new Map((other?.trace ?? []).map((t) => [t.id, t]));

  if (session.source !== 'cloud' || others.length === 0) {
    return <p className="card text-sm">Compare needs two bundles of the same product in the company library. {session.source !== 'cloud' ? 'Switch to the company library in Settings.' : 'The library has only this bundle.'}</p>;
  }
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 font-medium" htmlFor="cmp-other">Compare <span className="chip">{session.bundleName}</span> with an earlier bundle</label>
        <select id="cmp-other" className="input !w-auto" value={otherName} onChange={(e) => setOtherName(e.target.value)}>
          <option value="">Choose a bundle</option>
          {others.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <span className="text-ink-muted">Before is the one you choose; after is the bundle open now.</span>
      </div>
      {error && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {otherName && !other && !error && <p role="status" className="text-sm text-ink-muted">Reading {otherName}...</p>}
      {diff && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[[diff.added.length, 'added'], [diff.removed.length, 'removed'], [diff.changed.length, 'changed'], [diff.recheck.length, 'to re-check']].map(([n, l]) => (
              <div key={l} className="card"><div className="text-[1.75rem] font-semibold leading-none">{n}</div><div className="mt-1 text-sm text-ink-muted">{l}</div></div>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Compare view">{VIEWS.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
          {view === 'items' && (
            <div className="card overflow-x-auto"><table className="w-full text-left text-sm">
              <thead><tr className="text-xs uppercase text-ink-muted"><th className="py-1 pr-3">Item</th><th className="py-1 pr-3">Change</th><th className="py-1">Detail</th></tr></thead>
              <tbody className="divide-y divide-hairline">
                {diff.added.map((t) => <tr key={`a${t.id}`}><td className="py-1.5 pr-3"><a className="font-medium text-primary-strong underline" href={itemHref(t.id)}>{t.id}</a> {t.title}</td><td className="pr-3"><span className="chip chip-on">added</span></td><td className="text-ink-muted">{TYPE_LABEL[t.type]}</td></tr>)}
                {diff.changed.map((c) => <tr key={`c${c.id}`}><td className="py-1.5 pr-3"><a className="font-medium text-primary-strong underline" href={itemHref(c.id)}>{c.id}</a> {c.title}</td><td className="pr-3"><span className="chip">changed</span></td><td className="text-ink-muted">{c.fields.join(', ')}{c.fields.includes('title') && byBefore.get(c.id) ? `; was "${byBefore.get(c.id)!.title}"` : ''}</td></tr>)}
                {diff.removed.map((t) => <tr key={`r${t.id}`}><td className="py-1.5 pr-3"><span className="font-medium">{t.id}</span> {t.title}</td><td className="pr-3"><span className="chip">removed</span></td><td className="text-ink-muted">{TYPE_LABEL[t.type]}</td></tr>)}
                {diff.added.length + diff.changed.length + diff.removed.length === 0 && <tr><td className="py-2 text-ink-muted" colSpan={3}>No difference in trace items.</td></tr>}
              </tbody></table></div>
          )}
          {view === 'gaps' && (
            <div className="card"><ul className="divide-y divide-hairline text-sm">
              {diff.gaps.map((g) => <li key={g.id} className="py-2"><a className="font-medium text-primary-strong underline" href={itemHref(g.id)}>{g.id}</a> {byAfter.get(g.id)?.title ?? byBefore.get(g.id)?.title}<br />
                <span className="text-xs text-ink-muted">{g.from ? GAP_TEXT[g.from] : 'no gap'} to {g.to ? GAP_TEXT[g.to] : 'no gap'} {g.from && !g.to ? '(fixed)' : g.to && !g.from ? '(new)' : ''}</span></li>)}
              {diff.gaps.length === 0 && <li className="py-2 text-ink-muted">The gaps are the same in both bundles.</li>}
            </ul></div>
          )}
          {view === 'recheck' && (
            <div className="card space-y-2"><p className="text-sm text-ink-muted">Requirements that changed or added items serve, and the verifications and risks traced from them. This tells a reviewer where to look; it decides nothing.</p>
              <ul className="divide-y divide-hairline text-sm">{diff.recheck.map((t) => <li key={t.id} className="py-2"><a className="font-medium text-primary-strong underline" href={itemHref(t.id)}>{t.id}</a> {t.title} <span className="chip">{TYPE_LABEL[t.type]}</span></li>)}
                {diff.recheck.length === 0 && <li className="py-2 text-ink-muted">Nothing to re-check.</li>}</ul></div>
          )}
        </>
      )}
    </div>
  );
}
