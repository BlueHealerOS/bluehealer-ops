import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { APP_VERSION } from '../../appVersion';
import { useOps } from '../ctx';
import { useTriageOpen } from '../shell/SideRails';

export const NOTE_KINDS = ['Note', 'Idea', 'Failure'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
/** A failure is tagged for monitoring so it can be counted and picked up later. */
export const MONITORING_LABEL = 'monitoring';
export const isFailure = (i: { RequestType?: string; Labels?: string }) => i.RequestType === 'Failure' || (i.Labels ?? '').toLowerCase().includes(MONITORING_LABEL);

/** The Intake row for a quick note. Only the route (no query) and the app version are recorded as context, never record content. */
export function noteFields(kind: NoteKind, text: string, founder: string, route: string, nowIso: string): Record<string, unknown> {
  const clean = text.trim();
  const first = clean.split('\n')[0]!;
  return {
    Title: `${kind}: ${first.length > 70 ? `${first.slice(0, 67)}...` : first}`,
    Raw: clean, RawSource: 'app request', RequestType: kind, ReceivedAt: nowIso, TriageState: 'New', Owner: founder, Source: 'manual',
    Route: route.split('?')[0]!.slice(0, 255), AppVersion: APP_VERSION.slice(0, 40),
    ...(kind === 'Failure' ? { Labels: MONITORING_LABEL } : {}),
  };
}

/**
 * Quick notes: a button at the bottom right that opens a small chat. A note, an idea or a failure goes to Intake triage.
 * Nothing is sent anywhere else. Failures are written by a founder for now; capture from failed routines and app errors comes later.
 */
export function QuickNotes() {
  const { store, founder } = useOps();
  const qc = useQueryClient();
  const failures = useTriageOpen().filter(isFailure).length;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<NoteKind>('Note');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) field.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true); setMsg(undefined);
    try {
      await store.create('Intake', await store.existingFields('Intake', noteFields(kind, text, founder, location.hash, new Date().toISOString())));
      setText('');
      setMsg(kind === 'Failure' ? 'Added to Intake triage and marked for monitoring.' : 'Added to Intake triage.');
      await Promise.all([qc.invalidateQueries({ queryKey: ['nav'] }), qc.invalidateQueries({ queryKey: ['items', 'Intake'] }), qc.invalidateQueries({ queryKey: ['funnel'] })]);
    } catch (e) {
      setMsg((e as Error).message || 'Could not save the note.');
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed bottom-20 right-4 z-30 md:bottom-5">
      {open && (
        <div role="dialog" aria-label="Quick notes" className="mb-2 w-[min(22rem,calc(100vw-2rem))] rounded-card border border-hairline bg-surface p-3 shadow-float">
          <div className="mb-2 flex items-start justify-between">
            <div><h2 className="!font-sans text-[0.9375rem] !font-semibold">Quick notes</h2><p className="text-xs text-ink-muted">Everything lands in Intake triage. Failures stay there until fixed.</p></div>
            <button type="button" className="btn btn-quiet !min-h-8 !px-2" aria-label="Close quick notes" onClick={() => setOpen(false)}>×</button>
          </div>
          <div role="radiogroup" aria-label="Kind of note" className="mb-2 flex gap-1.5">
            {NOTE_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={`chip cursor-pointer !px-3 !py-1 !text-sm ${k === 'Idea' ? '!bg-[#e1f3e8] !text-[#1e6b42] !ring-[#a8d8bb]' : k === 'Failure' ? '!bg-danger-soft !text-danger !ring-[#f3b9b3]' : ''} ${kind === k ? '!outline-2 !outline-primary outline' : ''}`} onClick={() => setKind(k)}>{k}</button>
            ))}
          </div>
          <label className="sr-only" htmlFor="quick-note">Quick note</label>
          <textarea id="quick-note" ref={field} className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={kind === 'Failure' ? 'What failed? A routine, a sync, the app' : kind === 'Idea' ? 'An idea to look at later' : 'A note for triage'}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
          <div className="mt-2 flex items-center gap-2">
            <button type="button" className="btn btn-primary" disabled={!text.trim() || busy} onClick={() => void send()}>Send to Intake</button>
            {msg && <p role="status" className="text-xs text-ink-muted">{msg}</p>}
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary relative !h-14 !min-h-14 !w-14 !rounded-full !p-0 shadow-float" aria-expanded={open} aria-haspopup="dialog" aria-label={failures ? `Quick notes, ${failures} ${failures === 1 ? 'failure' : 'failures'} to monitor` : 'Quick notes'} onClick={() => setOpen((o) => !o)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" /></svg>
          {failures > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold text-white">{failures}</span>}
        </button>
      </div>
    </div>
  );
}
