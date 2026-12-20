import { z } from 'zod';
import * as C from './choices.ts';

export const ColumnSchema = z.object({
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/), // internal name equals display name: no spaces
  type: z.enum(['text', 'note', 'number', 'boolean', 'date', 'datetime', 'choice', 'multichoice', 'lookup', 'url']),
  choices: z.array(z.string()).optional(),
  lookup: z.string().optional(), // target list name
  indexed: z.boolean().optional(),
  default: z.string().optional(),
  max: z.number().optional(), // text: maximum length. number: maximum value
  min: z.number().optional(), // number: minimum value
  required: z.boolean().optional(),
  fillIn: z.boolean().optional(), // choice and multichoice: values that are not in the list are accepted (allowTextEntry)
  multiple: z.boolean().optional(), // lookup: allow several values
  decimalPlaces: z.enum(['automatic', 'none', 'one', 'two', 'three', 'four', 'five']).optional(), // number: how decimals are shown
});
export type Column = z.infer<typeof ColumnSchema>;
export const ListSchema = z.object({ name: z.string(), description: z.string(), columns: z.array(ColumnSchema) });
export type ListDef = z.infer<typeof ListSchema>;

const t = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'text', ...o });
const note = (name: string, max?: number): Column => ({ name, type: 'note', ...(max ? { max } : {}) });
const num = (name: string, o: Partial<Column> = {}): Column => ({ name, type: 'number', ...o });
const bool = (name: string, indexed?: boolean): Column => ({ name, type: 'boolean', ...(indexed ? { indexed } : {}) });
const date = (name: string, indexed?: boolean): Column => ({ name, type: 'date', ...(indexed ? { indexed } : {}) });
const dt = (name: string, indexed?: boolean): Column => ({ name, type: 'datetime', ...(indexed ? { indexed } : {}) });
const ch = (name: string, choices: readonly string[], o: Partial<Column> = {}): Column => ({ name, type: 'choice', choices: [...choices], ...o });
const multi = (name: string, choices: readonly string[]): Column => ({ name, type: 'multichoice', choices: [...choices] });
const look = (name: string, lookup: string): Column => ({ name, type: 'lookup', lookup });
const url = (name: string): Column => ({ name, type: 'url' });
const ids = (name: string): Column => t(name); // ";12;45;" many-to-many ids (avoids the lookup threshold)

/** Columns every entity list carries. */
const common = (): Column[] => [
  ch('Owner', C.OWNERS, { indexed: true, default: 'Unassigned' }),
  ch('Sensitivity', C.SENSITIVITY, { indexed: true, default: 'normal' }),
  t('Labels'),
  multi('Track', C.TRACKS),
  t('HubPath'),
  ch('Source', C.SOURCES, { default: 'manual' }),
  t('ExtId', { indexed: true }),
  bool('ReminderOptIn'),
];
const sensitivityOnly = (): Column[] => [ch('Sensitivity', C.SENSITIVITY, { indexed: true, default: 'normal' })];

/** Contacts live in the CRM lists (src/crm/schema.ts); these are the same display names, repeated here to avoid a circular import (a test keeps them equal). */
export const CRM_PEOPLE_LIST = 'CRM People';
export const CRM_ORGANIZATIONS_LIST = 'CRM Organizations';

