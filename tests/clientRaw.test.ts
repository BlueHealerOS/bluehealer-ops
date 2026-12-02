import { describe, expect, it } from 'vitest';
import { GraphClient, GraphError } from '../src/graph/client';

const make = (fetchFn: typeof fetch, extra: { maxRetries?: number } = {}) => new GraphClient({ getToken: async () => 't', fetchFn, sleep: async () => {}, ...extra });

describe('GraphClient file content support', () => {
  it('reads text and binary responses without Accept: application/json', async () => {
    const seen: Headers[] = [];
    const fetchFn: typeof fetch = async (_u, init) => { seen.push(new Headers(init?.headers)); return new Response(new Uint8Array([1, 2, 3])); };
    const c = make(fetchFn);
    expect(new Uint8Array(await c.request<ArrayBuffer>('GET', '/x', { responseType: 'arrayBuffer' }))).toEqual(new Uint8Array([1, 2, 3]));
    expect(await c.request<string>('GET', '/x', { responseType: 'text' })).toBe('\u0001\u0002\u0003');
    expect(seen[0]!.get('Accept')).toBe('*/*');
  });
  it('sends rawBody untouched with the caller Content-Type and conditional headers', async () => {
    let init: RequestInit | undefined;
    const fetchFn: typeof fetch = async (_u, i) => { init = i; return new Response('{"eTag":"\\"2\\""}', { status: 200 }); };
    await make(fetchFn).request('PUT', '/x', { rawBody: 'hello', headers: { 'Content-Type': 'text/plain', 'If-Match': '"1"' } });
    expect(init?.body).toBe('hello');
    const h = new Headers(init?.headers);
    expect(h.get('Content-Type')).toBe('text/plain');
    expect(h.get('If-Match')).toBe('"1"');
  });
  it('keeps JSON behaviour unchanged by default', async () => {
    let init: RequestInit | undefined;
    const fetchFn: typeof fetch = async (_u, i) => { init = i; return new Response('{"a":1}'); };
    expect(await make(fetchFn).request('POST', '/x', { body: { b: 2 } })).toEqual({ a: 1 });
    expect(init?.body).toBe('{"b":2}');
    expect(new Headers(init?.headers).get('Accept')).toBe('application/json');
  });
  it('a per-request maxRetries overrides the client default', async () => {
    let calls = 0; const sleeps: number[] = [];
    const fetchFn: typeof fetch = async () => { calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }); };
    const c = new GraphClient({ getToken: async () => 't', fetchFn, sleep: async (ms) => { sleeps.push(ms); } });
    await expect(c.request('GET', '/x', { maxRetries: 1 })).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(2000);
  });
  it('raises 412 as a GraphError', async () => {
    const fetchFn: typeof fetch = async () => new Response('{"error":{"code":"preconditionFailed","message":"x"}}', { status: 412 });
    const e = await make(fetchFn).request('PUT', '/x', { rawBody: 'a' }).catch((x) => x);
    expect(e).toBeInstanceOf(GraphError);
    expect(e).toMatchObject({ status: 412, code: 'preconditionFailed' });
  });
  it('raw() returns the response untouched, including errors and Retry-After, and does not retry', async () => {
    let calls = 0;
    const fetchFn: typeof fetch = async () => { calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '7' } }); };
    const res = await make(fetchFn).raw('GET', '/x');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('7');
    expect(calls).toBe(1);
  });
  it('raw() sends the bearer token for the core scopes only', async () => {
    const scopes: string[][] = []; let auth = '';
    const fetchFn: typeof fetch = async (_u, i) => { auth = new Headers(i?.headers).get('Authorization') ?? ''; return new Response('{}'); };
    await new GraphClient({ getToken: async (s) => { scopes.push(s); return 'tok'; }, fetchFn }).raw('GET', '/x');
    expect(scopes).toEqual([['User.Read', 'Sites.Selected']]);
    expect(auth).toBe('Bearer tok');
  });
});
