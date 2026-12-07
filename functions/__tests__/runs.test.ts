import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestPost, RUN_DAILY_CAP, UNVERIFIED_MISMATCHES, defaultName, parsePayload, type Env } from '../api/runs';
import { onRequestGet } from '../api/leaderboard';
import { BOARD_CACHE_SECONDS, standingOf, type Board } from '../lib/board';
import { sanitizeName } from '../lib/names';
import { replayRun, type ClashLogEntry } from '../../packages/core/src/runReplay';
import { runScore } from '../../packages/core/src/daily';
import { SEED_GHOSTS } from '../../packages/core/src/seedGhosts';
import { playLoggedRun } from '../../packages/core/src/__tests__/runLogFixture';
import { makeD1, type FakeD1 } from './fakeD1';

const NOW = Date.UTC(2026, 11, 7, 2, 0, 0); // 10:00 in UTC+8
const DAY = '2026-12-07';
const IP = '203.0.113.77';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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

let cache: Map<string, Response>;
let d1: FakeD1;
let env: Env;
let ipSeq = 0;

const ctx = (request: Request) => ({ request, env, waitUntil: () => undefined });
const post = (body: unknown, ip = `198.51.100.${ipSeq++}`) =>
  onRequestPost(
    ctx(
      new Request('https://x.test/api/runs', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'CF-Connecting-IP': ip, 'content-type': 'application/json' },
      }),
    ),
  );
const get = (qs: string) => onRequestGet(ctx(new Request(`https://x.test/api/leaderboard?${qs}`)));
const read = async (res: Response | Promise<Response>) => {
  const r = await res;
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const row = (id: number) => d1.sqlite.prepare('SELECT * FROM runs WHERE id = ?').get(uuid(1000 + id));
const best = () => d1.sqlite.prepare('SELECT * FROM daily_best ORDER BY score DESC').all();

const report = (n: number, extra: Record<string, unknown> = {}) => ({
  v: 1,
  runId: uuid(1000 + n),
  clientId: uuid(n),
  mode: 'daily',
  day: DAY,
  runIndex: 1,
  status: 'end',
  ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  cache = stubCaches();
  d1 = makeD1();
  env = { DB: d1.db };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/runs: privacy and ownership', () => {
  it('start inserts one anonymous row; neither the IP nor a plain IP hash is stored or keyed', async () => {
    expect((await read(post(report(1, { status: 'start' }), IP))).body).toEqual({ ok: true });
    const rows = d1.sqlite.prepare('SELECT * FROM runs').all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'start', name: defaultName(uuid(1)) });
    const columns = d1.sqlite.prepare("SELECT name FROM pragma_table_info('runs')").all().map((c) => String(c.name));
    expect(columns.some((c) => /ip|agent|ua|email/i.test(c))).toBe(false);
    expect(JSON.stringify(rows)).not.toContain('203.0.113');
    const plain = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(IP))), (b) => b.toString(16).padStart(2, '0')).join('');
    for (const k of cache.keys()) {
      expect(k).not.toContain('203.0.113');
      expect(k).not.toContain(plain);
    }
  });

  it('a typed nickname survives later reports that carry none; the default is only an insert-time fallback', async () => {
    const run = playLoggedRun(7, 'daily', DAY);
    await post(report(2, { status: 'start', name: 'ACE' }));
    await post(report(2, { status: 'leave', clashes: run.log.slice(0, 1) }));
    await post(report(2, { clashes: run.log }));
    expect(row(2)!.name).toBe('ACE');
    expect(best()[0].name).toBe('ACE');
    await post(report(2, { status: 'end', clashes: run.log, name: 'ZED' }));
    expect(row(2)!.name).toBe('ZED');
  });

  it("another client's run id is refused with not_owner (start, progress and share)", async () => {
    const run = playLoggedRun(9, 'daily', DAY);
    await post(report(4, { status: 'start' }));
    await post(report(4, { clashes: run.log }));
    const thief = { clientId: uuid(999) };
    expect(await read(post({ ...report(4, { status: 'start' }), ...thief }))).toMatchObject({ status: 403, body: { error: 'not_owner' } });
    expect(await read(post({ ...report(4, { clashes: run.log.slice(0, 1) }), ...thief }))).toMatchObject({ status: 403, body: { error: 'not_owner' } });
    expect(await read(post({ ...report(4, { status: 'share' }), ...thief }))).toMatchObject({ status: 403, body: { error: 'not_owner' } });
    expect(row(4)).toMatchObject({ client_id: uuid(4), clashes: run.log.length, shared: 0 });
  });

  it('never moves a run backwards; share sets the flag', async () => {
    const run = playLoggedRun(9, 'daily', DAY);
    await post(report(5, { status: 'start' }));
    await post(report(5, { status: 'leave', clashes: run.log.slice(0, 2) }));
    expect(row(5)).toMatchObject({ status: 'leave', clashes: 2 });
    await post(report(5, { clashes: run.log }));
    await post(report(5, { status: 'leave', clashes: run.log.slice(0, 1) }));
    expect(row(5)).toMatchObject({ status: 'end', clashes: run.log.length });
    expect((await read(post(report(5, { status: 'share' })))).body).toEqual({ ok: true });
    expect(row(5)!.shared).toBe(1);
  });
});

