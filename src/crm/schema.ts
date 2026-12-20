// The four CRM lists (context section 4). Column names equal SharePoint internal names: no spaces.
// System fields are written only by the app or scripts. Nothing here holds amounts, shares or terms (D27).
import type { Column, ListDef } from '../schema/lists.ts';

export const CRM_ORGANIZATIONS = 'CRM Organizations';
export const CRM_PEOPLE = 'CRM People';
export const CRM_INTERACTIONS = 'CRM Interactions';
export const CRM_MERGE_LOG = 'CRM Merge Log';
export type CrmListName = typeof CRM_ORGANIZATIONS | typeof CRM_PEOPLE | typeof CRM_INTERACTIONS | typeof CRM_MERGE_LOG;

export const ORG_TYPES = ['hospital system', 'payer', 'surgeon practice', 'industry', 'vendor', 'investor', 'accelerator or grantor', 'counsel', 'consultant', 'academic', 'competitor', 'government', 'association or nonprofit', 'media or publication', 'internal', 'other'] as const;
export const REL_TO_BH = ['customer prospect', 'partner', 'vendor', 'investor', 'advisor', 'ecosystem', 'none yet'] as const;
export const RELATIONSHIP_TYPES = ['investor', 'advisor', 'clinical advisor', 'KOL', 'customer discovery', 'hospital', 'payer', 'vendor', 'counsel', 'consultant', 'partner', 'ecosystem', 'family and friends', 'BlueHealer team', 'competitor', 'media'] as const;
export const OWNERS = ['Santiago', 'Jay'] as const;
export const STAGES = ['Mapped', 'Targeted', 'Intro pending', 'Active', 'Dormant', 'Closed', 'Do not contact', 'Identified', 'Contacted', 'Meeting held', 'Following up', 'Committed', 'Passed'] as const;
export const SENSITIVITIES = ['Normal', 'Restricted'] as const;
export const INTERACTION_TYPE_CHOICES = ['email', 'call', 'meeting', 'event', 'message', 'broadcast'] as const;
export const DIRECTION_CHOICES = ['outbound', 'inbound', 'two-way'] as const;
export const MERGE_KINDS = ['person', 'organization'] as const;
/** D34 person card value lists. NewsletterStatus is recorded only: the app never sends a newsletter. */
export const NEWSLETTER_STATUSES = ['not subscribed', 'subscribed', 'unsubscribed'] as const;
export const PREFERRED_CHANNELS = ['work email', 'other email', 'work phone', 'personal phone', 'WhatsApp', 'LinkedIn'] as const;
export const TIME_ZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Bogota', 'America/Toronto', 'Europe/London', 'Europe/Madrid', 'Europe/Paris', 'Asia/Tokyo', 'other'] as const;
export const LANGUAGES = ['English', 'Spanish', 'other'] as const;
/** Starter values; the founders edit the list in SharePoint. */
export const SPECIALTIES = ['orthopedics', 'vascular surgery', 'regulatory', 'reimbursement', 'quality', 'engineering', 'clinical research', 'finance', 'legal', 'other'] as const;

/** D35 import columns. The labels hold commas on purpose; Tags values must not hold semicolons or line breaks. */
export const LAST_CONTACT_TYPES = ['Our outreach', 'Their message, reply needed', 'Their message, no reply needed', 'Two-way call or meeting', 'Unknown'] as const;
export const EMAIL_STATUSES = ['Verified', 'Unverified', 'Role address', 'Bounced'] as const;
/** Starter tags. Tags accepts other values too (fill-in choice). The team tag is also the team marker (see model/team.ts). */
export const TEAM_TAG = 'BlueHealer team';
export const TAGS = [TEAM_TAG] as const;
export const TAG_MAX = 60;

const text = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'text', ...o });
const note = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'note', ...o });
const choice = (name: string, choices: readonly string[], o: Partial<Column> = {}): Column => ({ name, type: 'choice', choices: [...choices], ...o });
const multi = (name: string, choices: readonly string[], o: Partial<Column> = {}): Column => ({ name, type: 'multichoice', choices: [...choices], ...o });
const date = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'date', ...o });
const num = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'number', ...o });
const look = (name: string, lookup: string, o: Partial<Column> = {}): Column => ({ name, type: 'lookup', lookup, ...o });

