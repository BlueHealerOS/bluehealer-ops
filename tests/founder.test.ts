import { describe, expect, it } from 'vitest';
import { founderFromAccount } from '../src/auth/founder';

describe('founder from the signed-in account', () => {
  it('reads the first name or the start of the address', () => {
    expect(founderFromAccount({ name: 'Santiago Example', username: 'x@example.test' })).toBe('Santiago');
    expect(founderFromAccount({ name: 'Example, Jay', username: 'x@example.test' })).toBeNull(); // surname order is not guessed
    expect(founderFromAccount({ name: 'Jay Example', username: 'x@example.test' })).toBe('Jay');
    expect(founderFromAccount({ name: 'J. Example', username: 'jay.example@example.test' })).toBe('Jay');
    expect(founderFromAccount({ name: 'S. Example', username: 'santiago@example.test' })).toBe('Santiago');
  });
  it('returns null for any other account, so the remembered choice applies', () => {
    expect(founderFromAccount({ name: 'Test Founder', username: 'founder@example.test' })).toBeNull();
    expect(founderFromAccount({ name: 'Jayden Example', username: 'jayden@example.test' })).toBeNull();
  });
});
