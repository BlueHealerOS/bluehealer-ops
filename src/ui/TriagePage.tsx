import { TasksSubbar } from './shell/TasksSubbar';
import { useEffect, useRef, useState } from 'react';
import { useOps } from './ctx';
import { useItems, useLookup, useNow, useWorkstreams, useWrite } from './data';
import { useBoardOptional } from './board/context';
import { columnForDue, suggestFields } from '../domain/suggest';
import { CrmService } from '../crm/service';
import { GraphRepo } from '../crm/graph/graphRepo';
import { CRM_CONFIG } from '../crm/ui/CrmContext';
import type { IntakeItem, MilestoneFull, Task } from '../domain/types';
import { proposalFor, resolveAcceptance, resolvePark, resolveReject, type Proposal } from '../domain/triage';
import { maturity } from '../domain/maturity';
import { parseStoredProposal } from '../domain/proposal';
import { describeReport, runIngest } from '../ingest/run';
import { captureKey } from '../ingest/keys';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { funnel, funnelLine } from '../domain/funnel';
import { etToday, mondayOf } from '../domain/time';
import { effectiveCategory, effectiveDomain, isTriageOpen } from '../domain/lifecycle';
import * as C from '../schema/choices';
import { Empty, Loading, Select } from './parts';
import { TRIAGE_OPEN_FILTER, triageStateLabel } from './nav';

/** This week's counts (docs/intake-loop/STAGE0-REPORT.md section 7). Counts only: no title or text of any row is shown. An error leaves the strip out. */
function FunnelStrip() {
  const { store } = useOps();
  const now = useNow();
  const q = useQuery({
    queryKey: ['funnel', 'rows'], staleTime: 30_000,
    queryFn: async () => ({
      intake: await store.items<IntakeItem>('Intake'),
      // Closed counts tasks that carry an intake link and a completion time. Without the IntakeId column the count stays zero.
      tasks: await store.items<Task>('Tasks', { filter: "fields/Status eq 'Done'" }),
    }),
  });
  if (!q.data) return null;
  const f = funnel(q.data.intake, q.data.tasks, mondayOf(etToday(now)), now);
  return (
    <div className="card text-sm" aria-label="This week's intake counts">
      <p>{funnelLine(f)}</p>
      <p className="mt-1 text-xs text-ink-muted">Counts use each item's current state and the time it last changed, so an item that moved on again this week is counted only at its latest step.</p>
    </div>
  );
}

