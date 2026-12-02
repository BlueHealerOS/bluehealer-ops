import { useState } from 'react';
import { config } from '../config';
import { useOps } from '../ui/ctx';
import { cleanupSpike, runSpike, type SpikeReport, type StepResult } from './graphSpike';

// GRAPH_SPIKE_PANEL: development only. Mounted solely when VITE_GRAPH_SPIKE=1; absent from production builds.
export default function GraphSpikePage() {
  const { store } = useOps();
  const [steps, setSteps] = useState<StepResult[]>([]);
  const [report, setReport] = useState<SpikeReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true); setError(null); setSteps([]); setReport(null);
    const log = (s: StepResult) => setSteps((x) => [...x, s]);
    let r: SpikeReport | null = null;
    try {
      r = await runSpike(store.client, config, log);
    } catch (e) { setError((e as Error).message); }
    try {
      if (r) await cleanupSpike(store.client, config, r, log);
    } catch (e) { setError(`Cleanup failed: ${(e as Error).message}. Remove workspace/_spike by hand.`); }
    setReport(r); setBusy(false);
  };
  const json = report ? JSON.stringify(report, null, 2) : '';

  return (
    <section className="space-y-3" aria-labelledby="spike-h">
      <h1 id="spike-h" className="text-[1.75rem]">Graph spike (development)</h1>
      <p className="text-sm text-ink-muted">Writes only under workspace/_spike/ in the Engineering Bundles library and deletes it afterwards. Press Run once, then copy the report.</p>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy} onClick={() => void run()}>{busy ? 'Running...' : 'Run spike'}</button>
        {report && <button className="btn" onClick={() => void navigator.clipboard.writeText(json)}>Copy report</button>}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <ol className="text-sm">{steps.map((s, i) => <li key={i}>{s.step}: {s.status ?? 'no response'} {s.error ?? ''}</li>)}</ol>
      {report && <textarea readOnly className="input h-96 w-full font-mono text-xs" value={json} aria-label="Spike report JSON" />}
    </section>
  );
}
