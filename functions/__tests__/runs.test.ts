import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestPost, UNVERIFIED_MISMATCHES, defaultName, parsePayload, type Env } from '../api/runs';
import { onRequestGet } from '../api/leaderboard';
import { BOARD_CACHE_SECONDS } from '../lib/board';
import { replayRun } from '../../packages/core/src/runReplay';
import { runScore } from '../../packages/core/src/daily';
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
const post = (body: unknown, ip = `${IP}-${ipSeq++}`) =>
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

describe('POST /api/runs', () => {
  it('start inserts one anonymous row; nothing about the IP is stored', async () => {
    const r = await read(post(report(1, { status: 'start' }), IP));
    expect(r.body).toEqual({ ok: true });
    const rows = d1.sqlite.prepare('SELECT * FROM runs').all();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('start');
    expect(rows[0].name).toBe(defaultName(uuid(1)));
    const columns = d1.sqlite.prepare("SELECT name FROM pragma_table_info('runs')").all().map((c) => c.name);
    expect(columns.some((c) => /ip|agent|ua|email/i.test(String(c)))).toBe(false);
    expect(JSON.stringify(rows)).not.toContain('203.0.113');
    // The rate-limit key is a hash, not the address.
    expect([...cache.keys()].some((k) => k.includes('203.0.113'))).toBe(false);
  });

  it('end replays the log: J and stage are the server numbers, not the client claim', async () => {
    const run = playLoggedRun(7, 'daily', DAY);
    const expected = replayRun(run.log, 'daily', DAY);
    if (!expected.ok) throw new Error(expected.reason);
    const r = await read(post(report(2, { clashes: run.log, j: 99999999, stage: 7 })));
    // Only this player so far: no one else to beat yet.
    expect(r.body).toMatchObject({ ok: true, verified: true, stage: expected.stage, j: expected.totalJ, mismatches: 0, players: 0 });
    const row = d1.sqlite.prepare('SELECT * FROM runs WHERE id = ?').get(uuid(1002))!;
    expect(row).toMatchObject({ status: 'end', total_j: expected.totalJ, stage: expected.stage, score: expected.score, rounds: expected.rounds });
  });

  it('an unverifiable log is kept for the funnel but never ranked', async () => {
    const run = playLoggedRun(8, 'daily', DAY);
    const forged = run.log.map((e, i) => (i === 0 ? { ...e, seed: (e.seed + 1) >>> 0 } : e));
    const r = await read(post(report(3, { clashes: forged })));
    expect(r.body).toMatchObject({ ok: true, verified: false, reason: 'bad_seed' });
    const row = d1.sqlite.prepare('SELECT * FROM runs WHERE id = ?').get(uuid(1003))!;
    expect(row).toMatchObject({ mismatches: UNVERIFIED_MISMATCHES, score: 0, reached: Math.max(...run.log.map((e) => e.round)) });
    expect((await read(get(`day=${DAY}`))).body.total).toBe(0);
  });

  it('never moves a run backwards and only its own client can update it', async () => {
    const run = playLoggedRun(9, 'daily', DAY);
    await post(report(4, { status: 'start' }));
    await post(report(4, { status: 'leave', clashes: run.log.slice(0, 2) }));
    expect(d1.sqlite.prepare('SELECT status, clashes FROM runs').get()).toEqual({ status: 'leave', clashes: 2 });
    await post(report(4, { status: 'end', clashes: run.log }));
    await post(report(4, { status: 'leave', clashes: run.log.slice(0, 1) }));
    expect(d1.sqlite.prepare('SELECT status, clashes FROM runs').get()).toEqual({ status: 'end', clashes: run.log.length });
    // Same run id from another client: ignored.
    await post({ ...report(4, { clashes: run.log.slice(0, 1) }), clientId: uuid(999) });
    expect(d1.sqlite.prepare('SELECT client_id, clashes FROM runs').get()).toEqual({ client_id: uuid(4), clashes: run.log.length });
    await post(report(4, { status: 'share' }));
    expect(d1.sqlite.prepare('SELECT shared FROM runs').get()).toEqual({ shared: 1 });
  });

  it('validates shape, size and day (today or yesterday in UTC+8 only)', async () => {
    expect((await read(post('{nope'))).status).toBe(400);
    expect((await read(post(report(5, { runId: 'x' })))).body.error).toBe('bad_payload');
    expect((await read(post(report(5, { status: 'win' })))).body.error).toBe('bad_payload');
    expect((await read(post(report(5, { day: '2026-12-05' })))).body.error).toBe('bad_day');
    expect((await read(post(report(5, { day: '2026-12-08' })))).body.error).toBe('bad_day');
    expect((await read(post(report(5, { status: 'end', clashes: [] })))).status).toBe(400);
    expect((await read(post(report(5, { name: 'x'.repeat(7000) })))).status).toBe(413);
    expect(parsePayload(report(5, { day: '2026-12-06', status: 'start' }), NOW)).toMatchObject({ day: '2026-12-06' });
    // Free runs always land on the server's day, whatever the client says.
    expect(parsePayload(report(5, { mode: 'free', day: '1999-01-01', status: 'start' }), NOW)).toMatchObject({ day: DAY });
  });

  it('rate-limits the same (IP, client) per status, without touching D1', async () => {
    expect((await read(post(report(6, { status: 'start' }), IP))).status).toBe(200);
    const before = d1.prepared.length;
    expect((await read(post(report(6, { status: 'start' }), IP))).status).toBe(429);
    expect(d1.prepared.length).toBe(before);
  });

  it('kill switch and missing binding answer without errors', async () => {
    env = { DB: d1.db, STATS_MODE: 'off' };
    expect((await read(post(report(7)))).body).toEqual({ ok: false, source: 'disabled' });
    env = {};
    expect((await read(post(report(7)))).body).toEqual({ ok: false, source: 'unbound' });
  });
});

