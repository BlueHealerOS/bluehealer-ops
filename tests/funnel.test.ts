import { describe, expect, it } from 'vitest';
import { funnel, funnelLine, median, type FunnelIntake } from '../src/domain/funnel';

// Invented rows. Week of Monday 2026-11-30 to Sunday 2026-12-06 (Eastern). "Now" is Sunday evening 2026-12-06.
const WEEK = '2026-11-30';
const NOW = new Date('2026-12-07T01:30:00Z'); // 20:30 Sunday Eastern
const row = (o: FunnelIntake): FunnelIntake => o;

describe('funnel', () => {
  it('counts each measure in the week', () => {
    const intake: FunnelIntake[] = [
      row({ TriageState: 'New', ReceivedAt: '2026-12-01T15:00:00Z' }),
      row({ TriageState: 'Registered', ReceivedAt: '2026-12-02T15:00:00Z', StateChangedAt: '2026-12-02T16:00:00Z' }),
      row({ TriageState: 'Proposed', ReceivedAt: '2026-11-20T15:00:00Z', StateChangedAt: '2026-12-03T16:00:00Z' }),
      row({ TriageState: 'Accepted', ReceivedAt: '2026-11-20T15:00:00Z', StateChangedAt: '2026-12-04T16:00:00Z' }),
      row({ TriageState: 'Converted', ReceivedAt: '2026-11-20T15:00:00Z', StateChangedAt: '2026-12-04T17:00:00Z' }),
      row({ TriageState: 'Parked', ReceivedAt: '2026-11-20T15:00:00Z', StateChangedAt: '2026-12-05T16:00:00Z' }),
      row({ TriageState: 'Rejected', ReceivedAt: '2026-11-20T15:00:00Z', StateChangedAt: '2026-12-05T17:00:00Z' }),
      row({ TriageState: 'Rejected', ReceivedAt: '2026-11-01T15:00:00Z', StateChangedAt: '2026-11-10T17:00:00Z' }), // earlier week
    ];
    const f = funnel(intake, [{ id: 1, IntakeId: 9, CompletedAt: '2026-12-04T12:00:00Z' }, { id: 2, IntakeId: 9, CompletedAt: '2026-11-20T12:00:00Z' }, { id: 3, CompletedAt: '2026-12-04T12:00:00Z' }], WEEK, NOW);
    expect(f).toMatchObject({ in: 2, registered: 4, matured: 3, pushed: 2, closed: 1, parked: 1, rejected: 1, weekStart: WEEK, weekEnd: '2026-12-06' });
    expect(funnelLine(f)).toMatch(/^This week: 2 in, 4 registered, 3 matured, 2 pushed, 1 closed, 1 parked, 1 rejected\./);
  });

  it('uses the Eastern week at its edges', () => {
    const f = funnel([
      row({ TriageState: 'New', ReceivedAt: '2026-12-01T04:59:00Z' }),   // Mon 2026-11-30 23:59 Eastern: in the week
      row({ TriageState: 'New', ReceivedAt: '2026-11-30T04:59:00Z' }),   // Sun 2026-11-29 23:59 Eastern: last week
      row({ TriageState: 'New', ReceivedAt: '2026-12-07T04:59:00Z' }),   // Sun 2026-12-06 23:59 Eastern: in the week
      row({ TriageState: 'New', ReceivedAt: '2026-12-07T05:00:00Z' }),   // Mon 2026-12-07 00:00 Eastern: next week
    ], [], WEEK, NOW);
    expect(f.in).toBe(2);
  });

  it('counts a closed task once and only with an intake link', () => {
    const f = funnel([], [{ id: 5, IntakeId: 1, CompletedAt: '2026-12-02T12:00:00Z' }, { id: 5, IntakeId: 1, CompletedAt: '2026-12-02T12:00:00Z' }, { id: 6, CompletedAt: '2026-12-02T12:00:00Z' }, { id: 7, IntakeId: 2 }], WEEK, NOW);
    expect(f.closed).toBe(1);
  });

  it('measures stuck rows from the last change, else from receipt, and ignores finished rows', () => {
    const f = funnel([
      row({ TriageState: 'Triaged', ReceivedAt: '2026-11-01T12:00:00Z', StateChangedAt: '2026-12-05T12:00:00Z' }), // changed recently: not stuck
      row({ TriageState: 'Registered', ReceivedAt: '2026-12-05T12:00:00Z', StateChangedAt: '2026-11-20T12:00:00Z' }), // stuck
      row({ TriageState: 'New', ReceivedAt: '2026-11-25T12:00:00Z' }), // no change time: from receipt, 11 days
      row({ TriageState: 'New', ReceivedAt: '2026-11-29T12:00:00Z' }), // 7 days exactly: not over
      row({ TriageState: 'Parked', ReceivedAt: '2026-10-01T12:00:00Z', StateChangedAt: '2026-10-02T12:00:00Z' }),
      row({ TriageState: 'Accepted', ReceivedAt: '2026-10-01T12:00:00Z', StateChangedAt: '2026-10-02T12:00:00Z' }),
    ], [], WEEK, NOW);
    expect(f.open).toBe(4);
    expect(f.stuck).toBe(2);
  });

  it('gives the median age of open rows, and null when none', () => {
    const f = funnel([
      row({ TriageState: 'New', ReceivedAt: '2026-12-05T12:00:00Z' }), // 1 day
      row({ TriageState: 'New', ReceivedAt: '2026-12-03T12:00:00Z' }), // 3 days
      row({ TriageState: 'New', ReceivedAt: '2026-11-26T12:00:00Z' }), // 10 days
    ], [], WEEK, NOW);
    expect(f.medianAgeDays).toBe(3);
    expect(funnel([], [], WEEK, NOW).medianAgeDays).toBeNull();
    expect(funnelLine(funnel([], [], WEEK, NOW))).toContain('no open items');
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('splits rows received in the week by domain, and reads a blank domain as BlueHealer', () => {
    const f = funnel([
      row({ TriageState: 'New', ReceivedAt: '2026-12-01T15:00:00Z' }),
      row({ TriageState: 'Proposed', ReceivedAt: '2026-12-01T15:00:00Z', Domain: 'JHU' }),
      row({ TriageState: 'Proposed', ReceivedAt: '2026-12-02T15:00:00Z', Domain: 'Vector Control' }),
    ], [], WEEK, NOW);
    expect(f.inByDomain).toEqual({ BlueHealer: 1, JHU: 1, 'Vector Control': 1 });
  });

  it('treats a blank state as New and an unreadable date as missing', () => {
    const f = funnel([row({ ReceivedAt: 'not a date' }), row({ ReceivedAt: '2026-12-02' })], [], WEEK, NOW);
    expect(f.in).toBe(1);
    expect(f.open).toBe(2);
  });

  it('returns numbers only: no field of the result can hold row text', () => {
    const f = funnel([row({ TriageState: 'New', ReceivedAt: '2026-12-01T15:00:00Z' })], [], WEEK, NOW);
    const leaves = JSON.stringify(f, (_k, v) => (typeof v === 'string' ? `S:${v}` : v)).match(/S:[^"]*/g) ?? [];
    expect(leaves.sort()).toEqual(['S:2026-11-30', 'S:2026-12-06']); // the week bounds only
  });
});