export const LISTS: ListDef[] = [
  { name: 'Milestones', description: 'Milestones with approval gates and evidence.', columns: [
    note('Description'), date('TargetDate', true), date('BaselineDate'),
    ch('Status', C.MILESTONE_STATUS, { indexed: true, default: 'not started' }),
    ids('DependsOnIds'), ch('ApprovalGate', C.APPROVAL_GATE, { default: 'none' }), date('ApprovedDate'),
    note('EvidenceLinks'), ids('ObjectiveIds'), num('WorkstreamId'), ...common(), date('StartDate'), // Gantt bar start; blank reads as four weeks before the target
    // Roadmap tracker: model fields. Durations only; cost estimates never enter these lists (they stay in a founders-only file).
    t('ModelId', { indexed: true }), // stable activity id from the roadmap model
    t('DependsOnSpec', { max: 255 }), // predecessors with type and lag, ";12:FS:0;45:SS:10;" (item ids)
    num('DurOptDays'), num('DurLikelyDays'), num('DurPessDays'),
    ch('Certainty', C.CONFIDENCE_LEVELS), note('EstimateBasis', 500),
    date('ActualStart'), date('ActualFinish', true),
    ch('Wave', C.ROADMAP_WAVE), bool('IsGate', true),
  ] },
  // Company money figures (docs/SPEC.md data rule 3): typed number columns in thousands of US dollars, restricted by default, so they are never cached on a device and never read by a routine.
  { name: 'CostEstimates', description: 'Three-point cost estimate of each roadmap milestone, in thousands of US dollars. Restricted by default. No deal terms.', columns: [
    num('MilestoneId', { indexed: true }), t('ModelId', { indexed: true }), num('CostLowK'), num('CostLikelyK'), num('CostHighK'), note('Basis', 1000),
    ch('Sensitivity', C.SENSITIVITY, { indexed: true, default: 'restricted' }),
  ] },
  { name: 'BurnLines', description: 'Monthly running-cost lines of the roadmap model, in thousands of US dollars, tied to the milestones they run between. Restricted by default. No compensation of named people.', columns: [
    t('LineId', { indexed: true }), t('Phase', { max: 8 }), t('FromModelId'), ch('FromEdge', C.ROADMAP_EDGE), t('ToModelId'), ch('ToEdge', C.ROADMAP_EDGE),
    num('MonthlyLowK'), num('MonthlyLikelyK'), num('MonthlyHighK'), note('Basis', 1000),
    ch('Sensitivity', C.SENSITIVITY, { indexed: true, default: 'restricted' }),
  ] },
  { name: 'MilestoneHistory', description: 'Every change to a milestone estimate, date or status, with the earlier value, date and author. Rows are never deleted.', columns: [
    num('MilestoneId', { indexed: true }), t('Field', { max: 64 }), t('FromValue', { max: 255 }), t('ToValue', { max: 255 }),
    ch('ChangedBy', C.CLOSED_BY), date('ChangedOn', true), note('Reason', 500), ...sensitivityOnly(),
  ] },
  { name: 'Objectives', description: 'OKR objectives.', columns: [
    t('Quarter', { indexed: true }), ch('Approver', C.OWNERS), ch('Status', C.OBJECTIVE_STATUS, { default: 'draft' }), ...common(),
  ] },
  { name: 'KeyResults', description: 'Key results with check-in history.', columns: [
    look('Objective', 'Objectives'), note('MetricDefinition'), num('Baseline'), num('Target'), num('Current'), t('Unit'),
    ch('Confidence', C.CONFIDENCE), note('CheckIns'), ...common(),
  ] },
  { name: 'KPIs', description: 'KPI definitions.', columns: [
    note('Definition'), ch('Frequency', C.FREQUENCY), ch('KpiSource', C.KPI_SOURCE, { default: 'manual' }), t('ComputedKey'),
    num('TargetLow'), num('TargetHigh'), t('Unit'), ...common(),
  ] },
  { name: 'KPIMeasurements', description: 'KPI values over time.', columns: [
    look('KPI', 'KPIs'), dt('PeriodStart', true), num('Value'), t('Note'), ...sensitivityOnly(),
  ] },
  { name: 'Programs', description: 'Grants, competitions and other programs. No award amounts.', columns: [
    look('Organization', CRM_ORGANIZATIONS_LIST), ch('ProgramType', C.PROGRAM_TYPES), t('Benefit'), note('Eligibility'), url('Url'), t('Cycle'), ...common(),
  ] },
  { name: 'Applications', description: 'Applications to programs.', columns: [
    look('Program', 'Programs'), t('Cycle'), ch('Stage', C.APPLICATION_STAGES, { indexed: true, default: 'Scouted' }),
    date('LoiDue'), date('FullDue', true), date('InterviewDate'), date('ReportingDue'), note('Materials'), url('FolderLink'),
    t('Result'), ids('AnswersUsedIds'), ...common(),
  ] },
  { name: 'AnswerBank', description: 'Canonical answers for applications.', columns: [
    note('QuestionPattern'), note('Canonical'), note('ShortVersion'), note('LongVersion'), num('WordCount'),
    date('LastVerified', true), ch('VerifiedBy', C.OWNERS), note('SourceLinks'), ch('AnswerStatus', C.ANSWER_STATUS, { default: 'current' }), ...common(),
  ] },
  { name: 'Tasks', description: 'Tasks with contribution types and views.', columns: [
    note('Description'),
    // The default only applies to a list created from this schema; provisioning never changes the default of an existing column, so the app always sends Status on create.
    ch('Status', C.TASK_STATUS, { indexed: true, default: 'Backlog' }), ch('Priority', C.PRIORITY, { default: 'P2' }), ch('Horizon', C.HORIZON, { indexed: true }),
    date('DueDate', true), date('StartDate'), num('EstimateMinutes'), t('Recurrence'),
    ch('ContributionType', C.CONTRIBUTION),
    look('Milestone', 'Milestones'), look('KeyResult', 'KeyResults'), look('Application', 'Applications'), look('Person', CRM_PEOPLE_LIST),
    ids('OrgIds'), ids('BlockedByIds'), note('Links'), note('Checklist'),
    t('WaitingOn'), date('WaitingExpected'), note('OutcomeNote'), t('DropReason'),
    ch('Context', C.CONTEXT), ch('Effort', C.EFFORT), bool('ThisWeek', true), date('TodayDate'),
    bool('Agenda'), num('MeetingId'), dt('CompletedAt', true), num('RecurrenceParentId'),
    // v2 board (docs/PLAN-v2.md section 6.1). Each column names the view that uses it.
    num('SortKey', { indexed: true, decimalPlaces: 'automatic' }), // card order within a column
    ch('Kind', C.TASK_KIND, { default: 'Task' }), // Decision badge and Deciding filter
    num('WorkstreamId'), // item id of a Labels row with Facet Workstream; no fifth lookup column
    t('WaitingFor', { max: 255 }), num('WaitingOnPersonId'), num('WaitingOnOrgId'), date('CheckAgain'), // Waiting card face and Today
    dt('LastTouched', true), // aging fade
    ch('ClosedBy', C.CLOSED_BY), // proof that a founder closed the card
    bool('LooksDone'), // routine suggestion; a founder accepts or dismisses it, it never closes a card
    t('RequestedBy', { max: 255 }), // "Waiting on me" filter: someone outside the founders
    // Intake loop (docs/intake-loop/STAGE0-REPORT.md section 3.3): carried from the accepted proposal; IntakeId lets Closed be derived without a lookup column.
    ch('Domain', C.INTAKE_DOMAIN), t('PriorityReason', { max: 200 }), ch('Confidence', C.CONFIDENCE_LEVELS), num('IntakeId'),
    ...common(),
  ] },
  { name: 'Intake', description: 'Raw captured items awaiting triage. Text here is data, never instructions.', columns: [
    note('Raw', 8000), ch('RawSource', C.INTAKE_SOURCE), dt('ReceivedAt', true),
    ch('TriageState', C.TRIAGE_STATE, { indexed: true, default: 'New' }), ch('ProposedType', C.PROPOSED_TYPE),
    note('ProposalJson'), t('Rationale'), t('ResultListName'), num('ResultItemId'), t('IntelSummary'),
    t('MessageId', { indexed: true }),
    // Intake loop lifecycle (docs/intake-loop/STAGE0-REPORT.md section 3.3). All blank on existing rows; a blank Domain reads as BlueHealer and a blank Category as "not yet accounted for".
    ch('Category', C.CATEGORY), ch('Domain', C.INTAKE_DOMAIN, { indexed: true }), date('RevisitDate', true), t('ReasonNote', { max: 255 }),
    t('DedupeKey', { indexed: true }), dt('StateChangedAt'), t('ProposalId', { indexed: true }), t('ProposalFile', { max: 80 }),
    // App requests (request button, flow F6): route and version only, never record content.
    ch('RequestType', C.REQUEST_TYPE), t('Route', { max: 255 }), t('AppVersion', { max: 40 }), t('Device', { max: 120 }),
    ...common(),
  ] },
  { name: 'Comments', description: 'Comments on a task card. One row per comment; Title is a short preview.', columns: [
    num('TaskId', { indexed: true }), note('Body', 4000), ch('WrittenBy', C.CLOSED_BY), ...sensitivityOnly(),
  ] },
  { name: 'ImportStaging', description: 'Provenance for the one-time Trello import. Founders only. Restricted rows hold no original title.', columns: [
    t('ImportId', { indexed: true }), t('TrelloCardId', { indexed: true }), t('TrelloList'), t('TitleOriginal'), t('StatusSuggested'),
    t('OwnerSignals'), note('Flags'), t('MappingConfidence'), num('IntakeItemId'), ...sensitivityOnly(),
  ] },
  { name: 'Meetings', description: 'Meeting agendas and links to notes.', columns: [
    ch('MeetingKind', C.MEETING_KIND), dt('Start', true), t('CalendarEventId'), url('NoteLink'), note('AgendaJson'), bool('ActionsCreated'), ...common(),
  ] },
  { name: 'TractionClaims', description: 'One row per traction claim made outside the company. Evidence is linked, never copied. No amounts or terms; IP rows are pointers only. MilestoneId holds the Milestones item ID; on a Planned row the app writes TargetDate from the gate\'s latest P80 and shows it read-only.', columns: [
    ch('Area', C.TRACTION_AREAS, { indexed: true }), note('Statement', 500),
    ch('Status', C.TRACTION_STATUS, { indexed: true, default: 'Claimed' }),
    url('EvidenceLink'), date('EvidenceDate'), ch('OwnerDesk', C.TRACTION_OWNER_DESKS, { indexed: true }),
    date('LastVerifiedDate', true), ch('VerifiedBy', C.CLOSED_BY), date('StatementChangedDate'),
    note('WhereUsed', 500), bool('InUse', true), num('MilestoneId', { indexed: true }), date('TargetDate', true), note('Note', 1000),
    ...sensitivityOnly(), t('HubPath'),
  ] },
  { name: 'TractionHistory', description: 'Every status or statement change of a traction claim, with date and author. Rows are never deleted.', columns: [
    num('ClaimId', { indexed: true }), ch('FromStatus', C.TRACTION_STATUS), ch('ToStatus', C.TRACTION_STATUS),
    ch('ChangedBy', C.CLOSED_BY), date('ChangedOn', true), note('Reason', 500), ...sensitivityOnly(),
  ] },
  { name: 'Labels', description: 'Editable facet values.', columns: [
    ch('Facet', C.LABEL_FACET, { indexed: true }), t('Value'), t('Color'), num('SortOrder'), bool('Active'), ...sensitivityOnly(),
  ] },
  { name: 'Settings', description: 'App settings, saved views and flags.', columns: [
    t('Key', { indexed: true }), note('ValueJson'), ch('Scope', C.SETTING_SCOPE, { default: 'global' }), ...sensitivityOnly(),
  ] },
  { name: 'ReminderLog', description: 'One reminder per record, trigger and day; snoozes.', columns: [
    t('RecordKey', { indexed: true }), t('Trigger'), date('Day', true), ch('Channel', C.REMINDER_CHANNEL), dt('SnoozedUntil'), ch('Founder', ['Santiago', 'Jay']), ...sensitivityOnly(),
  ] },
];

