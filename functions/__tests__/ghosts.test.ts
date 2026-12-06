import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_GHOSTS } from '../../packages/core/src/seedGhosts';
import { onRequestGet, onRequestPost, sanitizeName, type Env } from '../api/ghosts';
import { jevTimeoutMs } from '../lib/jevClient';

const SECRET = 'sk-or-test-SECRET-123';
const R2 = SEED_GHOSTS.filter((g) => g.round === 2);
const R6 = SEED_GHOSTS.filter((g) => g.round === 6);

function makeKv(initial: Record<string, unknown> = {}) {
  const store = new Map<string, string>(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  const put = vi.fn(async (k: string, v: string, _o?: { expirationTtl?: number }) => {
    store.set(k, v);
  });
  const kv = {
    get: vi.fn(async (k: string) => (store.has(k) ? JSON.parse(store.get(k) as string) : null)),
    put,
  };
  return { kv: kv as unknown as KVNamespace, put, store };
}

function stubCaches() {
  const map = new Map<string, Response>();
  vi.stubGlobal('caches', {
    default: {
      match: vi.fn(async (req: Request) => map.get(req.url)?.clone()),
      put: vi.fn(async (req: Request, res: Response) => {
        map.set(req.url, res);
      }),
    },
  });
  return map;
}

const ctx = (request: Request, env: Env) => ({ request, env, waitUntil: (p: Promise<unknown>) => void p.catch(() => undefined) });
const get = (qs: string, env: Env, headers: Record<string, string> = {}) =>
  onRequestGet(ctx(new Request(`https://x.test/api/ghosts?${qs}`, { headers }), env));
const post = (body: unknown, env: Env, headers: Record<string, string> = {}) =>
  onRequestPost(ctx(new Request('https://x.test/api/ghosts', { method: 'POST', body: JSON.stringify(body), headers }), env));
const read = async (res: Response | Promise<Response>) => (await res).json() as Promise<{ source?: string; ghosts?: any[]; ok?: boolean; error?: string }>;

const shard = (round: number, names: [string, string][]) =>
  Object.fromEntries([[`bucket:r${round}:s0`, names.map(([name, vsCode], i) => ({ name, vsCode, t: i }))]]);

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  stubCaches();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const jevOk = (choice: string, intentKey: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ choice, intentKey }) } }] }), { status: 200 });

describe('GET /api/ghosts', () => {
  it('reports unbound, disabled, empty and kv', async () => {
    expect((await read(get('round=2', {}))).source).toBe('unbound');
    const { kv } = makeKv();
    expect((await read(get('round=2', { RIG0_GHOSTS: kv, GHOSTS_MODE: 'off' }))).source).toBe('disabled');
    expect((await read(get('round=2', { RIG0_GHOSTS: kv }))).source).toBe('empty');
    const filled = makeKv(shard(2, [['@DUCK_LORD', R2[0].vsCode]]));
    const body = await read(get('round=2', { RIG0_GHOSTS: filled.kv }));
    expect(body.source).toBe('kv');
    expect(body.ghosts?.[0].vsCode).toBe(R2[0].vsCode);
  });

  it('rejects an out of range round and drops illegal stored codes', async () => {
    const { kv } = makeKv(shard(2, [['@POISON', R6[0].vsCode]]));
    expect((await get('round=1', { RIG0_GHOSTS: kv })).status).toBe(400);
    expect((await read(get('round=2', { RIG0_GHOSTS: kv }))).source).toBe('empty');
  });

  it('never writes KV on GET, with or without Jev', async () => {
    const { kv, put } = makeKv(shard(2, [['@A', R2[0].vsCode]]));
    const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    const env: Env = { RIG0_GHOSTS: kv, JEV_API_KEY: SECRET, JEV_MODE: 'on' };
    expect((await read(get('round=2', env))).source).toBe('jev');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await get('round=3', { RIG0_GHOSTS: kv });
    expect(put).not.toHaveBeenCalled();
  });
});

