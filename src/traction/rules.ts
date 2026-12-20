import { diffDays } from '../domain/time';
import type { TractionClaim, TractionStatus } from './types';

/** A Verified claim not re-checked within this many days reads as Stale. */
export const STALE_AFTER_DAYS = 90;

export const claimLabel = (c: Pick<TractionClaim, 'id'>) => `T-${String(c.id).padStart(3, '0')}`;

/** The status to show. Stale is computed, never stored, so a re-check is the only way back. */
export function effectiveStatus(c: TractionClaim, today: string): TractionStatus {
  const s = c.Status ?? 'Claimed';
  if (s === 'Verified' && c.LastVerifiedDate && diffDays(today, c.LastVerifiedDate) > STALE_AFTER_DAYS) return 'Stale';
  return s;
}

/** Claimed or Stale and said outside the company: the rows to verify or withdraw first. */
export const isFlagged = (c: TractionClaim, today: string): boolean => {
  const s = effectiveStatus(c, today);
  return (s === 'Claimed' || s === 'Stale') && c.InUse === true;
};

/**
 * Evidence is linked, never copied, and never to a personal OneDrive (hub rule 14). Accepts the two BlueHealer SharePoint sites and the hub repository.
 * Returns a plain-language problem, or null when the link is acceptable.
 */
export function evidenceLinkProblem(link: string | undefined): string | null {
  if (!link) return 'Add the evidence link first.';
  let u: URL;
  try { u = new URL(link); } catch { return 'The evidence link is not a web address.'; }
  if (u.protocol !== 'https:') return 'The evidence link must start with https.';
  const host = u.hostname.toLowerCase(), path = decodeURIComponent(u.pathname).toLowerCase();
  if (host === 'bluehealer-my.sharepoint.com' || path.includes('/personal/')) return 'That link points to a personal OneDrive. Use the copy on the BlueHealer or BlueHealerOps SharePoint site.';
  const okSite = host === 'bluehealer.sharepoint.com' && (path.startsWith('/sites/bluehealer/') || path === '/sites/bluehealer' || path.startsWith('/sites/bluehealerops'));
  const okHub = host === 'github.com' && path.startsWith('/bluehealeros/bluehealer-hub/');
  return okSite || okHub ? null : 'Use a link on the BlueHealer or BlueHealerOps SharePoint site, or a hub note.';
}

/** What stops a claim from being marked Verified. Planned and Retired rows are never verified directly. */
export function verifyProblem(c: TractionClaim): string | null {
  if (c.Status === 'Retired') return 'A retired row stays retired.';
  if (c.Status === 'Planned') return 'A Planned row turns Verified when its milestone is reached, with evidence.';
  const link = evidenceLinkProblem(c.EvidenceLink);
  if (link) return link;
  if (!c.EvidenceDate) return 'Add the date of the evidence first.';
  return null;
}

/** A stored Verified row must carry evidence, a date and a verifier (acceptance 3). Used to flag rows that were edited outside the app. */
export const isInvalidVerified = (c: TractionClaim): boolean =>
  c.Status === 'Verified' && !(c.EvidenceLink && c.EvidenceDate && c.VerifiedBy && c.LastVerifiedDate);

export const flagged = (rows: TractionClaim[], today: string) => rows.filter((c) => c.Status !== 'Retired' && isFlagged(c, today));
export const changedSince = (rows: TractionClaim[], since: string | undefined) => rows.filter((c) => c.Status !== 'Retired' && (!since || (c._modified ?? '').slice(0, 10) > since));
export const plannedByDate = (rows: TractionClaim[]) => rows.filter((c) => c.Status === 'Planned').sort((a, b) => (a.TargetDate ?? '9999').localeCompare(b.TargetDate ?? '9999') || a.id - b.id);

export function byArea(rows: TractionClaim[]): [string, TractionClaim[]][] {
  const m = new Map<string, TractionClaim[]>();
  for (const c of rows) { const a = c.Area ?? 'Unsorted'; m.set(a, [...(m.get(a) ?? []), c]); }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export function countsByStatus(rows: TractionClaim[], today: string): Record<TractionStatus, number> & { flagged: number } {
  const out = { Claimed: 0, Verified: 0, Planned: 0, Stale: 0, Retired: 0, flagged: 0 };
  for (const c of rows) { out[effectiveStatus(c, today)]++; if (c.Status !== 'Retired' && isFlagged(c, today)) out.flagged++; }
  return out;
}

export const desksOf = (rows: TractionClaim[]) => [...new Set(rows.filter((c) => c.Status !== 'Retired').map((c) => c.OwnerDesk ?? 'Unassigned'))].sort();

/** Fields to write when a founder verifies a claim today. */
export const verifyFields = (founder: 'Santiago' | 'Jay', today: string) => ({ Status: 'Verified', LastVerifiedDate: today, VerifiedBy: founder });

/** Changing the statement resets the row to Claimed, because the source no longer says what the row says (requirement 4). */
export const statementChangeFields = (statement: string, today: string) => ({ Statement: statement, StatementChangedDate: today, Status: 'Claimed', LastVerifiedDate: null, VerifiedBy: null });

const CSV_COLUMNS = ['ID', 'Area', 'Statement', 'Evidence', 'Evidence date', 'Owner desk', 'Last verified', 'Verified by'] as const;
/** Spreadsheet programs run text that starts with these as a formula, so a leading quote is added. */
const csvCell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };

/** Verified rows only, restricted rows left out. Built on a founder's request; nothing is exported automatically. */
export function verifiedCsv(rows: TractionClaim[], today: string): { csv: string; count: number } {
  const keep = rows.filter((c) => effectiveStatus(c, today) === 'Verified' && c.Sensitivity !== 'restricted' && !isInvalidVerified(c));
  const lines = [CSV_COLUMNS.map(csvCell).join(','), ...keep.map((c) => [claimLabel(c), c.Area, c.Statement, c.EvidenceLink, c.EvidenceDate, c.OwnerDesk, c.LastVerifiedDate, c.VerifiedBy].map(csvCell).join(','))];
  return { csv: lines.join('\r\n') + '\r\n', count: keep.length };
}