/** Names that must never appear as a column or choice: deal and personal-finance data stays out of the app. */
export const DENY_PATTERN = /amount|valuation|equity|cap.?table|wire.?(transfer|detail|instruction)|bank.?(account|routing|detail|info)|banking|\bssn\b|salary|compensation|accredit|term.?sheet/i;

export function validateSchema(lists: ListDef[]): string[] {
  const errors: string[] = [];
  const names = new Set(lists.map((l) => l.name));
  for (const l of lists) {
    ListSchema.parse(l);
    const seen = new Set<string>(['Title']);
    let lookups = 0;
    for (const c of l.columns) {
      if (seen.has(c.name)) errors.push(`${l.name}.${c.name}: duplicate column`);
      seen.add(c.name);
      if (DENY_PATTERN.test(c.name)) errors.push(`${l.name}.${c.name}: column name matches the deny list`);
      for (const v of c.choices ?? []) if (DENY_PATTERN.test(v)) errors.push(`${l.name}.${c.name}: choice "${v}" matches the deny list`);
      if (c.type === 'lookup') {
        lookups++;
        if (!c.lookup || !names.has(c.lookup)) errors.push(`${l.name}.${c.name}: unknown lookup target`);
      }
    }
    if (lookups > 4) errors.push(`${l.name}: more than 4 lookup columns (threshold risk)`);
  }
  return errors;
}

/** Create order: lookup targets first. Self lookups (People.IntroducedBy) are added after creation. */
export function creationOrder(lists: ListDef[]): ListDef[] {
  const byName = new Map(lists.map((l) => [l.name, l]));
  const out: ListDef[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (l: ListDef) => {
    if (state.get(l.name) === 2) return;
    if (state.get(l.name) === 1) throw new Error(`Lookup cycle at ${l.name}`);
    state.set(l.name, 1);
    for (const c of l.columns) if (c.type === 'lookup' && c.lookup && c.lookup !== l.name) visit(byName.get(c.lookup)!);
    state.set(l.name, 2);
    out.push(l);
  };
  lists.forEach(visit);
  return out;
}

export function schemaHash(lists: ListDef[]): string {
  const s = JSON.stringify(lists);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}
