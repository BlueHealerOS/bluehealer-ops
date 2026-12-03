// Development-only spike (VITE_GRAPH_SPIKE=1). Probes how the signed-in user's token behaves against the Engineering Bundles
// document library. It writes only under workspace/_spike/ and deletes what it created. It never widens scopes and never works around a failure.
import type { GraphClient } from '../graph/client';
import type { SiteConfig } from '../graph/store';

export interface StepResult {
  step: string; method: string; path: string; status: number | null; ms: number;
  error?: string; note?: string; headers?: Record<string, string>; readable?: string[];
}
export interface SpikeReport { startedAt: string; library: string; steps: StepResult[]; cspViolations: string[]; summary: Record<string, unknown> }

const LIBRARY = 'Engineering Bundles';
const SPIKE_DIR = 'workspace/_spike';
const SHOW = ['etag', 'retry-after', 'content-type', 'content-length', 'location', 'request-id'];
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

type Json = Record<string, unknown>;

export async function runSpike(client: GraphClient, site: SiteConfig, log: (s: StepResult) => void = () => {}): Promise<SpikeReport> {
  const report: SpikeReport = { startedAt: new Date().toISOString(), library: LIBRARY, steps: [], cspViolations: [], summary: {} };
  const onCsp = (e: Event) => { const v = e as SecurityPolicyViolationEvent; report.cspViolations.push(`${v.violatedDirective} blocked ${v.blockedURI}`); };
  document.addEventListener('securitypolicyviolation', onCsp);

  const call = async (step: string, method: string, path: string, opts: { rawBody?: string | ArrayBuffer; headers?: Record<string, string>; note?: string } = {}): Promise<{ res: Response | null; json: Json | null; r: StepResult }> => {
    const t0 = performance.now();
    const r: StepResult = { step, method, path: path.replace(/\?.*$/, ''), status: null, ms: 0, note: opts.note };
    let res: Response | null = null; let json: Json | null = null;
    try {
      res = await client.raw(method, path, opts);
      r.status = res.status;
      r.headers = {}; for (const h of SHOW) { const v = res.headers.get(h); if (v) r.headers[h] = v; }
      const names: string[] = []; res.headers.forEach((_v, k) => names.push(k)); r.readable = names.sort();
      if (res.redirected) r.note = `${r.note ?? ''} redirected to host ${new URL(res.url).host}`.trim();
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('json') && method !== 'HEAD') { const text = await res.clone().text(); try { json = JSON.parse(text) as Json; } catch { /* not JSON */ } }
      if (!res.ok) r.error = String((json?.error as Json | undefined)?.code ?? res.statusText) + ((json?.error as Json | undefined)?.message ? `: ${String((json!.error as Json).message)}` : '');
    } catch (e) {
      r.error = `network or CSP failure: ${(e as Error).name}: ${(e as Error).message}`;
    }
    r.ms = Math.round(performance.now() - t0);
    report.steps.push(r); log(r);
    return { res, json, r };
  };

  const bytes = (n: number, random: boolean) => { const b = new Uint8Array(n); if (random) { for (let o = 0; o < n; o += 65536) crypto.getRandomValues(b.subarray(o, Math.min(n, o + 65536))); } else b.fill(120); return b; };
  const sha = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');

  try {
    // 1. site, drive, role
    const s = await call('resolve site', 'GET', `/sites/${site.siteHostname}:${site.sitePath}?$select=id,displayName`);
    const siteId = s.json?.id as string | undefined;
    if (!siteId) return report;
    const d = await call('list drives', 'GET', `/sites/${siteId}/drives?$select=id,name`);
    const drive = ((d.json?.value as Json[] | undefined) ?? []).find((x) => x.name === LIBRARY);
    report.summary.driveFound = !!drive;
    if (!drive) return report;
    const D = `/drives/${drive.id as string}`;
    const perm = await call('read site permissions (role)', 'GET', `/sites/${siteId}/permissions`);
    // Only the role names and the application display names are kept, never ids beyond what the report already holds.
    report.summary.grantedRoles = ((perm.json?.value as Json[] | undefined) ?? []).map((v) => ({
      roles: v.roles, apps: ((v.grantedToIdentitiesV2 ?? v.grantedToIdentities) as Json[] | undefined)?.map((g) => ((g.application as Json | undefined)?.displayName)),
    }));

    // 2. list and read
    const root = await call('list root', 'GET', `${D}/root/children?$select=name,id,eTag,folder,file,size`);
    report.summary.rootNames = ((root.json?.value as Json[] | undefined) ?? []).map((x) => x.name);
    const st = await call('read workspace/state.json via /content', 'GET', `${D}/root:/${enc('workspace/state.json')}:/content`);
    if (st.res?.ok) { try { report.summary.stateRev = (JSON.parse(await st.res.text()) as Json).rev; } catch { report.summary.stateRev = 'not JSON'; } }
    const g = await call('read bundles/slice16/graph.json via /content', 'GET', `${D}/root:/${enc('bundles/slice16/graph.json')}:/content`);
    if (g.res?.ok) { try { const j = JSON.parse(await g.res.text()) as { nodes: unknown[]; edges: unknown[]; gaps: unknown[] }; report.summary.slice16 = { nodes: j.nodes.length, edges: j.edges.length, gaps: j.gaps.length }; } catch { report.summary.slice16 = 'not JSON'; } }

    // 3. conditional writes, only under workspace/_spike/
    const put = (step: string, name: string, body: string | ArrayBuffer, headers: Record<string, string>, q = '') =>
      call(step, 'PUT', `${D}/root:/${enc(`${SPIKE_DIR}/${name}`)}:/content${q}`, { rawBody: body, headers: { 'Content-Type': 'application/octet-stream', ...headers } });
    // Finding from the first run: If-None-Match: * is not honoured, so it is tested on its own file (dup.txt) and never touches a.txt.
    await put('create dup.txt with If-None-Match: * (expect 201)', 'dup.txt', 'one', { 'If-None-Match': '*' });
    await put('create dup.txt again with If-None-Match: * (412 if honoured)', 'dup.txt', 'two', { 'If-None-Match': '*' });
    await put('create dup.txt again with conflictBehavior=fail (expect 409)', 'dup.txt', 'three', {}, '?@microsoft.graph.conflictBehavior=fail');
    // a.txt: the guarded create, then the If-Match cases with the eTag of the file as it stands.
    const c1 = await put('create a.txt with conflictBehavior=fail (expect 201)', 'a.txt', 'one', {}, '?@microsoft.graph.conflictBehavior=fail');
    const etag1 = c1.json?.eTag as string | undefined;
    report.summary.putResponseHasETag = !!etag1;
    const u1 = await put('update a.txt with the current If-Match (expect 200)', 'a.txt', 'two', { 'If-Match': etag1 ?? '"missing"' });
    const etag2 = u1.json?.eTag as string | undefined;
    report.summary.etagChangedAfterUpdate = !!etag1 && !!etag2 && etag1 !== etag2;
    await put('update a.txt with the stale If-Match (expect 412)', 'a.txt', 'three', { 'If-Match': etag1 ?? '"missing"' });
    await put('update a.txt with the new If-Match (expect 200)', 'a.txt', 'four', { 'If-Match': etag2 ?? '"missing"' });

    // 4. sizes
    const mb = bytes(1_048_576, false);
    await put('1 MiB text file (1,048,576 bytes)', 'one-mib.txt', mb.buffer as ArrayBuffer, {});
    const mr = await call('read back 1 MiB file', 'GET', `${D}/root:/${enc(`${SPIKE_DIR}/one-mib.txt`)}:/content`);
    if (mr.res?.ok) report.summary.oneMibRoundTrip = (await mr.res.arrayBuffer()).byteLength === 1_048_576;
    const bin = bytes(300 * 1024, true);
    const want = await sha(bin.buffer as ArrayBuffer);
    await put('binary file 300 KiB', 'model.glb', bin.buffer as ArrayBuffer, {});
    const br = await call('read back binary file', 'GET', `${D}/root:/${enc(`${SPIKE_DIR}/model.glb`)}:/content`);
    if (br.res?.ok) report.summary.binaryHashMatches = (await sha(await br.res.arrayBuffer())) === want;

    // 5. delta, then the saved deltaLink after one more change
    let next: string | undefined = `${D}/root/delta?$select=name,id,eTag,file,folder,parentReference,lastModifiedBy,deleted`;
    let link: string | undefined; let items = 0; let withPath = 0; let pages = 0;
    while (next && pages < 30) {
      const p = await call(`delta page ${pages + 1}`, 'GET', next); pages++;
      const vals = (p.json?.value as Json[] | undefined) ?? []; items += vals.length;
      withPath += vals.filter((v) => (v.parentReference as Json | undefined)?.path).length;
      next = p.json?.['@odata.nextLink'] as string | undefined; link = p.json?.['@odata.deltaLink'] as string | undefined;
      if (!p.json) break;
    }
    report.summary.deltaInitial = { pages, items, itemsWithParentPath: withPath, gotDeltaLink: !!link };
    if (link) {
      await put('change a.txt before the delta poll', 'a.txt', 'four', {});
      const p = await call('delta with saved deltaLink', 'GET', link);
      const vals = (p.json?.value as Json[] | undefined) ?? [];
      report.summary.deltaIncremental = { items: vals.map((v) => v.name), itemsWithParentPath: vals.filter((v) => (v.parentReference as Json | undefined)?.path).length, lastModifiedBy: vals.map((v) => ((v.lastModifiedBy as Json | undefined)?.user as Json | undefined)?.displayName ? 'present' : 'absent') };
    }

    // 6. a small bounded burst to look for 429
    const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => call(`burst ${i + 1}`, 'GET', `${D}/root:/${enc(`${SPIKE_DIR}/a.txt`)}?$select=id,eTag`)));
    const throttled = burst.filter((b) => b.r.status === 429);
    report.summary.burst = { requests: 30, status429: throttled.length, retryAfter: throttled.map((b) => b.r.headers?.['retry-after'] ?? 'unreadable') };
  } finally {
    document.removeEventListener('securitypolicyviolation', onCsp);
  }
  return report;
}

