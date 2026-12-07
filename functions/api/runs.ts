/**
 * Anonymous run reports (Cloudflare Pages Functions + D1 `DB`).
 *
 *   POST /api/runs   { v: 1, runId, clientId, mode, day?, runIndex, status, name?, clashes? }
 *
 * One row per run in `runs`, keyed by the client-made `runId`:
 *   `start` inserts it; `leave` (pagehide) and `end` (result screen) upsert the progress;
 *   `share` only sets the shared flag. Writes never move a run backwards and only the
 *   client that created a run may touch it.
 * A replay-verified daily `end` also writes the player's best of the day in `daily_best`,
 * which is all the board reads. A log already posted today by another player (same
 * canonical fingerprint) is still stored and counted, but flagged `dup` and kept off the top
 * list; the answer says `ranked: false, reason: 'duplicate_log'`. Likewise, each network
 * (IPv4 address / IPv6 /64) may bring at most `NETWORK_IDENTITY_CAP` new board identities a
 * day; later ones are stored and counted the same way, `reason: 'network_cap'`. Accepted cost:
 * behind a large carrier NAT (common on Chinese mobile networks) the 6th and later honest
 * players of the day get a percentile but no top-20 spot.
 *
 * Free runs keep the day of their `start` row, so a run that ends after midnight still
 * updates its own row.
 *
 * Everything that ranks a run is recomputed by replaying its clash log (`replayRun`).
 * Nothing personal is stored: the client id is a random UUID from localStorage, no IP / UA
 * is written, and rate limits key on a salted IP hash that only lives in the edge cache.
 */

import { isDailyDayOpen, isDateKey, dateKeyUtc8, msUntilNextDay } from '../../packages/core/src/daily';
import { replayRun, type ClashLogEntry, type ReplayResult, type RunMode } from '../../packages/core/src/runReplay';
import { BOARD_MAX_MISMATCHES, standingNow } from '../lib/board';
import { claimIdentity, ipKey, json, overDailyCap, rateLimited, readCapped } from '../lib/edge';
import { logFingerprint } from '../lib/fingerprint';
import { sanitizeName } from '../lib/names';

export interface Env {
  DB?: D1Database;
  /** `on` (default) / `off`: kill switch, no release needed. */
  STATS_MODE?: string;
}

export const MAX_RUN_POST_BYTES = 6 * 1024;
/**
 * Burst limit per network and kind: `RUN_BURST` reports per `RUN_LIMIT_SECONDS` window. A few
 * players behind one carrier NAT can finish in the same 2 s; the client retries `end` /
 * `share` on 429 after about 2.5 s and 5 s (`statsClient.reportRun`).
 */
export const RUN_LIMIT_SECONDS = 2;
export const RUN_BURST = 3;
/**
 * Reports per network per day (per colo, approximate). `end` and `share` carry results, so
 * they get more room than the funnel-only `start` / `leave`; every kind stays capped because
 * each can insert a row (a lost `start` is followed by an inserting `leave` / `end`).
 * Worst case one network writes ~(300 + 300 + 500 + 500) x 3 = 4.8k rows/day, ~5% of the
 * free tier.
 */
export const RUN_DAILY_CAPS: Readonly<Record<'start' | 'leave' | 'end' | 'share', number>> = { start: 300, leave: 300, end: 500, share: 500 };
/** Stored for runs whose log fails the replay: kept for the funnel, never ranked. */
export const UNVERIFIED_MISMATCHES = 99;

/** New top-list identities per network per day (edge cache, approximate). */
export const NETWORK_IDENTITY_CAP = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STATUSES = ['start', 'end', 'leave', 'share'] as const;
type Status = (typeof STATUSES)[number];

interface Payload {
  readonly runId: string;
  readonly clientId: string;
  readonly mode: RunMode;
  readonly day: string;
  readonly runIndex: number;
  readonly status: Status;
  /** Sanitized nickname, or null when none was sent (or it was rejected). */
  readonly name: string | null;
  readonly clashes: readonly unknown[];
}

export type PayloadError = 'bad_payload' | 'bad_day';

/** Strict shape check; `nowMs` fixes "today" (UTC+8). */
export function parsePayload(raw: unknown, nowMs: number): Payload | PayloadError {
  const p = raw as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'bad_payload';
  if (p.v !== 1) return 'bad_payload';
  const { runId, clientId, mode, status, runIndex } = p;
  if (typeof runId !== 'string' || !UUID_RE.test(runId)) return 'bad_payload';
  if (typeof clientId !== 'string' || !UUID_RE.test(clientId)) return 'bad_payload';
  if (mode !== 'daily' && mode !== 'free') return 'bad_payload';
  if (!(STATUSES as readonly unknown[]).includes(status)) return 'bad_payload';
  if (!Number.isInteger(runIndex) || (runIndex as number) < 1 || (runIndex as number) > 100000) return 'bad_payload';
  const clashes = p.clashes === undefined ? [] : p.clashes;
  if (!Array.isArray(clashes)) return 'bad_payload';
  if (p.name !== undefined && typeof p.name !== 'string') return 'bad_payload';

  let day = dateKeyUtc8(nowMs);
  if (mode === 'daily') {
    if (!isDateKey(p.day) || !isDailyDayOpen(p.day, nowMs)) return 'bad_day';
    day = p.day;
  }
  return {
    runId,
    clientId,
    mode,
    day,
    runIndex: runIndex as number,
    status: status as Status,
    name: p.name === undefined ? null : sanitizeName(p.name),
    clashes,
  };
}

