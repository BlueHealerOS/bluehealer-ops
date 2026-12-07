import { describe, expect, it } from 'vitest';
import { isFailure, noteFields } from '../src/ui/request/QuickNotes';

describe('quick notes', () => {
  const now = '2026-12-01T15:00:00Z';
  it('writes a note to Intake with the route and version only', () => {
    const f = noteFields('Note', '  Check the fictional vendor quote\nsecond line  ', 'Santiago', '#/tasks/board?chip=attention', now);
    expect(f).toMatchObject({ Title: 'Note: Check the fictional vendor quote', Raw: 'Check the fictional vendor quote\nsecond line', RawSource: 'app request', RequestType: 'Note', TriageState: 'New', Owner: 'Santiago', Route: '#/tasks/board', ReceivedAt: now });
    expect(f.Labels).toBeUndefined();
  });
  it('tags a failure for monitoring', () => {
    const f = noteFields('Failure', 'Weekly sync did not run', 'Jay', '#/tasks/list', now);
    expect(f).toMatchObject({ RequestType: 'Failure', Labels: 'monitoring' });
    expect(isFailure(f)).toBe(true);
    expect(isFailure({ RequestType: 'Idea' })).toBe(false);
  });
  it('shortens a long first line', () => {
    expect(String(noteFields('Idea', 'x'.repeat(200), 'Jay', '#/', now).Title).length).toBeLessThan(80);
  });
});
