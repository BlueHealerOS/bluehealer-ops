// Contact finds become outreach tasks (docs/intake-loop/STAGE0-REPORT.md section 6.1). Pure: no network.
// A task never holds an address: tasks are exported to routines. The address stays in the Intake row's ProposalJson until a founder saves the person.
import { splitName } from '../crm/model/names';
import { parseStoredProposal } from './proposal';
import type { Task } from './types';

export interface Candidate { name: string; email?: string; orgDomain?: string; firstSeen?: string; messageCount?: number }

/** "Reach out to Avery Placeholder", with the reason after "about" when there is one. At most 200 characters. */
export function outreachTitle(name: string, about?: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  const a = about?.trim().replace(/\s+/g, ' ');
  return `Reach out to ${n}${a ? ` about ${a}` : ''}`.slice(0, 200);
}

/** Held in the task description, never an address. */
export function outreachDescription(c: Candidate): string {
  return [
    `Possible new contact: ${c.name}.`,
    c.orgDomain ? `Organization: ${c.orgDomain}.` : undefined,
    c.messageCount ? `Seen in correspondence ${c.messageCount} time${c.messageCount === 1 ? '' : 's'}${c.firstSeen ? ` since ${c.firstSeen}` : ''}.` : undefined,
  ].filter(Boolean).join(' ');
}

/** The candidate stored on an Intake row, if there is one. */
export function candidateOf(proposalJson: string | undefined): Candidate | undefined {
  return parseStoredProposal(proposalJson)?.candidate;
}

export const isOutreach = (t: Pick<Task, 'Kind'>) => t.Kind === 'Outreach';

/** What the person form starts with. Unsaved: a founder completes and saves it. */
export interface PersonDraft {
  firstName?: string; lastName?: string; email?: string; orgDomain?: string;
  /** The outreach task's title, used for the contact that is logged once the person is saved. */
  taskTitle: string; taskId: number;
}

export function draftFromCandidate(c: Candidate, task: { id: number; Title: string }): PersonDraft {
  const p = splitName(c.name);
  return { firstName: p.firstName, lastName: p.lastName, email: c.email, orgDomain: c.orgDomain, taskTitle: task.Title, taskId: task.id };
}

/** Name from a title written by `outreachTitle`, for an outreach task that has no candidate behind it. */
export function nameFromTitle(title: string): string | undefined {
  const m = /^Reach out to (.+?)(?: about .*)?$/i.exec(title.trim());
  return m?.[1]?.trim() || undefined;
}
