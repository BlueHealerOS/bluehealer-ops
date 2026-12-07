import { describe, expect, it } from 'vitest';
import { milestonesInRange, msBarStart, rangeWindow, type MsRange } from '../src/domain/milestones';

describe('milestone ranges', () => {
  const today = '2026-12-07'; // fourth quarter
  const m = (TargetDate: string, StartDate?: string) => ({ TargetDate, StartDate });
  it('uses calendar quarters', () => {
    expect(rangeWindow('thisq', today)).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    expect(rangeWindow('next2', today)).toEqual({ start: '2026-10-01', end: '2027-03-31' });
    expect(rangeWindow('next4', today)).toEqual({ start: '2026-10-01', end: '2027-09-30' });
    expect(rangeWindow('historical', today)?.end).toBe('2026-12-06');
    expect(rangeWindow('all', today)).toBeUndefined();
  });
  it('starts a bar four weeks before the target when no start is set', () => {
    expect(msBarStart(m('2027-02-26'))).toBe('2027-01-29');
    expect(msBarStart(m('2027-02-26', '2027-01-04'))).toBe('2027-01-04');
    expect(msBarStart(m('2027-02-26', '2027-03-01'))).toBe('2027-01-29'); // a start after the target is ignored
  });
  it('keeps milestones whose bar touches the window, and none without a date', () => {
    const all = [m('2026-11-15'), m('2027-02-26'), m('2027-08-01'), m('2026-06-30'), { TargetDate: undefined, StartDate: undefined }];
    const pick = (r: MsRange) => milestonesInRange(all, r, today).map((x) => x.TargetDate);
    expect(pick('thisq')).toEqual(['2026-11-15']);
    expect(pick('next2')).toEqual(['2026-11-15', '2027-02-26']);
    expect(pick('next4')).toEqual(['2026-11-15', '2027-02-26', '2027-08-01']);
    expect(pick('historical')).toEqual(['2026-11-15', '2026-06-30']);
    expect(pick('all')).toHaveLength(4);
  });
});
