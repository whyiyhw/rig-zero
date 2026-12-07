/**
 * Client for the anonymous run funnel and the daily leaderboard (functions only;
 * wiring into `src/main.ts` is a separate card).
 *
 * - `getClientId()`: random UUID kept in localStorage (`rig0.cid.v1`); nothing personal.
 * - `reportRun()`: one POST per status change of a run (`start` / `leave` / `end` /
 *   `share`). `leave` from `pagehide` should pass `beacon: true` so it survives the
 *   page going away; `end` uses fetch and returns the server-replayed score.
 * - `fetchLeaderboard()`: top 20 of a day plus "you beat X%", silently `null` on timeout,
 *   network failure, non-JSON answers or a server without the database.
 *
 * `?test=1`: no request, no storage access, every call resolves to a fixed no-op value
 * (deterministic mode, hard rule 3).
 */

import { STAGE_CLEARED, WALL_TARGET, dailyClashSeed, dailySeed, dailyTarget, dailyTargetCode, dateKeyUtc8, msUntilNextDay, runStage } from '@core/daily';
import type { ClashLogEntry, RunMode } from '@core/runReplay';
import { isTestMode } from './ghostClient';

export const RUNS_PATH = '/api/runs';
export const LEADERBOARD_PATH = '/api/leaderboard';
export const CLIENT_ID_KEY = 'rig0.cid.v1';
export const RUN_INDEX_KEY = 'rig0.runs.v1';
export const STATS_TIMEOUT_MS = 2500;
/**
 * Players behind one carrier NAT share the server's per-network burst limit, so a result
 * report (`end` / `share`) that gets 429 `rate_limited` is retried after these waits (plus up
 * to 400 ms of jitter so a crowd does not retry in step).
 */
export const RETRY_DELAYS_MS: readonly number[] = [2500, 5000];
const RETRY_JITTER_MS = 400;
/** Fixed id returned in `?test=1`, never sent anywhere. */
export const TEST_CLIENT_ID = '00000000-0000-4000-8000-000000000000';

export type RunStatus = 'start' | 'leave' | 'end' | 'share';
export type { ClashLogEntry, RunMode };
export { STAGE_CLEARED, WALL_TARGET, dailyClashSeed, dailySeed, dailyTarget, dailyTargetCode, dateKeyUtc8, msUntilNextDay, runStage };

export interface StatsStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StatsClientOptions {
  /** Defaults to `location.search`. */
  readonly search?: string;
  readonly storage?: StatsStorageLike | null;
  readonly fetchImpl?: typeof fetch;
  readonly beaconImpl?: (url: string, data: Blob) => boolean;
  readonly timeoutMs?: number;
  readonly endpoint?: string;
  /** `end` / `share` only: waits before each retry after a 429 `rate_limited`. Default 2.5 s, 5 s. */
  readonly retryDelaysMs?: readonly number[];
  /** Test hook for the retry waits. */
  readonly sleepImpl?: (ms: number) => Promise<void>;
}

export interface RunReport {
  readonly runId: string;
  readonly clientId: string;
  readonly mode: RunMode;
  /** Required for `daily`: the challenge's day key (the run keeps its day past midnight). */
  readonly day?: string;
  readonly runIndex: number;
  readonly status: RunStatus;
  readonly name?: string;
  /** Every clash so far, in order (required for `end`). */
  readonly clashes?: readonly ClashLogEntry[];
}

export interface RunReportAnswer {
  readonly ok: boolean;
  /** `not_owner`, `rate_limited`, `daily_cap`, `bad_day`, `bad_payload`, `internal`, ... */
  readonly error?: string;
  readonly verified?: boolean;
  /** Why a log was not verified (`illegal_target`, `bad_seed`, `bad_draft`, ...). */
  readonly reason?: string;
  /** Replayed result: stage 1..6 reached, 7 = cleared; J of the won clashes. */
  readonly stage?: number;
  readonly j?: number;
  /** Daily `end` that made the board. */
  readonly ranked?: boolean;
  /** Other players on today's board; 0 = this player is the first today (show that, not a percent). */
  readonly players?: number;
  /** Share of the other players strictly below this run (0..100); absent when `players` is 0. */
  readonly percentile?: number;
}

export interface LeaderboardEntry {
  readonly rank: number;
  readonly name: string;
  readonly stage: number;
  readonly j: number;
}

export interface Leaderboard {
  readonly day: string;
  readonly total: number;
  readonly top: readonly LeaderboardEntry[];
  readonly percentile?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function currentSearch(): string {
  try {
    return typeof location !== 'undefined' ? location.search : '';
  } catch {
    return '';
  }
}

function defaultStorage(): StatsStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** RFC 4122 v4, lowercase. */
export function newUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID().toLowerCase();
  } catch {
    // Fallback below.
  }
  const b = new Uint8Array(16);
  try {
    crypto.getRandomValues(b);
  } catch {
    for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  }
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Per-browser anonymous id; a fresh one per call when storage is unavailable. */
export function getClientId(options: StatsClientOptions = {}): string {
  if (isTestMode(options.search ?? currentSearch())) return TEST_CLIENT_ID;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  try {
    const known = storage?.getItem(CLIENT_ID_KEY);
    if (known && UUID_RE.test(known)) return known;
  } catch {
    // Fall through to a new id.
  }
  const id = newUuid();
  try {
    storage?.setItem(CLIENT_ID_KEY, id);
  } catch {
    // Private mode: id lives for this page only.
  }
  return id;
}

