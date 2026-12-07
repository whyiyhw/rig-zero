import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_GHOSTS } from '../../packages/core/src/seedGhosts';
import { jevShortlist, onRequestGet, onRequestPost, sanitizeName, type Env } from '../api/ghosts';
import { describeCandidate, jevBgTimeoutMs } from '../lib/jevClient';
import { ghostHeft } from '../../packages/core/src/matchmaker';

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

let pending: Promise<unknown>[] = [];
const flush = async () => {
  await Promise.all(pending);
  pending = [];
};
const ctx = (request: Request, env: Env) => ({
  request,
  env,
  waitUntil: (p: Promise<unknown>) => {
    pending.push(p.catch(() => undefined));
  },
});
const get = (qs: string, env: Env, headers: Record<string, string> = {}) =>
  onRequestGet(ctx(new Request(`https://x.test/api/ghosts?${qs}`, { headers }), env));
const post = (body: unknown, env: Env, headers: Record<string, string> = {}) =>
  onRequestPost(ctx(new Request('https://x.test/api/ghosts', { method: 'POST', body: JSON.stringify(body), headers }), env));
const read = async (res: Response | Promise<Response>) => (await res).json() as Promise<{ source?: string; ghosts?: any[]; ok?: boolean; error?: string }>;

const shard = (round: number, names: [string, string][]) =>
  Object.fromEntries([[`bucket:r${round}:s0`, names.map(([name, vsCode], i) => ({ name, vsCode, t: i }))]]);

let warn: ReturnType<typeof vi.spyOn>;
let cacheMap: Map<string, Response>;
beforeEach(() => {
  pending = [];
  cacheMap = stubCaches();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A Jev decisions answer: two `choice` questions, opponent and intent. */
const jevOk = (choice: string, intentKey: string, confidence = 0.8) =>
  new Response(
    JSON.stringify({
      model: 'typesafe/jev-1.14-20261014',
      answers: {
        opponent: { type: 'choice', choice, probabilities: { [choice]: 0.9 }, confidence },
        intent: { type: 'choice', choice: intentKey, probabilities: { [intentKey]: 0.9 }, confidence: 0.7 },
      },
      usage: { cost: 0.00002 },
      provider: 'TypeSafe',
    }),
    { status: 200 },
  );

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
    expect((await read(get('round=2', env))).source).toBe('kv');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await read(get('round=2', env))).source).toBe('jev');
    await get('round=3', { RIG0_GHOSTS: kv });
    expect(put).not.toHaveBeenCalled();
  });
});

