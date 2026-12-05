// The salt and the person keys (intake loop S5). The salt lives in the Settings row `dedupeSalt`, is created once by a founder and is never replaced:
// a new salt would orphan every key already written. Person keys are derived from addresses and written to CRM People.EmailKeys by the app only.
import type { OpsStore } from '../graph/store';
import { emailKey, personEmailKeys, randomSalt, SALT_RE, urlKey } from '../domain/dedupeKey';
import type { ParsedProposals } from '../domain/proposal';
import { isStub } from '../domain/proposal';
import { parseKeyList } from '../reminders/rules';

export const SALT_KEY = 'dedupeSalt';
interface SettingRow { id: number; Key?: string; ValueJson?: string }

export async function loadSalt(store: OpsStore): Promise<string | undefined> {
  const rows = await store.items<SettingRow>('Settings', { filter: `fields/Key eq '${SALT_KEY}'` });
  const v = rows[0]?.ValueJson?.trim();
  return v && SALT_RE.test(v) ? v : undefined;
}

/** Creates the salt unless a row already exists. Never overwrites, even an unreadable value: that is left to a founder to look at. */
export async function createSalt(store: OpsStore, random: () => string = randomSalt): Promise<{ created: boolean }> {
  const rows = await store.items<SettingRow>('Settings', { filter: `fields/Key eq '${SALT_KEY}'` });
  if (rows.length) return { created: false };
  await store.create('Settings', { Title: SALT_KEY, Key: SALT_KEY, ValueJson: random(), Scope: 'global' });
  return { created: true };
}

interface PersonRow { id: number; Email?: string; OtherEmails?: string; EmailKeys?: string }
export interface KeySyncReport { people: number; updated: number; failed: number }

/**
 * Adds the keys of every address to CRM People.EmailKeys. Existing keys are kept, so an address that was removed still suppresses; a person whose
 * stored keys already cover their addresses is not written. Nothing else on the person is touched.
 */
export async function syncPersonKeys(store: OpsStore, salt: string): Promise<KeySyncReport> {
  if (!(await store.hasColumn('CRM People', 'EmailKeys'))) return { people: 0, updated: 0, failed: 0 };
  const people = await store.items<PersonRow>('CRM People');
  const updates: { id: number; fields: Record<string, unknown> }[] = [];
  for (const p of people) {
    const have = parseKeyList(p.EmailKeys);
    const want = await personEmailKeys(p, salt);
    const merged = [...new Set([...have, ...want])].sort();
    if (merged.length === have.length) continue;
    const text = merged.join(' ');
    if (text.length > 2000) continue; // the column limit; the oldest keys would be lost, so leave it for a founder to look at
    updates.push({ id: p.id, fields: { EmailKeys: text } });
  }
  const ok = updates.length ? await store.updateMany('CRM People', updates) : 0;
  return { people: people.length, updated: ok, failed: updates.length - ok };
}

/** The keys of every known person. Read from EmailKeys only: no address is read. */
export async function knownPersonKeys(store: OpsStore): Promise<Set<string>> {
  if (!(await store.hasColumn('CRM People', 'EmailKeys'))) return new Set();
  const people = await store.items<{ id: number; EmailKeys?: string }>('CRM People');
  return new Set(people.flatMap((p) => parseKeyList(p.EmailKeys)));
}

/**
 * The app is the authority for keys (section 4.4). A candidate's key is always recomputed from its address, replacing whatever the routine wrote.
 * Any other full proposal without a key gets one from its first link, when it has one. A key the routine supplied for those is kept: the app cannot
 * recompute it, and a wrong one costs noise, never a wrong write. Without a salt nothing is computed.
 */
export async function withKeys(file: ParsedProposals, salt: string | undefined): Promise<ParsedProposals> {
  if (!salt) return file;
  const proposals = await Promise.all(file.proposals.map(async (p) => {
    if (isStub(p)) return p;
    if (p.type === 'CRM candidate' && p.candidate) { const k = await emailKey(p.candidate.email, salt); return k ? { ...p, dedupeKey: k } : p; }
    if (!p.dedupeKey && p.links?.[0]) { const k = await urlKey(p.links[0], salt); return k ? { ...p, dedupeKey: k } : p; }
    return p;
  }));
  return { ...file, proposals };
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"')]+/i;
/** The key of the first web address in a captured item, so rejecting or parking it also suppresses the same link later. Blank when there is none or no salt. */
export async function captureKey(store: OpsStore, raw: string | undefined): Promise<string | undefined> {
  const url = URL_IN_TEXT.exec(raw ?? '')?.[0];
  if (!url) return undefined;
  const salt = await loadSalt(store);
  return salt ? urlKey(url, salt) : undefined;
}
