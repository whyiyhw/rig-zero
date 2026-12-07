/**
 * Daily leaderboard read model: `daily_best` (one row per player per day), `daily_count`
 * (players per day) and `daily_hist` (score histogram per day), the last two kept by
 * triggers on every insert / update / delete of `daily_best` (migrations/0001_init.sql).
 *
 * Histogram: bucket = stage * 64 + min(63, J / 1000), so at most 7 * 64 = 448 rows a day.
 * "You beat X%" = players in higher buckets + an estimate inside the own bucket (scores
 * assumed spread evenly over its 1000 J). Error: at most the own bucket's share of players.
 * Days with at most `EXACT_MAX_PLAYERS` players are answered exactly instead (cheap then).
 *
 * Reads per query (rows, D1 counts index entries read):
 *   top list      TOP_SQL          daily_best_rank, day = ? AND dup = 0   20 (dup rows never visited)
 *   players       PLAYERS_SQL      daily_count primary key               1
 *   histogram     HIST_SQL         daily_hist, whole day                 B <= 448 (populated buckets)
 *   above bucket  HIST_ABOVE_SQL   daily_hist, buckets above             <= B
 *   small day     SCORES_SQL / ABOVE_SQL                                 <= EXACT_MAX_PLAYERS
 *
 * Capacity (D1 free tier: 5M rows read / day), per colo, per day-key (today, and yesterday):
 * - GET, board (top + players): one load per `BOARD_CACHE_SECONDS` = 1,920/day x 21 = 40k.
 * - GET, standing: the whole day's histogram (or score list) is cached as one object for
 *   `STATS_CACHE_SECONDS`, so any `j` is answered from cache: 720/day x <= 448 = 323k worst,
 *   ~70k at a typical B ~ 100. Varying `j` can no longer force misses.
 * - POST, a ranked `end`: 1 (players) + 1 (own bucket) + buckets above (<= 448), or <= 200 on a
 *   small day; ~2 more for the duplicate / own-row lookups. 10k ranked runs a day ~ 1-4.5M.
 * Yesterday's board is frozen after its 2 h grace and cached `FROZEN_CACHE_SECONDS`.
 */

import { dateKeyUtc8, isDailyDayOpen, SCORE_J_CAP } from '../../packages/core/src/daily';
import { CACHE_ORIGIN } from './edge';

export const BOARD_CACHE_SECONDS = 45;
export const STATS_CACHE_SECONDS = 120;
/** Yesterday's board once its 2 h grace is over: it can no longer change. */
export const FROZEN_CACHE_SECONDS = 3600;
export const BOARD_TOP_N = 20;
export const HIST_J_WIDTH = 1000;
export const HIST_J_BUCKETS = 64;
/** At or below this many players a day, standings are exact (reads stay <= this many rows). */
export const EXACT_MAX_PLAYERS = 200;
/**
 * Replay mismatches a ranked run may carry. One, because the solver uses `Math.sin` /
 * `Math.hypot` (implementation-approximated across JS engines); stage and J come from the
 * replay and the log is cut at the mismatch, so the tolerance never adds score.
 */
export const BOARD_MAX_MISMATCHES = 1;

export interface BoardEntry {
  readonly rank: number;
  readonly name: string;
  readonly stage: number;
  readonly j: number;
}

export interface Board {
  readonly day: string;
  /** Players with a ranked daily run that day (dup rows included). */
  readonly total: number;
  /** Best first; ties: whoever reached the score first. dup rows are left out. */
  readonly top: readonly BoardEntry[];
}

/** Everything needed to place any score on a day: exact scores (small day) or the histogram. */
export interface DayStats {
  readonly total: number;
  /** Ascending, when total <= EXACT_MAX_PLAYERS. */
  readonly scores?: readonly number[];
  /** [bucket, players], when larger. */
  readonly hist?: readonly (readonly [number, number])[];
}

export interface Standing {
  /** Other players on the day's board (the asking client excluded). */
  readonly players: number;
  /** Share of those strictly below the score, 0..100; absent when `players` is 0. */
  readonly percentile?: number;
}

