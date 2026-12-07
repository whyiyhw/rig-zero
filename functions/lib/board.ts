/**
 * Daily leaderboard read model over `daily_best` (one row per player per day) and
 * `daily_count` (players per day, kept by trigger). Every query here is an index seek:
 *
 *   top list     TOP_SQL        daily_best_rank, stops after LIMIT     ~20 rows (+ dup rows skipped)
 *   players      PLAYERS_SQL    daily_count primary key                1 row
 *   standing     ABOVE_SQL      COVERING daily_best_rank, score >= ?   rows at or above the score (= rank)
 *
 * Capacity (D1 free tier: 5M rows read / day; N = players that day, E = finished daily runs):
 * - board refresh: 21 rows per colo per day-key per `BOARD_CACHE_SECONDS` (45 s) for today and
 *   yesterday inside the 2 h grace, then every `FROZEN_CACHE_SECONDS` (1 h) for yesterday:
 *   about 1,920 x 21 = 40k rows per colo per day.
 * - "you beat X%" after a run (POST): 1 + rank rows, uncached so it is exact; on average N/2.
 *   E x N/2 stays under ~4M while N is below ~2,800 players a day (E ~ N); beyond that, move to
 *   Workers Paid (25B rows read / month) or a score histogram.
 * - "you beat X%" on GET: same COUNT, cached per exact score for the board's max-age, and only
 *   reached after the per-network D1 budget (`functions/api/leaderboard.ts`) lets it through.
 * Only today and yesterday can be asked for, so the set of cache keys stays small.
 */

import { dateKeyUtc8, isDailyDayOpen, SCORE_J_CAP } from '../../packages/core/src/daily';
import { CACHE_ORIGIN } from './edge';

export const BOARD_CACHE_SECONDS = 45;
/** Yesterday's board once its 2 h grace is over: it can no longer change. */
export const FROZEN_CACHE_SECONDS = 3600;
export const BOARD_TOP_N = 20;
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
  /** Players with a ranked daily run that day (copies of an earlier log included). */
  readonly total: number;
  /** Best first; ties: whoever reached the score first. Copied logs are left out. */
  readonly top: readonly BoardEntry[];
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

export const TOP_SQL =
  'SELECT name, score FROM daily_best WHERE day = ?1 AND dup = 0 ORDER BY score DESC, achieved_at ASC LIMIT ?2';
export const PLAYERS_SQL = 'SELECT players FROM daily_count WHERE day = ?1';
export const ABOVE_SQL = 'SELECT COUNT(*) AS n FROM daily_best WHERE day = ?1 AND score >= ?2 AND client_id != ?3';

/** Edge max-age for a day's board: short while runs can still land, long once it is frozen. */
export function boardMaxAge(day: string, nowMs: number): number {
  return day === dateKeyUtc8(nowMs) || isDailyDayOpen(day, nowMs) ? BOARD_CACHE_SECONDS : FROZEN_CACHE_SECONDS;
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

const percentOf = (players: number, atOrAbove: number): Standing =>
  players <= 0 ? { players: 0 } : { players, percentile: Math.floor((Math.max(0, players - atOrAbove) * 100) / players) };

/** Exact standing of a just-finished run (uncached). `onBoard`: this client has a row today. */
export async function standingNow(db: D1Database, day: string, score: number, clientId: string, onBoard: boolean): Promise<Standing> {
  const players = (await countPlayers(db, day)) - (onBoard ? 1 : 0);
  if (players <= 0) return { players: 0 };
  const above = Number((await db.prepare(ABOVE_SQL).bind(day, score, clientId).first<{ n: number }>())?.n ?? 0);
  return percentOf(players, above);
}

/** Standing of any score against the day's board (GET), cached per exact score. */
export async function standingOnBoard(db: D1Database, board: Board, score: number, maxAge: number, gate: D1Gate | null): Promise<Standing | typeof LIMITED> {
  if (board.total <= 0) return { players: 0 };
  const above = await cached(`/above/${board.day}/${score}`, maxAge, gate, async () =>
    Number((await db.prepare(ABOVE_SQL).bind(board.day, score, '').first<{ n: number }>())?.n ?? 0),
  );
  return above === LIMITED ? LIMITED : percentOf(board.total, above);
}
