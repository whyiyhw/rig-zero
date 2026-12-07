/**
 * Anonymous run reports (Cloudflare Pages Functions + D1 `DB`).
 *
 *   POST /api/runs   { v: 1, runId, clientId, mode, day?, runIndex, status, name?, clashes? }
 *
 * One row per run in `runs`, keyed by the client-made `runId`:
 *   status `start` inserts it; `leave` (pagehide) and `end` (result screen) upsert the
 *   progress; `share` only sets the shared flag. Writes never move a run backwards.
 *
 * The score is recomputed by replaying the clash log (`replayRun`), never taken from the
 * client. Nothing personal is stored: the client id is a random UUID from localStorage,
 * no IP / UA is written, and the rate limit hash only lives in the edge cache key.
 */

import { dateKeyUtc8, isDateKey, previousDateKey } from '../../packages/core/src/daily';
import { replayRun, type ReplayResult, type RunMode } from '../../packages/core/src/runReplay';
import { loadBoard, percentileAmongOthers } from '../lib/board';
import { json, rateLimited } from '../lib/edge';
import { sanitizeName } from '../lib/names';

export interface Env {
  DB?: D1Database;
  /** `on` (default) / `off`: kill switch, no release needed. */
  STATS_MODE?: string;
}

export const MAX_RUN_POST_BYTES = 6 * 1024;
export const RUN_LIMIT_SECONDS = 2;
/** Stored for runs whose log fails the replay: kept for the funnel, never ranked. */
export const UNVERIFIED_MISMATCHES = 99;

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
  readonly name: string | null;
  readonly clashes: readonly unknown[];
}

export type PayloadError = 'bad_json' | 'bad_payload' | 'bad_day';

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

  const today = dateKeyUtc8(nowMs);
  let day = today;
  if (mode === 'daily') {
    if (!isDateKey(p.day)) return 'bad_day';
    if (p.day !== today && p.day !== previousDateKey(today)) return 'bad_day';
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

export const UPSERT_SQL = `INSERT INTO runs (
  id, client_id, day, mode, run_index, status, name,
  reached, stage, score, total_j, max_hit_j, clashes, losses, mismatches, rounds, shared,
  started_at, updated_at
) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 0, ?17, ?17)
ON CONFLICT(id) DO UPDATE SET
  status = CASE WHEN runs.status = 'end' THEN 'end' ELSE excluded.status END,
  name = COALESCE(excluded.name, runs.name),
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
WHERE runs.client_id = excluded.client_id AND runs.day = excluded.day AND runs.mode = excluded.mode`;

export const START_SQL = `INSERT OR IGNORE INTO runs (id, client_id, day, mode, run_index, status, name, started_at, updated_at)
VALUES (?1, ?2, ?3, ?4, ?5, 'start', ?6, ?7, ?7)`;

export const SHARE_SQL = 'UPDATE runs SET shared = 1, updated_at = ?3 WHERE id = ?1 AND client_id = ?2';

const NO_CLASH_STATS = { reached: 1, stage: 0, score: 0, totalJ: 0, maxHitJ: 0, clashes: 0, losses: 0, mismatches: 0, rounds: '' };

function stats(replay: ReplayResult, clashes: readonly unknown[]) {
  if (replay.ok) return replay;
  // Unverifiable log: keep the funnel facts (how far it went), never rank it.
  const rounds = clashes.map((c) => Number((c as { round?: unknown } | null)?.round)).filter((r) => Number.isInteger(r) && r >= 1 && r <= 6);
  return {
    reached: rounds.length > 0 ? Math.max(...rounds) : 1,
    stage: 0,
    score: 0,
    totalJ: 0,
    maxHitJ: 0,
    clashes: Math.min(clashes.length, 255),
    losses: 0,
    mismatches: UNVERIFIED_MISMATCHES,
    rounds: '',
  };
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (env.STATS_MODE === 'off') return json({ ok: false, source: 'disabled' });
  const db = env.DB;
  if (!db) return json({ ok: false, source: 'unbound' });

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RUN_POST_BYTES) return json({ ok: false, error: 'too_large' }, 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_RUN_POST_BYTES) return json({ ok: false, error: 'too_large' }, 413);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return json({ ok: false, error: 'bad_json' }, 400);
  }
  const now = Date.now();
  const p = parsePayload(raw, now);
  if (typeof p === 'string') return json({ ok: false, error: p }, 400);

  if (await rateLimited(`run-${p.status}`, request, p.clientId, RUN_LIMIT_SECONDS)) return json({ ok: false, error: 'rate_limited' }, 429);

  if (p.status === 'start') {
    await db.prepare(START_SQL).bind(p.runId, p.clientId, p.day, p.mode, p.runIndex, p.name ?? defaultName(p.clientId), now).run();
    return json({ ok: true });
  }
  if (p.status === 'share') {
    await db.prepare(SHARE_SQL).bind(p.runId, p.clientId, now).run();
    return json({ ok: true });
  }

  const replay = p.clashes.length > 0 ? replayRun(p.clashes, p.mode, p.day) : null;
  if (p.status === 'end' && !replay) return json({ ok: false, error: 'bad_payload' }, 400);
  // `leave` before the first clash: nothing to replay, the row only records how far the run got.
  const s = replay ? stats(replay, p.clashes) : NO_CLASH_STATS;
  await db
    .prepare(UPSERT_SQL)
    .bind(
      p.runId,
      p.clientId,
      p.day,
      p.mode,
      p.runIndex,
      p.status,
      p.name ?? defaultName(p.clientId),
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
    )
    .run();

  const verified = !!replay && replay.ok;
  const body: Record<string, unknown> = { ok: true, verified, day: p.day, mode: p.mode };
  if (replay && !replay.ok) body.reason = replay.reason;
  if (verified) {
    Object.assign(body, { stage: s.stage, j: s.totalJ, score: s.score, mismatches: s.mismatches });
    if (p.mode === 'daily') {
      try {
        const board = await loadBoard(db, p.day, true);
        Object.assign(body, percentileAmongOthers(board, s.score, p.clientId));
      } catch {
        // The report itself is stored; the percentile is best effort.
      }
    }
  }
  return json(body);
};
