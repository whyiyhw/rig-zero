/**
 * Daily leaderboard read model over `daily_best` (one row per player per day, their best
 * ranked run; upserted by POST /api/runs).
 *
 * Reads, per edge colo:
 * - board refresh (top list + every best score, ascending) at most once per
 *   `BOARD_CACHE_SECONDS`: `min(N, BOARD_SCAN_LIMIT)` index rows, plus one `COUNT(*)` (N rows)
 *   only when the day has more players than the scan limit;
 * - "you beat X%": from the cached scores when the day fits in the scan, or when the score
 *   is inside the cached top slice; below that slice, one `COUNT(*)` of the rows under the
 *   score, cached per (stage, 250 J bucket) for `BOARD_CACHE_SECONDS`.
 */

import { SCORE_J_CAP, percentBelow, runScore } from '../../packages/core/src/daily';
import { CACHE_ORIGIN } from './edge';

export const BOARD_CACHE_SECONDS = 45;
export const BOARD_TOP_N = 20;
/** Best scores read per refresh; past this the percentile below the slice comes from COUNT. */
export const BOARD_SCAN_LIMIT = 5000;
/**
 * Replay mismatches a ranked run may carry. One, because the solver uses `Math.sin` /
 * `Math.hypot` (implementation-approximated across JS engines); stage and J come from the
 * replay and the log is cut at the mismatch, so the tolerance never adds score.
 */
export const BOARD_MAX_MISMATCHES = 1;
/** Below this many players a cached board is not trusted for a just-finished run (cheap to re-query). */
export const BOARD_FRESH_BELOW = 50;
const COUNT_BUCKET_J = 250;

export interface BoardEntry {
  readonly rank: number;
  readonly name: string;
  readonly stage: number;
  readonly j: number;
}

export interface Board {
  readonly day: string;
  /** Players with a ranked run today. */
  readonly total: number;
  readonly top: readonly BoardEntry[];
  /** Best scores, ascending: all of them when `complete`, else the top `BOARD_SCAN_LIMIT`. */
  readonly scores: readonly number[];
  /** Owner (`client_id`, a random UUID) of each entry of `scores`. Edge cache only, never sent to clients. */
  readonly owners: readonly string[];
  readonly complete: boolean;
}

export const splitScore = (score: number): { stage: number; j: number } => ({
  stage: Math.floor(score / (SCORE_J_CAP + 1)),
  j: score % (SCORE_J_CAP + 1),
});

const boardKey = (day: string): Request => new Request(`${CACHE_ORIGIN}/board/${day}`);

export const BOARD_SQL = 'SELECT client_id, name, score FROM daily_best WHERE day = ?1 ORDER BY score DESC LIMIT ?2';
export const COUNT_SQL = 'SELECT COUNT(*) AS n FROM daily_best WHERE day = ?1';
export const BELOW_SQL = 'SELECT COUNT(*) AS n FROM daily_best WHERE day = ?1 AND score < ?2';

async function queryBoard(db: D1Database, day: string): Promise<Board> {
  const { results } = await db.prepare(BOARD_SQL).bind(day, BOARD_SCAN_LIMIT).all<{ client_id: string; name: string | null; score: number }>();
  const rows = results.filter((r) => Number.isFinite(r.score));
  const complete = rows.length < BOARD_SCAN_LIMIT;
  const total = complete ? rows.length : Number((await db.prepare(COUNT_SQL).bind(day).first<{ n: number }>())?.n ?? rows.length);
  const top = rows.slice(0, BOARD_TOP_N).map((r, i) => ({ rank: i + 1, name: r.name || 'UNIT', ...splitScore(r.score) }));
  const ascending = [...rows].reverse();
  return { day, total, top, scores: ascending.map((r) => r.score), owners: ascending.map((r) => r.client_id), complete };
}

/**
 * Board for `day`, from the edge cache when fresh. `forRun`: a run was just written, so a
 * small cached board (under `BOARD_FRESH_BELOW` players, cheap to rebuild) is re-queried.
 */
export async function loadBoard(db: D1Database, day: string, forRun = false): Promise<Board> {
  try {
    const hit = await caches.default.match(boardKey(day));
    if (hit) {
      const cached = (await hit.json()) as Board;
      if (!forRun || cached.total >= BOARD_FRESH_BELOW) return cached;
    }
  } catch {
    // Miss below.
  }
  const board = await queryBoard(db, day);
  try {
    await caches.default.put(
      boardKey(day),
      new Response(JSON.stringify(board), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${BOARD_CACHE_SECONDS}` } }),
    );
  } catch {
    // Caching is best effort.
  }
  return board;
}

async function countBelow(db: D1Database, day: string, score: number): Promise<number> {
  const { stage, j } = splitScore(score);
  const floor = runScore(stage, Math.floor(j / COUNT_BUCKET_J) * COUNT_BUCKET_J);
  const key = new Request(`${CACHE_ORIGIN}/below/${day}/${floor}`);
  try {
    const hit = await caches.default.match(key);
    if (hit) return Number(await hit.text()) || 0;
  } catch {
    // Miss below.
  }
  const n = Number((await db.prepare(BELOW_SQL).bind(day, floor).first<{ n: number }>())?.n ?? 0);
  try {
    await caches.default.put(key, new Response(String(n), { headers: { 'cache-control': `max-age=${BOARD_CACHE_SECONDS}` } }));
  } catch {
    // Best effort.
  }
  return n;
}

export interface Standing {
  /** Other players with a ranked run today (the asking client excluded). */
  readonly players: number;
  /** Share of those strictly below `score`, 0..100; absent when `players` is 0. */
  readonly percentile?: number;
}

/** "You beat X% of the other players today". `clientId` null = rank against everyone. */
export async function standingOf(db: D1Database, board: Board, score: number, clientId: string | null): Promise<Standing> {
  const mineAt = clientId === null ? -1 : board.owners.indexOf(clientId);
  const players = board.total - (mineAt >= 0 ? 1 : 0);
  if (players <= 0) return { players: 0 };
  const others = mineAt >= 0 ? board.scores.filter((_, i) => i !== mineAt) : board.scores;
  if (board.complete) return { players, percentile: percentBelow(others, score) };
  const cutoff = board.scores[0] ?? 0;
  if (score >= cutoff) {
    // Everyone at or above `score` is inside the cached slice, so the rest are below.
    const atOrAbove = others.filter((s) => s >= score).length;
    return { players, percentile: Math.floor(((players - atOrAbove) * 100) / players) };
  }
  const below = await countBelow(db, board.day, score);
  return { players, percentile: Math.floor((Math.min(below, players) * 100) / players) };
}
