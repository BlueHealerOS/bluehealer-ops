// Profile completeness for important contacts (D34). Pure. It never touches ranking and sends nothing.
import { diffDays } from '../../domain/time.ts';
import { isTeam } from './team.ts';
import type { CrmPerson } from './types.ts';

export const CORE_FIELD_KEYS = ['email', 'jobTitle', 'preferredChannel', 'source', 'shortBio', 'location', 'lastVerified'] as const;
export type CoreField = (typeof CORE_FIELD_KEYS)[number];

export interface CompletenessConfig {
  version: string;
  minImportance: number;
  coreFields: CoreField[];
  staleDays: number;
  changelog: { version: string; date: string; change: string }[];
}

/** Validates the parsed JSON of config/crm-completeness.json. */
export function parseCompletenessConfig(raw: unknown): CompletenessConfig {
  const c = raw as Partial<CompletenessConfig> | null;
  const bad = (m: string): never => { throw new Error(`crm-completeness.json: ${m}`); };
  if (!c || typeof c !== 'object') return bad('not an object');
  if (typeof c.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(c.version)) bad('version must be x.y.z');
  if (!Number.isInteger(c.minImportance) || c.minImportance! < 1 || c.minImportance! > 5) bad('minImportance must be a whole number from 1 to 5');
  if (!Number.isInteger(c.staleDays) || c.staleDays! < 1) bad('staleDays must be a positive whole number');
  if (!Array.isArray(c.coreFields) || !c.coreFields.length || c.coreFields.some((f) => !(CORE_FIELD_KEYS as readonly string[]).includes(f)) || new Set(c.coreFields).size !== c.coreFields.length) bad(`coreFields must be a non-empty list of distinct names from: ${CORE_FIELD_KEYS.join(', ')}`);
  const log = c.changelog;
  if (!Array.isArray(log) || !log.length) bad('changelog must have at least one entry');
  if (log?.[log.length - 1]?.version !== c.version) bad('the last changelog entry must match version');
  for (const e of log ?? []) if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !e.change) bad('changelog entries need a date and a change');
  return c as CompletenessConfig;
}

export interface Completeness {
  /** The person is tracked: Importance at or above the minimum, and not a team member. */
  tracked: boolean;
  filled: number;
  total: number;
  missing: CoreField[];
  /** Tracked and fewer core fields filled than the total. */
  gap: boolean;
  /** Tracked and LastVerified is empty or older than staleDays. */
  stale: boolean;
  daysSinceVerified?: number;
}

const filledValue = (v: unknown) => typeof v === 'string' && v.trim() !== '';

export function completeness(p: CrmPerson, today: string, cfg: CompletenessConfig, defaultImportance = 3): Completeness {
  const tracked = !isTeam(p) && (p.importance ?? defaultImportance) >= cfg.minImportance; // team members are never tracked (D35)
  const missing = cfg.coreFields.filter((f) => !filledValue(p[f]));
  const days = filledValue(p.lastVerified) ? diffDays(today, p.lastVerified!) : undefined;
  return {
    tracked, filled: cfg.coreFields.length - missing.length, total: cfg.coreFields.length, missing,
    gap: tracked && missing.length > 0,
    stale: tracked && (days === undefined || days > cfg.staleDays),
    daysSinceVerified: days,
  };
}

/** Tracked people with missing core fields, most important first, then fewest fields filled. */
export function profileGaps(people: CrmPerson[], today: string, cfg: CompletenessConfig, defaultImportance = 3): { person: CrmPerson; result: Completeness }[] {
  return people.map((person) => ({ person, result: completeness(person, today, cfg, defaultImportance) })).filter((x) => x.result.gap)
    .sort((a, b) => (b.person.importance ?? defaultImportance) - (a.person.importance ?? defaultImportance) || a.result.filled - b.result.filled || a.person.name.localeCompare(b.person.name));
}
/** Tracked people whose title, company and email were not confirmed within staleDays. */
export function verifyList(people: CrmPerson[], today: string, cfg: CompletenessConfig, defaultImportance = 3): { person: CrmPerson; result: Completeness }[] {
  return people.map((person) => ({ person, result: completeness(person, today, cfg, defaultImportance) })).filter((x) => x.result.stale)
    .sort((a, b) => (b.person.importance ?? defaultImportance) - (a.person.importance ?? defaultImportance) || (b.result.daysSinceVerified ?? Infinity) - (a.result.daysSinceVerified ?? Infinity) || a.person.name.localeCompare(b.person.name));
}
