/**
 * Daily leaderboard read model: one D1 query per day per edge cache window.
 *
 * Each player (client id) counts once, with their best verified daily run of that day.
 * The cached entry carries the top list plus every best score (ascending), so any
 * "you beat X%" question is answered from the cache with a binary search.
 */

import { SCORE_J_CAP, percentBelow } from '../../packages/core/src/daily';
import { CACHE_ORIGIN } from './edge';

export const BOARD_CACHE_SECONDS = 45;
export const BOARD_TOP_N = 20;
/** Best-per-player rows scanned per day; beyond this the percentile is computed on the top slice. */
export const BOARD_SCAN_LIMIT = 5000;
/** Runs with more replay mismatches than this never reach the board. */
export const BOARD_MAX_MISMATCHES = 1;
/** Below this many players a cached board is not trusted for a just-finished run (cheap to re-query). */
export const BOARD_FRESH_BELOW = 50;

export interface BoardEntry {
  readonly rank: number;
  readonly name: string;
  readonly stage: number;
  readonly j: number;
}

export interface Board {
  readonly day: string;
  /** Players on the board (capped at `BOARD_SCAN_LIMIT`). */
  readonly total: number;
  readonly top: readonly BoardEntry[];
  /** Every best score of the day, ascending. */
  readonly scores: readonly number[];
  /** Owner (`client_id`, a random UUID) of each entry of `scores`. Edge cache only, never sent to clients. */
  readonly owners: readonly string[];
}

export const splitScore = (score: number): { stage: number; j: number } => ({
  stage: Math.floor(score / (SCORE_J_CAP + 1)),
  j: score % (SCORE_J_CAP + 1),
});

const boardKey = (day: string): Request => new Request(`${CACHE_ORIGIN}/board/${day}`);

export const BOARD_SQL =
  'SELECT client_id, name, MAX(score) AS score FROM runs ' +
  "WHERE day = ?1 AND mode = 'daily' AND status != 'start' AND clashes > 0 AND mismatches <= ?2 " +
  'GROUP BY client_id ORDER BY score DESC LIMIT ?3';

async function queryBoard(db: D1Database, day: string): Promise<Board> {
  const { results } = await db
    .prepare(BOARD_SQL)
    .bind(day, BOARD_MAX_MISMATCHES, BOARD_SCAN_LIMIT)
    .all<{ client_id: string; name: string | null; score: number }>();
  const rows = results.filter((r) => Number.isFinite(r.score));
  const top = rows.slice(0, BOARD_TOP_N).map((r, i) => ({ rank: i + 1, name: r.name || 'UNIT', ...splitScore(r.score) }));
  const ascending = [...rows].sort((a, b) => a.score - b.score);
  return { day, total: rows.length, top, scores: ascending.map((r) => r.score), owners: ascending.map((r) => ownerKey(r.client_id)) };
}

export const ownerKey = (clientId: string): string => clientId;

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

export function percentileOn(board: Board, score: number): number {
  return percentBelow(board.scores, score);
}

/** "You beat X% of the other players today": the asking client's own entry is left out. */
export function percentileAmongOthers(board: Board, score: number, clientId: string): { percentile: number; players: number } {
  const me = ownerKey(clientId);
  const others = board.scores.filter((_, i) => board.owners[i] !== me);
  return { percentile: percentBelow(others, score), players: others.length };
}
