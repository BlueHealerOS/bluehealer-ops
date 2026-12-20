import type { Founder } from '../domain/types';

export type TractionStatus = 'Claimed' | 'Verified' | 'Planned' | 'Stale' | 'Retired';

/** One row of the TractionClaims list. Evidence is a link, never a copy. */
export interface TractionClaim {
  id: number;
  Title?: string;
  Area?: string;
  Statement?: string;
  Status?: TractionStatus;
  EvidenceLink?: string;
  EvidenceDate?: string;
  OwnerDesk?: string;
  LastVerifiedDate?: string;
  VerifiedBy?: Founder;
  StatementChangedDate?: string;
  WhereUsed?: string;
  InUse?: boolean;
  MilestoneId?: number;
  TargetDate?: string;
  Note?: string;
  Sensitivity?: 'normal' | 'restricted';
  HubPath?: string;
  _etag?: string;
  _modified?: string;
}

/** One row of the TractionHistory list. */
export interface TractionHistoryRow {
  id: number;
  Title?: string;
  ClaimId?: number;
  FromStatus?: TractionStatus;
  ToStatus?: TractionStatus;
  ChangedBy?: Founder;
  ChangedOn?: string;
  Reason?: string;
}

/** Stored in the Settings list under the key tractionReview. */
export interface ReviewState { lastReview?: string; confirmed: Record<string, string> }
