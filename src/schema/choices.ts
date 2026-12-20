// Fixed choice sets shared by the schema, the UI and the rules. Editable facets live in Settings.
export const OWNERS = ['Santiago', 'Jay', 'Both', 'Unassigned'] as const;
export const SENSITIVITY = ['normal', 'restricted'] as const;
export const SOURCES = ['manual', 'intake', 'meeting', 'email', 'agent', 'Trello import'] as const;
// Hub knowledge/ track folders (handoffs excluded).
export const TRACKS = [
  'Business Strategy',
  'Clinical and Customer Evidence',
  'Communication',
  'Competitions and Grants',
  'Corporate and Legal',
  'Intellectual Property',
  'Operations',
  'Pitch and Investors',
  'Regulatory and Quality',
  'Reimbursement',
  'Research and Development',
  'Technical Development',
] as const;
// v2 board columns are Backlog, This week, In progress, Waiting and Done. Inbox and Next are kept so existing records stay valid until the migration has run.
export const TASK_STATUS = ['Proposed', 'Inbox', 'Next', 'Backlog', 'This week', 'In progress', 'Waiting', 'Done', 'Dropped'] as const;
/** Board columns. Status is a label on the card, not a column. */
export const HORIZON = ['Backlog', 'This week', 'Next week', 'Sometime'] as const;
export const TASK_KIND = ['Task', 'Decision', 'Outreach'] as const;
/** Only a founder closes a card, so `ClosedBy` holds a founder name, not a person column. */
export const CLOSED_BY = ['Santiago', 'Jay'] as const;
export const REQUEST_TYPE = ['Problem', 'Change', 'Idea', 'Note', 'Failure'] as const;
export const PRIORITY = ['P0', 'P1', 'P2', 'P3'] as const;
export const CONTRIBUTION = ['Milestone', 'Key result', 'Application', 'Fundraising follow-up', 'Relationship', 'Operations'] as const;
export const CONTEXT = ['deep work', 'call', 'email', 'lab or bench', 'vendor', 'errand', 'review or approval'] as const;
export const EFFORT = ['15 min', '1 hour', 'half day', 'multi-day'] as const;
export const MILESTONE_STATUS = ['not started', 'on track', 'at risk', 'late', 'done'] as const;
export const APPROVAL_GATE = ['none', 'Jay', 'Santiago', 'Both'] as const;
export const ORG_TYPES = ['hospital system', 'payer', 'surgeon practice', 'industry', 'vendor', 'investor', 'accelerator or grantor', 'counsel', 'consultant', 'academic', 'competitor'] as const;
export const RELATIONSHIP_TYPES = ['customer discovery', 'clinical advisor', 'KOL', 'payer', 'hospital', 'vendor', 'investor', 'counsel', 'consultant', 'partner'] as const;
export const INTRO_CHANNELS = ['warm-intro', 'event', 'inbound', 'cold', 'mutual-network'] as const;
export const TIERS = ['A', 'B', 'C'] as const;
export const INVESTOR_STAGES = ['Identified', 'Contacted', 'Meeting held', 'Following up', 'Committed', 'Closed', 'Passed', 'Paused'] as const;
export const DISCOVERY_STAGES = ['Identified', 'Contacted', 'Meeting held', 'Following up', 'Engaged', 'Dormant'] as const;
export const GENERAL_STAGES = ['Active', 'Dormant'] as const;
export const ALL_STAGES = Array.from(new Set([...INVESTOR_STAGES, ...DISCOVERY_STAGES, ...GENERAL_STAGES]));
export const INTERACTION_TYPES = ['email', 'call', 'meeting', 'event', 'message'] as const;
export const PROGRAM_TYPES = ['grant', 'SBIR or STTR', 'competition', 'accelerator', 'fellowship', 'pitch event', 'prize'] as const;
export const APPLICATION_STAGES = ['Scouted', 'Qualifying', 'Preparing', 'Submitted', 'Under review', 'Awarded', 'Declined', 'Withdrawn', 'Reporting', 'Closed'] as const;
export const ANSWER_STATUS = ['current', 'needs review', 'retired'] as const;
export const OBJECTIVE_STATUS = ['draft', 'active', 'done', 'dropped'] as const;
export const CONFIDENCE = ['on track', 'at risk', 'off track'] as const;
export const FREQUENCY = ['weekly', 'monthly', 'quarterly'] as const;
export const KPI_SOURCE = ['manual', 'computed'] as const;
export const INTAKE_SOURCE = ['share sheet', 'email forward', 'meeting', 'quick add', 'Trello import', 'routine', 'app request', 'routine find'] as const;
// Intake lifecycle (docs/intake-loop/STAGE0-REPORT.md section 3). New and Proposed keep their meaning; Triaged, Registered and Matured are set by software
// from the data; Accepted and Converted read as Pushed; Parked carries a RevisitDate; Rejected carries a ReasonNote. Values are only ever appended.
export const TRIAGE_STATE = ['New', 'Proposed', 'Accepted', 'Rejected', 'Converted', 'Triaged', 'Registered', 'Matured', 'Parked'] as const;
/** The seven types a founder may choose by hand in Triage (and the only types of a version 1 proposals file). */
export const MANUAL_PROPOSED_TYPE = ['task', 'CRM interaction', 'intel', 'application opportunity', 'answer bank update', 'hub knowledge note', 'discard'] as const;
/** Adds the two types that only a routine proposal can carry: a possible new contact, and a task that looks done. */
export const PROPOSED_TYPE = [...MANUAL_PROPOSED_TYPE, 'CRM candidate', 'looks done'] as const;
export const CATEGORY = ['application', 'contact', 'tool or plugin', 'task', 'not yet accounted for'] as const;
/** `personal` is deliberately not a value: personal items never enter the app. JHU items are stubs only. */
export const INTAKE_DOMAIN = ['BlueHealer', 'JHU'] as const;
export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export const MEETING_KIND = ['Monday check-in', 'Wednesday vendor review', 'Friday checkout', 'ad hoc'] as const;
export const LABEL_FACET = ['Track', 'Context', 'Effort', 'Relationship type', 'Tag', 'Workstream'] as const;
export const SETTING_SCOPE = ['global', 'Santiago', 'Jay'] as const;
export const REMINDER_CHANNEL = ['app', 'digest'] as const;

// Traction tracker: one row per claim the company makes outside. Statuses follow the baseline requirements (Verified, Claimed, Planned, Stale, Retired).
export const TRACTION_AREAS = ['Product', 'Design controls', 'Regulatory', 'Intellectual property', 'Clinical champions', 'Customer discovery', 'Non-dilutive funding', 'Fundraising', 'Partners and vendors', 'Reimbursement', 'Grants in progress', 'Recognition', 'Team'] as const;
export const TRACTION_STATUS = ['Claimed', 'Verified', 'Planned', 'Stale', 'Retired'] as const;
export const TRACTION_OWNER_DESKS = ['Lead', 'Engineering', 'Regulatory', 'Commercial', 'Applications', 'Fundraising', 'Research', 'Communications', 'Setup'] as const;

// Roadmap tracker: Detailed milestones are broken into dated tasks; Range milestones stay as three-point ranges until their gate.
export const ROADMAP_WAVE = ['Detailed', 'Range'] as const;
export const ROADMAP_EDGE = ['start', 'finish'] as const;
