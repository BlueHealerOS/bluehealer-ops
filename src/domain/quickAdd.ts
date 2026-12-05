// One-line card entry (docs/PLAN-v2.md section 7). Pure: no network, no clock. The caller passes today's date in America/New_York.
//
//   Reply to Avery @jay #fundraising fri      owner, workstream and a due date
//   Chase quote wait:"Example Vendor"         opens the Waiting dialog with who filled in
//   Prepare slides !decision                  a Decision card
//
// Anything that is not recognised stays in the title. Nothing here blocks saving: a card without a workstream is saved and lands in Needs attention.
import { addDays, mondayOf, weekdayOf } from './time';

export type Owner = 'Santiago' | 'Jay' | 'Both';
export type TokenKind = 'owner' | 'workstream' | 'due' | 'kind' | 'wait';

export interface QuickAddContext {
  /** Today in America/New_York, YYYY-MM-DD. */
  today: string;
  founder: 'Santiago' | 'Jay';
  /** Active workstreams (Labels facet Workstream). */
  workstreams: readonly { id: number; name: string }[];
  /** CRM people, for the "make this a reminder" offer. Optional. */
  people?: readonly { id: number; name: string }[];
}

export interface Chip {
  kind: TokenKind | 'warning' | 'reminder';
  label: string;
}

export interface QuickAddResult {
  /** False when there is nothing to save (an empty title). */
  ok: boolean;
  title: string;
  owner: Owner;
  workstream?: { id: number; name: string };
  due?: string;
  kind: 'Task' | 'Decision';
  /** Who the card waits on, when `wait:` was used. The Waiting dialog asks for the rest. */
  wait?: { who: string };
  /** The line names a person and has no action word: offer a reminder on that person instead of a card. */
  reminder?: { person: { id: number; name: string } };
  chips: Chip[];
}

export const TITLE_MAX = 250;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
/** Action words: a line with one of these is a card, not a reminder. English only. */
export const VERBS = new Set([
  'add', 'arrange', 'ask', 'book', 'build', 'buy', 'call', 'chase', 'check', 'complete', 'confirm', 'create', 'discuss', 'draft', 'email', 'file',
  'find', 'finish', 'fix', 'follow', 'get', 'invite', 'make', 'meet', 'order', 'organise', 'organize', 'pay', 'plan', 'post', 'prepare', 'publish',
  'read', 'remove', 'renew', 'reply', 'respond', 'review', 'schedule', 'send', 'set', 'share', 'ship', 'sign', 'submit', 'talk', 'test', 'thank',
  'update', 'write',
]);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const pad = (n: number) => String(n).padStart(2, '0');
const validYmd = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** Add working days (Monday to Friday). Holidays are not known here. */
export function addWorkingDays(from: string, n: number): string {
  let d = from;
  for (let left = n; left > 0;) {
    d = addDays(d, 1);
    const w = weekdayOf(d);
    if (w !== 0 && w !== 6) left--;
  }
  return d;
}

/** Month and day without a year: the next time that day comes round (today counts). */
function nextOccurrence(today: string, month: number, day: number): string | undefined {
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1]) {
    if (!validYmd(year, month, day)) continue;
    const d = `${year}-${pad(month)}-${pad(day)}`;
    if (d >= today) return d;
  }
  return undefined;
}

/** First working day of a month, in the next year if this year's has passed. */
function firstWorkingDayOf(today: string, month: number): string {
  const y = Number(today.slice(0, 4));
  for (const year of [y, y + 1]) {
    let d = `${year}-${pad(month)}-01`;
    while (weekdayOf(d) === 0 || weekdayOf(d) === 6) d = addDays(d, 1);
    if (d > today) return d;
  }
  return `${y + 1}-${pad(month)}-01`;
}

const monthIndex = (w: string): number => {
  const s = w.toLowerCase();
  const i = MONTH_FULL.indexOf(s);
  if (i >= 0) return i + 1;
  const j = MONTHS.indexOf(s === 'sept' ? 'sep' : s);
  return j >= 0 ? j + 1 : 0;
};

const FMT = new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dueLabel = (d: string) => FMT.format(new Date(`${d}T12:00:00Z`));

