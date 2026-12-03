// In-memory stand-in for one SharePoint document library reached through Microsoft Graph. Behaviour follows the spike
// (docs/engineering/graph-spike.md): If-None-Match is ignored, If-Match mismatch is 412 notAllowed, conflictBehavior=fail on an
// existing file is 409 nameAlreadyExists, and /content answers directly (the redirect is a browser concern). Fictional data only.
interface DFile { id: string; text?: string; bytes?: ArrayBuffer; seq: number; modified: string }
export interface DriveRequest { method: string; path: string; query: string; headers: Record<string, string> }

export function createFakeDrive(init: { pageSize?: number; throttleNext?: number; library?: string } = {}) {
  const files = new Map<string, DFile>();
  const state = { pageSize: init.pageSize ?? 200, throttleNext: init.throttleNext ?? 0, omitParentPath: false, requests: [] as DriveRequest[] };
  const log: { path: string; deleted: boolean }[] = []; // change feed, in order
  const library = init.library ?? 'Engineering Bundles';
  let ids = 0;
  const etag = (f: DFile) => `"{${f.id}},${f.seq}"`;
  const err = (status: number, code: string) => new Response(JSON.stringify({ error: { code, message: code } }), { status, headers: { 'Content-Type': 'application/json' } });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const item = (name: string, f?: DFile) => (f
    ? { id: f.id, name, eTag: etag(f), lastModifiedDateTime: f.modified, file: {} }
    : { id: `folder-${name}`, name, folder: {} });

  /** Put a file in as if another writer (for example Claude through a connector) had saved it. */
  function put(path: string, content: string | ArrayBuffer) {
    const old = files.get(path);
    const f: DFile = { id: old?.id ?? `item-${++ids}`, seq: (old?.seq ?? 0) + 1, modified: new Date(1_700_000_000_000 + (old?.seq ?? 0) * 1000 + ids).toISOString() };
    if (typeof content === 'string') f.text = content; else f.bytes = content;
    files.set(path, f);
    log.push({ path, deleted: false });
    return f;
  }
  /** Remove a file as if another writer had deleted it. */
  function drop(path: string) { const f = files.get(path); files.delete(path); if (f) log.push({ path, deleted: true }); deletedIds.set(path, f?.id ?? ''); }
  const deletedIds = new Map<string, string>();
  const feedItem = (path: string, deleted: boolean) => {
    const name = path.split('/').pop()!; const dir = path.split('/').slice(0, -1).join('/');
    if (deleted) return { id: deletedIds.get(path) ?? '', name, deleted: {} };
    const f = files.get(path)!;
    return { ...item(name, f), ...(state.omitParentPath ? {} : { parentReference: { path: `/drives/drive-1/root:/${dir}` } }) };
  };
  const dirExists = (dir: string) => dir === '' || [...files.keys()].some((k) => k.startsWith(dir + '/'));

  const fetchFn: typeof fetch = async (input, init) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
    state.requests.push({ method, path: decodeURIComponent(u.pathname), query: u.search, headers });
    if (state.throttleNext > 0) { state.throttleNext--; return new Response('{}', { status: 429, headers: { 'Retry-After': '1' } }); }

    const p = u.pathname.replace(/^\/v1\.0/, '');
    if (/^\/sites\/[^/]+:\/sites\/\w+$/.test(p)) return json(200, { id: 'site-1' });
    if (/^\/sites\/[^/]+\/drives$/.test(p)) return json(200, { value: [{ id: 'drive-0', name: 'Documents' }, { id: 'drive-1', name: library }] });

    if (p === '/drives/drive-1/root/delta') {
      const token = u.searchParams.get('token');
      const since = token === null ? 0 : Number(token);
      const latest = new Map<string, boolean>();
      if (token === null) for (const k of files.keys()) latest.set(k, false);
      else for (const e of log.slice(since)) latest.set(e.path, e.deleted);
      return json(200, { value: [...latest].map(([path, deleted]) => feedItem(path, deleted)), '@odata.deltaLink': `${u.origin}/v1.0/drives/drive-1/root/delta?token=${log.length}` });
    }
    const m = /^\/drives\/drive-1\/root:\/(.+?)(?::\/(content|children))?$/.exec(p);
    if (!m) return err(400, 'unsupported');
    const path = m[1]!.split('/').map(decodeURIComponent).join('/');
    const kind = m[2];

    if (kind === 'children') {
      if (!dirExists(path)) return err(404, 'itemNotFound');
      const names = new Map<string, DFile | undefined>();
      for (const [k, f] of files) {
        if (!k.startsWith(path + '/')) continue;
        const rest = k.slice(path.length + 1).split('/');
        names.set(rest[0]!, rest.length === 1 ? f : undefined);
      }
      const all = [...names].sort(([a], [b]) => a.localeCompare(b)).map(([n, f]) => item(n, f));
      const skip = Number(u.searchParams.get('skip') ?? 0);
      const page = all.slice(skip, skip + state.pageSize);
      const next = skip + state.pageSize < all.length ? { '@odata.nextLink': `${u.origin}${u.pathname}?skip=${skip + state.pageSize}` } : {};
      return json(200, { value: page, ...next });
    }

    if (method === 'PUT' && kind === 'content') {
      const old = files.get(path);
      const ifMatch = headers['if-match'];
      if (ifMatch && (!old || etag(old) !== ifMatch)) return err(412, 'notAllowed');
      if (old && u.searchParams.get('@microsoft.graph.conflictBehavior') === 'fail') return err(409, 'nameAlreadyExists');
      const body = init?.body as string | ArrayBuffer;
      const f = put(path, body);
      return json(old ? 200 : 201, item(path.split('/').pop()!, f));
    }
    const f = files.get(path);
    if (!f) return err(404, 'itemNotFound');
    if (kind === 'content') {
      const want = headers['accept'] ?? '';
      void want;
      return f.bytes && f.text === undefined ? new Response(f.bytes.slice(0)) : new Response(f.text ?? '', { headers: { 'Content-Type': 'text/plain' } });
    }
    return json(200, item(path.split('/').pop()!, f));
  }
  ;
  return { fetchFn, files, put, drop, state, etagOf: (path: string) => (files.get(path) ? etag(files.get(path)!) : undefined) };
}