/** Delete the files the spike created and the _spike folder, then confirm the folder is gone. Run after runSpike. */
export async function cleanupSpike(client: GraphClient, site: SiteConfig, report: SpikeReport, log: (s: StepResult) => void = () => {}): Promise<void> {
  const t = async (step: string, method: string, path: string) => {
    const t0 = performance.now(); const r: StepResult = { step, method, path: path.replace(/\?.*$/, ''), status: null, ms: 0 };
    try { const res = await client.raw(method, path); r.status = res.status; if (!res.ok && res.status !== 404) r.error = res.statusText; if (method === 'GET' && res.ok) r.note = `${((await res.json()) as { value: unknown[] }).value.length} item(s) remain`; }
    catch (e) { r.error = (e as Error).message; }
    r.ms = Math.round(performance.now() - t0); report.steps.push(r); log(r);
  };
  const s = await client.request<{ id: string }>('GET', `/sites/${site.siteHostname}:${site.sitePath}?$select=id`);
  const ds = await client.request<{ value: { id: string; name: string }[] }>('GET', `/sites/${s.id}/drives?$select=id,name`);
  const drive = ds.value.find((x) => x.name === LIBRARY); if (!drive) return;
  const D = `/drives/${drive.id}`;
  for (const n of ['a.txt', 'dup.txt', 'one-mib.txt', 'model.glb']) await t(`cleanup: delete ${n}`, 'DELETE', `${D}/root:/${enc(`${SPIKE_DIR}/${n}`)}`);
  await t('cleanup: delete workspace/_spike folder', 'DELETE', `${D}/root:/${enc(SPIKE_DIR)}`);
  await t('verify: list workspace after cleanup', 'GET', `${D}/root:/workspace:/children?$select=name`);
}
