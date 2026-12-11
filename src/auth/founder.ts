import type { Founder } from '../domain/types';
import type { Account } from './types';

/**
 * Which founder is signed in, taken from the account itself: the first word of the display name, or the start of the address before the @.
 * No address or name is stored in the code. An account that matches neither returns null and the app falls back to the remembered choice.
 */
export function founderFromAccount(a: Pick<Account, 'name' | 'username'>): Founder | null {
  const first = a.name.trim().split(/[\s,]+/)[0]?.toLowerCase() ?? '';
  const local = a.username.trim().toLowerCase().split('@')[0] ?? '';
  for (const f of ['Santiago', 'Jay'] as const) {
    const k = f.toLowerCase();
    if (first === k || local === k || local.startsWith(`${k}.`) || local.startsWith(`${k}_`)) return f;
  }
  return null;
}