/** Stable, non-identifying display tag for players who never typed a name. */
export function defaultName(clientId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < clientId.length; i++) h = Math.imul(h ^ clientId.charCodeAt(i), 0x01000193);
  return `UNIT_${1000 + ((h >>> 0) % 9000)}`;
}

/** ?7 = typed name or NULL (keeps the stored one), ?18 = default name, used only on insert. */
export const UPSERT_SQL = `INSERT INTO runs (
  id, client_id, day, mode, run_index, status, name,
  reached, stage, score, total_j, max_hit_j, clashes, losses, mismatches, rounds, shared,
  started_at, updated_at
) VALUES (?1, ?2, ?3, ?4, ?5, ?6, COALESCE(?7, ?18), ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 0, ?17, ?17)
ON CONFLICT(id) DO UPDATE SET
  status = CASE WHEN runs.status = 'end' THEN 'end' ELSE excluded.status END,
  name = COALESCE(?7, runs.name),
  reached = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.reached ELSE runs.reached END,
  stage = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.stage ELSE runs.stage END,
  score = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.score ELSE runs.score END,
  total_j = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.total_j ELSE runs.total_j END,
  max_hit_j = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.max_hit_j ELSE runs.max_hit_j END,
  losses = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.losses ELSE runs.losses END,
  mismatches = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.mismatches ELSE runs.mismatches END,
  rounds = CASE WHEN excluded.clashes >= runs.clashes THEN excluded.rounds ELSE runs.rounds END,
  clashes = MAX(excluded.clashes, runs.clashes),
  updated_at = excluded.updated_at
WHERE runs.client_id = excluded.client_id AND runs.mode = excluded.mode AND (runs.mode = 'free' OR runs.day = excluded.day)`;

export const START_SQL = `INSERT OR IGNORE INTO runs (id, client_id, day, mode, run_index, status, name, started_at, updated_at)
VALUES (?1, ?2, ?3, ?4, ?5, 'start', COALESCE(?6, ?7), ?8, ?8)`;

export const OWNER_SQL = 'SELECT client_id FROM runs WHERE id = ?1';

export const SHARE_SQL = 'UPDATE runs SET shared = 1, updated_at = ?3 WHERE id = ?1 AND client_id = ?2';

/**
 * Another player who posted this exact log first today. INDEXED BY: without ANALYZE statistics
 * the planner picks the primary key prefix (day) and would read the whole day; see the note on
 * daily_best_fp in migrations/0001_init.sql.
 */
export const FP_OWNER_SQL =
  'SELECT client_id FROM daily_best INDEXED BY daily_best_fp WHERE day = ?1 AND log_fp = ?2 AND dup = 0 AND client_id != ?3 LIMIT 1';
export const MY_BEST_SQL = 'SELECT score, dup FROM daily_best WHERE day = ?1 AND client_id = ?2';
/**
 * Best run of the day, one statement for both cases so concurrent first reports cannot lose
 * the higher one: insert (name = typed, else the run's stored name, else the default), or
 * replace a lower score (the board name only changes when this report typed one).
 */
export const BEST_UPSERT_SQL = `INSERT INTO daily_best (day, client_id, name, score, log_fp, dup, run_id, achieved_at, updated_at)
VALUES (?1, ?2, COALESCE(?3, (SELECT name FROM runs WHERE id = ?4), ?5), ?6, ?7, ?8, ?4, ?9, ?9)
ON CONFLICT(day, client_id) DO UPDATE SET
  score = excluded.score, log_fp = excluded.log_fp, dup = excluded.dup, run_id = excluded.run_id,
  achieved_at = excluded.achieved_at, updated_at = excluded.updated_at, name = COALESCE(?3, daily_best.name)
WHERE excluded.score > daily_best.score`;
export const BEST_NAME_SQL = 'UPDATE daily_best SET name = ?3, updated_at = ?4 WHERE day = ?1 AND client_id = ?2 AND name IS NOT ?3';

const NO_CLASH_STATS = { reached: 1, stage: 0, score: 0, totalJ: 0, maxHitJ: 0, clashes: 0, losses: 0, mismatches: 0, rounds: '' };

function stats(replay: ReplayResult, clashes: readonly unknown[]) {
  if (replay.ok) return replay;
  // Rejected log: keep the funnel fact (how far the client says it got), never rank it.
  const rounds = clashes.map((c) => Number((c as { round?: unknown } | null)?.round)).filter((r) => Number.isInteger(r) && r >= 1 && r <= 6);
  return { ...NO_CLASH_STATS, reached: rounds.length > 0 ? Math.max(...rounds) : 1, clashes: Math.min(clashes.length, 255), mismatches: UNVERIFIED_MISMATCHES };
}

