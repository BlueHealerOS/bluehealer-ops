import type { DomainCard } from './types';

export type ReviewState = 'not started' | 'overdue' | 'current';
/** Review state of a domain card on a given ISO date (the founder's Eastern date is passed in by the caller). */
export const reviewState = (d: Pick<DomainCard, 'lastVerified' | 'reviewDue'>, today: string): ReviewState =>
  d.lastVerified === null ? 'not started' : d.reviewDue !== null && d.reviewDue < today ? 'overdue' : 'current';
