/**
 * Daily challenge calendar and seeds (pure, shared by the client and `functions/`).
 *
 * - A "day" is a calendar date in UTC+8 (`YYYY-MM-DD`), so the board rolls over at
 *   midnight Beijing time for everyone.
 * - `dailySeed(day)` is the run seed for that day's challenge; `dailyClashSeed(day, round,
 *   attempt)` is the seed every clash of that run must use, so a daily score can be
 *   replayed on the server and nobody can shop for a lucky seed.
 * - `dailyTarget(day, round, bounty)` is the only opponent a daily run may face: round 1
 *   the wall, rounds 2-5 one of that round's seed ghosts picked by the day (or the preset
 *   bounty from round 3 to 5 when the player takes it), round 6 the boss. No ghost pool,
 *   no `?vs=` challenger, no adaptive re-pick after a loss.
 * - Leaderboard order is `stage` first (rounds reached, 7 = all six cleared), then the J of
 *   the won clashes.
 *
 * Known design limit: everything above is a pure function of the date and ships in the client
 * bundle, so anyone can compute tomorrow's belts, opponents and seeds today and search for the
 * best line offline. The server makes sure a ranked run is one the rules allow (replay, draft
 * check, duplicate logs kept off the top list); it cannot tell a pre-solved run from a played
 * one. Accepted: the board is for fun, not prizes.
 */

import type { ClashTarget } from './clashTypes';
import { encodeVsCode } from './codec';
import { BOSS_GHOST, BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, targetForRound } from './draft';
import { ROUND_COUNT } from './parts';
import { SEED_GHOSTS } from './seedGhosts';

export const DAILY_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Target code for the round-1 wall in a reported clash log. */
export const WALL_TARGET = 'WALL';
/** After UTC+8 midnight, yesterday's daily runs are still accepted for this long. */
export const DAILY_GRACE_MS = 2 * 60 * 60 * 1000;

/** Rounds reached 1..6; 7 = the sixth round was cleared. */
export const STAGE_CLEARED = 7;
/** J above this are clamped inside the composite score (far above anything the physics produces). */
export const SCORE_J_CAP = 9_999_999;

/** `YYYY-MM-DD` of `nowMs` in UTC+8. */
export function dateKeyUtc8(nowMs: number): string {
  return new Date(Math.floor(nowMs) + DAILY_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** True for a real calendar date in `YYYY-MM-DD` form. */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_KEY_RE.exec(value);
  if (!m) return false;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

/** The date key one day before `day` (input must be a valid key). */
export function previousDateKey(day: string): string {
  const m = DATE_KEY_RE.exec(day);
  if (!m) throw new Error(`previousDateKey: bad key ${day}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - DAY_MS).toISOString().slice(0, 10);
}

/** Milliseconds until the next UTC+8 midnight (for "next challenge in ..." countdowns). */
export function msUntilNextDay(nowMs: number): number {
  const shifted = Math.floor(nowMs) + DAILY_UTC_OFFSET_MS;
  return DAY_MS - (((shifted % DAY_MS) + DAY_MS) % DAY_MS);
}

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Finalizer (murmur3 fmix32): spreads nearby inputs over the whole uint32 range. */
function mix32(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Run seed of the day's challenge: uint32, never 0. */
export function dailySeed(day: string): number {
  return mix32(fnv1a(`rig0:daily:${day}`)) || 1;
}

/** Seed of the `attempt`-th clash (0-based) of `round` in that day's challenge: uint32. */
export function dailyClashSeed(day: string, round: number, attempt: number): number {
  return mix32(dailySeed(day) ^ Math.imul(Math.trunc(round), 0x9e3779b1) ^ Math.imul(Math.trunc(attempt) + 1, 0x7f4a7c15));
}

/** 1..6 rounds reached, or `STAGE_CLEARED` when round 6 was won. */
export function runStage(reached: number, cleared: boolean): number {
  if (cleared) return STAGE_CLEARED;
  return Math.min(6, Math.max(1, Math.trunc(reached)));
}

/** Single sortable number: stage first, then J (clamped). */
export function runScore(stage: number, totalJ: number): number {
  const j = Math.min(SCORE_J_CAP, Math.max(0, Math.round(totalJ)));
  return Math.trunc(stage) * (SCORE_J_CAP + 1) + j;
}

/**
 * Share of `others` strictly below `mine`, as a whole percent 0..100 ("you beat X% of players").
 * `others` must be sorted ascending.
 */
export function percentBelow(sortedScores: readonly number[], mine: number): number {
  if (sortedScores.length === 0) return 100;
  let lo = 0;
  let hi = sortedScores.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedScores[mid] < mine) lo = mid + 1;
    else hi = mid;
  }
  return Math.floor((lo * 100) / sortedScores.length);
}

/** True when a daily run dated `day` may still be reported at `nowMs` (today, or yesterday within the grace). */
export function isDailyDayOpen(day: string, nowMs: number): boolean {
  const today = dateKeyUtc8(nowMs);
  if (day === today) return true;
  return day === previousDateKey(today) && dateKeyUtc8(nowMs - DAILY_GRACE_MS) === day;
}

/** Whether `round` offers the bounty choice (and so a second legal daily opponent). */
export function dailyHasBounty(round: number): boolean {
  return round >= BOUNTY_OPEN_ROUND && round <= BOUNTY_LAST_ROUND;
}

/**
 * The daily opponent of `round`: deterministic for the day, presets and seed ghosts only.
 * `bounty` is honoured only where the round offers it.
 */
export function dailyTarget(day: string, round: number, bounty = false): ClashTarget {
  const r = Math.trunc(round);
  if (r <= 1) return { kind: 'wall' };
  if (r >= ROUND_COUNT) return { kind: 'ghost', name: BOSS_GHOST.name, build: BOSS_GHOST.build };
  if (bounty && dailyHasBounty(r)) return targetForRound(r, true, null);
  const pool = SEED_GHOSTS.filter((g) => g.round === r);
  if (pool.length === 0) return targetForRound(r, false, null);
  const g = pool[mix32(dailySeed(day) ^ Math.imul(r, 0x27d4eb2d)) % pool.length];
  return { kind: 'ghost', name: g.name, build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock } };
}

/** `WALL_TARGET` or the vs-code of `dailyTarget(day, round, bounty)`: what a daily log entry must carry. */
export function dailyTargetCode(day: string, round: number, bounty = false): string {
  const t = dailyTarget(day, round, bounty);
  return t.kind === 'wall' ? WALL_TARGET : encodeVsCode(t.build);
}