/** Returned instead of a result when the caller's D1 budget is spent. */
export const LIMITED = Symbol('limited');
/** Asked right before a D1 query that the edge cache could not answer; false = refuse. */
export type D1Gate = () => Promise<boolean>;

export const splitScore = (score: number): { stage: number; j: number } => ({
  stage: Math.floor(score / (SCORE_J_CAP + 1)),
  j: score % (SCORE_J_CAP + 1),
});

/** Same formula as the daily_hist triggers in migrations/0001_init.sql. */
export function histBucket(score: number): number {
  const { stage, j } = splitScore(score);
  return stage * HIST_J_BUCKETS + Math.min(HIST_J_BUCKETS - 1, Math.floor(j / HIST_J_WIDTH));
}

/**
 * dup = 0 is an equality prefix of daily_best_rank (day, dup, score DESC, achieved_at), so the
 * scan starts at the first non-dup row and stops after LIMIT, however many dup rows exist.
 * INDEXED BY: see the note on the indexes in migrations/0001_init.sql.
 */
export const TOP_SQL =
  'SELECT name, score FROM daily_best INDEXED BY daily_best_rank WHERE day = ?1 AND dup = 0 ORDER BY score DESC, achieved_at ASC LIMIT ?2';
export const PLAYERS_SQL = 'SELECT players FROM daily_count WHERE day = ?1';
export const HIST_SQL = 'SELECT bucket, n FROM daily_hist WHERE day = ?1';
export const HIST_ABOVE_SQL = 'SELECT COALESCE(SUM(n), 0) AS n FROM daily_hist WHERE day = ?1 AND bucket > ?2';
export const HIST_AT_SQL = 'SELECT n FROM daily_hist WHERE day = ?1 AND bucket = ?2';
/** Small days only (<= EXACT_MAX_PLAYERS rows); `dup IN (0, 1)` keeps both on the covering index, sorted in JS. */
export const SCORES_SQL = 'SELECT score FROM daily_best WHERE day = ?1 AND dup IN (0, 1) LIMIT ?2';
export const ABOVE_SQL = 'SELECT COUNT(*) AS n FROM daily_best WHERE day = ?1 AND dup IN (0, 1) AND score >= ?2 AND client_id != ?3';

/** Edge max-age for a day's board: short while runs can still land, long once it is frozen. */
export function boardMaxAge(day: string, nowMs: number, base = BOARD_CACHE_SECONDS): number {
  return day === dateKeyUtc8(nowMs) || isDailyDayOpen(day, nowMs) ? base : FROZEN_CACHE_SECONDS;
}

