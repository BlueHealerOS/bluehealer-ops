/** Read-only company position. The shapes here are the contract a future data source must meet; nothing in this folder writes. */
export type DomainCard = {
  id: string;
  name: string;
  /** ISO date, or null when the domain has not started. */
  lastVerified: string | null;
  /** ISO date, or null when no review is scheduled. */
  reviewDue: string | null;
  openCommissions: number;
  registerRows: number;
  summary: string;
};
export type CurrentSection = { domainId: string; openQuestions: string[]; sources: string[] };
export type Commission = { id: string; domainId: string; goal: string; date: string; state: 'commissioned' | 'verified' };
export type InterfaceRow = { id: string; from: string; to: string; request: string; status: 'open' | 'closed' };
export type ConflictRow = { id: string; conflict: string; status: 'awaiting founder' | 'resolved' };
export type CompanySnapshot = {
  domains: DomainCard[];
  current: CurrentSection[];
  commissions: Commission[];
  interfaces: InterfaceRow[];
  conflicts: ConflictRow[];
};
/** The only thing the screens know about where data comes from. No live source exists yet. */
export interface CompanySource { load(): Promise<CompanySnapshot> }