describe('POST /api/runs: the score is the server replay', () => {
  it('stage and J come from the replay (J of won clashes only), whatever the client claims', async () => {
    const run = playLoggedRun(7, 'daily', DAY);
    const expected = replayRun(run.log, 'daily', DAY);
    if (!expected.ok) throw new Error(expected.reason);
    const r = await read(post(report(10, { clashes: run.log, j: 99999999, stage: 7 })));
    expect(r.body).toMatchObject({ ok: true, verified: true, ranked: true, stage: expected.stage, j: run.wonJ, mismatches: 0, players: 0 });
    // Alone on the board: no percentage, the client shows "first today".
    expect(r.body.percentile).toBeUndefined();
    expect(row(10)).toMatchObject({ status: 'end', total_j: run.wonJ, stage: expected.stage, score: expected.score, rounds: expected.rounds });
  });

  it('forged opponent: refused, kept for the funnel only', async () => {
    const run = playLoggedRun(5, 'daily', DAY);
    const r2 = run.log.findIndex((e) => e.round === 2);
    const easy = SEED_GHOSTS.find((g) => g.round === 2 && g.vsCode !== run.log[r2].target)!;
    const forged = run.log.map((e, i) => (i === r2 ? { ...e, target: easy.vsCode } : e));
    const r = await read(post(report(11, { clashes: forged })));
    expect(r.body).toMatchObject({ ok: true, verified: false, reason: 'illegal_target' });
    expect(row(11)).toMatchObject({ mismatches: UNVERIFIED_MISMATCHES, score: 0 });
    expect(best()).toHaveLength(0);
  });

  it('false win claim: replay stage, log cut at the lie, one mismatch', async () => {
    let lossRun: ClashLogEntry[] | null = null;
    for (let s = 1; s <= 60 && !lossRun; s++) {
      const log = playLoggedRun(s, 'daily', DAY).log;
      const at = log.findIndex((e) => !e.won);
      if (at > 0 && log[at].round < 6) lossRun = [...log.slice(0, at), { ...log[at], won: true }, { ...log[at], round: log[at].round + 1 }];
    }
    expect(lossRun).not.toBeNull();
    const lie = lossRun![lossRun!.length - 2];
    const r = await read(post(report(12, { clashes: lossRun })));
    expect(r.body).toMatchObject({ verified: true, mismatches: 1, stage: lie.round });
  });

  it('retry farming: no clash after the last integrity cell; losses add no J', async () => {
    let scrap: ClashLogEntry[] | null = null;
    let wonJ = 0;
    for (let s = 1; s <= 80 && !scrap; s++) {
      const run = playLoggedRun(s, 'daily', DAY);
      if (run.final.outcome === 'scrap' && run.log.length < 7) {
        scrap = run.log;
        wonJ = run.wonJ;
      }
    }
    expect(scrap).not.toBeNull();
    const ok = await read(post(report(13, { clashes: scrap })));
    expect(ok.body).toMatchObject({ verified: true, j: wonJ });
    const last = scrap![scrap!.length - 1];
    const farmed = await read(post(report(14, { clashes: [...scrap!, last] })));
    expect(farmed.body).toMatchObject({ verified: false, reason: 'bad_progression' });
  });

  it('a build the belts could not produce is refused (bad_draft)', async () => {
    const run = playLoggedRun(6, 'daily', DAY);
    const at = run.log.findIndex((e) => e.round >= 2);
    const forged = [...run.log.slice(0, at), { ...run.log[at], player: run.log[run.log.length - 1].player }];
    const r = await read(post(report(15, { clashes: forged })));
    expect(r.body.verified).toBe(false);
    expect(['bad_draft', 'illegal_player']).toContain(r.body.reason);
  });
});