describe('Jev (async budget)', () => {
  const kvWith = () => makeKv(shard(2, [['@A', R2[0].vsCode]])).kv;
  const baseEnv = (): Env => ({ RIG0_GHOSTS: kvWith(), JEV_API_KEY: SECRET, JEV_MODE: 'on' });
  const bucketKey = (round: number, mode: string, bucket = '0.-.-.none') => `https://rig-zero.internal/jev/${round}/${mode}/${encodeURIComponent(bucket)}`;
  const flightKey = (round: number, mode: string, bucket = '0.-.-.none') => `https://rig-zero.internal/jevfly/${round}/${mode}/${encodeURIComponent(bucket)}`;

  it('miss: answers kv/empty immediately and calls Jev in the background; next request is source=jev with full aiTag', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'anti_heavy'));
    vi.stubGlobal('fetch', fetchMock);
    const env = baseEnv();
    const first = await read(get('round=2', env));
    expect(first.source).toBe('kv');
    expect(first.ghosts?.[0].aiTag).toBeUndefined();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/alpha/decisions');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${SECRET}`);
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe('typesafe/jev-1.14-20261014');
    expect(sent.messages).toBeUndefined();
    expect(sent.questions.opponent.type).toBe('choice');
    expect(Object.keys(sent.questions.opponent.criteria).length).toBeGreaterThan(0);
    expect(Object.keys(sent.questions.opponent.criteria).length).toBeLessThanOrEqual(4);
    expect(sent.questions.intent).toEqual({ type: 'choice', criteria: expect.objectContaining({ anti_heavy: expect.any(String), balanced_rival: expect.any(String) }) });
    expect(typeof sent.state.task).toBe('string');
    // Names never leave the server; only hull, parts and knob do.
    expect(JSON.stringify(sent)).not.toContain('@A');
    expect(JSON.stringify(sent)).not.toContain(SECRET);

    const second = await read(get('round=2', env));
    expect(second.source).toBe('jev');
    expect(second.ghosts).toHaveLength(1);
    expect(second.ghosts?.[0].aiTag).toEqual({ provider: 'jev', mode: 'matchmaker', intentKey: 'anti_heavy' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('miss with an empty pool answers empty, then jev from seeds', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'balanced_rival')));
    const env: Env = { RIG0_GHOSTS: makeKv().kv, JEV_API_KEY: SECRET, JEV_MODE: 'on' };
    expect((await read(get('round=2', env))).source).toBe('empty');
    await flush();
    expect((await read(get('round=2', env))).source).toBe('jev');
  });

  it('a cached jev result is not hidden by an older feed cache', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'balanced_rival')));
    const env = baseEnv();
    expect((await read(get('round=2', env))).source).toBe('kv');
    await flush();
    expect([...cacheMap.keys()].some((k) => k.includes('/feed/'))).toBe(true);
    expect((await read(get('round=2', env))).source).toBe('jev');
  });

  it('uses nemesis at R4 with history, matchmaker with matchmaker_only', async () => {
    const r4 = SEED_GHOSTS.filter((g) => g.round === 4);
    const kv = makeKv(shard(4, [['@A', r4[0].vsCode]])).kv;
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'anti_trickster')));
    const history = encodeURIComponent(JSON.stringify([{ round: 2, won: true, vsCode: R2[0].vsCode }]));
    const e1: Env = { RIG0_GHOSTS: kv, JEV_API_KEY: SECRET, JEV_MODE: 'on' };
    await get(`round=4&history=${history}`, e1, { 'CF-Connecting-IP': '1.1.1.1' });
    await flush();
    const nemesis = await read(get(`round=4&history=${history}`, e1, { 'CF-Connecting-IP': '1.1.1.1' }));
    expect(nemesis.ghosts?.[0].aiTag.mode).toBe('nemesis');
    const history2 = encodeURIComponent(JSON.stringify([{ round: 2, won: false, vsCode: R2[0].vsCode }]));
    const e2: Env = { RIG0_GHOSTS: kv, JEV_API_KEY: SECRET, JEV_MODE: 'matchmaker_only' };
    await get(`round=4&history=${history2}`, e2, { 'CF-Connecting-IP': '2.2.2.2' });
    await flush();
    const mm = await read(get(`round=4&history=${history2}`, e2, { 'CF-Connecting-IP': '2.2.2.2' }));
    expect(mm.ghosts?.[0].aiTag.mode).toBe('matchmaker');
  });

  it('treats an illegal cached ghost as a miss and falls back', async () => {
    const fetchMock = vi.fn(async () => jevOk('c9', 'anti_heavy'));
    vi.stubGlobal('fetch', fetchMock);
    cacheMap.set(bucketKey(2, 'matchmaker'), new Response(JSON.stringify({ ghost: { ...R6[0], round: 2 }, aiTag: { provider: 'jev', mode: 'matchmaker', intentKey: 'anti_heavy' } })));
    const body = await read(get('round=2', baseEnv()));
    expect(body.source).toBe('kv');
    expect(body.ghosts?.[0].aiTag).toBeUndefined();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not call upstream twice while an in-flight marker exists', async () => {
    const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    cacheMap.set(flightKey(2, 'matchmaker'), new Response('1'));
    const body = await read(get('round=2', baseEnv(), { 'CF-Connecting-IP': '5.5.5.5' }));
    await flush();
    expect(body.source).toBe('kv');
    expect(fetchMock).not.toHaveBeenCalled();
    // The marker did not consume the per-IP limit either.
    expect([...cacheMap.keys()].some((k) => k.includes('/rl/jev/'))).toBe(false);
  });

  async function expectFallback(env: Partial<Env>, reason: string) {
    const full: Env = { ...baseEnv(), ...env };
    expect((await read(get('round=2', full))).source).toBe('kv');
    await flush();
    const again = await read(get('round=2', full));
    expect(again.source).toBe('kv');
    expect(again.ghosts?.[0].aiTag).toBeUndefined();
    const logs = JSON.stringify(warn.mock.calls);
    expect(logs).toContain(reason);
    expect(logs).not.toContain(SECRET);
    expect(logs.toLowerCase()).not.toContain('authorization');
    expect(logs).not.toContain('bearer');
  }

  it('falls back on timeout', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    vi.useFakeTimers();
    try {
      const env: Env = { ...baseEnv(), JEV_BG_TIMEOUT_MS: '1000' };
      await get('round=2', env);
      await vi.advanceTimersByTimeAsync(1100);
      await flush();
      expect(JSON.stringify(warn.mock.calls)).toContain('timeout');
      expect(JSON.stringify(warn.mock.calls)).not.toContain(SECRET);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back on http error without leaking the upstream body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`upstream says ${SECRET}`, { status: 500 })));
    await expectFallback({}, 'http_error');
  });

  it('falls back on an answer without the two questions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ answers: {} }), { status: 200 })));
    await expectFallback({}, 'http_error');
  });

  it('falls back on a non-JSON body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('sorry, no json', { status: 200 })));
    await expectFallback({}, 'http_error');
  });

  it('falls back when Jev shrugs (low confidence) and keeps the deterministic pick', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'anti_heavy', 0.1)));
    await expectFallback({}, 'low_confidence');
  });

  it('honours JEV_API_URL and JEV_MODEL overrides', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    await get('round=2', { ...baseEnv(), JEV_API_URL: 'https://example.test/decide', JEV_MODEL: 'typesafe/jev-next' });
    await flush();
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/decide');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).model).toBe('typesafe/jev-next');
  });

  it('falls back on an illegal or unknown choice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c9', 'anti_heavy')));
    await expectFallback({}, 'illegal_build');
  });

  it('falls back on an unknown intentKey', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jevOk('c1', 'made_up')));
    await expectFallback({}, 'illegal_build');
  });

  it('stays off without a key or with JEV_MODE=off, and never calls upstream', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await read(get('round=2', { RIG0_GHOSTS: kvWith(), JEV_MODE: 'on' }))).source).toBe('kv');
    expect((await read(get('round=2', { RIG0_GHOSTS: kvWith(), JEV_API_KEY: SECRET, JEV_MODE: 'off' }))).source).toBe('kv');
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rate-limits real background calls per IP through the edge cache', async () => {
    const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    const env = baseEnv();
    const h = { 'CF-Connecting-IP': '9.9.9.9' };
    await get('round=2&limit=5', env, h);
    await flush();
    cacheMap.delete(bucketKey(2, 'matchmaker'));
    cacheMap.delete(flightKey(2, 'matchmaker'));
    await get('round=2&limit=4', env, h);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('clamps the background timeout to [1000, 8000], default 5000', () => {
    expect(jevBgTimeoutMs({})).toBe(5000);
    expect(jevBgTimeoutMs({ JEV_BG_TIMEOUT_MS: '5' })).toBe(1000);
    expect(jevBgTimeoutMs({ JEV_BG_TIMEOUT_MS: '99999' })).toBe(8000);
    expect(jevBgTimeoutMs({ JEV_BG_TIMEOUT_MS: 'abc' })).toBe(5000);
    expect(jevBgTimeoutMs({ JEV_BG_TIMEOUT_MS: '3000' })).toBe(3000);
  });
});

