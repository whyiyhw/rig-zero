import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEED_GHOSTS } from '../../packages/core/src/seedGhosts';
import { decodeVsCode, encodeVsCode } from '../../packages/core/src/codec';
import { makeBuild } from '../../packages/core/src/parts';
import { counterIntentOptions } from '../../packages/core/src/counterPick';
import { COUNTER_MAX_BYTES, COUNTER_MAX_DEFEATS, COUNTER_MAX_HISTORY, handleCounter, JEV_COUNTER_LIMIT_SECONDS, onRequestPost, parseCounterBody, type Env } from '../api/counter';
import { buildCounterRequest, describeBuild, JEV_COUNTER_TIMEOUT_MS, JEV_MAX_CANDIDATES, pickCounterWithJev } from '../lib/jevClient';

const SECRET = 'sk-or-test-SECRET-123';
const R2 = SEED_GHOSTS.filter((g) => g.round === 2);
const R3 = SEED_GHOSTS.filter((g) => g.round === 3);
const R5 = SEED_GHOSTS.filter((g) => g.round === 5);
/** The round-1 starter: one rocket, knob untouched. */
const starter = makeBuild({ back: 'rocket' }, { overclock: 1 });
const starterCode = encodeVsCode(starter);
/** Three settled rounds of a real run: the starter against the wall, then two seed machines of their round. */
const played = [
  { round: 1, won: true, vsCode: starterCode },
  { round: 2, won: true, vsCode: R2[0].vsCode },
  { round: 3, won: false, vsCode: R3[0].vsCode },
];
/** A heavy part on a hot knob, a legal round-2 launch: Jev may only label it anti_heavy / anti_overclock / balanced_rival. */
const hotHeavy = makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1.6 });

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

type Answer = { source?: string; reason?: string; index?: number; intent?: string; confidence?: number; ghost?: { name?: string; vsCode?: string }; error?: string };

