import type { Task } from '../domain/types';
import { companyEnabled } from '../company/flag';

/** Queues are filtered work lists (sidebar). Layouts are ways to see all open tasks (segmented control). */
export const QUEUES = [
  ['today', 'Today', 'today'], ['week', 'This week', 'week'], ['waiting', 'Waiting on others', 'waiting'],
  ['proposed', 'Suggested', 'suggested'], ['done', 'Done this week', 'done'], ['hygiene', 'Needs attention', 'attention'],
] as const;
export type QueueKey = (typeof QUEUES)[number][0];

export const LAYOUTS = [['board', 'Board', 'board'], ['status', 'Status', 'waiting'], ['workstreams', 'Workstreams', 'view'], ['list', 'List', 'list'], ['milestones', 'Milestones', 'milestones'], ['calendar', 'Calendar', 'calendar']] as const;

/** Sections of the Tasks workspace beyond the queues. Routes live under #/tasks/. */
export const SECTIONS = [
  ['tasks/milestones', 'Milestones', 'milestones', 'milestones'],
  ['tasks/triage', 'Triage', 'triage', 'triage'],
  ['tasks/meetings', 'Meetings', 'meetings', 'meetings'],
] as const;

export type Workspace = 'tasks' | 'engineering' | 'crm' | 'company' | 'traction';
export const WORKSPACES: readonly (readonly [Workspace, string, string])[] = [
  ['tasks', 'Tasks', '#/tasks/today'],
  ['engineering', 'Engineering', '#/engineering/home'],
  ['crm', 'CRM', '#/crm/today'],
  ['traction', 'Traction', '#/traction/flagged'],
  // Behind a build flag, off by default (VITE_COMPANY_VIEW=1).
  ...(companyEnabled ? [['company', 'Company', '#/company/home'] as const] : []),
];
/** The first entry of the workspace menu: the Home page (summary of everything that needs a founder). */
export const HOME_ITEM = ['#/home', 'Home'] as const;
/** The More menu: sections that are not workspaces of their own. */
export const MORE_ITEMS = [
  ['#/tasks/milestones', 'Milestones'],
  ['#/tasks/triage', 'Triage'],
  ['#/tasks/meetings', 'Meetings'],
  ['#/settings', 'Settings'],
] as const;
export const ENGINEERING_SECTIONS = [['home', 'Home', 'today'], ['trace', 'Trace', 'list'], ['parts', 'Parts', 'building'], ['risk', 'Risk', 'attention'], ['compare', 'Compare', 'move'], ['review', 'Review', 'view'], ['graph', 'Trace graph', 'board']] as const;
/** CRM sections (sidebar on desktop, a row of links on a phone). */
export const CRM_SECTIONS = [['today', 'Today', 'today'], ['people', 'People', 'people'], ['organizations', 'Organizations', 'building'], ['attention', 'Needs attention', 'attention'], ['export', 'Export', 'list']] as const;

/** Traction sections (sidebar on desktop). Claims, their evidence and history live in the TractionClaims and TractionHistory lists. */
export const TRACTION_SECTIONS = [['flagged', 'Claimed or Stale', 'attention'], ['all', 'All claims', 'list'], ['areas', 'By area', 'building'], ['changed', 'Changed', 'today'], ['planned', 'Planned', 'move'], ['review', 'Weekly review', 'people'], ['export', 'Export', 'list']] as const;

/** Company sections (sidebar on desktop). Read-only; sample data until a source is chosen. */
export const COMPANY_SECTIONS = [['home', 'Home', 'today'], ['current', 'Domain CURRENT', 'list'], ['commissions', 'Commissions', 'building']] as const;

/** Workspace whose tab is highlighted. Settings and Admin belong to none. */
export const activeWorkspace = (segments: string[]): Workspace | null => {
  const a = segments[0] ?? 'tasks';
  if (a === 'engineering' || a === 'crm' || a === 'traction' || (a === 'company' && companyEnabled)) return a;
  return a === 'tasks' ? 'tasks' : null;
};
/** Workspace whose sections the sidebar shows. */
export const sidebarWorkspace = (segments: string[]): Workspace => activeWorkspace(segments) ?? 'tasks';

export const queueLabel = (key: string) => (key === 'board' ? 'Board' : key === 'status' ? 'Board by status' : key === 'workstreams' ? 'Board by workstream' : key === 'archive' ? 'Archive' : QUEUES.find((q) => q[0] === key)?.[1]);

/** Display labels for stored values. Stored data keeps its original value; only the UI wording changes. */
export const statusLabel = (s: string | undefined) => (s === 'Proposed' ? 'Suggested' : s ?? '');
export const triageStateLabel = (s: string | undefined) => (s === 'Proposed' ? 'Suggested' : s ?? '');

export const TRIAGE_OPEN_FILTER = "fields/TriageState ne 'Accepted' and fields/TriageState ne 'Rejected' and fields/TriageState ne 'Converted'";

export type TaskLike = Task;