describe('POST /api/runs: abuse limits and validation', () => {
  it('rate limit keys on the IP only: a new client id from the same IP is still limited', async () => {
    expect((await read(post(report(20, { status: 'start' }), IP))).status).toBe(200);
    const before = d1.prepared.length;
    expect(await read(post(report(21, { status: 'start' }), IP))).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    expect(d1.prepared.length).toBe(before);
  });

  it(`caps each kind at ${RUN_DAILY_CAP} per IP per day`, async () => {
    for (let i = 0; i < RUN_DAILY_CAP; i++) {
      expect((await read(post(report(3000 + i, { status: 'start' }), IP))).status, `#${i}`).toBe(200);
      for (const k of [...cache.keys()]) if (k.includes('/rl/')) cache.delete(k); // step past the 2 s window
    }
    expect(await read(post(report(4000, { status: 'start' }), IP))).toMatchObject({ status: 429, body: { error: 'daily_cap' } });
    // Other IPs are unaffected.
    expect((await read(post(report(4001, { status: 'start' })))).status).toBe(200);
  });

  it('validates shape and day: yesterday only within 2 h after UTC+8 midnight', async () => {
    expect((await read(post('{nope'))).status).toBe(400);
    expect((await read(post(report(30, { runId: 'x' })))).body.error).toBe('bad_payload');
    expect((await read(post(report(30, { status: 'win' })))).body.error).toBe('bad_payload');
    expect((await read(post(report(30, { day: '2026-12-06' })))).body.error).toBe('bad_day');
    expect((await read(post(report(30, { day: '2026-12-08' })))).body.error).toBe('bad_day');
    expect((await read(post(report(30, { status: 'end', clashes: [] })))).status).toBe(400);
    const oneAm = Date.UTC(2026, 11, 6, 17, 0, 0); // 01:00 UTC+8 on 12-07
    expect(parsePayload(report(30, { day: '2026-12-06', status: 'start' }), oneAm)).toMatchObject({ day: '2026-12-06' });
    expect(parsePayload(report(30, { day: '2026-12-06', status: 'start' }), oneAm + 90 * 60 * 1000)).toBe('bad_day');
    expect(parsePayload(report(30, { mode: 'free', day: '1999-01-01', status: 'start' }), NOW)).toMatchObject({ day: DAY });
  });

  it('reads the body as a stream and stops past 6 KB, even without content-length', async () => {
    const big = new TextEncoder().encode(JSON.stringify(report(31, { name: 'x'.repeat(7000) })));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < big.length; i += 1024) c.enqueue(big.slice(i, i + 1024));
        c.close();
      },
    });
    const req = new Request('https://x.test/api/runs', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(await read(onRequestPost(ctx(req)))).toMatchObject({ status: 413, body: { error: 'too_large' } });
  });

  it('database errors answer a uniform internal error', async () => {
    env = { DB: { prepare: () => { throw new Error('boom'); }, batch: async () => [] } as unknown as D1Database };
    expect(await read(post(report(32, { status: 'start' })))).toMatchObject({ status: 500, body: { ok: false, error: 'internal' } });
  });

  it('kill switch and missing binding answer without errors', async () => {
    env = { DB: d1.db, STATS_MODE: 'off' };
    expect((await read(post(report(33)))).body).toEqual({ ok: false, source: 'disabled' });
    env = {};
    expect((await read(post(report(33)))).body).toEqual({ ok: false, source: 'unbound' });
  });

  it('nickname filter also drops money-game words (hard rule 1), not innocent names', () => {
    const word = (...c: number[]) => String.fromCharCode(...c);
    for (const bad of ['CASINO_KING', 'Jack Pot', 'x_poker', word(0x8d4c) + '神', word(0x7b79, 0x7801), 'bet', 'BETS 4 U']) expect(sanitizeName(bad)).toBeNull();
    for (const fine of ['ALPHABET', 'BETTY', 'Robo_Duck', '鸭子王']) expect(sanitizeName(fine)).toBe(fine);
  });
});

