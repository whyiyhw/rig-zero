/**
 * Daily leaderboard (Cloudflare Pages Functions + D1 `DB`, read-only).
 *
 *   GET /api/leaderboard?day=YYYY-MM-DD[&stage=1..7&j=<int>]
 *
 * Answers the top 20 players of the day (best ranked daily run each, from `daily_best`)
 * and, when `stage` + `j` are given, the share of players strictly below that result
 * (omitted while nobody has played). Reads go through a 45s edge cache of the day's board
 * (see `functions/lib/board.ts` for the read budget).
 */

import { STAGE_CLEARED, dateKeyUtc8, isDateKey, runScore } from '../../packages/core/src/daily';
import { loadBoard, standingOf } from '../lib/board';
import { json } from '../lib/edge';

export interface Env {
  DB?: D1Database;
  STATS_MODE?: string;
}

export const LEADERBOARD_MAX_AGE = 30;
const MAX_J = 9_999_999;

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const dayParam = url.searchParams.get('day');
  const day = dayParam === null ? dateKeyUtc8(Date.now()) : dayParam;
  if (!isDateKey(day)) return json({ error: 'bad_day' }, 400);

  if (env.STATS_MODE === 'off') return json({ source: 'disabled', day, total: 0, top: [] });
  const db = env.DB;
  if (!db) return json({ source: 'unbound', day, total: 0, top: [] });

  const stageRaw = url.searchParams.get('stage');
  const jRaw = url.searchParams.get('j');
  let mine: number | null = null;
  if (stageRaw !== null || jRaw !== null) {
    const stage = Number(stageRaw);
    const j = Number(jRaw);
    if (stageRaw === null || jRaw === null || stageRaw === '' || jRaw === '') return json({ error: 'bad_score' }, 400);
    if (!Number.isInteger(stage) || stage < 1 || stage > STAGE_CLEARED || !Number.isInteger(j) || j < 0 || j > MAX_J) {
      return json({ error: 'bad_score' }, 400);
    }
    mine = runScore(stage, j);
  }

  try {
    const board = await loadBoard(db, day);
    const body: Record<string, unknown> = { source: 'd1', day, total: board.total, top: board.top };
    if (mine !== null) {
      const standing = await standingOf(db, board, mine, null);
      if (standing.percentile !== undefined) body.percentile = standing.percentile;
    }
    return json(body, 200, `public, max-age=${LEADERBOARD_MAX_AGE}`);
  } catch {
    return json({ error: 'internal', source: 'error', day, total: 0, top: [] }, 500);
  }
};