const changed = (r: D1Result): number => Number(r.meta?.changes ?? 0);

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (env.STATS_MODE === 'off') return json({ ok: false, source: 'disabled' });
  const db = env.DB;
  if (!db) return json({ ok: false, source: 'unbound' });

  const text = await readCapped(request, MAX_RUN_POST_BYTES);
  if (text === null) return json({ ok: false, error: 'too_large' }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ ok: false, error: 'bad_json' }, 400);
  }
  const now = Date.now();
  const p = parsePayload(raw, now);
  if (typeof p === 'string') return json({ ok: false, error: p }, 400);

  const ip = await ipKey(request);
  if (await rateLimited(`run-${p.status}`, ip, RUN_LIMIT_SECONDS, RUN_BURST, now)) return json({ ok: false, error: 'rate_limited' }, 429);
  if (await overDailyCap(`run-${p.status}`, ip, dateKeyUtc8(now), RUN_DAILY_CAPS[p.status], msUntilNextDay(now) / 1000)) {
    return json({ ok: false, error: 'daily_cap' }, 429);
  }

  try {
    if (p.status === 'start') {
      const r = await db.prepare(START_SQL).bind(p.runId, p.clientId, p.day, p.mode, p.runIndex, p.name, defaultName(p.clientId), now).run();
      if (changed(r) === 0) {
        const owner = await db.prepare(OWNER_SQL).bind(p.runId).first<{ client_id: string }>();
        if (owner && owner.client_id !== p.clientId) return json({ ok: false, error: 'not_owner' }, 403);
      }
      return json({ ok: true });
    }
    if (p.status === 'share') {
      const r = await db.prepare(SHARE_SQL).bind(p.runId, p.clientId, now).run();
      return changed(r) === 0 ? json({ ok: false, error: 'not_owner' }, 403) : json({ ok: true });
    }

    const replay = p.clashes.length > 0 ? replayRun(p.clashes, p.mode, p.day) : null;
    if (p.status === 'end' && !replay) return json({ ok: false, error: 'bad_payload' }, 400);
    // `leave` before the first clash: nothing to replay, the row only records how far the run got.
    const s = replay ? stats(replay, p.clashes) : NO_CLASH_STATS;
    const r = await db
      .prepare(UPSERT_SQL)
      .bind(
        p.runId,
        p.clientId,
        p.day,
        p.mode,
        p.runIndex,
        p.status,
        p.name,
        s.reached,
        s.stage,
        s.score,
        s.totalJ,
        s.maxHitJ,
        s.clashes,
        s.losses,
        s.mismatches,
        s.rounds,
        now,
        defaultName(p.clientId),
      )
      .run();
    if (changed(r) === 0) return json({ ok: false, error: 'not_owner' }, 403);

    const verified = !!replay && replay.ok;
    const body: Record<string, unknown> = { ok: true, verified, day: p.day, mode: p.mode };
    if (replay && !replay.ok) body.reason = replay.reason;
    if (!verified) return json(body);

    Object.assign(body, { stage: s.stage, j: s.totalJ, score: s.score, mismatches: s.mismatches });
    const ranked = p.mode === 'daily' && p.status === 'end' && s.clashes > 0 && s.mismatches <= BOARD_MAX_MISMATCHES;
    body.ranked = ranked;
    if (ranked) {
      const fp = await logFingerprint((p.clashes as readonly ClashLogEntry[]).slice(0, s.clashes));
      const duplicate = !!(await db.prepare(FP_OWNER_SQL).bind(p.day, fp, p.clientId).first<{ client_id: string }>());
      const mine = await db.prepare(MY_BEST_SQL).bind(p.day, p.clientId).first<{ score: number; dup: number }>();
      const known = !!mine && Number(mine.dup) === 0;
      const improves = !mine || s.score > Number(mine.score);
      // A slot is only spent when this run becomes the player's best.
      const capped = improves && !duplicate && !known && !(await claimIdentity(ip, p.day, p.clientId, NETWORK_IDENTITY_CAP, msUntilNextDay(now) / 1000));
      if (improves) {
        await db
          .prepare(BEST_UPSERT_SQL)
          .bind(p.day, p.clientId, p.name, p.runId, defaultName(p.clientId), s.score, fp, duplicate || capped ? 1 : 0, now)
          .run();
      } else if (p.name !== null) {
        await db.prepare(BEST_NAME_SQL).bind(p.day, p.clientId, p.name, now).run();
      }
      if (duplicate) Object.assign(body, { ranked: false, reason: 'duplicate_log' });
      else if (capped) Object.assign(body, { ranked: false, reason: 'network_cap' });
      // Not a new best, and the best already stored is off the top list.
      else if (!improves && !known) body.ranked = false;
      const selfScore = mine ? Math.max(Number(mine.score), s.score) : s.score;
      Object.assign(body, await standingNow(db, p.day, s.score, p.clientId, selfScore));
    }
    return json(body);
  } catch {
    return json({ ok: false, error: 'internal' }, 500);
  }
};
