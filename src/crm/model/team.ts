// Team members (D35): the founders' own teammates are People rows tagged "BlueHealer team". They are not contacts to nurture, so every
// outreach list leaves them out. Pure; the tag text is repeated from schema.ts to keep the model free of the schema import.
import type { CrmPerson } from './types.ts';

export const TEAM_MARK = 'BlueHealer team';

/** Tagged "BlueHealer team", or given the team relationship type (the service sets that type when a team-tagged person has none). */
export const isTeam = (p: Pick<CrmPerson, 'tags' | 'relationshipType'>): boolean =>
  (p.tags ?? []).some((t) => t.trim().toLowerCase() === TEAM_MARK.toLowerCase()) || p.relationshipType === TEAM_MARK;

/**
 * Who a newsletter may go to: not team, not restricted, subscribed, and with a usable address. The app sends nothing; any future audience
 * must come through this function.
 */
export const newsletterAudience = (people: CrmPerson[]): CrmPerson[] =>
  people.filter((p) => !isTeam(p) && p.sensitivity === 'Normal' && p.newsletterStatus === 'subscribed' && !!p.email);
