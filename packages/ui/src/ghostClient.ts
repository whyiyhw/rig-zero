/**
 * Async ghost feed client. The local `SEED_GHOSTS` pool is the one fallback:
 * `?test=1`, timeout, network failure, non-JSON answers (SPA HTML fallbacks),
 * and `empty` / `unbound` / `disabled` feeds all land on it.
 */

import { decodeVsCode, isLegalBuildForRound } from '@core/codec';
import { SEED_GHOSTS, isTameGhostBuild } from '@core/seedGhosts';
import type { GhostSource } from '@core/clashTypes';
import type { GhostFeedResponse, GhostRecord, GhostSubmitPayload } from '@core/contracts';

export const GHOST_FEED_PATH = '/api/ghosts';
export const GHOST_TIMEOUT_MS = 900;
const MAX_HISTORY = 6;

/** Slim, settled-rounds-only summary (never the unlocked build of the current round). */
export interface GhostHistoryEntry {
  readonly round: number;
  readonly won: boolean;
  readonly vsCode?: string;
}

/** `jev` is accepted from the server without widening the frozen `GhostSource`. */
export type ClientGhostSource = GhostSource | 'jev';

export interface ClientGhostFeed {
  readonly source: ClientGhostSource;
  readonly round: number;
  readonly ghosts: readonly GhostRecord[];
  /** true = ghosts came from the server answer; false = local seed pool. */
  readonly live: boolean;
}

export interface GhostClientOptions {
  /** Defaults to `location.search`. */
  readonly search?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly endpoint?: string;
  readonly limit?: number;
  readonly historySummary?: readonly GhostHistoryEntry[];
}

function currentSearch(): string {
  try {
    return typeof location !== 'undefined' ? location.search : '';
  } catch {
    return '';
  }
}

export function isTestMode(search: string): boolean {
  return new URLSearchParams(search).get('test') === '1';
}

/** Seeds for a round; widens to the nearest populated round so a pool is never empty at R2..R6. */
export function seedGhostsForRound(round: number): readonly GhostRecord[] {
  const exact = SEED_GHOSTS.filter((g) => g.round === round);
  if (exact.length > 0 || round <= 1) return exact;
  let best: number | null = null;
  for (const g of SEED_GHOSTS) {
    if (best === null || Math.abs(g.round - round) < Math.abs(best - round)) best = g.round;
  }
  return best === null ? [] : SEED_GHOSTS.filter((g) => g.round === best);
}

function offline(round: number, source: ClientGhostSource): ClientGhostFeed {
  return { source, round, ghosts: seedGhostsForRound(round), live: false };
}

export function sanitizeHistory(history: readonly GhostHistoryEntry[] | undefined): GhostHistoryEntry[] {
  if (!history) return [];
  const out: GhostHistoryEntry[] = [];
  for (const h of history) {
    if (out.length >= MAX_HISTORY) break;
    if (!h || !Number.isInteger(h.round) || h.round < 1 || h.round > 6) continue;
    const entry: GhostHistoryEntry = { round: h.round, won: h.won === true };
    out.push(typeof h.vsCode === 'string' && /^[A-Z0-9]{6,18}$/.test(h.vsCode) ? { ...entry, vsCode: h.vsCode } : entry);
  }
  return out;
}

function isServerSource(source: unknown): source is 'kv' | 'jev' {
  return source === 'kv' || (source as string) === 'jev';
}

function validGhosts(raw: unknown, round: number): GhostRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: GhostRecord[] = [];
  for (const item of raw) {
    const rec = item as Partial<GhostRecord> | null;
    if (!rec || typeof rec.name !== 'string' || typeof rec.vsCode !== 'string') continue;
    const decoded = decodeVsCode(rec.vsCode);
    if (!decoded || !isLegalBuildForRound(decoded, round) || !isTameGhostBuild(decoded.build, round)) continue;
    // Build fields always come from the code itself, never from the payload.
    const ghost: GhostRecord & { aiTag?: unknown } = {
      name: rec.name,
      vsCode: rec.vsCode,
      round,
      chassis: decoded.build.chassis,
      loadout: decoded.build.loadout,
      stars: decoded.build.stars,
      overclock: decoded.build.overclock,
    };
    const aiTag = (rec as { aiTag?: unknown }).aiTag;
    if (aiTag && typeof aiTag === 'object') ghost.aiTag = aiTag;
    out.push(ghost);
  }
  return out;
}

export async function fetchGhostFeed(round: number, options: GhostClientOptions = {}): Promise<ClientGhostFeed> {
  const search = options.search ?? currentSearch();
  if (isTestMode(search)) return offline(round, 'disabled');
  if (round < 2) return offline(round, 'empty');

  const doFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!doFetch) return offline(round, 'disabled');

  const params = new URLSearchParams({ round: String(round), limit: String(options.limit ?? 6) });
  const history = sanitizeHistory(options.historySummary);
  if (history.length > 0) params.set('history', JSON.stringify(history));

  const controller = new AbortController();
  const ms = options.timeoutMs ?? GHOST_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The race also covers a fetch (or body read) that ignores the abort signal.
  const deadline = new Promise<ClientGhostFeed>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(offline(round, 'disabled'));
    }, ms);
  });
  const request = (async (): Promise<ClientGhostFeed> => {
    try {
      const res = await doFetch(`${options.endpoint ?? GHOST_FEED_PATH}?${params.toString()}`, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      });
      const type = res.headers?.get?.('content-type') ?? '';
      if (!res.ok || !type.toLowerCase().includes('application/json')) return offline(round, 'disabled');
      const body = (await res.json()) as Partial<GhostFeedResponse> | null;
      const source = body?.source as unknown;
      if (isServerSource(source)) {
        const ghosts = validGhosts(body?.ghosts, round);
        if (ghosts.length > 0) return { source, round, ghosts, live: true };
        return offline(round, 'empty');
      }
      if (source === 'empty' || source === 'unbound' || source === 'disabled') return offline(round, source);
      return offline(round, 'disabled');
    } catch {
      return offline(round, 'disabled');
    }
  })();
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Fire-and-forget publish. Never throws; resolves false on any failure. */
export async function submitGhost(payload: GhostSubmitPayload, options: GhostClientOptions = {}): Promise<boolean> {
  if (isTestMode(options.search ?? currentSearch())) return false;
  const doFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!doFetch) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? GHOST_TIMEOUT_MS * 3);
  try {
    const res = await doFetch(options.endpoint ?? GHOST_FEED_PATH, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