/** Try to read a due date at word `i`. Returns the date and how many words it used. */
function readDate(words: string[], i: number, today: string): { date: string; used: number } | undefined {
  const w = words[i]!;
  const lw = w.toLowerCase().replace(/[.,;]+$/, '');
  const next = words[i + 1]?.toLowerCase().replace(/[.,;]+$/, '');
  const after = words[i + 2]?.toLowerCase().replace(/[.,;]+$/, '');
  if (lw === 'today') return { date: today, used: 1 };
  if (lw === 'tomorrow') return { date: addDays(today, 1), used: 1 };
  if (lw === 'next' && next === 'week') return { date: addDays(mondayOf(today), 7), used: 2 };
  if (lw === 'in' && next && /^\d{1,3}$/.test(next) && (after === 'day' || after === 'days') && Number(next) >= 1) return { date: addDays(today, Number(next)), used: 3 };
  if (lw === 'in' && next && monthIndex(next) > 0 && MONTH_FULL.includes(next)) return { date: firstWorkingDayOf(today, monthIndex(next)), used: 2 };
  const m = monthIndex(lw);
  if (m > 0 && next && /^\d{1,2}$/.test(next)) {
    const d = nextOccurrence(today, m, Number(next));
    if (d) return { date: d, used: 2 };
  }
  const md = lw.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (md) {
    const d = nextOccurrence(today, Number(md[1]), Number(md[2]));
    if (d) return { date: d, used: 1 };
  }
  const iso = lw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso && validYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return { date: lw, used: 1 };
  if (lw in WEEKDAYS && !(i === 0 && words.length > 1)) { // a weekday as the first word is more likely a title than a date
    const diff = (WEEKDAYS[lw]! - weekdayOf(today) + 7) % 7 || 7; // the next such day, strictly after today
    return { date: addDays(today, diff), used: 1 };
  }
  return undefined;
}

/**
 * @param ignore token kinds a person removed with a chip; their words stay in the title
 */
export function parseQuickAdd(line: string, ctx: QuickAddContext, ignore: ReadonlySet<TokenKind> = new Set()): QuickAddResult {
  const chips: Chip[] = [];
  let text = line;
  let wait: QuickAddResult['wait'];
  if (!ignore.has('wait')) {
    const m = text.match(/(^|\s)wait:(?:"([^"]+)"|(\S+))/i);
    if (m) {
      wait = { who: (m[2] ?? m[3] ?? '').trim() };
      text = text.replace(m[0], ' ');
    }
  }
  const words = text.split(/\s+/).filter(Boolean);
  const used = new Set<number>();
  const owners = new Set<Owner>();
  let workstream: QuickAddResult['workstream'];
  let unknownWorkstream: string | undefined;
  let ambiguous: string | undefined;
  let kind: QuickAddResult['kind'] = 'Task';
  let due: string | undefined;

  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const lw = w.toLowerCase();
    if (w.startsWith('@') && !ignore.has('owner')) {
      const who = lw.slice(1).replace(/[.,;]+$/, '');
      const owner: Owner | undefined = who === 'me' ? ctx.founder : who === 'santiago' ? 'Santiago' : who === 'jay' ? 'Jay' : who === 'both' ? 'Both' : undefined;
      if (owner) { owners.add(owner); used.add(i); }
      continue;
    }
    if (w.startsWith('#') && w.length > 1 && !ignore.has('workstream')) {
      const key = norm(w.slice(1));
      const exact = ctx.workstreams.filter((x) => norm(x.name) === key);
      const prefix = ctx.workstreams.filter((x) => norm(x.name).startsWith(key));
      const hit = exact.length === 1 ? exact : prefix;
      if (hit.length === 1 && !workstream) { workstream = hit[0]; used.add(i); }
      else if (hit.length > 1) ambiguous = w.slice(1);
      else unknownWorkstream = w.slice(1);
      continue;
    }
    if (lw === '!decision' && !ignore.has('kind')) { kind = 'Decision'; used.add(i); continue; }
    if (due === undefined && !ignore.has('due')) {
      const r = readDate(words, i, ctx.today);
      if (r) {
        due = r.date;
        for (let k = 0; k < r.used; k++) used.add(i + k);
        i += r.used - 1;
      }
    }
  }

  let title = words.filter((_, i) => !used.has(i)).join(' ').trim();
  const titleCut = title.length > TITLE_MAX;
  if (titleCut) title = title.slice(0, TITLE_MAX).trimEnd();

  const owner: Owner = owners.size === 0 ? ctx.founder : owners.size === 1 ? [...owners][0]! : 'Both';
  if (owners.size > 0) chips.push({ kind: 'owner', label: `Owner: ${owner}` });
  if (workstream) chips.push({ kind: 'workstream', label: `Workstream: ${workstream.name}` });
  if (due) chips.push({ kind: 'due', label: `Due ${dueLabel(due)}` });
  if (kind === 'Decision') chips.push({ kind: 'kind', label: 'Decision' });
  if (wait) chips.push({ kind: 'wait', label: `Waiting on ${wait.who}` });
  if (unknownWorkstream) chips.push({ kind: 'warning', label: `No workstream called ${unknownWorkstream}` });
  if (ambiguous) chips.push({ kind: 'warning', label: `Several workstreams start with ${ambiguous}` });
  if (titleCut) chips.push({ kind: 'warning', label: `Title shortened to ${TITLE_MAX} characters` });

  // A name and no action word reads as a note about a person: offer a reminder instead of a card.
  let reminder: QuickAddResult['reminder'];
  const lower = title.toLowerCase();
  const hasVerb = lower.split(/[^a-z]+/).some((x) => VERBS.has(x));
  const person = hasVerb ? undefined : ctx.people?.find((p) => lower.includes(p.name.toLowerCase()));
  if (person) { reminder = { person }; chips.push({ kind: 'reminder', label: `Make this a reminder on ${person.name}?` }); }

  return { ok: title.length > 0, title, owner, workstream, due, kind, wait, reminder, chips };
}
