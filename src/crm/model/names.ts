// Pure name helpers for the person card (D34). No framework, network or storage.
export interface NameParts { honorific?: string; firstName?: string; middleName?: string; lastName?: string; suffix?: string; goesBy?: string }

const clean = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');

/**
 * The stored display name (Title) built from name parts: the name used in greetings (GoesBy) when set, otherwise the first name,
 * then the last name. A last name is kept whole, so two surnames are never split. Returns undefined when there is neither a first
 * nor a last name, so records without parts (for example hub imports) keep their Title.
 */
export function displayName(p: NameParts): string | undefined {
  const first = clean(p.firstName), last = clean(p.lastName);
  if (!first && !last) return undefined;
  const given = clean(p.goesBy) || first;
  return [given, last].filter(Boolean).join(' ');
}

/** "first" is the name used in greetings. "formal" is the honorific and last name when both exist, otherwise the full display name. */
export function greeting(p: NameParts & { name?: string }, style: 'formal' | 'first'): string {
  const full = displayName(p) ?? clean(p.name);
  if (style === 'first') return clean(p.goesBy) || clean(p.firstName) || full.split(' ')[0] || '';
  const hon = clean(p.honorific), last = clean(p.lastName);
  return hon && last ? `${hon} ${last}` : full;
}

const HONORIFICS = new Set(['dr', 'prof', 'professor', 'mr', 'mrs', 'ms', 'mx', 'sir', 'dame']);
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);
const bare = (t: string) => t.replace(/[.,]/g, '').toLowerCase();

/**
 * A suggested split of one name box, shown to the founder for confirmation and never applied silently. A leading honorific and a
 * trailing suffix are recognised. "Last, First" is reordered. The first word is the first name and everything after it is the last
 * name, because a middle name cannot be told from a second surname.
 */
export function splitName(text: string): NameParts {
  let t = clean(text);
  const out: NameParts = {};
  const comma = t.split(',').map((x) => x.trim()).filter(Boolean);
  if (comma.length === 2 && !SUFFIXES.has(bare(comma[1]!))) t = `${comma[1]} ${comma[0]}`;
  else if (comma.length === 2) t = `${comma[0]} ${comma[1]}`;
  let words = t.split(' ').filter(Boolean);
  if (words.length > 1 && HONORIFICS.has(bare(words[0]!))) { out.honorific = words[0]!; words = words.slice(1); }
  if (words.length > 1 && SUFFIXES.has(bare(words.at(-1)!))) { out.suffix = words.at(-1)!; words = words.slice(0, -1); }
  if (words[0]) out.firstName = words[0];
  if (words.length > 1) out.lastName = words.slice(1).join(' ');
  return out;
}