async function cached<T>(key: string, maxAge: number, gate: D1Gate | null, load: () => Promise<T>): Promise<T | typeof LIMITED> {
  const req = new Request(`${CACHE_ORIGIN}${key}`);
  try {
    const hit = await caches.default.match(req);
    if (hit) return (await hit.json()) as T;
  } catch {
    // Miss below.
  }
  if (gate && !(await gate())) return LIMITED;
  const value = await load();
  try {
    await caches.default.put(req, new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${maxAge}` } }));
  } catch {
    // Caching is best effort.
  }
  return value;
}

export async function countPlayers(db: D1Database, day: string): Promise<number> {
  return Number((await db.prepare(PLAYERS_SQL).bind(day).first<{ players: number }>())?.players ?? 0);
}

async function queryBoard(db: D1Database, day: string): Promise<Board> {
  const { results } = await db.prepare(TOP_SQL).bind(day, BOARD_TOP_N).all<{ name: string | null; score: number }>();
  const top = results.map((r, i) => ({ rank: i + 1, name: r.name || 'UNIT', ...splitScore(Number(r.score)) }));
  return { day, total: await countPlayers(db, day), top };
}

/** Board for `day` from the edge cache, else two index queries (if `gate` allows). */
export function loadBoard(db: D1Database, day: string, maxAge: number, gate: D1Gate | null = null): Promise<Board | typeof LIMITED> {
  return cached(`/board/${day}`, maxAge, gate, () => queryBoard(db, day));
}

async function queryStats(db: D1Database, day: string): Promise<DayStats> {
  const total = await countPlayers(db, day);
  if (total <= EXACT_MAX_PLAYERS) {
    const { results } = await db.prepare(SCORES_SQL).bind(day, EXACT_MAX_PLAYERS + 1).all<{ score: number }>();
    return { total, scores: results.map((r) => Number(r.score)).sort((a, b) => a - b) };
  }
  const { results } = await db.prepare(HIST_SQL).bind(day).all<{ bucket: number; n: number }>();
  return { total, hist: results.map((r) => [Number(r.bucket), Number(r.n)] as const) };
}

/** The day's standings object from the edge cache, else one read of <= max(200, 448) rows. */
export function loadStats(db: D1Database, day: string, maxAge: number, gate: D1Gate | null = null): Promise<DayStats | typeof LIMITED> {
  return cached(`/stats/${day}`, maxAge, gate, () => queryStats(db, day));
}

const percentOf = (players: number, below: number): Standing =>
  players <= 0 ? { players: 0 } : { players, percentile: Math.floor((Math.min(players, Math.max(0, below)) * 100) / players) };

/**
 * Histogram estimate. `above` / `inBucket` count every row (self included); `selfScore` is the
 * asking client's own best (null when not on the board), removed before estimating.
 */
export function estimateStanding(total: number, above: number, inBucket: number, score: number, selfScore: number | null): Standing {
  const b = histBucket(score);
  let others = total;
  let up = above;
  let mid = inBucket;
  if (selfScore !== null) {
    others--;
    const sb = histBucket(selfScore);
    if (sb > b) up--;
    else if (sb === b) mid--;
  }
  if (others <= 0) return { players: 0 };
  const { j } = splitScore(score);
  const top = b % HIST_J_BUCKETS === HIST_J_BUCKETS - 1;
  const frac = top ? 0.5 : (j % HIST_J_WIDTH) / HIST_J_WIDTH;
  return percentOf(others, others - Math.max(0, up) - Math.max(0, mid) * (1 - frac));
}

/** Exact, from an ascending score list (one entry per player, self included when on board). */
export function exactStanding(scores: readonly number[], score: number, selfScore: number | null): Standing {
  let others = scores.length;
  let below = scores.filter((s) => s < score).length;
  if (selfScore !== null) {
    others--;
    if (selfScore < score) below--;
  }
  return percentOf(others, below);
}

/** Standing of any score from a cached DayStats (GET: no further D1 reads). */
export function standingFromStats(stats: DayStats, score: number, selfScore: number | null): Standing {
  if (stats.scores) return exactStanding(stats.scores, score, selfScore);
  const b = histBucket(score);
  let above = 0;
  let inBucket = 0;
  for (const [bucket, n] of stats.hist ?? []) {
    if (bucket > b) above += n;
    else if (bucket === b) inBucket = n;
  }
  return estimateStanding(stats.total, above, inBucket, score, selfScore);
}

/** Standing of a just-finished run (POST), fresh from D1. `selfScore`: the client's best after this run. */
export async function standingNow(db: D1Database, day: string, score: number, clientId: string, selfScore: number): Promise<Standing> {
  const total = await countPlayers(db, day);
  if (total - 1 <= 0) return { players: 0 };
  if (total <= EXACT_MAX_PLAYERS) {
    const atOrAbove = Number((await db.prepare(ABOVE_SQL).bind(day, score, clientId).first<{ n: number }>())?.n ?? 0);
    return percentOf(total - 1, total - 1 - atOrAbove);
  }
  const b = histBucket(score);
  const above = Number((await db.prepare(HIST_ABOVE_SQL).bind(day, b).first<{ n: number }>())?.n ?? 0);
  const inBucket = Number((await db.prepare(HIST_AT_SQL).bind(day, b).first<{ n: number }>())?.n ?? 0);
  return estimateStanding(total, above, inBucket, score, selfScore);
}
