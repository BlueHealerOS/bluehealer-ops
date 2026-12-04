import { describe, expect, it } from 'vitest';
import { GraphError } from '../../src/graph/client';
import { modelReadMessage } from '../../src/engineering/modelErrors';

describe('modelReadMessage', () => {
  it('explains a 403', () => {
    const m = modelReadMessage('models/a.glb', new GraphError(403, 'accessDenied', 'x'));
    expect(m).toContain('do not have access'); expect(m).toContain('models/a.glb');
  });
  it('explains a missing file from a Graph 404 and from the file system error', () => {
    expect(modelReadMessage('models/a.glb', new GraphError(404, 'itemNotFound', 'x'))).toContain('not in the bundle folder');
    expect(modelReadMessage('models/a.glb', new Error('not found: models/a.glb'))).toContain('not in the bundle folder');
  });
  it('explains throttling and expiry, and keeps other messages', () => {
    expect(modelReadMessage('m.glb', new GraphError(429, 'tooManyRequests', 'x'))).toContain('busy');
    expect(modelReadMessage('m.glb', new GraphError(401, 'x', 'x'))).toContain('sign-in');
    expect(modelReadMessage('m.glb', new Error('boom'))).toBe('The model m.glb could not be read: boom');
  });
});