describe('Jev shortlist (matchmaker)', () => {
  const r4 = SEED_GHOSTS.filter((g) => g.round === 4);

  it('spreads at most four candidates from lightest to heaviest on a clean run', () => {
    const list = jevShortlist(r4, 0);
    expect(list.length).toBe(4);
    const hefts = list.map(ghostHeft);
    expect([...hefts].sort((a, b) => a - b)).toEqual(hefts);
    expect(hefts[0]).toBe(Math.min(...r4.map(ghostHeft)));
    expect(hefts[3]).toBe(Math.max(...r4.map(ghostHeft)));
  });

  it('keeps only the lighter half after a lost round', () => {
    const median = [...r4.map(ghostHeft)].sort((a, b) => a - b)[Math.ceil(r4.length / 2) - 1];
    const list = jevShortlist(r4, 1);
    expect(list.length).toBe(Math.ceil(r4.length / 2));
    for (const g of list) expect(ghostHeft(g)).toBeLessThanOrEqual(median);
  });

  it('sends Jev the lighter shortlist when the history has a loss', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'balanced_rival'));
    vi.stubGlobal('fetch', fetchMock);
    const history = encodeURIComponent(JSON.stringify([{ round: 2, won: false }, { round: 2, won: true }, { round: 3, won: true }]));
    await get(`round=4&history=${history}`, { RIG0_GHOSTS: makeKv().kv, JEV_API_KEY: SECRET, JEV_MODE: 'matchmaker_only' });
    await flush();
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(Object.keys(sent.questions.opponent.criteria)).toHaveLength(Math.ceil(r4.length / 2));
    expect(sent.state.player.lostRounds).toBe(1);
    expect(sent.state.player.integrityLeft).toBe(1);
    expect(sent.state.task).toContain('already lost');
  });

  it('describes a candidate in plain words without its name', () => {
    const text = describeCandidate(r4[0], 1, 4);
    expect(text).toContain('hull');
    expect(text).toContain('lightest');
    expect(text).not.toContain(r4[0].name);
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
