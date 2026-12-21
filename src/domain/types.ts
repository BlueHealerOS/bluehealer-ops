import type * as C from '../schema/choices';

type V<T extends readonly string[]> = T[number];

/** A decoded list item. Field names equal SharePoint column names. */
export interface Task {
  id: number;
  Title: string;
  Description?: string;
  Status: V<typeof C.TASK_STATUS>;
  Priority?: V<typeof C.PRIORITY>;
  /** Board column for an open card. Blank on older cards: read from Status. */
  Horizon?: V<typeof C.HORIZON>;
  DueDate?: string;
  StartDate?: string;
  EstimateMinutes?: number;
  Recurrence?: string;
  ContributionType?: V<typeof C.CONTRIBUTION>;
  MilestoneLookupId?: number;
  KeyResultLookupId?: number;
  ApplicationLookupId?: number;
  PersonLookupId?: number;
  WaitingOn?: string;
  WaitingExpected?: string;
  OutcomeNote?: string;
  DropReason?: string;
  Context?: V<typeof C.CONTEXT>;
  Effort?: V<typeof C.EFFORT>;
  ThisWeek?: boolean;
  TodayDate?: string;
  Agenda?: boolean;
  CompletedAt?: string;
  RecurrenceParentId?: number;
  Owner?: V<typeof C.OWNERS>;
  Sensitivity?: V<typeof C.SENSITIVITY>;
  Labels?: string;
  Track?: string[];
  Source?: V<typeof C.SOURCES>;
  ReminderOptIn?: boolean;
  /** Existing text columns the drawer will edit in phase A. `Checklist` and `Links` hold JSON; `BlockedByIds` and `OrgIds` hold ";12;45;" ids. */
  Checklist?: string;
  Links?: string;
  BlockedByIds?: string;
  OrgIds?: string;
  // v2 board (docs/PLAN-v2.md section 6.1)
  SortKey?: number;
  Kind?: V<typeof C.TASK_KIND>;
  WorkstreamId?: number;
  WaitingFor?: string;
  WaitingOnPersonId?: number;
  WaitingOnOrgId?: number;
  CheckAgain?: string;
  LastTouched?: string;
  ClosedBy?: V<typeof C.CLOSED_BY>;
  LooksDone?: boolean;
  RequestedBy?: string;
  // intake loop (docs/intake-loop/STAGE0-REPORT.md section 3.3)
  Domain?: V<typeof C.INTAKE_DOMAIN>;
  PriorityReason?: string;
  Confidence?: V<typeof C.CONFIDENCE_LEVELS>;
  IntakeId?: number;
}

export interface Milestone {
  id: number;
  Title: string;
  Status?: V<typeof C.MILESTONE_STATUS>;
  TargetDate?: string;
  Owner?: V<typeof C.OWNERS>;
  Sensitivity?: V<typeof C.SENSITIVITY>;
  ReminderOptIn?: boolean;
}

export interface Person {
  id: number;
  Title: string;
  /** Salted hashes of the person's addresses, written by the app only (intake loop S5). Space separated. Never an address. */
  EmailKeys?: string;
  NextFollowUp?: string;
  LastContact?: string;
  CadenceDays?: number;
  Owner?: V<typeof C.OWNERS>;
  Sensitivity?: V<typeof C.SENSITIVITY>;
  ReminderOptIn?: boolean;
}

export interface Application {
  id: number;
  Title: string;
  Stage?: V<typeof C.APPLICATION_STAGES>;
  LoiDue?: string;
  FullDue?: string;
  ReportingDue?: string;
  Owner?: V<typeof C.OWNERS>;
  Sensitivity?: V<typeof C.SENSITIVITY>;
  ReminderOptIn?: boolean;
}

export type Founder = 'Santiago' | 'Jay';

export interface MilestoneFull extends Milestone {
  Description?: string;
  BaselineDate?: string;
  /** Where the Gantt bar starts. Blank: four weeks before the target. */
  StartDate?: string;
  ApprovalGate?: string;
  ApprovedDate?: string;
  EvidenceLinks?: string;
  Track?: string[];
  WorkstreamId?: number;
  /** Roadmap tracker fields. */
  ModelId?: string;
  DependsOnSpec?: string;
  DurOptDays?: number;
  DurLikelyDays?: number;
  DurPessDays?: number;
  Certainty?: V<typeof C.CONFIDENCE_LEVELS>;
  EstimateBasis?: string;
  ActualStart?: string;
  ActualFinish?: string;
  Wave?: V<typeof C.ROADMAP_WAVE>;
  IsGate?: boolean;
}
export interface PersonFull extends Person {
  OrganizationLookupId?: number;
  Role?: string;
  Email?: string;
  Phone?: string;
  RelationshipType?: string;
  IntroducedByLookupId?: number;
  IntroChannel?: string;
  IntroDate?: string;
  Tier?: string;
  LastContactSeed?: string;
  Stage?: string;
  NextStep?: string;
  Aliases?: string;
  ExtId?: string;
  Labels?: string;
}
export interface OrgFull {
  id: number;
  Title: string;
  OrgType?: string;
  Website?: string;
  Aliases?: string;
  Owner?: string;
  Sensitivity?: string;
  ExtId?: string;
}
export interface Interaction {
  id: number;
  Title: string;
  Date?: string;
  InteractionType?: string;
  PersonLookupId?: number;
  PeopleIds?: string;
  Summary?: string;
  FollowUpTaskId?: number;
  SourceLink?: string;
  Sensitivity?: string;
}
/** A comment on a task card. The time and author of record come from SharePoint (_created); WrittenBy is the founder who wrote it. */
export interface Comment {
  id: number;
  Title: string;
  Body?: string;
  TaskId?: number;
  WrittenBy?: V<typeof C.CLOSED_BY>;
}

export interface IntakeItem {
  id: number;
  Title: string;
  Raw?: string;
  RawSource?: string;
  ReceivedAt?: string;
  TriageState?: string;
  ProposedType?: string;
  ProposalJson?: string;
  Rationale?: string;
  ResultListName?: string;
  ResultItemId?: number;
  IntelSummary?: string;
  Sensitivity?: string;
  Owner?: string;
  Labels?: string;
  ExtId?: string;
  Source?: string;
  /** Quick notes and app requests: Note, Idea, Failure, Problem or Change. */
  RequestType?: string;
  ReminderOptIn?: boolean;
  // intake loop lifecycle; all blank on rows that existed before it
  Category?: V<typeof C.CATEGORY>;
  Domain?: V<typeof C.INTAKE_DOMAIN>;
  RevisitDate?: string;
  ReasonNote?: string;
  DedupeKey?: string;
  StateChangedAt?: string;
  ProposalId?: string;
  ProposalFile?: string;
}
export interface MeetingRec {
  id: number;
  Title: string;
  MeetingKind?: string;
  Start?: string;
  CalendarEventId?: string;
  NoteLink?: string;
  AgendaJson?: string;
  ActionsCreated?: boolean;
}