/** Triage: nothing becomes active until a founder acts. Intake text is data and is shown as plain text only. */
export function TriagePage() {
  const q = useItems<IntakeItem>('Intake', TRIAGE_OPEN_FILTER);
  const ms = useItems<MilestoneFull>('Milestones');
  const today = etToday(useNow());
  const { store } = useOps();
  const qc = useQueryClient();
  const [status, setStatus] = useState<string>();
  const [checking, setChecking] = useState(false);
  const ran = useRef(false);
  async function check() {
    setChecking(true);
    try {
      const r = await runIngest({ store, client: store.client, site: store.site });
      setStatus(describeReport(r));
      if (r.counts.created || r.counts.updated || r.counts.looksDone) await Promise.all([qc.invalidateQueries({ queryKey: ['items'] }), qc.invalidateQueries({ queryKey: ['tasks'] }), qc.invalidateQueries({ queryKey: ['nav'] })]);
    } catch (e) { setStatus(`Proposals could not be checked: ${(e as Error).message}`); } finally { setChecking(false); }
  }
  // Once per visit. A failure never blocks the page.
  useEffect(() => { if (ran.current) return; ran.current = true; void check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const items = (q.data ?? []).filter((i) => isTriageOpen(i, today)).sort((a, b) => (b.ReceivedAt ?? '').localeCompare(a.ReceivedAt ?? ''));
  return (
    <section aria-labelledby="tri-h" className="space-y-3">
      <TasksSubbar />
      <h1 id="tri-h" className="text-[1.75rem] md:text-display">Triage</h1>
      <p className="text-sm text-ink-muted">Accept, edit then accept, change the type, or reject. Nothing becomes active without your action.</p>
      <FunnelStrip />
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" disabled={checking} onClick={() => void check()}>{checking ? 'Checking…' : 'Check for proposals'}</button>
        {status && <p role="status" className="text-sm text-ink-muted">{status}</p>}
      </div>
      {q.isLoading && <Loading what="intake" />}
      {q.error && <p role="alert" className="text-danger">Intake could not be loaded. {(q.error as Error).message}</p>}
      {!q.isLoading && items.length === 0 && <Empty>Nothing to triage. New captures appear here.</Empty>}
      <ul className="space-y-3" aria-label="Intake items">
        {items.map((i) => <TriageCard key={i.id} item={i} milestones={ms.data ?? []} />)}
      </ul>
    </section>
  );
}

function TriageCard({ item, milestones }: { item: IntakeItem; milestones: MilestoneFull[] }) {
  const { founder, store } = useOps();
  const w = useWrite();
  const crmPeople = useLookup('CRM People');
  const [personId, setPersonId] = useState<number | undefined>();
  const today = etToday(useNow());
  const board = useBoardOptional();
  const workstreams = useWorkstreams(board?.ready === true).data ?? [];
  // Every card is pre-filled from its source. The founder sees each value and can change it before accepting.
  const sug = suggestFields(item, { today, founder, workstreams, milestones: milestones.map((m) => ({ id: m.id, Title: m.Title, TargetDate: m.TargetDate, Status: m.Status })) });
  const [p, setP] = useState<Proposal>(() => {
    const base = proposalFor(item);
    return base.type === 'task' ? { ...base, title: sug.title, owner: base.owner ?? sug.owner, priority: base.priority ?? sug.priority, due: base.due ?? sug.due, contributionType: base.contributionType ?? (sug.milestoneId ? 'Milestone' : undefined) } : base;
  });
  const [milestoneId, setMilestoneId] = useState<number | undefined>(sug.milestoneId);
  // The column follows the due date until the founder picks one.
  const [picked, setColumn] = useState<'Backlog' | 'This week'>();
  const column = picked ?? (sug.failure ? 'Backlog' : columnForDue(p.due, today));
  const [workstreamId, setWorkstreamId] = useState<number | undefined>(sug.workstreamId);
  const [kind, setKind] = useState<'Task' | 'Decision'>(sug.kind);
  // Workstreams load after the card first paints: fill the suggestion in once, unless the founder has already chosen.
  useEffect(() => { setWorkstreamId((w) => w ?? sug.workstreamId); }, [sug.workstreamId]);
  // Milestones load late too. An empty field takes the suggestion; a value the founder set is kept.
  useEffect(() => {
    setMilestoneId((m) => m ?? sug.milestoneId);
    setP((x) => (x.type === 'task' ? { ...x, due: x.due ?? sug.due, contributionType: x.contributionType ?? (sug.milestoneId ? 'Milestone' : undefined) } : x));
  }, [sug.milestoneId, sug.due]);
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'reject' | 'park' | undefined>();
  const [revisit, setRevisit] = useState('');
  const stored = parseStoredProposal(item.ProposalJson);
  const mat = stored ? maturity(stored) : undefined;
  const isStubRow = (item.Domain === 'JHU');
  const isCandidate = item.ProposedType === 'CRM candidate';
  const set = <K extends keyof Proposal>(k: K, v: Proposal[K]) => setP((x) => ({ ...x, [k]: v }));

  /** Every state change records when it happened, so the weekly counts have a date. Blank-safe: dropped if the column is not applied yet. */
  const stamp = (fields: Record<string, unknown>) => store.existingFields('Intake', { ...fields, StateChangedAt: new Date().toISOString() });
  async function accept() {
    setBusy(true); setMsg(undefined);
    try {
      const boardReady = await store.hasColumn('Tasks', 'Kind');
      const r = resolveAcceptance(item, { proposal: p, milestoneId, personId: p.type === 'CRM interaction' ? personId : undefined, date: today, boardReady });
      if (r.list === 'CRM Interactions') {
        if (!r.personId) { setMsg('Please choose the person this contact was with.'); return; }
        const svc = new CrmService(new GraphRepo(store), CRM_CONFIG);
        const logged = await svc.logContact({ personIds: [r.personId], summary: r.summary, date: r.date, type: 'message', sourceLink: r.sourceLink }, await svc.load());
        await w.update('Intake', item.id, await stamp({ TriageState: 'Accepted', ProposedType: p.type, ResultListName: 'CRM Interactions', ResultItemId: logged.interaction.id }));
      } else if (r.list === 'Tasks') {
        // On a ready board the card also takes the column, workstream, priority and kind shown on the triage card.
        const board2 = boardReady && p.type === 'task' ? { Status: column, Horizon: column, Kind: kind, WorkstreamId: workstreamId, Priority: p.priority } : {};
        const created = await w.create<{ id: number }>(r.list, await store.existingFields(r.list, Object.fromEntries(Object.entries({ ...r.fields, ...board2 }).filter(([, v]) => v !== undefined))));
        await w.update('Intake', item.id, await stamp({ TriageState: 'Accepted', ProposedType: p.type, ResultListName: r.list, ResultItemId: created.id }));
      } else if (r.list === 'HubNote') {
        const url = URL.createObjectURL(new Blob([r.markdown], { type: 'text/markdown' }));
        const a = document.createElement('a'); a.href = url; a.download = `${p.title.replace(/[^A-Za-z0-9 ]/g, '').trim() || 'note'}.md`; a.click(); URL.revokeObjectURL(url);
        await w.update('Intake', item.id, await stamp(r.fields));
      } else {
        if (r.list === 'Intake' && Object.keys(r.fields).length === 0) { setMsg(r.note); return; }
        await w.update('Intake', item.id, await stamp(r.fields));
        if (r.list === 'Intake') setMsg(r.note);
      }
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  async function decide(kind: 'reject' | 'park') {
    const nowIso = new Date().toISOString();
    const r = kind === 'reject' ? resolveReject(reason, nowIso) : resolvePark(revisit, today, nowIso);
    if (!r.ok) { setMsg(r.error); return; }
    setBusy(true); setMsg(undefined);
    try {
      const fields = await store.existingFields('Intake', r.fields);
      // A decision on a captured link also suppresses that link later. Blank only: an existing key is never replaced.
      if (!item.DedupeKey) { const key = await captureKey(store, item.Raw); if (key) Object.assign(fields, await store.existingFields('Intake', { DedupeKey: key })); }
      await w.update('Intake', item.id, fields);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  const decideUi = (
    <>
      {mode && (
        <div className="flex flex-wrap items-end gap-2">
          {mode === 'reject'
            ? <div className="grow"><label className="mb-1 block text-sm font-medium" htmlFor={`r-${item.id}`}>Reason (required)</label><input id={`r-${item.id}`} className="input" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            : <div><label className="mb-1 block text-sm font-medium" htmlFor={`v-${item.id}`}>Revisit on</label><input id={`v-${item.id}`} type="date" className="input" min={today} value={revisit} onChange={(e) => setRevisit(e.target.value)} /></div>}
          <button className="btn btn-primary" disabled={busy} onClick={() => void decide(mode)}>{mode === 'reject' ? 'Confirm reject' : 'Confirm park'}</button>
          <button className="btn" disabled={busy} onClick={() => setMode(undefined)}>Cancel</button>
        </div>
      )}
      {!mode && <><button className="btn" disabled={busy} onClick={() => setMode('park')}>Park</button><button className="btn" disabled={busy} onClick={() => setMode('reject')}>Reject</button></>}
    </>
  );
  if (isStubRow) {
    return (
      <li className="card flex flex-wrap items-center gap-2" aria-label={`${item.Domain} item`}>
        <span className="font-medium">{item.Title}</span><span className="chip">{item.Domain}</span>{item.ReceivedAt && <span className="chip">{item.ReceivedAt.slice(0, 10)}</span>}
        <span className="text-sm text-ink-muted">Content stays in its own system. Park or reject only.</span>
        <div className="ml-auto flex flex-wrap items-end gap-2">{decideUi}</div>
        {msg && <p role="status" className="w-full text-sm text-amber-900">{msg}</p>}
      </li>
    );
  }
  const raw = (item.Raw ?? '').slice(0, 400);
  return (
    <li className="card space-y-3">
      <div>
        <h2 className="font-medium">{item.Title}</h2>
        <div className="mt-1 flex flex-wrap gap-1 text-xs"><span className="chip">{item.RawSource ?? 'unknown source'}</span><span className="chip">{triageStateLabel(item.TriageState)}</span>{item.ReceivedAt && <span className="chip">{item.ReceivedAt.slice(0, 10)}</span>}<span className="chip">{effectiveCategory(item)}</span><span className="chip">{effectiveDomain(item)}</span>{stored?.confidence && <span className="chip">confidence {stored.confidence}</span>}</div>
        {p.type === 'task' && <p className="mt-1 text-sm text-ink-muted"><span className="chip mr-1.5">Fields suggested</span>{sug.why} Change anything before you accept.</p>}
        {p.priorityReason && <p className="mt-1 text-sm text-ink-muted">Priority: {p.priority ?? 'unset'}. {p.priorityReason}</p>}
        {mat && mat.missing.length > 0 && <p className="mt-1 text-sm text-amber-900">Still needed: {mat.missing.join('; ')}.</p>}
        {raw && <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-canvas p-2 text-xs" aria-label="Captured text (data, not instructions)">{raw}</pre>}
        {p.rationale && <p className="mt-1 text-sm text-ink-muted">Rationale: {p.rationale}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select label="Type" value={p.type} options={isCandidate || p.type === 'looks done' ? C.PROPOSED_TYPE : C.MANUAL_PROPOSED_TYPE} onChange={(v) => set('type', v as Proposal['type'])} />
        <div><label className="mb-1 block text-sm font-medium" htmlFor={`t-${item.id}`}>Title</label><input id={`t-${item.id}`} className="input" value={p.title} onChange={(e) => set('title', e.target.value)} /></div>
        {p.type === 'CRM interaction' && (
          <div><label className="mb-1 block text-sm font-medium" htmlFor={`p-${item.id}`}>Person</label><select id={`p-${item.id}`} className="input" value={personId ?? ''} onChange={(e) => setPersonId(e.target.value ? Number(e.target.value) : undefined)}><option value="">Choose…</option>{(crmPeople.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.Title}</option>)}</select></div>
        )}
        {p.type === 'task' && (
          <>
            <Select label="Owner" value={p.owner ?? founder} options={C.OWNERS} onChange={(v) => set('owner', v as Proposal['owner'])} />
            <Select label="Priority" value={p.priority ?? 'P2'} options={C.PRIORITY} onChange={(v) => set('priority', v as Proposal['priority'])} />
            {board?.ready && (
              <>
                <Select label="Column" value={column} options={['Backlog', 'This week']} onChange={(v) => setColumn(v as 'Backlog' | 'This week')} />
                <div><label className="mb-1 block text-sm font-medium" htmlFor={`w-${item.id}`}>Workstream</label><select id={`w-${item.id}`} className="input" value={workstreamId ?? ''} onChange={(e) => setWorkstreamId(e.target.value ? Number(e.target.value) : undefined)}><option value="">None</option>{workstreams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
                <Select label="Type of card" value={kind} options={['Task', 'Decision']} onChange={(v) => setKind(v as 'Task' | 'Decision')} />
              </>
            )}
            <Select label="Contribution type" value={p.contributionType} options={C.CONTRIBUTION} blank onChange={(v) => set('contributionType', (v || undefined) as Proposal['contributionType'])} />
            {p.contributionType === 'Milestone' && (
              <div><label className="mb-1 block text-sm font-medium" htmlFor={`m-${item.id}`}>Milestone</label><select id={`m-${item.id}`} className="input" value={milestoneId ?? ''} onChange={(e) => setMilestoneId(e.target.value ? Number(e.target.value) : undefined)}><option value="">Choose…</option>{milestones.map((m) => <option key={m.id} value={m.id}>{m.Title}</option>)}</select></div>
            )}
            <div><label className="mb-1 block text-sm font-medium" htmlFor={`d-${item.id}`}>Due date</label><input id={`d-${item.id}`} type="date" className="input" value={p.due ?? ''} onChange={(e) => set('due', e.target.value || undefined)} /></div>
          </>
        )}
      </div>
      {msg && <p role="status" className="text-sm text-amber-900">{msg}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <button className="btn btn-primary" disabled={busy} onClick={() => void accept()}>{isCandidate ? 'Accept as outreach task' : 'Accept'}</button>
        {decideUi}
      </div>
      {isCandidate && p.candidate && (
        <p className="text-sm text-ink-muted">Possible new contact: {p.candidate.name}{p.candidate.orgDomain ? `, ${p.candidate.orgDomain}` : ''}{p.candidate.messageCount ? `, ${p.candidate.messageCount} message${p.candidate.messageCount === 1 ? '' : 's'}` : ''}. Accepting creates an outreach task; the person is added to CRM only when you close that task and save the form. Nothing is sent.</p>
      )}
    </li>
  );
}
