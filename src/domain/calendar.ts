// Calendar grids for the Tasks calendar (Month and Week). Monday first. Dates are America/New_York calendar days, YYYY-MM-DD.
import { addDays, mondayOf, weekdayOf } from './time';

export type CalendarMode = 'month' | 'week';

/** The first day of the month `offset` months from today's month. */
export function monthStart(today: string, offset: number): string {
  const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + offset, 1));
  return d.toISOString().slice(0, 10);
}

/** Cells of a month grid: null for the blank days before the 1st, then each day. */
export function monthCells(today: string, offset: number): (string | null)[] {
  const first = monthStart(today, offset);
  const lead = (weekdayOf(first) + 6) % 7;
  const days = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: lead + days }, (_, i) => (i < lead ? null : addDays(first, i - lead)));
}

/** The seven days (Monday to Sunday) of the week `offset` weeks from today's week. */
export function weekDays(today: string, offset: number): string[] {
  const mon = addDays(mondayOf(today), offset * 7);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthTitle = (first: string) => `${MONTHS[Number(first.slice(5, 7)) - 1]} ${first.slice(0, 4)}`;
export const weekTitle = (days: readonly string[]) => {
  const a = days[0]!, b = days[6]!;
  const part = (d: string) => `${SHORT[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
  return a.slice(0, 4) === b.slice(0, 4) ? `${part(a)} to ${part(b)}, ${b.slice(0, 4)}` : `${part(a)}, ${a.slice(0, 4)} to ${part(b)}, ${b.slice(0, 4)}`;
};