describe('GET /api/leaderboard', () => {
  async function seedBoard() {
    const results: { client: number; score: number }[] = [];
    for (let i = 1; i <= 6; i++) {
      const run = playLoggedRun(20 + i, 'daily', DAY);
      const r = replayRun(run.log, 'daily', DAY);
      if (!r.ok) throw new Error(r.reason);
      await post(report(100 + i, { clashes: run.log, name: `P${i}` }));
      results.push({ client: 100 + i, score: r.score });
    }
    // A second, worse run of player 101 must not count twice.
    const worse = playLoggedRun(20 + 1, 'daily', DAY);
    await post({ ...report(101, { clashes: worse.log.slice(0, 1) }), runId: uuid(5001) });
    // POST answers warmed the 45s board cache with partial boards; start the window fresh.
    cache.clear();
    return results.sort((a, b) => b.score - a.score);
  }

  it('one row per player (their best), ordered by stage then J', async () => {
    const expected = await seedBoard();
    const r = await read(get(`day=${DAY}`));
    expect(r.body.total).toBe(6);
    expect(r.body.top.map((e: { rank: number }) => e.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.body.top.map((e: { stage: number; j: number }) => runScore(e.stage, e.j))).toEqual(expected.map((e) => e.score));
    expect(r.body.top[0].name).toMatch(/^P\d$/);
  });

  it('percentile is the share strictly below the asked score', async () => {
    await seedBoard();
    expect((await read(get(`day=${DAY}&stage=7&j=9999999`))).body.percentile).toBe(100);
    expect((await read(get(`day=${DAY}&stage=1&j=0`))).body.percentile).toBe(0);
    expect((await read(get(`day=${DAY}&stage=8&j=1`))).status).toBe(400);
    expect((await read(get(`day=${DAY}&stage=3`))).status).toBe(400);
    expect((await read(get('day=2026-13-01'))).status).toBe(400);
  });

  it('serves the day from the edge cache: one D1 query per window, whatever j is asked', async () => {
    await seedBoard();
    cache.clear();
    const before = d1.prepared.length;
    await get(`day=${DAY}&stage=3&j=10`);
    await get(`day=${DAY}&stage=5&j=99`);
    await get(`day=${DAY}`);
    expect(d1.prepared.length - before).toBe(1);
    const res = await get(`day=${DAY}`);
    expect(res.headers.get('cache-control')).toContain('max-age=');
    expect(BOARD_CACHE_SECONDS).toBeGreaterThanOrEqual(30);
    expect(BOARD_CACHE_SECONDS).toBeLessThanOrEqual(60);
  });

  it('a finished run gets a fresh percentile among the other players, even after an empty board was cached', async () => {
    await read(get(`day=${DAY}`)); // caches an empty board
    const expected = await seedBoard();
    const best = expected[0];
    const worst = expected[expected.length - 1];
    // Re-report the best and worst runs (same ids): their answers rank them among the 5 others.
    const top = await read(post(report(best.client, { clashes: playLoggedRun(20 + best.client - 100, 'daily', DAY).log })));
    expect(top.body).toMatchObject({ players: 5, percentile: 100 });
    const low = await read(post(report(worst.client, { clashes: playLoggedRun(20 + worst.client - 100, 'daily', DAY).log })));
    expect(low.body.players).toBe(5);
    expect(low.body.percentile).toBeLessThan(top.body.percentile);
    // Client keys never leave the server.
    expect(JSON.stringify((await read(get(`day=${DAY}`))).body)).not.toContain('00000000-0000-4000');
  });

  it('defaults to today, and is silent without a database', async () => {
    expect((await read(get(''))).body.day).toBe(DAY);
    env = {};
    expect((await read(get(`day=${DAY}`))).body).toMatchObject({ source: 'unbound', total: 0, top: [] });
  });
});