export const CRM_LISTS: ListDef[] = [
  { name: CRM_ORGANIZATIONS, description: 'CRM organizations. No amounts, shares or terms.', columns: [
    choice('OrgType', ORG_TYPES, { required: true }),
    text('Domain'),
    choice('RelationshipToBH', REL_TO_BH),
    text('HubPath'),
    look('ParentOrganization', CRM_ORGANIZATIONS), // set once for acquisitions or ownership (D34)
  ] },
  { name: CRM_PEOPLE, description: 'CRM people. Founders only. Restricted people are excluded from Today, digests and drafts.', columns: [
    look('Organization', CRM_ORGANIZATIONS, { required: true }),
    choice('RelationshipType', RELATIONSHIP_TYPES, { required: true }),
    choice('Owner', OWNERS, { required: true }),
    text('Email', { indexed: true }),
    num('Importance', { min: 1, max: 5 }),
    num('Comfort', { min: 1, max: 5 }),
    date('AgreedCheckIn'),
    choice('Stage', STAGES, { required: true, default: 'Active' }),
    choice('Sensitivity', SENSITIVITIES, { default: 'Normal' }),
    // D34 person card. LinkedIn is a text column, not a hyperlink column: Graph refused to create the hyperlink type here ("Invalid request"). The service checks that it is an http or https address. Text and note maximums are enforced by the app; SharePoint enforces only the text maximums.
    // Identity
    text('Honorific', { max: 20 }), text('FirstName', { max: 80 }), text('MiddleName', { max: 80 }), text('LastName', { max: 120 }),
    text('Suffix', { max: 20 }), text('GoesBy', { max: 80 }), text('Degrees', { max: 60 }), text('AlmaMater', { max: 120 }),
    // Work (Organization is above)
    text('JobTitle', { max: 120 }), note('AlsoAffiliated', { max: 500 }),
    // Contact (Email is above)
    note('OtherEmails', { max: 500 }), text('WorkPhone', { max: 40 }), text('PersonalPhone', { max: 40 }), text('WhatsApp', { max: 40 }),
    choice('PreferredChannel', PREFERRED_CHANNELS), text('LinkedIn', { max: 255 }), note('ProfileLinks', { max: 500 }),
    // Context
    note('ShortBio', { max: 500 }), note('Notes'), look('MutualConnections', CRM_PEOPLE, { multiple: true }), note('MutualConnectionsNote', { max: 500 }),
    text('Birthday', { max: 10 }), note('Source', { max: 300 }), text('Location', { max: 120 }), choice('TimeZone', TIME_ZONES), choice('PreferredLanguage', LANGUAGES),
    date('LastVerified'), text('Assistant', { max: 200 }), multi('Specialty', SPECIALTIES), choice('NewsletterStatus', NEWSLETTER_STATUSES, { default: 'not subscribed' }),
    note('MailingAddress', { max: 300 }), text('PersonalContext', { max: 200 }),
    // D35 import columns (order equals the import template). Tags accepts values that are not in the list (fillIn).
    date('LastContactDate'), choice('LastContactType', LAST_CONTACT_TYPES), multi('Tags', TAGS, { fillIn: true }), text('NextAction', { max: 200 }), date('NextActionDate'),
    choice('EmailStatus', EMAIL_STATUSES), text('Country', { max: 80 }), text('HubPath', { max: 260 }), text('CurrentCity', { max: 80 }), text('CurrentState', { max: 80 }), text('CurrentCountry', { max: 80 }),
    // System fields: written only by the app or scripts, never typed.
    date('LastTwoWayAt'),
    date('LastTouchAt'),
    choice('LastDirection', DIRECTION_CHOICES),
    text('SourceId', { indexed: true }),
    note('EmailKeys', { max: 2000 }), // salted hashes of every address of the person; written only by the app (intake loop S5), never typed
  ] },
  { name: CRM_INTERACTIONS, description: 'Logged contacts. No summaries of counsel, equity, tax, banking or deal-structure conversations: link the SharePoint track folder instead.', columns: [
    date('Date', { required: true }),
    choice('InteractionType', INTERACTION_TYPE_CHOICES, { required: true, default: 'email' }),
    choice('Direction', DIRECTION_CHOICES, { required: true }),
    look('People', CRM_PEOPLE, { required: true, multiple: true }),
    look('Organization', CRM_ORGANIZATIONS),
    { name: 'FollowUpNeeded', type: 'boolean' },
    text('SourceLink'),
    choice('Sensitivity', SENSITIVITIES, { default: 'Normal' }),
  ] },
  { name: CRM_MERGE_LOG, description: 'Kept record of merges, used by Undo merge. Snapshots are deleted with the person they describe.', columns: [
    choice('Kind', MERGE_KINDS, { required: true }),
    note('Snapshot'),
    { name: 'MergedIntoId', type: 'number' },
    { name: 'MergedAt', type: 'datetime' },
    text('MergedBy'),
    { name: 'Undone', type: 'boolean' },
  ] },
];

export const crmListDef = (name: string): ListDef => {
  const d = CRM_LISTS.find((l) => l.name === name);
  if (!d) throw new Error(`Unknown CRM list ${name}`);
  return d;
};
