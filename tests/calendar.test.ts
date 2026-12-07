import { describe, expect, it } from 'vitest';
import { monthCells, monthStart, monthTitle, weekDays, weekTitle } from '../src/domain/calendar';

describe('calendar grids', () => {
  const today = '2026-12-09'; // a Wednesday
  it('builds a Monday-first month with blanks before the 1st', () => {
    const c = monthCells(today, 0);
    expect(c.slice(0, 2)).toEqual([null, '2026-12-01']); // 1 Dec 2026 is a Tuesday
    expect(c.filter(Boolean)).toHaveLength(31);
    expect(c.at(-1)).toBe('2026-12-31');
  });
  it('moves by month across a year end', () => {
    expect(monthStart(today, 1)).toBe('2027-01-01');
    expect(monthStart(today, -12)).toBe('2025-12-01');
    expect(monthTitle(monthStart(today, 2))).toBe('February 2027');
  });
  it('builds a week from Monday to Sunday and moves by week', () => {
    expect(weekDays(today, 0)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(weekDays(today, 1)[0]).toBe('2026-12-14');
    expect(weekDays('2026-12-13', 0)[0]).toBe('2026-12-07'); // a Sunday belongs to the week before
  });
  it('titles a week, including one across a year end', () => {
    expect(weekTitle(weekDays(today, 0))).toBe('Dec 7 to Dec 13, 2026');
    expect(weekTitle(weekDays(today, 3))).toBe('Dec 28, 2026 to Jan 3, 2027');
  });
});
