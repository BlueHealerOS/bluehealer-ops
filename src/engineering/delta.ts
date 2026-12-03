// Change detection for the cloud source. The library's change feed (Graph "delta") is read from the drive root and the
// items that belong to the open bundle are matched to bundle-relative paths. The first call only sets the baseline.
// Changes this tab wrote itself are ignored by comparing eTags with what GraphFS last saw.
//
// Claude (through a connector or a synced folder) and the signed-in person act as the same Graph identity, so "who" cannot be
// told apart. A change is therefore reported as "outside this tab", never as a named author.
import type { GraphClient } from '../graph/client';
import { resolveLibrary, type GraphFS } from './graphfs';

interface DeltaItem { id?: string; name?: string; eTag?: string; deleted?: unknown; folder?: unknown; parentReference?: { path?: string } }
interface DeltaPage { value: DeltaItem[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string }

/** Files whose change means the bundle should be loaded again. */
export const WATCHED = /^(manifest\.json|graph\.json)$|^(trace|review)\/[^/]+$|\.glb$/;

const SELECT = '$select=name,id,eTag,file,folder,parentReference,deleted';

export class DeltaWatcher {
  private link: string | undefined;
  constructor(private client: GraphClient, private fs: GraphFS) {}

  /** The bundle-relative paths changed outside this tab since the last call. The first call returns [] (baseline). */
  async poll(): Promise<string[]> {
    const o = this.fs.options;
    const drive = await resolveLibrary(this.client, o, o.libraryName);
    const first = !this.link;
    let next: string | undefined = this.link ?? `/drives/${drive}/root/delta?${SELECT}`;
    let link: string | undefined;
    const items: DeltaItem[] = [];
    for (let pages = 0; next && pages < 50; pages++) {
      const p: DeltaPage = await this.client.request<DeltaPage>('GET', next, { maxRetries: 1 });
      items.push(...(p.value ?? []));
      next = p['@odata.nextLink'];
      if (p['@odata.deltaLink']) link = p['@odata.deltaLink'];
    }
    if (link) this.link = link;
    if (first) return [];
    const prefix = `bundles/${o.bundle}/`;
    const changed = new Set<string>();
    for (const it of items) {
      if (it.folder) continue;
      const rel = this.relative(it, prefix);
      if (!rel || !WATCHED.test(rel)) continue;
      if (!it.deleted && it.eTag && it.eTag === this.fs.etagOf(rel)) continue; // our own write, or already loaded
      changed.add(rel);
    }
    return [...changed].sort();
  }

  /** Prefer the parent path the feed carries; fall back to the ids this tab has seen. */
  private relative(it: DeltaItem, prefix: string): string | undefined {
    const parent = it.parentReference?.path;
    if (parent && it.name) {
      const i = parent.indexOf('root:');
      if (i >= 0) {
        const full = `${parent.slice(i + 5).replace(/^\//, '')}/${it.name}`.replace(/^\//, '');
        return full.startsWith(prefix) ? full.slice(prefix.length) : undefined;
      }
    }
    return it.id ? this.fs.pathOfId(it.id) : undefined;
  }
}