describe('Jev', () => {
  const kvWith = () => makeKv(shard(2, [['@A', R2[0].vsCode]])).kv;

  it('sends an OpenRouter request and returns one tagged, legal ghost', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'anti_heavy'));
    vi.stubGlobal('fetch', fetchMock);
    const body = await read(get('round=2', { RIG0_GHOSTS: kvWith(), JEV_API_KEY: SECRET, JEV_MODE: 'on' }));
    expect(body.source).toBe('jev');
    expect(body.ghosts).toHaveLength(1);
    expect(body.ghosts?.[0].aiTag).toEqual({ provider: 'jev', mode: 'matchmaker', intentKey: 'anti_heavy' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(headers['HTTP-Referer']).toBe('https://rig-zero.pages.dev');
    expect(headers['X-Title']).toBe('RIG-0');
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe('anthropic/claude-haiku-5.5');
    expect(sent.response_format).toEqual({ type: 'json_object' });
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(JSON.stringify(sent.messages)).not.toContain('@A');
  });

  it('uses nemesis at R4 with history, matchmaker with matchmaker_only', async () => {
    const r4 = SEED_GHOSTS.filter((g) => g.round === 4);
    const kv = makeKv(shard(4, [['@A', r4[0].vsCode]])).kv;
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'anti_trickster')));
    const history = encodeURIComponent(JSON.stringify([{ round: 2, won: true, vsCode: R2[0].vsCode }]));
    const nemesis = await read(get(`round=4&history=${history}`, { RIG0_GHOSTS: kv, JEV_API_KEY: SECRET, JEV_MODE: 'on' }, { 'CF-Connecting-IP': '1.1.1.1' }));
    expect(nemesis.ghosts?.[0].aiTag.mode).toBe('nemesis');
    const history2 = encodeURIComponent(JSON.stringify([{ round: 2, won: false, vsCode: R2[0].vsCode }]));
    const mm = await read(get(`round=4&history=${history2}`, { RIG0_GHOSTS: kv, JEV_API_KEY: SECRET, JEV_MODE: 'matchmaker_only' }, { 'CF-Connecting-IP': '2.2.2.2' }));
    expect(mm.ghosts?.[0].aiTag.mode).toBe('matchmaker');
  });

  async function expectFallback(env: Partial<Env>, reason: string) {
    const body = await read(get('round=2', { RIG0_GHOSTS: kvWith(), ...env }));
    expect(body.source).toBe('kv');
    expect(body.ghosts?.[0].aiTag).toBeUndefined();
    const logs = JSON.stringify(warn.mock.calls);
    expect(logs).toContain(reason);
    expect(logs).not.toContain(SECRET);
    expect(logs.toLowerCase()).not.toContain('authorization');
    expect(logs).not.toContain('bearer');
  }

  it('falls back on timeout', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    await expectFallback({ JEV_API_KEY: SECRET, JEV_MODE: 'on', JEV_TIMEOUT_MS: '100' }, 'timeout');
  });

  it('falls back on http error without leaking the upstream body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`upstream says ${SECRET}`, { status: 500 })));
    await expectFallback({ JEV_API_KEY: SECRET, JEV_MODE: 'on' }, 'http_error');
  });

  it('falls back on an illegal or unknown choice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c9', 'anti_heavy')));
    await expectFallback({ JEV_API_KEY: SECRET, JEV_MODE: 'on' }, 'illegal_build');
  });

  it('falls back on an unknown intentKey', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'made_up')));
    await expectFallback({ JEV_API_KEY: SECRET, JEV_MODE: 'on' }, 'illegal_build');
  });

  it('stays off without a key or with JEV_MODE=off, and never calls upstream', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await read(get('round=2', { RIG0_GHOSTS: kvWith(), JEV_MODE: 'on' }))).source).toBe('kv');
    expect((await read(get('round=2', { RIG0_GHOSTS: kvWith(), JEV_API_KEY: SECRET, JEV_MODE: 'off' }))).source).toBe('kv');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rate-limits Jev per IP through the edge cache', async () => {
    const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    const env: Env = { RIG0_GHOSTS: kvWith(), JEV_API_KEY: SECRET, JEV_MODE: 'on' };
    const h = { 'CF-Connecting-IP': '9.9.9.9' };
    await get('round=2&limit=5', env, h);
    await get('round=2&limit=4', env, h);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clamps the timeout to [100, 800], default 320', () => {
    expect(jevTimeoutMs({})).toBe(320);
    expect(jevTimeoutMs({ JEV_TIMEOUT_MS: '5' })).toBe(100);
    expect(jevTimeoutMs({ JEV_TIMEOUT_MS: '99999' })).toBe(800);
    expect(jevTimeoutMs({ JEV_TIMEOUT_MS: 'abc' })).toBe(320);
    expect(jevTimeoutMs({ JEV_TIMEOUT_MS: '500' })).toBe(500);
  });
});

describe('POST /api/ghosts', () => {
  const good = { vsCode: R2[0].vsCode, name: '@DUCK_LORD', round: 2, final: false };

  it('stores a legal build in a shard with a TTL of at least 60s', async () => {
    const { kv, put } = makeKv();
    const res = await read(post(good, { RIG0_GHOSTS: kv }));
    expect(res.ok).toBe(true);
    expect(put).toHaveBeenCalledTimes(1);
    const [key, value, opts] = put.mock.calls[0];
    expect(key).toMatch(/^bucket:r2:s[0-3]$/);
    expect(JSON.parse(value)[0].vsCode).toBe(R2[0].vsCode);
    expect(opts?.expirationTtl).toBeGreaterThanOrEqual(60);
  });

  it('rejects poison builds, bad names, oversize bodies and honours readonly/off', async () => {
    const { kv, put } = makeKv();
    const env: Env = { RIG0_GHOSTS: kv };
    expect((await post({ ...good, vsCode: R6[0].vsCode }, env, { 'CF-Connecting-IP': 'a' })).status).toBe(400);
    expect((await post({ ...good, name: '!!!' }, env, { 'CF-Connecting-IP': 'b' })).status).toBe(400);
    expect((await post({ ...good, round: 1 }, env, { 'CF-Connecting-IP': 'c' })).status).toBe(400);
    expect((await post({ ...good, pad: 'x'.repeat(2000) }, env, { 'CF-Connecting-IP': 'd' })).status).toBe(413);
    expect((await read(post(good, { ...env, GHOSTS_MODE: 'readonly' }))).ok).toBe(false);
    expect((await read(post(good, { ...env, GHOSTS_MODE: 'off' }))).ok).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });

  it('rate-limits by IP through caches.default', async () => {
    const { kv } = makeKv();
    const env: Env = { RIG0_GHOSTS: kv };
    const h = { 'CF-Connecting-IP': '3.3.3.3' };
    expect((await post(good, env, h)).status).toBe(200);
    expect((await post(good, env, h)).status).toBe(429);
  });

  it('does not throw when KV.put fails', async () => {
    const { kv, put } = makeKv();
    put.mockRejectedValueOnce(new Error('limit'));
    const res = await post(good, { RIG0_GHOSTS: kv });
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(false);
  });

  it('name filter keeps safe characters and truncates to 16', () => {
    expect(sanitizeName('  A<b>c  ')).toBe('Abc');
    expect(sanitizeName('x'.repeat(40))).toHaveLength(16);
    expect(sanitizeName(['fu', 'ck'].join(''))).toBeNull();
  });
});
