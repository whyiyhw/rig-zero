/**
 * Daily leaderboard (Cloudflare Pages Functions + D1 `DB`, read-only).
 *
 *   GET /api/leaderboard?day=YYYY-MM-DD[&stage=1..7&j=<int>]
 *
 * Only today and yesterday (UTC+8) exist; any other day is `400 bad_day`. Answers the top 20
 * players of the day (best ranked daily run each, ties to whoever got there first) and, when
 * `stage` + `j` are given, the share of players strictly below that result (omitted while
 * nobody has played).
 *
 * Edge cache first: the board (top + players, 45 s) and the day's standings object
 * (histogram or small-day score list, 120 s) are one cache entry each, whatever `j` is asked;
 * 1 h for yesterday once frozen. Only a cache miss touches D1, and each network gets
 * `GET_D1_BURST` misses per `GET_D1_WINDOW_SECONDS`. Read budget: `functions/lib/board.ts`.
 */

import { STAGE_CLEARED, dateKeyUtc8, previousDateKey, runScore } from '../../packages/core/src/daily';
import { LIMITED, STATS_CACHE_SECONDS, boardMaxAge, loadBoard, loadStats, standingFromStats } from '../lib/board';
import { ipKey, json, rateLimited } from '../lib/edge';

export interface Env {
  DB?: D1Database;
  STATS_MODE?: string;
}

export const GET_D1_WINDOW_SECONDS = 60;
export const GET_D1_BURST = 20;
const MAX_J = 9_999_999;

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const now = Date.now();
  const today = dateKeyUtc8(now);
  const dayParam = url.searchParams.get('day');
  const day = dayParam === null || dayParam === '' ? today : dayParam;
  if (day !== today && day !== previousDateKey(today)) return json({ error: 'bad_day' }, 400);

  if (env.STATS_MODE === 'off') return json({ source: 'disabled', day, total: 0, top: [] });
  const db = env.DB;
  if (!db) return json({ source: 'unbound', day, total: 0, top: [] });

  const stageRaw = url.searchParams.get('stage');
  const jRaw = url.searchParams.get('j');
  let mine: number | null = null;
  if (stageRaw !== null || jRaw !== null) {
    if (stageRaw === null || jRaw === null || stageRaw === '' || jRaw === '') return json({ error: 'bad_score' }, 400);
    const stage = Number(stageRaw);
    const j = Number(jRaw);
    if (!Number.isInteger(stage) || stage < 1 || stage > STAGE_CLEARED || !Number.isInteger(j) || j < 0 || j > MAX_J) {
      return json({ error: 'bad_score' }, 400);
    }
    mine = runScore(stage, j);
  }

  const maxAge = boardMaxAge(day, now);
  let ip: string | null = null;
  const gate = async () => !(await rateLimited('board-d1', (ip ??= await ipKey(request)), GET_D1_WINDOW_SECONDS, GET_D1_BURST, now));
  try {
    const board = await loadBoard(db, day, maxAge, gate);
    if (board === LIMITED) return json({ error: 'rate_limited' }, 429);
    const body: Record<string, unknown> = { source: 'd1', day, total: board.total, top: board.top };
    if (mine !== null) {
      const stats = await loadStats(db, day, boardMaxAge(day, now, STATS_CACHE_SECONDS), gate);
      if (stats === LIMITED) return json({ error: 'rate_limited' }, 429);
      const standing = standingFromStats(stats, mine, null);
      if (standing.percentile !== undefined) body.percentile = standing.percentile;
    }
    return json(body, 200, `public, max-age=${Math.min(maxAge, 60)}`);
  } catch {
    return json({ error: 'internal', source: 'error', day, total: 0, top: [] }, 500);
  }
};
