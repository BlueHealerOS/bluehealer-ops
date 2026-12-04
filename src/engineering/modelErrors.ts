import { GraphError } from '../graph/client';

/** A message a reviewer can act on when a model file cannot be read. Never includes a site, drive or item identifier. */
export function modelReadMessage(path: string, e: Error): string {
  if (e instanceof GraphError) {
    if (e.status === 403) return `You do not have access to ${path} in the company library (403). Ask the owner to check your membership of the library and the app's grant on the site.`;
    if (e.status === 401) return `Your sign-in has expired (401), so ${path} could not be read. Sign in again and reload.`;
    if (e.status === 404) return notFound(path);
    if (e.status === 429 || e.status === 503 || e.status === 504) return `The company library is busy (${e.status}), so ${path} could not be read after several tries. Wait a minute and reload.`;
  }
  if (/not found|could not be found|NotFoundError/i.test(e.message)) return notFound(path);
  return `The model ${path} could not be read: ${e.message}`;
}

const notFound = (path: string) => `The model file ${path} is listed in manifest.json but is not in the bundle folder. Add the file or regenerate the bundle.`;
