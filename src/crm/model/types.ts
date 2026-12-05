// Pure CRM model types. No framework, network or storage imports in src/crm/model/.
export type Owner = 'Santiago' | 'Jay';
export type Direction = 'outbound' | 'inbound' | 'two-way';
export type InteractionType = 'email' | 'call' | 'meeting' | 'event' | 'message' | 'broadcast';
export type Sensitivity = 'Normal' | 'Restricted';
export type Stage =
  | 'Mapped' | 'Targeted' | 'Intro pending' | 'Active' | 'Dormant' | 'Closed' | 'Do not contact'
  | 'Identified' | 'Contacted' | 'Meeting held' | 'Following up' | 'Committed' | 'Passed';

export type NewsletterStatus = 'not subscribed' | 'subscribed' | 'unsubscribed';

export interface CrmPerson {
  id: number;
  name: string;
  organizationId: number;
  relationshipType: string;
  owner: Owner;
  email?: string;
  importance?: number;
  comfort?: number;
  agreedCheckIn?: string;
  stage: Stage;
  sensitivity: Sensitivity;
  /** System fields, written only by the app or scripts. */
  lastTwoWayAt?: string;
  lastTouchAt?: string;
  lastDirection?: Direction;
  /** Hub path or import key. */
  sourceId?: string;
  /** D34 person card. All optional: hub-imported records carry only the name (Title). */
  honorific?: string; firstName?: string; middleName?: string; lastName?: string; suffix?: string; goesBy?: string; degrees?: string; almaMater?: string;
  jobTitle?: string; alsoAffiliated?: string;
  otherEmails?: string; workPhone?: string; personalPhone?: string; whatsApp?: string; preferredChannel?: string; linkedIn?: string; profileLinks?: string;
  shortBio?: string; notes?: string; mutualConnectionIds?: number[]; mutualConnectionsNote?: string; birthday?: string; source?: string; location?: string;
  timeZone?: string; preferredLanguage?: string; lastVerified?: string; assistant?: string; specialty?: string[]; newsletterStatus?: NewsletterStatus;
  mailingAddress?: string; personalContext?: string;
  /** D35 import columns. LastContactDate and LastContactType are typed values from the hub, not derived from Interactions. */
  lastContactDate?: string; lastContactType?: string; tags?: string[]; nextAction?: string; nextActionDate?: string; emailStatus?: string;
  country?: string; hubPath?: string; currentCity?: string; currentState?: string; currentCountry?: string;
}
export interface CrmOrg { id: number; name: string; orgType?: string; domain?: string; relationshipToBH?: string; hubPath?: string; parentOrganizationId?: number }
export interface CrmInteraction {
  id: number;
  summary: string;
  date: string;
  type: InteractionType;
  direction: Direction;
  peopleIds: number[];
  organizationId?: number;
  followUpNeeded?: boolean;
  sourceLink?: string;
  /** The most restrictive sensitivity of the people involved. */
  sensitivity?: Sensitivity;
}

export interface RankingConfig {
  version: string;
  weights: { importance: number; recencyMax: number; recencyPerCadence: number; dueBonus: number };
  cadenceDays: Record<string, number> & { default: number };
  breachDays: { investor: number; advisor: number };
  defaultImportance: number;
  topN: number;
  upcomingDays: number;
  waitingOnDays: number;
  effectivenessWorkingDays: number;
  familyInvestorsRestricted: boolean;
  sharedDomains: string[];
  placeholderEmailPatterns: string[];
  changelog: { version: string; date: string; change: string }[];
}

export interface Ranked {
  person: CrmPerson;
  score: number;
  due: boolean;
  nextCheckIn: string | undefined;
  daysSince: number | undefined;
  reason: string;
}
