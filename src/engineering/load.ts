import type { BundleFS } from './fs';
import { parseFrontMatter } from './frontmatter';
import { BundleError, checkVersion, validateAgainst } from './validate';
import type { Bundle, Graph, Manifest, ReviewItem, TraceItem, TraceMeta } from './types';

const parseJson = (text: string, where: string): unknown => {
  try { return JSON.parse(text); } catch { throw new BundleError(`${where} is not valid JSON.`); }
};

/** Version problems in the manifest stop the load; a single bad review, trace or graph file is reported and skipped. */
export async function loadBundle(fs: BundleFS): Promise<Bundle> {
  let manifestText: string;
  try { manifestText = await fs.readText('manifest.json'); } catch { throw new BundleError('This folder has no manifest.json. Open a bundle folder.'); }
  const manifestRaw = parseJson(manifestText, 'manifest.json');
  checkVersion('manifest', manifestRaw, 'manifest.json');
  const manifest = validateAgainst<Manifest>('manifest', manifestRaw, 'manifest.json');
  const problems: string[] = [];

  let graph: Graph | null = null;
  // A bundle that lists a GLB display model may have no graph.json (a models-only bundle): that is not a problem.
  // A graph.json that is present but invalid is always reported, and a bundle without models still reports a missing graph.
  const modelsOnlyOk = manifest.files.some((f) => f.kind === 'model' && f.path.endsWith('.glb'));
  let graphText: string | null = null;
  try { graphText = await fs.readText('graph.json'); }
  catch (e) { if (!modelsOnlyOk) problems.push((e as Error).message); }
  if (graphText !== null) {
    try {
      const g = parseJson(graphText, 'graph.json');
      checkVersion('graph', g, 'graph.json');
      graph = validateAgainst<Graph>('graph', g, 'graph.json');
    } catch (e) { problems.push((e as Error).message); }
  }

  // The 96 trace files and the review items are read in parallel (the Graph client keeps four requests in flight).
  // Results are assembled in listing order so the output and the problem list match a sequential read.
  const [traceNames, reviewNames] = await Promise.all([fs.list('trace'), fs.list('review')]);
  const [traceRes, reviewRes] = await Promise.all([
    Promise.all(traceNames.filter((n) => n.endsWith('.md')).map(async (name): Promise<{ item?: TraceItem; problem?: string }> => {
      const where = `trace/${name}`;
      try {
        const { meta, body } = parseFrontMatter(await fs.readText(where));
        return { item: { ...validateAgainst<TraceMeta>('trace', meta, where), body, file: where } };
      } catch (e) { return { problem: (e as Error).message }; }
    })),
    Promise.all(reviewNames.filter((n) => /^R-\d+\.json$/.test(n)).map(async (name): Promise<{ item?: ReviewItem; problem?: string }> => {
      const where = `review/${name}`;
      try {
        const r = parseJson(await fs.readText(where), where);
        checkVersion('review', r, where);
        return { item: validateAgainst<ReviewItem>('review', r, where) };
      } catch (e) { return { problem: (e as Error).message }; }
    })),
  ]);
  const trace = traceRes.flatMap((r) => (r.item ? [r.item] : []));
  const reviews = reviewRes.flatMap((r) => (r.item ? [r.item] : []));
  problems.push(...traceRes.flatMap((r) => (r.problem ? [r.problem] : [])), ...reviewRes.flatMap((r) => (r.problem ? [r.problem] : [])));
  reviews.sort((a, b) => a.id.localeCompare(b.id));
  return { manifest, graph, trace, reviews, problems };
}

export const modelFiles = (b: Bundle) => b.manifest.files.filter((f) => f.kind === 'model' && f.path.endsWith('.glb')).map((f) => f.path);

/** STEP files listed in the manifest (any kind). The browser cannot show them; a GLB display mesh is needed. */
export const stepFiles = (b: Bundle) => b.manifest.files.filter((f) => /\.(step|stp)$/i.test(f.path)).map((f) => f.path);

/** Cheap signature of the files the tab watches. A change means "reload the bundle". */
export async function watchSignature(fs: BundleFS): Promise<string> {
  const names = (await fs.list('review')).filter((n) => /^R-\d+\.json$/.test(n));
  const stamps = await Promise.all([...names.map((n) => `review/${n}`), 'manifest.json', 'graph.json'].map(async (p) => `${p}:${await fs.lastModified(p)}`));
  return stamps.join('|');
}
