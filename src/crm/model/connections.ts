// MutualConnectionsNote helpers (D34). One line per connection, "Name: short note". Pure.
import { normalizeName } from './dedupe.ts';

/** The note without lines about the named person (matched on the words before the first colon). `removed` counts the lines taken out. */
export function dropNoteLinesFor(note: string | undefined, names: string[]): { note: string | undefined; removed: number } {
  const keys = new Set(names.map(normalizeName).filter(Boolean));
  const kept: string[] = [];
  let removed = 0;
  for (const line of (note ?? '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0 && keys.has(normalizeName(line.slice(0, i)))) removed++;
    else if (line.trim()) kept.push(line.trim());
  }
  return { note: kept.length ? kept.join('\n') : undefined, removed };
}

/** The ways a person can be named in other people's notes: Title, first and last name, and the name they go by with their last name. */
export function nameVariants(p: { name: string; firstName?: string; lastName?: string; goesBy?: string }): string[] {
  const out = [p.name];
  if (p.firstName && p.lastName) out.push(`${p.firstName} ${p.lastName}`);
  if (p.goesBy && p.lastName) out.push(`${p.goesBy} ${p.lastName}`);
  return out;
}
