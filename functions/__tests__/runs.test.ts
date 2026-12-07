import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FP_OWNER_SQL, onRequestPost, RUN_BURST, RUN_DAILY_CAPS, UNVERIFIED_MISMATCHES, defaultName, parsePayload, type Env } from '../api/runs';
import { GET_D1_BURST, onRequestGet } from '../api/leaderboard';
import { ABOVE_SQL, BOARD_CACHE_SECONDS, PLAYERS_SQL, TOP_SQL, standingNow } from '../lib/board';
import { networkOf } from '../lib/edge';
import { canonicalLog } from '../lib/fingerprint';
import { sanitizeName } from '../lib/names';
import { replayRun, type ClashLogEntry } from '../../packages/core/src/runReplay';
import { runScore } from '../../packages/core/src/daily';
import { decodeVsCode, encodeVsCode } from '../../packages/core/src/codec';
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
const get = (qs: string, ip = '192.0.2.1') => onRequestGet(ctx(new Request(`https://x.test/api/leaderboard?${qs}`, { headers: { 'CF-Connecting-IP': ip } })));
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

  it('B1: a later, better run without a name keeps the board name from the first run', async () => {
    const runs = [21, 22, 23, 24, 25, 26, 27, 28].map((s) => playLoggedRun(s, 'daily', DAY));
    const scored = runs.map((r) => ({ log: r.log, rep: replayRun(r.log, 'daily', DAY) })).filter((x) => x.rep.ok) as { log: ClashLogEntry[]; rep: { score: number } }[];
    scored.sort((a, b) => a.rep.score - b.rep.score);
    const low = scored[0];
    const high = scored[scored.length - 1];
    expect(high.rep.score).toBeGreaterThan(low.rep.score);
    await post({ ...report(3, { status: 'start', name: 'ALICE' }), runId: uuid(7001) });
    await post({ ...report(3, { clashes: low.log, name: 'ALICE' }), runId: uuid(7001) });
    expect(best()[0]).toMatchObject({ name: 'ALICE', score: low.rep.score });
    // Second run: no name anywhere (its runs row gets the default UNIT_ name).
    await post({ ...report(3, { status: 'start' }), runId: uuid(7002) });
    await post({ ...report(3, { clashes: high.log }), runId: uuid(7002) });
    expect(best()[0]).toMatchObject({ name: 'ALICE', score: high.rep.score });
    expect((await read(get(`day=${DAY}`))).body.top[0].name).toBe('ALICE');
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
  it(`rate limit keys on the network only: ${RUN_BURST} per 2 s window, new client ids do not help`, async () => {
    for (let i = 0; i < RUN_BURST; i++) expect((await read(post(report(20 + i, { status: 'start' }), IP))).status).toBe(200);
    const before = d1.prepared.length;
    expect(await read(post(report(29, { status: 'start' }), IP))).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    expect(d1.prepared.length).toBe(before);
    // Next window.
    vi.setSystemTime(NOW + 2000);
    expect((await read(post(report(28, { status: 'start' }), IP))).status).toBe(200);
  });

  it('IPv6: every address of one /64 is one network; another /64 is not', async () => {
    expect(networkOf('2001:db8:aa:bb::1')).toBe(networkOf('2001:0db8:00aa:00bb:ffff:1:2:3'));
    expect(networkOf('2001:db8:aa:bb::1')).not.toBe(networkOf('2001:db8:aa:bc::1'));
    expect(networkOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
    for (let i = 0; i < RUN_BURST; i++) expect((await read(post(report(40 + i, { status: 'start' }), `2001:db8:aa:bb::${i + 1}`))).status).toBe(200);
    expect((await read(post(report(49, { status: 'start' }), '2001:db8:aa:bb:dead:beef:0:9'))).status).toBe(429);
    expect((await read(post(report(48, { status: 'start' }), '2001:db8:aa:bc::1'))).status).toBe(200);
  });

  it(`caps start at ${RUN_DAILY_CAPS.start} per network per day; end and share get ${RUN_DAILY_CAPS.end}`, async () => {
    expect(RUN_DAILY_CAPS.end).toBeGreaterThan(RUN_DAILY_CAPS.start);
    expect(RUN_DAILY_CAPS.share).toBeGreaterThan(RUN_DAILY_CAPS.start);
    for (let i = 0; i < RUN_DAILY_CAPS.start; i++) {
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

  it('free run started before UTC+8 midnight and ended after it still updates its own row', async () => {
    const run = playLoggedRun(31, 'free', DAY);
    vi.setSystemTime(Date.UTC(2026, 11, 7, 15, 59, 0)); // 23:59 UTC+8
    await post(report(60, { mode: 'free', status: 'start' }));
    vi.setSystemTime(Date.UTC(2026, 11, 7, 16, 1, 0)); // 00:01 next day
    const r = await read(post(report(60, { mode: 'free', clashes: run.log })));
    expect(r).toMatchObject({ status: 200, body: { ok: true, verified: true } });
    expect(row(60)).toMatchObject({ day: DAY, status: 'end', clashes: run.log.length });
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
    const blocked = [
      'CASINO_KING', 'Jack Pot', 'x_poker', word(0x8d4c) + '神', word(0x7b79, 0x7801), 'bet', 'BETS 4 U',
      // Full-width, separators, look-alikes.
      'ＣＡＳＩＮＯ', 'c.a.s.i.n.o', 'C@SIN0', 'P0K3R', 'b.e.t', 'B3T', 'g-a-m-b-l-e', 'sh1t', 'f_u_c_k',
      // Traditional script and more words.
      word(0x8ced) + '王', word(0x7c4c, 0x78bc), word(0x8001, 0x864e, 0x6a5f), word(0x62bc, 0x6ce8), word(0x8ce0, 0x7387), word(0x91d1, 0x5e63),
    ];
    for (const bad of blocked) expect(sanitizeName(bad), bad).toBeNull();
    for (const fine of ['ALPHABET', 'BETTY', 'Robo_Duck', '鸭子王', '@DUCK_LORD', 'ACE', 'P1']) expect(sanitizeName(fine), fine).toBe(fine);
    expect(sanitizeName('ＡＣＥ')).toBe('ACE');
  });
});

describe('daily board: duplicates, ties, indexes', () => {
  it('B2: the same log from another client is stored and counted, but stays off the top list', async () => {
    const run = playLoggedRun(14, 'daily', DAY);
    const a = await read(post(report(70, { clashes: run.log, name: 'FIRST' })));
    expect(a.body).toMatchObject({ verified: true, ranked: true, players: 0 });
    const copies = [];
    for (let i = 0; i < 3; i++) copies.push(await read(post(report(71 + i, { clashes: run.log, name: `COPY${i}` }))));
    for (const c of copies) expect(c.body).toMatchObject({ ok: true, verified: true, ranked: false, reason: 'duplicate_log' });
    expect(copies[2].body.players).toBe(3);
    const board = (await read(get(`day=${DAY}`))).body;
    expect(board.total).toBe(4);
    expect(board.top.map((e: { name: string }) => e.name)).toEqual(['FIRST']);
    // The owner reposting its own log is not a duplicate.
    expect((await read(post({ ...report(70, { clashes: run.log }), runId: uuid(9070) }))).body).toMatchObject({ ranked: true });
  });

  it('the fingerprint ignores slot positions and the won claim, not seeds or parts', () => {
    const log = playLoggedRun(15, 'daily', DAY).log;
    const at = log.findIndex((e) => Object.keys(decodeVsCode(e.player)!.build.loadout).length >= 2);
    expect(at).toBeGreaterThanOrEqual(0);
    const b = decodeVsCode(log[at].player)!.build;
    const [s1, s2] = Object.keys(b.loadout) as (keyof typeof b.loadout)[];
    const swapped = {
      ...b,
      loadout: { ...b.loadout, [s1]: b.loadout[s2], [s2]: b.loadout[s1] },
      stars: { ...b.stars, [s1]: b.stars[s2] ?? 1, [s2]: b.stars[s1] ?? 1 },
    };
    const moved = log.map((e, i) => (i === at ? { ...e, player: encodeVsCode(swapped), won: !e.won } : e));
    expect(canonicalLog(moved)).toBe(canonicalLog(log));
    expect(canonicalLog(log.map((e, i) => (i === at ? { ...e, seed: (e.seed + 1) >>> 0 } : e)))).not.toBe(canonicalLog(log));
  });

  it('equal scores: whoever got there first ranks first', async () => {
    const ins = d1.sqlite.prepare('INSERT INTO daily_best (day, client_id, name, score, log_fp, dup, run_id, achieved_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)');
    ins.run(DAY, 'c-late', 'LATE', runScore(5, 4000), 'f1', 'r1', NOW + 50, NOW + 50);
    ins.run(DAY, 'c-early', 'EARLY', runScore(5, 4000), 'f2', 'r2', NOW + 10, NOW + 10);
    ins.run(DAY, 'c-top', 'TOP', runScore(6, 10), 'f3', 'r3', NOW + 99, NOW + 99);
    expect((await read(get(`day=${DAY}`))).body.top.map((e: { name: string }) => e.name)).toEqual(['TOP', 'EARLY', 'LATE']);
    expect(d1.sqlite.prepare('SELECT players FROM daily_count WHERE day = ?').get(DAY)).toEqual({ players: 3 });
  });

  it('every board query is an index seek (no table scan, no temp sort)', () => {
    const plans: [string, unknown[]][] = [
      [TOP_SQL, [DAY, 20]],
      [ABOVE_SQL, [DAY, 5, 'x']],
      [PLAYERS_SQL, [DAY]],
      [FP_OWNER_SQL, [DAY, 'fp', 'x']],
    ];
    for (const [sql, args] of plans) {
      const detail = d1.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql.replace(/\?\d+/g, '?')}`).all(...args).map((r) => String(r.detail)).join(' | ');
      expect(detail, sql).toMatch(/SEARCH/);
      expect(detail, sql).not.toMatch(/SCAN|TEMP B-TREE/);
    }
    const above = d1.sqlite.prepare(`EXPLAIN QUERY PLAN ${ABOVE_SQL.replace(/\?\d+/g, '?')}`).all(DAY, 5, 'x').map((r) => String(r.detail)).join(' ');
    expect(above).toContain('COVERING INDEX daily_best_rank');
  });

  it('standing is exact on a large day without reading the whole day', async () => {
    const ins = d1.sqlite.prepare('INSERT INTO daily_best (day, client_id, name, score, log_fp, dup, run_id, achieved_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)');
    for (let i = 0; i < 6000; i++) ins.run(DAY, `c${i}`, 'N', runScore(1 + (i % 7), i), `f${i}`, `r${i}`, i, i);
    // 6000 others + me.
    ins.run(DAY, 'me', 'ME', runScore(7, 5990), 'fme', 'rme', 1, 1);
    const above = d1.sqlite.prepare('SELECT COUNT(*) AS n FROM daily_best WHERE day = ? AND score >= ? AND client_id != ?').get(DAY, runScore(7, 5990), 'me')!.n as number;
    expect(await standingNow(d1.db, DAY, runScore(7, 5990), 'me', true)).toEqual({ players: 6000, percentile: Math.floor(((6000 - above) * 100) / 6000) });
  });
});

describe('GET /api/leaderboard', () => {
  async function seedBoard() {
    const results: { client: number; score: number; log: ClashLogEntry[] }[] = [];
    for (let i = 1; i <= 6; i++) {
      const run = playLoggedRun(20 + i, 'daily', DAY, i % 2 ? { bounty: true } : { overclock: 1.4 });
      const r = replayRun(run.log, 'daily', DAY);
      if (!r.ok) throw new Error(r.reason);
      await post(report(100 + i, { clashes: run.log, name: `P${i}` }));
      results.push({ client: 100 + i, score: r.score, log: run.log });
    }
    cache.clear();
    return results.sort((a, b) => b.score - a.score);
  }

  it('one row per player, ordered by stage then J; client ids never leave the server', async () => {
    const expected = await seedBoard();
    const r = await read(get(`day=${DAY}`));
    expect(r.body.total).toBe(best().length);
    const topScores = r.body.top.map((e: { stage: number; j: number }) => runScore(e.stage, e.j));
    expect(topScores).toEqual([...topScores].sort((a: number, b: number) => b - a));
    expect(topScores[0]).toBe(expected[0].score);
    expect(JSON.stringify(r.body)).not.toContain('00000000-0000-4000');
  });

  it('a finished run is ranked among the other players', async () => {
    const expected = await seedBoard();
    const top = expected[0];
    const r = await read(post({ ...report(top.client, { clashes: top.log }), runId: uuid(8000) }));
    expect(r.body.players).toBe(best().length - 1);
    expect(r.body.percentile).toBe(100);
  });

  it('percentile on request; malformed asks are 400', async () => {
    await seedBoard();
    expect((await read(get(`day=${DAY}&stage=7&j=9999999`))).body.percentile).toBe(100);
    expect((await read(get(`day=${DAY}&stage=1&j=0`))).body.percentile).toBe(0);
    expect((await read(get(`day=${DAY}&stage=8&j=1`))).status).toBe(400);
    expect((await read(get(`day=${DAY}&stage=3`))).status).toBe(400);
  });

  it('B3: only today and yesterday exist', async () => {
    expect((await read(get('day=2026-12-06'))).status).toBe(200);
    for (const day of ['2026-12-05', '2026-12-08', '2025-12-07', '2026-13-01', 'x']) {
      expect(await read(get(`day=${day}`)), day).toMatchObject({ status: 400, body: { error: 'bad_day' } });
    }
  });

  it("B3: yesterday's board is cached for an hour once its grace is over", async () => {
    const res = await get('day=2026-12-06');
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const entry = [...cache.entries()].find(([k]) => k.endsWith('/board/2026-12-06'))!;
    expect(entry[1].headers.get('cache-control')).toBe('public, max-age=3600');
    const today = [...cache.entries()].find(([k]) => k.endsWith(`/board/${DAY}`));
    expect(today).toBeUndefined();
    await get(`day=${DAY}`);
    expect([...cache.entries()].find(([k]) => k.endsWith(`/board/${DAY}`))![1].headers.get('cache-control')).toBe(`public, max-age=${BOARD_CACHE_SECONDS}`);
  });

  it('B3: cache hits are free; each network gets a small D1 budget for misses', async () => {
    await seedBoard();
    const before = d1.prepared.length;
    for (let i = 0; i < 50; i++) await get(`day=${DAY}`, '198.18.0.1');
    expect(d1.prepared.length - before).toBe(2); // top + players, once
    // A scraper cycling j: every new score is a miss.
    let limited = 0;
    for (let j = 0; j < GET_D1_BURST + 10; j++) {
      const r = await read(get(`day=${DAY}&stage=3&j=${j}`, '198.18.0.2'));
      if (r.status === 429) limited++;
      else expect(r.status).toBe(200);
    }
    expect(limited).toBe(10);
    // Another network behind its own NAT is unaffected, and the cached board still serves the scraper.
    expect((await read(get(`day=${DAY}&stage=3&j=1`, '198.18.0.3'))).status).toBe(200);
    expect((await read(get(`day=${DAY}`, '198.18.0.2'))).status).toBe(200);
  });

  it('defaults to today, and is silent without a database', async () => {
    expect((await read(get(''))).body.day).toBe(DAY);
    env = {};
    expect((await read(get(`day=${DAY}`))).body).toMatchObject({ source: 'unbound', total: 0, top: [] });
  });
});
