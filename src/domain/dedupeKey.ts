// Dedupe keys (docs/intake-loop/STAGE0-REPORT.md section 4). A key stands for a normalized value and never holds it:
// `<prefix>:<first 32 hex characters of SHA-256(salt + "|" + normalized value)>`. Prefixes: u web link, e email, n name and organization, o organization.
import { normalizeDomain, normalizeEmail, normalizeName } from '../crm/model/dedupe';

export type KeyPrefix = 'u' | 'e' | 'n' | 'o';
export const KEY_RE = /^[ueno]:[0-9a-f]{32}$/;
/** Same patterns as config/crm-ranking.json, so a placeholder address never becomes a key that matches other placeholders. */
const PLACEHOLDER = { placeholderEmailPatterns: ['^(noreply|no-reply|unknown|none|tbd|placeholder)@', '^(n/a|na|none|-)$'] };

export async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function makeKey(prefix: KeyPrefix, normalized: string, salt: string): Promise<string> {
  return `${prefix}:${(await sha256Hex(`${salt}|${normalized}`)).slice(0, 32)}`;
}

const TRACKING = /^(utm_.*|fbclid|gclid|mc_eid|igshid)$/i;
/** Hosts whose first path segment is a person or account handle: the key keeps the host and the handle only. */
const PROFILE_HOSTS: Record<string, string> = { 'linkedin.com': 'in', 'x.com': '', 'twitter.com': '', 'github.com': '' };

/** Lowercase host without `www.`, no fragment, no tracking parameters, no trailing slash. Profile pages keep host and handle only. */
export function normalizeUrl(raw: string | undefined): string | undefined {
  let u: URL;
  try { u = new URL((raw ?? '').trim()); } catch { return undefined; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!host.includes('.')) return undefined;
  const segs = u.pathname.split('/').filter(Boolean);
  if (host in PROFILE_HOSTS) {
    const lead = PROFILE_HOSTS[host]!;
    const handle = lead ? (segs[0]?.toLowerCase() === lead ? segs[1] : undefined) : segs[0];
    if (handle) return `${host}/${lead ? `${lead}/` : ''}${handle.toLowerCase()}`;
  }
  const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const query = keep.length ? `?${keep.map(([k, v]) => `${k}=${v}`).join('&')}` : '';
  return `${host}${segs.length ? `/${segs.join('/')}` : ''}${query}`;
}

export const urlKey = async (url: string | undefined, salt: string) => { const n = normalizeUrl(url); return n ? makeKey('u', n, salt) : undefined; };
export const emailKey = async (email: string | undefined, salt: string) => { const n = normalizeEmail(email, PLACEHOLDER); return n ? makeKey('e', n, salt) : undefined; };
export const orgKey = async (domainOrName: string | undefined, salt: string) => {
  const d = normalizeDomain(domainOrName);
  const n = d && d.includes('.') ? d : normalizeName(domainOrName ?? '');
  return n ? makeKey('o', n, salt) : undefined;
};
export const nameKey = async (name: string, orgDomain: string | undefined, salt: string) => {
  const n = normalizeName(name);
  return n ? makeKey('n', `${n}|${normalizeDomain(orgDomain) ?? ''}`, salt) : undefined;
};

/** Every address of a person (Email plus the lines of OtherEmails) as keys. */
export async function personEmailKeys(p: { Email?: string; OtherEmails?: string }, salt: string): Promise<string[]> {
  const out = new Set<string>();
  for (const raw of [p.Email, ...(p.OtherEmails ?? '').split(/[\r\n;,]+/)]) { const k = await emailKey(raw, salt); if (k) out.add(k); }
  return [...out].sort();
}

/** A salt is hexadecimal, at least 32 characters. */
export const SALT_RE = /^[0-9a-f]{32,128}$/;
export function randomSalt(bytes = 32): string {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