const good = (over: Record<string, unknown> = {}) => ({
  v: 1,
  round: 2,
  history: [{ round: 1, won: true, vsCode: starterCode }],
  candidates: R2.slice(0, 3).map((g, i) => ({ name: g.name, vsCode: g.vsCode, winRate: [0, 0, 1][i], hullLeft: 0.62 })),
  ...over,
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

const on: Env = { JEV_API_KEY: SECRET, JEV_MODE: 'on' };
let calls = 0;
/** A starred crawler: levels and families show in the description. */
const starred = makeBuild({ back: 'rocket', front: 'anvil', top: 'duck_head' }, { stars: { front: 2, top: 3 }, chassis: 'crawler', overclock: 1.25 });

/**
 * Posts `payload` (an object, or a raw string) with a recorded upstream and fallback log.
 * `chunks` sends the body as a stream without a declared length.
 */
async function call(payload: unknown, env: Env, fetchImpl: typeof fetch, options: { headers?: Record<string, string>; stream?: boolean; timeoutMs?: number } = {}) {
  const reasons: string[] = [];
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  // a fresh network per call, unless the test asks for one: the rate limit is one call per network
  const init: RequestInit = { method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': `203.0.113.${(calls++ % 250) + 1}`, ...(options.headers ?? {}) }, body: text };
  if (options.stream) {
    // no declared length: the handler has to count the stream itself
    const bytes = new TextEncoder().encode(text);
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => {
        for (let i = 0; i < bytes.length; i += 64) c.enqueue(bytes.slice(i, i + 64));
        c.close();
      },
    });
    init.body = stream;
    (init as { duplex?: string }).duplex = 'half';
  }
  const res = await handleCounter(new Request('https://x.test/api/counter', init), env, { fetchImpl, onFallback: (r) => reasons.push(r), timeoutMs: options.timeoutMs });
  const body = (await res.json()) as Answer;
  return { res, body, reasons };
}
const ip = (value: string) => ({ headers: { 'CF-Connecting-IP': value } });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  stubCaches();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/counter: the body is checked strictly (a 400, never a silent fix)', () => {
  const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
  const rejected = async (payload: unknown, error: string) => {
    const { res, body, reasons } = await call(payload, on, fetchMock as unknown as typeof fetch);
    expect(res.status, JSON.stringify(body)).toBe(400);
    expect(body).toEqual({ error });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reasons).toEqual([]);
  };

  it('reads a valid body', () => {
    const parsed = parseCounterBody(JSON.stringify(good()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.round).toBe(2);
    expect(parsed.player).toEqual({ rounds: [{ round: 1, won: true, build: starter }] }); // defeats not said: none assumed
    expect(parsed.candidates.map((c) => c.ghost.name)).toEqual(R2.slice(0, 3).map((g) => g.name));
    // build fields come from the code, never from the payload
    expect(parsed.candidates[0].ghost).toEqual(R2[0]);
    expect(parsed.candidates[0].winRate).toBe(0);
    expect(parsed.candidates[0].hullLeft).toBe(0.62);
  });

  it('bad JSON, wrong envelope', async () => {
    await rejected('{', 'bad_json');
    await rejected('', 'bad_json');
    await rejected('[]', 'bad_payload');
    await rejected(null, 'bad_payload');
    await rejected(good({ v: 2 }), 'bad_payload');
    await rejected(good({ v: undefined }), 'bad_payload');
  });

  it('only the regular rounds 2..5 take a targeted pick', async () => {
    for (const round of [1, 6, 0, 2.5, -2, 99]) await rejected(good({ round }), 'bad_round');
    await rejected(good({ round: '2' }), 'bad_round');
    await rejected(good({ round: undefined }), 'bad_round');
    for (const round of [2, 3, 4, 5]) expect(parseCounterBody(JSON.stringify(good({ round }))).ok, `round ${round}`).toBe(true);
  });

  it('history: 1..5 settled rounds, each before this round, each a build that was legal at its round', async () => {
    await rejected(good({ history: [] }), 'bad_history');
    await rejected(good({ history: undefined }), 'bad_history');
    await rejected(good({ history: {} }), 'bad_history');
    await rejected(good({ history: Array.from({ length: COUNTER_MAX_HISTORY + 1 }, () => ({ round: 1, won: true, vsCode: starterCode })) }), 'bad_history');
    await rejected(good({ history: [{ round: 2, won: true, vsCode: starterCode }] }), 'bad_history'); // the round being picked
    await rejected(good({ history: [{ round: 0, won: true, vsCode: starterCode }] }), 'bad_history');
    await rejected(good({ history: [{ round: 1.5, won: true, vsCode: starterCode }] }), 'bad_history');
    await rejected(good({ history: [{ round: 1, won: 'yes', vsCode: starterCode }] }), 'bad_history');
    await rejected(good({ history: [{ round: 1, won: true }] }), 'bad_history');
    await rejected(good({ history: [{ round: 1, won: true, vsCode: 'V2ZZZZZZZZZZZZZZZZ' }] }), 'bad_history'); // checksum
    await rejected(good({ history: [{ round: 1, won: true, vsCode: 'V2AAAAAAAAABAAAACR ' }] }), 'bad_history'); // lowercase is read, spaces are not
    // a five-part R5 machine was not something a player could launch in round 1
    await rejected(good({ history: [{ round: 1, won: true, vsCode: R5[0].vsCode }] }), 'bad_history');
    await rejected(good({ history: [null] }), 'bad_history');
    await rejected(good({ history: [null] }), 'bad_history');
    // one entry per settled round, oldest first: the last entry is the build Jev counters. The run
    // log holds a retried round twice (lost, then taken); the client folds it before sending.
    await rejected(good({ history: [played[0], { ...played[1], round: 1 }] }), 'bad_history');
    await rejected(good({ history: [played[0], { ...played[0], won: false }, played[1]] }), 'bad_history');
    await rejected(good({ round: 4, history: [...played].reverse() }), 'bad_history');
    // six entries are over the cap, whatever they say
    await rejected(good({ round: 5, history: Array.from({ length: 6 }, (_, i) => ({ round: i, won: true, vsCode: starterCode })) }), 'bad_history');
    const parsed = parseCounterBody(JSON.stringify(good({ round: 4, history: played, defeats: 1 })));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.player.rounds.map((r) => r.round)).toEqual([1, 2, 3]);
      expect(parsed.player.defeats).toBe(1);
    }
  });

  it('defeats: an optional whole number of rounds lost so far', async () => {
    for (const defeats of [0, 1, 2, COUNTER_MAX_DEFEATS]) expect(parseCounterBody(JSON.stringify(good({ defeats }))).ok, `defeats ${defeats}`).toBe(true);
    for (const defeats of [-1, 1.5, COUNTER_MAX_DEFEATS + 1, '1', null, {}, NaN, Infinity]) {
      await rejected(good({ defeats }), 'bad_history');
    }
    // what the client sends after a retried round: one entry (the launch that took the round), the cell it cost beside it
    const afterRetry = [played[0], played[1], { ...played[2], won: true }];
    expect(parseCounterBody(JSON.stringify(good({ round: 4, history: afterRetry, defeats: 1 }))).ok).toBe(true);
  });

  it('candidates: 1..4, distinct codes, legal for the round and fair, a clean name', async () => {
    await rejected(good({ candidates: [] }), 'bad_candidates');
    await rejected(good({ candidates: undefined }), 'bad_candidates');
    // four is the most a shortlist holds
    expect(parseCounterBody(JSON.stringify(good({ candidates: R2.map((g) => ({ name: g.name, vsCode: g.vsCode })) }))).ok).toBe(true);
    await rejected(good({ candidates: [...R2, { name: '@FIFTH', vsCode: encodeVsCode(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: 1.05 })) }].map((g) => ({ name: g.name, vsCode: g.vsCode })) }), 'bad_candidates');
    await rejected(good({ candidates: [good().candidates[0], good().candidates[0]] }), 'bad_candidates'); // the same code twice
    await rejected(good({ candidates: [{ name: '@X', vsCode: 'V2ZZZZZZZZZZZZZZZZ' }] }), 'bad_candidates');
    await rejected(good({ candidates: [{ name: '@X', vsCode: R5[0].vsCode }] }), 'bad_candidates'); // five parts in round 2
    // legal for the round, but no fair counter: a red-knob machine, a starred part on the on-ramp
    await rejected(good({ candidates: [{ name: '@X', vsCode: encodeVsCode(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: 2 })) }] }), 'bad_candidates');
    await rejected(
      good({ round: 3, history: good().history, candidates: [{ name: '@X', vsCode: encodeVsCode(makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 2 } })) }] }),
      'bad_candidates',
    );
    await rejected(good({ candidates: [{ vsCode: R2[0].vsCode }] }), 'bad_candidates'); // no name
    await rejected(good({ candidates: [{ name: '   ', vsCode: R2[0].vsCode }] }), 'bad_candidates');
    await rejected(good({ candidates: [{ name: ['@A'], vsCode: R2[0].vsCode }] }), 'bad_candidates');
    await rejected(good({ candidates: [{ name: 'fuck', vsCode: R2[0].vsCode }] }), 'bad_candidates'); // the name filter of the pool
    await rejected(good({ candidates: [null] }), 'bad_candidates');
  });

  it('the two simulation figures are optional shares in 0..1', async () => {
    for (const share of [1.5, -0.1, '50%', null, {}, NaN]) {
      await rejected(good({ candidates: [{ name: '@X', vsCode: R2[0].vsCode, winRate: share }] }), 'bad_candidates');
      await rejected(good({ candidates: [{ name: '@X', vsCode: R2[0].vsCode, hullLeft: share }] }), 'bad_candidates');
    }
    const parsed = parseCounterBody(JSON.stringify(good({ candidates: [{ name: '@X', vsCode: R2[0].vsCode }] })));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.candidates[0]).toEqual({ ghost: { ...R2[0], name: '@X' } }); // the name is the payload's, the build the code's
    const edges = parseCounterBody(JSON.stringify(good({ candidates: [{ name: '@X', vsCode: R2[0].vsCode, winRate: 1, hullLeft: 0 }] })));
    expect(edges.ok).toBe(true);
  });

  it('a body over the cap is a 413, declared or streamed, and never reaches Jev', async () => {
    const padding = 'x'.repeat(COUNTER_MAX_BYTES);
    const declared = await call(good(), on, fetchMock as unknown as typeof fetch, { headers: { 'content-length': String(COUNTER_MAX_BYTES + 1) } });
    expect(declared.res.status).toBe(413);
    expect(declared.body).toEqual({ error: 'too_large' });
    const streamed = await call(good({ note: padding }), on, fetchMock as unknown as typeof fetch, { stream: true });
    expect(streamed.res.status).toBe(413);
    expect(streamed.body).toEqual({ error: 'too_large' });
    // a hair under the cap goes through, read to the end
    const fits = await call(good({ note: 'x'.repeat(Math.max(0, COUNTER_MAX_BYTES - JSON.stringify(good()).length - 20)) }), on, fetchMock as unknown as typeof fetch, { stream: true });
    expect(fits.res.status).toBe(200);
    expect(fits.body.source).toBe('jev');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/counter: every failure hands back to the client own pick', () => {
  const fallback = async (fetchImpl: typeof fetch, env: Env, reason: string, options: { timeoutMs?: number } = {}): Promise<Answer> => {
    const { res, body, reasons } = await call(good(), env, fetchImpl, options);
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body).toEqual({ source: 'sim', reason });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(reasons).toEqual([reason]);
    return body;
  };

  it('stays off without a key, with JEV_MODE off or unset, and never calls upstream', async () => {
    const fetchMock = vi.fn();
    // the switch is checked before anything is attempted, so nothing is logged as a fallback
    for (const env of [{ JEV_MODE: 'on' }, { JEV_API_KEY: SECRET }, { JEV_API_KEY: SECRET, JEV_MODE: 'off' }, { JEV_API_KEY: '', JEV_MODE: 'on' }, { JEV_API_KEY: SECRET, JEV_MODE: 'nonsense' }]) {
      const { body, reasons } = await call(good(), env, fetchMock as unknown as typeof fetch);
      expect(body).toEqual({ source: 'sim', reason: 'disabled' });
      expect(reasons).toEqual([]);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('http error: the upstream body and the key never reach the answer or the log', async () => {
    const leaky = vi.fn(async () => new Response(`upstream says ${SECRET}`, { status: 500 }));
    const body = await fallback(leaky as unknown as typeof fetch, on, 'http_error');
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(SECRET);
  });

  it('timeout: a call that never answers is cut off at the deadline (2.5s in production)', async () => {
    expect(JEV_COUNTER_TIMEOUT_MS).toBe(2500);
    const hanging = vi.fn((_url: string, init: RequestInit) => {
      // an honest upstream would abort here; this one ignores the signal, as a stalled socket does
      expect(init.signal).toBeInstanceOf(AbortSignal);
      return new Promise<Response>(() => undefined);
    });
    const pending = call(good(), on, hanging as unknown as typeof fetch, { timeoutMs: 300 });
    // well before the deadline nothing has been answered
    const early = await Promise.race([pending.then(() => 'answered'), new Promise((resolve) => setTimeout(() => resolve('waiting'), 120))]);
    expect(early).toBe('waiting');
    const { res, body, reasons } = await pending;
    expect(hanging).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect(body).toEqual({ source: 'sim', reason: 'timeout' });
    expect(reasons).toEqual(['timeout']);
  });

  it('a thrown fetch (network down) is an http_error, never a 500', async () => {
    await fallback(vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch, on, 'http_error');
  });

  it('an answer without both questions, or a non-JSON body', async () => {
    await fallback(vi.fn(async () => new Response(JSON.stringify({ answers: { opponent: { choice: 'c1', confidence: 0.9 } } }), { status: 200 })) as unknown as typeof fetch, on, 'http_error');
    await fallback(vi.fn(async () => new Response(JSON.stringify({ answers: {} }), { status: 200 })) as unknown as typeof fetch, on, 'http_error');
    await fallback(vi.fn(async () => new Response('<html>spa fallback</html>', { status: 200 })) as unknown as typeof fetch, on, 'http_error');
    await fallback(vi.fn(async () => new Response('', { status: 204 })) as unknown as typeof fetch, on, 'http_error');
  });

  it('Jev shrugging (confidence under 0.3, or none given) keeps the simulation pick', async () => {
    await fallback(vi.fn(async () => jevOk('c1', 'balanced_rival', 0.1)) as unknown as typeof fetch, on, 'low_confidence');
    await fallback(vi.fn(async () => jevOk('c1', 'balanced_rival', 0.29)) as unknown as typeof fetch, on, 'low_confidence');
    const noConfidence = vi.fn(async () => new Response(JSON.stringify({ answers: { opponent: { choice: 'c1' }, intent: { choice: 'balanced_rival' } } }), { status: 200 }));
    await fallback(noConfidence as unknown as typeof fetch, on, 'low_confidence');
  });

  it('a choice outside the shortlist, or an intent that does not describe the player build, is dropped', async () => {
    await fallback(vi.fn(async () => jevOk('c4', 'balanced_rival')) as unknown as typeof fetch, on, 'illegal_build'); // three candidates: c1..c3
    await fallback(vi.fn(async () => jevOk('c0', 'balanced_rival')) as unknown as typeof fetch, on, 'illegal_build');
    await fallback(vi.fn(async () => jevOk('nope', 'balanced_rival')) as unknown as typeof fetch, on, 'illegal_build');
    await fallback(vi.fn(async () => jevOk('c1', 'made_up')) as unknown as typeof fetch, on, 'illegal_build');
    // the player's build is one rocket (blast family, knob untouched): heavy, toy and overclock labels do not describe it
    for (const intent of ['anti_heavy', 'anti_toybox', 'anti_overclock', 'anti_trickster']) {
      await fallback(vi.fn(async () => jevOk('c1', intent)) as unknown as typeof fetch, on, 'illegal_build');
    }
    const missing = vi.fn(async () => new Response(JSON.stringify({ answers: { opponent: {}, intent: { choice: 'balanced_rival' } } }), { status: 200 }));
    await fallback(missing as unknown as typeof fetch, on, 'illegal_build');
  });

  it('rate-limits upstream calls per network through the edge cache (one per 10s window)', async () => {
    expect(JEV_COUNTER_LIMIT_SECONDS).toBe(10);
    // pinned to the first millisecond of a window, so the test cannot straddle a boundary
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_700_000_000_000);
    try {
      const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
      const first = await call(good(), on, fetchMock as unknown as typeof fetch, ip('9.9.9.9'));
      expect(first.body.source).toBe('jev');
      expect(first.reasons).toEqual([]);
      const second = await call(good(), on, fetchMock as unknown as typeof fetch, ip('9.9.9.9'));
      expect(second.body).toEqual({ source: 'sim', reason: 'rate_limited' });
      expect(second.reasons).toEqual([]);
      // another network is not affected, and a missing IP header is not worth blocking
      const other = await call(good(), on, fetchMock as unknown as typeof fetch, { headers: {} });
      expect(other.body.source).toBe('jev');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('without an edge cache nothing is blocked (the limit is approximate by design)', async () => {
    vi.unstubAllGlobals();
    const fetchMock = vi.fn(async () => jevOk('c1', 'balanced_rival'));
    for (let i = 0; i < 3; i++) expect((await call(good(), on, fetchMock as unknown as typeof fetch)).body.source).toBe('jev');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('the default fallback log is redacted', async () => {
    const leaky = vi.fn(async () => new Response(`upstream says ${SECRET}`, { status: 500 }));
    const res = await handleCounter(new Request('https://x.test/api/counter', { method: 'POST', body: JSON.stringify(good()), headers: ip('203.0.113.9').headers }), on, { fetchImpl: leaky as unknown as typeof fetch });
    expect((await res.json()).source).toBe('sim');
    expect(JSON.stringify(warn.mock.calls)).toBe('[["[jev] fallback:http_error"]]');
  });
});

describe('POST /api/counter: Jev picks the counter', () => {
  it('answers source=jev with the chosen candidate of the shortlist and Jev intent', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c3', 'anti_thermo', 0.62));
    const { res, body, reasons } = await call(good(), on, fetchMock as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(body).toEqual({
      source: 'jev',
      index: 2,
      ghost: { name: R2[2].name, vsCode: R2[2].vsCode },
      intent: 'anti_thermo',
      confidence: 0.62,
    });
    expect(reasons).toEqual([]);
    // nothing else rides along: no build fields, no upstream body, no key
    expect(Object.keys(body).sort()).toEqual(['confidence', 'ghost', 'index', 'intent', 'source']);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks once, with the settled builds in plain words, the shortlist with its simulation figures, and only fitting intents', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'balanced_rival'));
    const hotCode = encodeVsCode(hotHeavy);
    await call(
      good({ round: 3, defeats: 1, history: played.slice(0, 1).concat([{ round: 2, won: true, vsCode: hotCode }]) }),
      on,
      fetchMock as unknown as typeof fetch,
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/alpha/decisions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${SECRET}`);
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe('typesafe/jev-1.14-20261014');
    expect(sent.messages).toBeUndefined(); // a decisions call, not chat
    expect(sent.state.round).toBe(3);
    expect(sent.state.roundsTotal).toBe(6);
    expect(sent.state.task).toMatch(/targeted/);
    expect(sent.state.player).toEqual({
      settledRounds: [
        { round: 1, won: true, build: describeBuild(starter) },
        { round: 2, won: true, build: describeBuild(hotHeavy) },
      ],
      lostRounds: 1, // the defeats figure: round 2 cost a cell before it was taken on the retry
      integrityLeft: 1,
    });
    // the player's builds in words: hull, parts with their family and level, the knob; no codes, no names.
    // (The client folds a retried round into one entry and counts the defeat in `defeats`.)
    expect(describeBuild(starter)).toBe('standard hull; rocket (thermo); overclock 1.00x.');
    expect(describeBuild(hotHeavy)).toBe('standard hull; anvil (juggernaut), rocket (thermo); overclock 1.60x.');
    // a decoded build (sockets in code order) reads exactly like the one that was launched
    expect(describeBuild(decodeVsCode(encodeVsCode(hotHeavy))!.build)).toBe(describeBuild(hotHeavy));
    expect(describeBuild(decodeVsCode(encodeVsCode(starred))!.build)).toBe(describeBuild(starred));
    const criteria = sent.questions.opponent.criteria as Record<string, string>;
    expect(Object.keys(criteria)).toEqual(['c1', 'c2', 'c3']);
    expect(criteria.c1).toContain('standard hull;');
    expect(criteria.c1).toContain('wins 0% against it and keeps about 62% of its hull.');
    expect(criteria.c3).toContain('wins 100% against it and keeps about 62% of its hull.');
    // the labels Jev may use are the ones that describe the player LAST build (hot knob, heavy parts)
    expect(sent.questions.intent).toEqual({
      type: 'choice',
      criteria: { anti_heavy: expect.any(String), anti_overclock: expect.any(String), balanced_rival: expect.any(String) },
    });
    expect(Object.keys(sent.questions.intent.criteria)).toEqual(counterIntentOptions(hotHeavy));
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(JSON.stringify(sent)).not.toContain(starterCode);
    for (const g of R2) expect(JSON.stringify(sent)).not.toContain(g.name); // names never leave: Jev picks by build
  });

  it('honours JEV_API_URL and JEV_MODEL overrides, and matchmaker_only is enough for a targeted pick', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => jevOk('c1', 'balanced_rival'));
    const { body } = await call(good(), { JEV_API_KEY: SECRET, JEV_MODE: 'matchmaker_only', JEV_API_URL: 'https://example.test/decide', JEV_MODEL: 'typesafe/jev-next' }, fetchMock as unknown as typeof fetch);
    expect(body.source).toBe('jev');
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/decide');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).model).toBe('typesafe/jev-next');
  });

  it('never fields a candidate that is not in the validated shortlist, whatever Jev answers', async () => {
    for (const choice of ['c2', 'C2', ' c2', 'c02', 2, ['c2'], null, undefined]) {
      const fetchMock = vi.fn(async () => jevOk(choice as string, 'balanced_rival'));
      const { body } = await call(good(), on, fetchMock as unknown as typeof fetch);
      expect(body.source, `choice ${JSON.stringify(choice)}`).toBe(choice === 'c2' ? 'jev' : 'sim');
      if (body.source === 'jev') expect(body.ghost?.vsCode).toBe(R2[1].vsCode);
    }
  });

  it('the picks of a round are limited to the four best the client ranked', async () => {
    const four = R2.map((g) => ({ name: g.name, vsCode: g.vsCode, winRate: 0 }));
    const { body } = await call(good({ candidates: four }), on, vi.fn(async () => jevOk('c4', 'anti_thermo')) as unknown as typeof fetch);
    expect(body).toEqual({ source: 'jev', index: 3, ghost: { name: R2[3].name, vsCode: R2[3].vsCode }, intent: 'anti_thermo', confidence: 0.8 });
    expect(JEV_MAX_CANDIDATES).toBe(4);
  });
});

describe('jevClient: the counter request', () => {
  it('describes a build in words and cuts the shortlist at four, without repeating or unknown intents', () => {
    expect(describeBuild(starred)).toBe('crawler hull; anvil Lv.2 (juggernaut), duck head Lv.3 (toybox), rocket (thermo); overclock 1.25x.');
    expect(describeBuild(makeBuild({}, { chassis: 'feather' }))).toBe('feather hull; no parts; overclock 1.00x.');
    const req = buildCounterRequest(
      'm',
      4,
      [...R2, ...R2].map((g) => ({ ghost: g, winRate: 0.5, hullLeft: 0.5 })),
      { rounds: [{ round: 1, won: true, build: starter }] },
      ['anti_thermo', 'balanced_rival', 'anti_thermo', 'made_up' as never, 'anti_heavy'],
    );
    expect(req.ids).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(req.intents).toEqual(['anti_thermo', 'balanced_rival', 'anti_heavy']);
    const opponent = req.body.questions as { opponent: { criteria: Record<string, string> }; intent: { criteria: Record<string, string> } };
    expect(Object.keys(opponent.opponent.criteria)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(opponent.opponent.criteria.c1).toMatch(/wins 50% against it and keeps about 50% of its hull\.$/);
    expect(Object.keys(opponent.intent.criteria)).toEqual(['anti_thermo', 'balanced_rival', 'anti_heavy']);
  });

  it('works without simulation figures and never repeats a candidate line; defeats are told, else the lost entries are counted', () => {
    const req = buildCounterRequest('m', 2, [{ ghost: R2[0] }], { rounds: [{ round: 1, won: false, build: starter }] }, ['balanced_rival']);
    const state = req.body.state as { player: { lostRounds: number; integrityLeft: number } };
    expect(state.player).toMatchObject({ lostRounds: 1, integrityLeft: 1 });
    const said = buildCounterRequest('m', 4, [{ ghost: R2[0] }], { rounds: played.map((p) => ({ round: p.round, won: true, build: starter })), defeats: 1 }, ['balanced_rival']);
    expect((said.body.state as { player: { lostRounds: number; integrityLeft: number } }).player).toMatchObject({ lostRounds: 1, integrityLeft: 1 });
    const clean = buildCounterRequest('m', 4, [{ ghost: R2[0] }], { rounds: played.map((p) => ({ round: p.round, won: true, build: starter })), defeats: 0 }, ['balanced_rival']);
    expect((clean.body.state as { player: { lostRounds: number; integrityLeft: number } }).player).toMatchObject({ lostRounds: 0, integrityLeft: 2 });
    expect((req.body.questions as { opponent: { criteria: Record<string, string> } }).opponent.criteria.c1.endsWith('overclock 1.00x.')).toBe(true);
  });

  it('is off with no key, no candidate or no allowed intent, and says so', async () => {
    const reasons: string[] = [];
    const fetchMock = vi.fn();
    const candidates = [{ ghost: R2[0] }];
    expect(await pickCounterWithJev({}, 2, candidates, { rounds: [{ round: 1, won: true, build: starter }] }, ['balanced_rival'], (r) => reasons.push(r), fetchMock as unknown as typeof fetch)).toBeNull();
    expect(await pickCounterWithJev(on, 2, [], { rounds: [{ round: 1, won: true, build: starter }] }, ['balanced_rival'], (r) => reasons.push(r), fetchMock as unknown as typeof fetch)).toBeNull();
    expect(await pickCounterWithJev(on, 2, candidates, { rounds: [{ round: 1, won: true, build: starter }] }, [], (r) => reasons.push(r), fetchMock as unknown as typeof fetch)).toBeNull();
    expect(await pickCounterWithJev(on, 2, candidates, { rounds: [{ round: 1, won: true, build: starter }] }, ['made_up' as never], (r) => reasons.push(r), fetchMock as unknown as typeof fetch)).toBeNull();
    expect(reasons).toEqual(['disabled', 'disabled', 'disabled', 'disabled']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the timeout budget can be shortened for a caller that must answer sooner', async () => {
    const hanging = vi.fn(() => new Promise<Response>(() => undefined));
    const reasons: string[] = [];
    expect(await pickCounterWithJev(on, 2, [{ ghost: R2[0] }], { rounds: [{ round: 1, won: true, build: starter }] }, ['balanced_rival'], (r) => reasons.push(r), hanging as unknown as typeof fetch, 20)).toBeNull();
    expect(reasons).toEqual(['timeout']);
  });
});

describe('onRequestPost wiring', () => {
  it('runs the handler with the Pages context and passes the environment through', async () => {
    const empty = await onRequestPost({ request: new Request('https://x.test/api/counter', { method: 'POST', body: '' }), env: on, waitUntil: () => undefined });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'bad_json' });
    const off = await onRequestPost({ request: new Request('https://x.test/api/counter', { method: 'POST', body: JSON.stringify(good()) }), env: { JEV_MODE: 'on' }, waitUntil: () => undefined });
    expect(await off.json()).toEqual({ source: 'sim', reason: 'disabled' });
    const missing = await onRequestPost({ request: new Request('https://x.test/api/counter', { method: 'POST' }), env: on, waitUntil: () => undefined });
    expect(await missing.json()).toEqual({ error: 'bad_json' }); // no body at all
  });
});
