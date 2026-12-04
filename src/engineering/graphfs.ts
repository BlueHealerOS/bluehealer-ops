// A BundleFS over the company document library, reached only through the app's shared Graph client (the single allowed
// network route for the Engineering workspace). Files live under bundles/<bundle>/ in the library.
//
// Write rules (settled by the spike, docs/engineering/graph-spike.md):
//  - a file this tab has read or listed is replaced only with If-Match <eTag>; a mismatch (412) is a ConflictError;
//  - a file this tab has not seen is created with conflictBehavior=fail; an existing file (409) is a ConflictError;
//  - If-None-Match: * is never used, because the service ignores it and would overwrite silently.
import { GraphError, type GraphClient } from '../graph/client';
import type { BundleFS } from './fs';

/** A write was refused because the file changed, or already exists, since this tab last saw it. Nothing was written. */
export class ConflictError extends Error {
  constructor(public path: string) { super(`${path} changed since it was loaded.`); this.name = 'ConflictError'; }
}

export interface LibrarySite { siteHostname: string; sitePath: string }
export interface GraphFSOptions extends LibrarySite { client: GraphClient; libraryName: string; bundle: string }

const SELECT = '$select=id,name,eTag,lastModifiedDateTime,file,folder';
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
const clean = (path: string) => {
  const ps = path.split('/').filter(Boolean);
  if (ps.some((p) => p === '..' || p === '.')) throw new Error(`invalid path: ${path}`);
  return ps.join('/');
};

interface Item { id?: string; name?: string; eTag?: string; lastModifiedDateTime?: string; folder?: unknown; file?: unknown }
interface Meta { etag?: string; id?: string; modified: number | null }

const drives = new WeakMap<GraphClient, Map<string, Promise<string>>>();
/** The drive id of a library, found by name. One lookup per client, site and library. */
export function resolveLibrary(client: GraphClient, site: LibrarySite, libraryName: string): Promise<string> {
  const key = `${site.siteHostname}${site.sitePath}|${libraryName}`;
  let byKey = drives.get(client);
  if (!byKey) { byKey = new Map(); drives.set(client, byKey); }
  let p = byKey.get(key);
  if (!p) {
    p = (async () => {
      const s = await client.request<{ id: string }>('GET', `/sites/${site.siteHostname}:${site.sitePath}?$select=id`, { maxRetries: 1 });
      const ds = await client.getAll<{ id: string; name: string }>(`/sites/${s.id}/drives?$select=id,name`, { maxRetries: 1 });
      const d = ds.find((x) => x.name === libraryName);
      if (!d) throw new Error(`The library "${libraryName}" was not found.`);
      return d.id;
    })().catch((e) => { byKey!.delete(key); throw e; });
    byKey.set(key, p);
  }
  return p;
}

/** The bundles in the library: the folders directly under bundles/. A missing bundles folder is an empty library. */
export async function listBundles(client: GraphClient, site: LibrarySite, libraryName: string): Promise<string[]> {
  const drive = await resolveLibrary(client, site, libraryName);
  try {
    const items = await client.getAll<Item>(`/drives/${drive}/root:/bundles:/children?${SELECT}&$top=200`, { maxRetries: 1 });
    return items.filter((i) => i.folder && i.name && !i.name.startsWith('.')).map((i) => i.name!).sort();
  } catch (e) { if (e instanceof GraphError && e.status === 404) return []; throw e; }
}

/** Retries for a model file read (throttling or a transient 503 or 504); other reads keep one. */
export const BYTES_RETRIES = 3;

export class GraphFS implements BundleFS {
  readonly name: string;
  readonly writable = true;
  private meta = new Map<string, Meta>();
  private text = new Map<string, { etag: string; value: string }>();
  private bytes = new Map<string, { etag: string; value: ArrayBuffer }>();

  constructor(private o: GraphFSOptions) { this.name = o.bundle; }

