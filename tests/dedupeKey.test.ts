import { describe, expect, it } from 'vitest';
import { emailKey, KEY_RE, makeKey, nameKey, normalizeUrl, orgKey, personEmailKeys, randomSalt, SALT_RE, sha256Hex, urlKey } from '../src/domain/dedupeKey';

// Invented values only. The two vectors were computed independently with Node's crypto module, so a routine can be checked against them.
const SALT = '0123456789abcdef0123456789abcdef';
describe('dedupe keys', () => {
  it('SHA-256 of a known string', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('matches the published check vectors', async () => {
    expect(await emailKey('Avery.Placeholder@Example.com ', SALT)).toBe('e:2fbe24ee4c234e27dcc3859ba650ceb0');
    expect(await urlKey('https://www.example.com/tools/widget/?utm_source=x#top', SALT)).toBe('u:74c023bc7c4c596a9703d55ac9766aa2');
  });
  it('always has the documented format and depends on the salt', async () => {
    const a = await makeKey('e', 'x@example.com', SALT), b = await makeKey('e', 'x@example.com', 'f'.repeat(32));
    expect(a).toMatch(KEY_RE); expect(a).not.toBe(b);
  });
  it('normalizes web links', () => {
    expect(normalizeUrl('HTTPS://WWW.Example.com/A/b/?utm_medium=m&fbclid=1&q=2#frag')).toBe('example.com/A/b?q=2');
    expect(normalizeUrl('https://example.com/')).toBe('example.com');
    expect(normalizeUrl('https://example.com/p?b=2&a=1')).toBe('example.com/p?a=1&b=2');
    expect(normalizeUrl('https://www.linkedin.com/in/Avery-Placeholder/details/experience/?trk=x')).toBe('linkedin.com/in/avery-placeholder');
    expect(normalizeUrl('https://github.com/Example-Org/repo/issues')).toBe('github.com/example-org');
    for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'not a url', 'http://localhost/a', '', undefined]) expect(normalizeUrl(bad as string)).toBeUndefined();
  });
  it('treats the same address in different forms as one key, and placeholders as none', async () => {
    expect(await emailKey('A@Example.com', SALT)).toBe(await emailKey(' a@example.COM', SALT));
    for (const bad of ['noreply@example.com', 'none', 'n/a', '', 'no at sign', undefined]) expect(await emailKey(bad, SALT)).toBeUndefined();
  });
  it('keys every address of a person once', async () => {
    const keys = await personEmailKeys({ Email: 'a@example.com', OtherEmails: 'b@example.com\nA@example.com; c@example.com' }, SALT);
    expect(keys).toHaveLength(3); expect(new Set(keys).size).toBe(3);
  });
  it('keys organizations by domain, else by name, and people by name plus organization', async () => {
    expect(await orgKey('https://www.Example.org/about', SALT)).toBe(await orgKey('example.org', SALT));
    expect((await orgKey('Example Clinic', SALT))).toMatch(/^o:/);
    expect(await nameKey('Dr. Avery Placeholder', 'example.org', SALT)).toBe(await nameKey('Avery Placeholder', 'www.example.org', SALT));
    expect(await nameKey('Avery Placeholder', 'example.org', SALT)).not.toBe(await nameKey('Avery Placeholder', 'other.org', SALT));
  });
  it('creates salts that are hexadecimal and different each time', () => {
    const a = randomSalt(), b = randomSalt();
    expect(a).toMatch(SALT_RE); expect(a).not.toBe(b); expect(a).toHaveLength(64);
  });
});