/** Counts a new run in this browser and returns its 1-based index (second-run rate). */
export function nextRunIndex(options: StatsClientOptions = {}): number {
  if (isTestMode(options.search ?? currentSearch())) return 1;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  let n = 0;
  try {
    const raw = Number(storage?.getItem(RUN_INDEX_KEY));
    if (Number.isInteger(raw) && raw > 0 && raw < 100000) n = raw;
  } catch {
    // Treat as first run.
  }
  n += 1;
  try {
    storage?.setItem(RUN_INDEX_KEY, String(n));
  } catch {
    // Not persisted.
  }
  return n;
}

function body(report: RunReport): string {
  return JSON.stringify({ v: 1, ...report, clashes: report.clashes ?? [] });
}

/**
 * Sends one report. `beacon: true` uses `navigator.sendBeacon` (for `pagehide`) and
 * resolves `{ ok }` immediately; otherwise a POST with a timeout that resolves to the
 * server's answer. Never throws; `null` in `?test=1` or when nothing could be sent.
 */
export async function reportRun(report: RunReport, options: StatsClientOptions & { readonly beacon?: boolean } = {}): Promise<RunReportAnswer | null> {
  if (isTestMode(options.search ?? currentSearch())) return null;
  const url = options.endpoint ?? RUNS_PATH;
  const payload = body(report);

  if (options.beacon) {
    const beacon =
      options.beaconImpl ??
      (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' ? navigator.sendBeacon.bind(navigator) : null);
    if (beacon) {
      try {
        return { ok: beacon(url, new Blob([payload], { type: 'application/json' })) };
      } catch {
        // Fall back to a keepalive fetch.
      }
    }
  }

  const doFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!doFetch) return null;
  const retries = report.status === 'end' || report.status === 'share' ? (options.retryDelaysMs ?? RETRY_DELAYS_MS) : [];
  const sleep = options.sleepImpl ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let answer = await postOnce(doFetch, url, payload, options.timeoutMs ?? STATS_TIMEOUT_MS);
  for (const wait of retries) {
    if (answer?.error !== 'rate_limited') break;
    await sleep(wait + (options.sleepImpl ? 0 : Math.floor(Math.random() * RETRY_JITTER_MS)));
    answer = await postOnce(doFetch, url, payload, options.timeoutMs ?? STATS_TIMEOUT_MS);
  }
  return answer;
}

async function postOnce(doFetch: typeof fetch, url: string, payload: string, timeoutMs: number): Promise<RunReportAnswer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(url, {
      method: 'POST',
      keepalive: true,
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: payload,
    });
    const type = res.headers?.get?.('content-type') ?? '';
    if (!type.toLowerCase().includes('application/json')) return { ok: false };
    const answer = (await res.json()) as RunReportAnswer | null;
    return answer && typeof answer === 'object' ? { ...answer, ok: res.ok && answer.ok === true } : { ok: false };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function validBoard(raw: unknown, day: string): Leaderboard | null {
  const b = raw as Partial<Leaderboard> & { source?: unknown } | null;
  if (!b || b.source !== 'd1' || b.day !== day || !Array.isArray(b.top) || !Number.isInteger(b.total)) return null;
  const top: LeaderboardEntry[] = [];
  for (const e of b.top) {
    const x = e as Partial<LeaderboardEntry> | null;
    if (!x || !Number.isInteger(x.rank) || typeof x.name !== 'string' || !Number.isInteger(x.stage) || !Number.isInteger(x.j)) continue;
    top.push({ rank: x.rank as number, name: x.name.slice(0, 16), stage: x.stage as number, j: x.j as number });
  }
  const out: Leaderboard = { day, total: b.total as number, top };
  return Number.isInteger(b.percentile) ? { ...out, percentile: b.percentile as number } : out;
}

/** Day board (and "you beat X%" when `mine` is given). Silent `null` on any failure. */
export async function fetchLeaderboard(
  day: string,
  mine: { readonly stage: number; readonly j: number } | null = null,
  options: StatsClientOptions = {},
): Promise<Leaderboard | null> {
  if (isTestMode(options.search ?? currentSearch())) return null;
  const doFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!doFetch) return null;
  const params = new URLSearchParams({ day });
  if (mine) {
    params.set('stage', String(Math.trunc(mine.stage)));
    params.set('j', String(Math.max(0, Math.round(mine.j))));
  }
  const controller = new AbortController();
  const ms = options.timeoutMs ?? STATS_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, ms);
  });
  const request = (async (): Promise<Leaderboard | null> => {
    try {
      const res = await doFetch(`${options.endpoint ?? LEADERBOARD_PATH}?${params.toString()}`, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      });
      const type = res.headers?.get?.('content-type') ?? '';
      if (!res.ok || !type.toLowerCase().includes('application/json')) return null;
      return validBoard(await res.json(), day);
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
