import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { etToday } from '../domain/time';
import { DealDataError } from '../graph/store';
import { TRACTION_AREAS } from '../schema/choices';
import { useOps } from '../ui/ctx';
import { useNow } from '../ui/data';
import { useHashRoute } from '../ui/router';
import { addClaim, changeStatement, loadClaims, loadHistory, loadReview, retireClaim, saveReview, TractionError, verifyClaim } from './service';
import { byArea, changedSince, claimLabel, countsByStatus, desksOf, effectiveStatus, flagged, isFlagged, isInvalidVerified, plannedByDate, verifiedCsv, verifyProblem } from './rules';
import type { TractionClaim } from './types';

const CLS: Record<string, string> = { Verified: 'chip chip-on', Claimed: 'chip', Planned: 'chip', Stale: 'chip chip-danger', Retired: 'chip' };
const message = (e: unknown) => (e instanceof TractionError || e instanceof DealDataError ? e.message : e instanceof Error ? e.message : 'Something went wrong.');
const SECTION_TITLES: Record<string, string> = { flagged: 'Claimed or Stale, and in use', all: 'All claims', areas: 'By area', changed: 'Changed since the last review', planned: 'Planned by date', review: 'Weekly review', export: 'Export Verified rows' };

function useClaims() {
  const { store } = useOps();
  return useQuery({ queryKey: ['traction', 'claims'], queryFn: () => loadClaims(store), staleTime: 30_000 });
}