describe('GET /api/leaderboard', () => {
  async function seedBoard() {
    const results: { client: number; score: number; log: ClashLogEntry[] }[] = [];
    for (let i = 1; i <= 6; i++) {
      const run = playLoggedRun(20 + i, 'daily', DAY);
      const r = replayRun(run.log, 'daily', DAY);
      if (!r.ok) throw new Error(r.reason);
      await post(report(100 + i, { clashes: run.log, name: `P${i}` }));
      results.push({ client: 100 + i, score: r.score, log: run.log });
    }
    // A second, worse run of player 101 never replaces their best.
    const first = results[0];
    await post({ ...report(101, { clashes: first.log.slice(0, 1) }), runId: uuid(5001) });
    cache.clear();
    return results.sort((a, b) => b.score - a.score);
  }

  it('one row per player (their best), ordered by stage then J', async () => {
    const expected = await seedBoard();
    expect(best()).toHaveLength(6);
    const r = await read(get(`day=${DAY}`));
    expect(r.body.total).toBe(6);
    expect(r.body.top.map((e: { stage: number; j: number }) => runScore(e.stage, e.j))).toEqual(expected.map((e) => e.score));
    expect(r.body.top[0].name).toMatch(/^P\d$/);
    expect(JSON.stringify(r.body)).not.toContain('00000000-0000-4000');
  });

  it('a finished run is ranked among the other players, even after an empty board was cached', async () => {
    await read(get(`day=${DAY}`)); // caches an empty board
    const expected = await seedBoard();
    const top = expected[0];
    const low = expected[expected.length - 1];
    const a = await read(post(report(top.client, { clashes: top.log })));
    expect(a.body).toMatchObject({ players: 5, percentile: 100 });
    const b = await read(post(report(low.client, { clashes: low.log })));
    expect(b.body.players).toBe(5);
    expect(b.body.percentile).toBeLessThan(a.body.percentile);
  });

  it('percentile on request; malformed asks are 400', async () => {
    await seedBoard();
    expect((await read(get(`day=${DAY}&stage=7&j=9999999`))).body.percentile).toBe(100);
    expect((await read(get(`day=${DAY}&stage=1&j=0`))).body.percentile).toBe(0);
    expect((await read(get(`day=${DAY}&stage=8&j=1`))).status).toBe(400);
    expect((await read(get(`day=${DAY}&stage=3`))).status).toBe(400);
    expect((await read(get('day=2026-13-01'))).status).toBe(400);
  });

  it('one D1 query per cache window, whatever j is asked', async () => {
    await seedBoard();
    const before = d1.prepared.length;
    await get(`day=${DAY}&stage=3&j=10`);
    await get(`day=${DAY}&stage=5&j=99`);
    await get(`day=${DAY}`);
    expect(d1.prepared.length - before).toBe(1);
    expect(BOARD_CACHE_SECONDS).toBeGreaterThanOrEqual(30);
    expect(BOARD_CACHE_SECONDS).toBeLessThanOrEqual(60);
  });

  it('past the scan limit: exact above the cached slice, one bucketed COUNT below it', async () => {
    const scores = [runScore(6, 500), runScore(6, 900), runScore(7, 100)];
    const board: Board = { day: DAY, total: 10_000, top: [], scores, owners: ['a', 'b', 'c'], complete: false };
    const first = vi.fn(async () => ({ n: 4321 }));
    const db = { prepare: vi.fn(() => ({ bind: () => ({ first }) })) } as unknown as D1Database;
    expect(await standingOf(db, board, runScore(6, 900), null)).toEqual({ players: 10_000, percentile: 99 });
    expect(first).not.toHaveBeenCalled();
    expect(await standingOf(db, board, runScore(3, 10), null)).toEqual({ players: 10_000, percentile: 43 });
    await standingOf(db, board, runScore(3, 20), null); // same 250 J bucket: cached
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('defaults to today, and is silent without a database', async () => {
    expect((await read(get(''))).body.day).toBe(DAY);
    env = {};
    expect((await read(get(`day=${DAY}`))).body).toMatchObject({ source: 'unbound', total: 0, top: [] });
  });
});
