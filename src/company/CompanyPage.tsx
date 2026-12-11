import { useQuery } from '@tanstack/react-query';
import { etToday } from '../domain/time';
import { useNow } from '../ui/data';
import { useHashRoute } from '../ui/router';
import { companySource } from './fixtures';
import { reviewState } from './review';
import type { CompanySnapshot } from './types';

const BANNER = 'Sample data. The company record lives elsewhere; this screen only reads a copy and writes nothing.';
const Banner = () => <p className="text-sm text-ink-muted"><span className="chip">Sample data, read only</span> {BANNER}</p>;
const domainName = (s: CompanySnapshot, id: string) => s.domains.find((d) => d.id === id)?.name ?? id;

function Home({ s, today }: { s: CompanySnapshot; today: string }) {
  return (
    <section aria-labelledby="co-h" className="space-y-4">
      <h1 id="co-h" className="text-[1.75rem] md:text-display">Company</h1>
      <Banner />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {s.domains.map((d) => {
          const st = reviewState(d, today);
          return (
            <article key={d.id} className="card space-y-2" aria-label={d.name}>
              <div className="flex items-center justify-between gap-2"><h2 className="text-title">{d.name}</h2><span className="chip">{st === 'not started' ? 'Not started' : st === 'overdue' ? 'Review overdue' : 'Current'}</span></div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm"><dt className="text-ink-muted">Last verified</dt><dd>{d.lastVerified ?? 'not started'}</dd><dt className="text-ink-muted">Review due</dt><dd>{d.reviewDue ?? 'None'}</dd><dt className="text-ink-muted">Open commissions</dt><dd>{d.openCommissions}</dd><dt className="text-ink-muted">Register rows</dt><dd>{d.registerRows}</dd></dl>
              <p className="text-sm text-ink-muted">{d.summary}</p>
              <a className="btn" href="#/company/current">Read CURRENT</a>
            </article>
          );
        })}
      </div>
      <a className="btn btn-primary" href="#/company/commissions">Commissions and register</a>
    </section>
  );
}

function Current({ s }: { s: CompanySnapshot }) {
  return (
    <section aria-labelledby="co-cur" className="space-y-3">
      <h1 id="co-cur" className="text-[1.75rem] md:text-display">Domain CURRENT</h1>
      <Banner />
      {s.domains.filter((d) => d.lastVerified !== null).map((d, i) => {
        const c = s.current.find((x) => x.domainId === d.id);
        return (
          <details key={d.id} className="card" open={i === 0}>
            <summary className="cursor-pointer font-semibold">{d.name} <span className="text-xs font-normal text-ink-muted">verified {d.lastVerified}, review due {d.reviewDue ?? 'none'}</span></summary>
            <p className="mt-2 text-sm">{d.summary}</p>
            <h3 className="mt-2 text-sm font-semibold">Open questions</h3>
            {c?.openQuestions.length ? <ul className="list-disc pl-5 text-sm">{c.openQuestions.map((q) => <li key={q}>{q}</li>)}</ul> : <p className="text-sm text-ink-muted">None.</p>}
            <h3 className="mt-2 text-sm font-semibold">Sources</h3>
            {c?.sources.length ? <ul className="list-disc pl-5 text-sm">{c.sources.map((q) => <li key={q}>{q}</li>)}</ul> : <p className="text-sm text-ink-muted">None.</p>}
          </details>
        );
      })}
    </section>
  );
}

const Table = ({ label, head, rows }: { label: string; head: string[]; rows: (string | number)[][] }) => (
  <section aria-label={label} className="space-y-2">
    <h2 className="text-title">{label}</h2>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{head.map((h) => <th key={h} className="px-2 py-1 text-xs uppercase text-ink-muted">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={String(r[0])} className="border-t border-hairline">{r.map((c, i) => <td key={i} className="px-2 py-1.5">{c}</td>)}</tr>)}</tbody></table></div>
  </section>
);

function Commissions({ s }: { s: CompanySnapshot }) {
  return (
    <section aria-labelledby="co-com" className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h1 id="co-com" className="text-[1.75rem] md:text-display">Commissions and register</h1>
        {/* Placeholder: no form, no write. */}
        <button type="button" className="btn btn-primary" disabled aria-disabled="true" title="Not built yet">New commission</button>
      </div>
      <Banner />
      <Table label="Commission ledger" head={['ID', 'Domain', 'Goal', 'Date', 'State']} rows={s.commissions.map((c) => [c.id, domainName(s, c.domainId), c.goal, c.date, c.state])} />
      <Table label="Interface register" head={['ID', 'From', 'To', 'Request', 'Status']} rows={s.interfaces.map((r) => [r.id, domainName(s, r.from), domainName(s, r.to), r.request, r.status])} />
      <Table label="Conflict log" head={['ID', 'Conflict', 'Status']} rows={s.conflicts.map((c) => [c.id, c.conflict, c.status])} />
    </section>
  );
}

export function CompanyPage() {
  const { segments } = useHashRoute();
  const today = etToday(useNow());
  const q = useQuery({ queryKey: ['company', 'snapshot'], queryFn: () => companySource.load(), staleTime: Infinity });
  if (!q.data) return <p role="status" className="text-sm text-ink-muted">Loading…</p>;
  const view = segments[1];
  return view === 'current' ? <Current s={q.data} /> : view === 'commissions' ? <Commissions s={q.data} /> : <Home s={q.data} today={today} />;
}