  private full(path: string) { return clean(`bundles/${this.o.bundle}/${path}`); }
  private async itemUrl(path: string) { return `/drives/${await resolveLibrary(this.o.client, this.o, this.o.libraryName)}/root:/${enc(this.full(path))}`; }
  /** One retry on throttling (the client honours Retry-After); the client's larger default stays for other callers. */
  private req<T>(method: string, url: string, opts: Parameters<GraphClient['request']>[2] = {}) {
    return this.o.client.request<T>(method, url, { maxRetries: 1, ...opts });
  }
  private note(path: string, it: Item) {
    this.meta.set(clean(path), { etag: it.eTag, id: it.id, modified: it.lastModifiedDateTime ? Date.parse(it.lastModifiedDateTime) : null });
  }
  private isNotFound(e: unknown) { return e instanceof GraphError && e.status === 404; }

  /** The eTag this tab last saw for a path inside the bundle (from a listing, a read or its own write). */
  etagOf(path: string): string | undefined { return this.meta.get(clean(path))?.etag; }
  /** The bundle-relative path of an item this tab has seen, by item id. Used when a change feed omits the parent path. */
  pathOfId(id: string): string | undefined { for (const [p, m] of this.meta) if (m.id === id) return p; return undefined; }
  get options(): GraphFSOptions { return this.o; }

  /** Forget what was learned about eTags so the next read asks again. Cached contents stay, keyed by eTag. */
  refresh() { this.meta.clear(); }

  async list(dir: string): Promise<string[]> {
    const base = clean(dir);
    let items: Item[];
    try { items = await this.o.client.getAll<Item>(`${await this.itemUrl(dir)}:/children?${SELECT}&$top=200`, { maxRetries: 1 }); }
    catch (e) { if (this.isNotFound(e)) return []; throw e; }
    const out: string[] = [];
    for (const it of items) {
      if (!it.name || it.name.startsWith('.')) continue;
      out.push(it.name);
      if (it.file) this.note(base ? `${base}/${it.name}` : it.name, it);
    }
    return out.sort();
  }

  private async metaFor(path: string, maxRetries = 1): Promise<Meta> {
    const k = clean(path);
    const known = this.meta.get(k);
    if (known) return known;
    try { this.note(k, await this.req<Item>('GET', `${await this.itemUrl(path)}?${SELECT}`, { maxRetries })); }
    catch (e) { if (this.isNotFound(e)) throw new Error(`not found: ${path}`, { cause: e }); throw e; }
    return this.meta.get(k)!;
  }

  async readText(path: string): Promise<string> {
    const k = clean(path); const m = await this.metaFor(path);
    const hit = this.text.get(k);
    if (hit && m.etag && hit.etag === m.etag) return hit.value;
    const value = await this.req<string>('GET', `${await this.itemUrl(path)}:/content`, { responseType: 'text' });
    if (m.etag) this.text.set(k, { etag: m.etag, value });
    return value;
  }

  async readBytes(path: string): Promise<ArrayBuffer> {
    const k = clean(path); const m = await this.metaFor(path, BYTES_RETRIES);
    const hit = this.bytes.get(k);
    if (hit && m.etag && hit.etag === m.etag) return hit.value;
    // Model files are larger than the JSON files and are read once per open, so they get a larger retry budget. The client
    // honours Retry-After and otherwise backs off exponentially (0.5 s, 1 s, 2 s) with jitter.
    const value = await this.req<ArrayBuffer>('GET', `${await this.itemUrl(path)}:/content`, { responseType: 'arrayBuffer', maxRetries: BYTES_RETRIES });
    if (m.etag) this.bytes.set(k, { etag: m.etag, value });
    return value;
  }

  async lastModified(path: string): Promise<number | null> {
    try { this.note(clean(path), await this.req<Item>('GET', `${await this.itemUrl(path)}?${SELECT}`)); }
    catch (e) { if (this.isNotFound(e)) return null; throw e; }
    return this.meta.get(clean(path))?.modified ?? null;
  }

  async writeText(path: string, text: string): Promise<void> {
    const k = clean(path); const known = this.meta.get(k)?.etag;
    const url = `${await this.itemUrl(path)}:/content${known ? '' : '?@microsoft.graph.conflictBehavior=fail'}`;
    try {
      const res = await this.req<Item>('PUT', url, { rawBody: text, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(known ? { 'If-Match': known } : {}) } });
      this.note(k, res);
      if (res.eTag) this.text.set(k, { etag: res.eTag, value: text });
      this.bytes.delete(k);
    } catch (e) {
      if (e instanceof GraphError && (e.status === 412 || e.status === 409 || (known && e.status === 404))) throw new ConflictError(k);
      throw e;
    }
  }
}