function Table({ rows, today, sel, onSel }: { rows: TractionClaim[]; today: string; sel: number | null; onSel: (id: number) => void }) {
  if (!rows.length) return <p className="card text-sm text-ink-muted">No rows in this view.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr>{['ID', 'Area', 'Statement', 'Status', 'Owner desk', 'Where used'].map((h) => <th key={h} className="px-2 py-1 text-xs uppercase text-ink-muted">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((c) => {
            const st = effectiveStatus(c, today);
            return (
              <tr key={c.id} className={`border-t border-hairline ${sel === c.id ? 'bg-canvas' : ''}`}>
                <td className="whitespace-nowrap px-2 py-1.5"><button type="button" className="font-mono text-xs underline" onClick={() => onSel(c.id)} aria-label={`Open ${claimLabel(c)}`}>{claimLabel(c)}</button></td>
                <td className="px-2 py-1.5">{c.Area}</td>
                <td className="px-2 py-1.5">{c.Statement}{c.Note && <div className="text-xs text-ink-muted">{c.Note}</div>}</td>
                <td className="px-2 py-1.5"><span className={CLS[st]}>{st}</span>{isFlagged(c, today) && <span className="chip chip-danger ml-1">in use</span>}{isInvalidVerified(c) && <span className="chip chip-danger ml-1">invalid</span>}</td>
                <td className="px-2 py-1.5">{c.OwnerDesk}</td>
                <td className="px-2 py-1.5 text-xs">{c.WhereUsed || <span className="text-ink-muted">not used</span>}{st === 'Planned' && c.TargetDate && <div className="text-ink-muted">target {c.TargetDate}</div>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Detail({ claim, today, onDone }: { claim: TractionClaim; today: string; onDone: () => void }) {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const hist = useQuery({ queryKey: ['traction', 'history', claim.id], queryFn: () => loadHistory(store, claim.id) });
  const run = useMutation({
    mutationFn: async (fn: () => Promise<void>) => fn(),
    onSuccess: async () => { setErr(''); setEdit(null); await qc.invalidateQueries({ queryKey: ['traction'] }); onDone(); },
    onError: (e) => setErr(message(e)),
  });
  const st = effectiveStatus(claim, today), problem = verifyProblem(claim);
  return (
    <aside className="card space-y-2" aria-label={`Claim ${claimLabel(claim)}`}>
      <div className="flex items-center justify-between gap-2"><h2 className="text-title">{claimLabel(claim)}</h2><span className={CLS[st]}>{st}</span></div>
      {edit === null ? <p className="text-sm">{claim.Statement}</p> : (
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="tr-stmt">Statement, as it would be said outside</label>
          <textarea id="tr-stmt" className="input" rows={3} value={edit} onChange={(e) => setEdit(e.target.value)} />
          <p className="text-xs text-ink-muted">Changing the statement sets the row to Claimed until it is verified again.</p>
          <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={run.isPending} onClick={() => run.mutate(() => changeStatement(store, claim, edit, founder, today))}>Save statement</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
        <dt className="text-ink-muted">Area</dt><dd>{claim.Area}</dd>
        <dt className="text-ink-muted">Owner desk</dt><dd>{claim.OwnerDesk}</dd>
        <dt className="text-ink-muted">Evidence</dt><dd>{claim.EvidenceLink ? <a className="underline" href={claim.EvidenceLink} target="_blank" rel="noreferrer">Open the source</a> : 'none'}</dd>
        <dt className="text-ink-muted">Evidence date</dt><dd>{claim.EvidenceDate ?? 'none'}</dd>
        <dt className="text-ink-muted">Verified by</dt><dd>{claim.VerifiedBy ? `${claim.VerifiedBy}, ${claim.LastVerifiedDate}` : 'not verified'}</dd>
        <dt className="text-ink-muted">Where used</dt><dd>{claim.WhereUsed || 'not used'}</dd>
        <dt className="text-ink-muted">Milestone</dt><dd>{claim.MilestoneId ? `#${claim.MilestoneId}` : 'none'}</dd>
      </dl>
      <h3 className="text-sm font-semibold">History</h3>
      {hist.isLoading ? <p className="text-sm text-ink-muted">Loading…</p> : hist.data?.length ? hist.data.map((h) => (
        <div key={h.id} className="border-t border-hairline py-1 text-sm"><b>{h.ToStatus}</b> by {h.ChangedBy}, {h.ChangedOn}<div className="text-xs text-ink-muted">{h.Reason}</div></div>
      )) : <p className="text-sm text-ink-muted">No history yet.</p>}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      {claim.Status !== 'Retired' && (
        <div className="flex flex-wrap gap-2">
          {claim.Status !== 'Planned' && st !== 'Verified' && <button type="button" className="btn btn-primary" disabled={run.isPending} title={problem ?? undefined} onClick={() => (problem ? setErr(problem) : run.mutate(() => verifyClaim(store, claim, founder, today)))}>Mark Verified</button>}
          {edit === null && <button type="button" className="btn" onClick={() => setEdit(claim.Statement ?? '')}>Edit statement</button>}
          <button type="button" className="btn" disabled={run.isPending} onClick={() => run.mutate(() => retireClaim(store, claim, founder, today, ''))}>Retire</button>
        </div>
      )}
    </aside>
  );
}

function AddClaim({ today }: { today: string }) {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ Statement: '', Area: TRACTION_AREAS[0] as string, OwnerDesk: 'Lead', WhereUsed: '', InUse: false });
  const [err, setErr] = useState('');
  const add = useMutation({
    mutationFn: () => addClaim(store, { ...f, WhereUsed: f.WhereUsed || undefined }, founder, today),
    onSuccess: async () => { setOpen(false); setErr(''); setF({ ...f, Statement: '', WhereUsed: '', InUse: false }); await qc.invalidateQueries({ queryKey: ['traction'] }); },
    onError: (e) => setErr(message(e)),
  });
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Add claim</button>;
  return (
    <form className="card space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }} aria-label="Add claim">
      <label className="text-sm font-medium" htmlFor="tr-new">Claim, as it would be said outside (no amounts)</label>
      <textarea id="tr-new" className="input" rows={2} value={f.Statement} onChange={(e) => setF({ ...f, Statement: e.target.value })} />
      <div className="flex flex-wrap gap-2">
        <label className="text-sm">Area <select className="input w-auto" value={f.Area} onChange={(e) => setF({ ...f, Area: e.target.value })}>{TRACTION_AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
        <label className="text-sm">Owner desk <input className="input w-auto" value={f.OwnerDesk} onChange={(e) => setF({ ...f, OwnerDesk: e.target.value })} /></label>
        <label className="text-sm">Where used <input className="input w-auto" value={f.WhereUsed} onChange={(e) => setF({ ...f, WhereUsed: e.target.value, InUse: e.target.value.trim() !== '' })} /></label>
      </div>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex gap-2"><button type="submit" className="btn btn-primary" disabled={add.isPending}>Save as Claimed</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

function Review({ rows, today }: { rows: TractionClaim[]; today: string }) {
  const { store } = useOps();
  const qc = useQueryClient();
  const rv = useQuery({ queryKey: ['traction', 'review'], queryFn: () => loadReview(store) });
  const save = useMutation({ mutationFn: (s: { lastReview?: string; confirmed: Record<string, string> }) => saveReview(store, s, rv.data?.itemId), onSuccess: () => qc.invalidateQueries({ queryKey: ['traction', 'review'] }) });
  const n = countsByStatus(rows, today), state = rv.data?.state ?? { confirmed: {} };
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-muted">Last weekly review: {state.lastReview ?? 'none yet'}. Each desk confirms or corrects the rows it owns; the Lead desk reports these counts.</p>
      <div className="flex flex-wrap gap-2">{(['Verified', 'Claimed', 'Planned', 'Stale', 'Retired'] as const).map((s) => <div key={s} className="card min-w-[7rem]"><div className="text-xs text-ink-muted">{s}</div><div className="text-2xl font-semibold">{n[s]}</div></div>)}<div className="card min-w-[7rem]"><div className="text-xs text-ink-muted">In use, flagged</div><div className="text-2xl font-semibold">{n.flagged}</div></div></div>
      {desksOf(rows).map((d) => (
        <div key={d} className="card flex items-center gap-2"><b>{d}</b><span className="text-sm text-ink-muted">{rows.filter((c) => (c.OwnerDesk ?? 'Unassigned') === d && c.Status !== 'Retired').length} rows</span><span className="grow" />
          {state.confirmed[d] && state.confirmed[d] >= (state.lastReview ?? '') ? <span className="chip chip-on">Confirmed {state.confirmed[d]}</span> : <button type="button" className="btn" disabled={save.isPending} onClick={() => save.mutate({ ...state, confirmed: { ...state.confirmed, [d]: today } })}>Mark confirmed</button>}
        </div>
      ))}
      <button type="button" className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate({ lastReview: today, confirmed: state.confirmed })}>Close this review</button>
    </div>
  );
}

function ExportView({ rows, today }: { rows: TractionClaim[]; today: string }) {
  const { csv, count } = verifiedCsv(rows, today);
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `verified-claims-${today}.csv`; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="card space-y-2"><b>{count} Verified rows</b>
      <p className="text-sm text-ink-muted">Statement, area, evidence link, date and verifier. Restricted rows are left out. Made only when you ask; nothing is sent or published from here.</p>
      <button type="button" className="btn btn-primary" onClick={download}>Download CSV</button></div>
  );
}

export function TractionPage() {
  const { segments } = useHashRoute();
  const view = segments[1] ?? 'flagged';
  const today = etToday(useNow());
  const q = useClaims();
  const [sel, setSel] = useState<number | null>(null);
  const [area, setArea] = useState('');
  if (q.isLoading) return <p role="status" className="text-sm text-ink-muted">Loading…</p>;
  if (q.error) return <p role="alert" className="card text-sm">{message(q.error)}</p>;
  const all = q.data ?? [];
  const rows = all.filter((c) => !area || c.Area === area);
  const picked = all.find((c) => c.id === sel) ?? null;
  const split = (list: TractionClaim[]) => (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start"><Table rows={list} today={today} sel={sel} onSel={setSel} />{picked ? <Detail key={picked.id} claim={picked} today={today} onDone={() => undefined} /> : <p className="card text-sm text-ink-muted">Select a row to see its evidence and history.</p>}</div>
  );
  return (
    <section aria-labelledby="tr-h" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 id="tr-h" className="text-[1.75rem] md:text-display">{SECTION_TITLES[view] ?? SECTION_TITLES.flagged}</h1><AddClaim today={today} /></div>
      {['flagged', 'all', 'changed'].includes(view) && (
        <label className="text-sm">Area <select className="input w-auto" value={area} onChange={(e) => setArea(e.target.value)}><option value="">All</option>{TRACTION_AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
      )}
      {view === 'all' && split(rows)}
      {view === 'areas' && byArea(all).map(([a, list]) => <div key={a} className="space-y-1"><h2 className="text-title">{a}</h2><Table rows={list} today={today} sel={sel} onSel={setSel} /></div>)}
      {view === 'changed' && <ChangedView rows={rows} today={today} split={split} />}
      {view === 'planned' && <Table rows={plannedByDate(all)} today={today} sel={sel} onSel={setSel} />}
      {view === 'review' && <Review rows={all} today={today} />}
      {view === 'export' && <ExportView rows={all} today={today} />}
      {view !== 'all' && view !== 'areas' && view !== 'changed' && view !== 'planned' && view !== 'review' && view !== 'export' && (<>
        <p className="text-sm text-ink-muted">Said outside the company without a verified document. Verify or withdraw each before its next use.</p>{split(flagged(rows, today))}</>)}
    </section>
  );
}

function ChangedView({ rows, split }: { rows: TractionClaim[]; today: string; split: (l: TractionClaim[]) => ReactNode }) {
  const { store } = useOps();
  const rv = useQuery({ queryKey: ['traction', 'review'], queryFn: () => loadReview(store) });
  const since = rv.data?.state.lastReview;
  return <><p className="text-sm text-ink-muted">Rows changed since the last weekly review ({since ?? 'none yet, so all rows'}).</p>{split(changedSince(rows, since))}</>;
}
