/**
 * Targeted difficulty (v0.4): POST /api/counter
 *
 *   { v: 1, round: 2..5,
 *     history:    [{ round, won, vsCode }]   settled rounds oldest first, one per round: the build of the
 *                                           round's last launch and whether it won (1..5)
 *     defeats:    0..5                       rounds lost so far (a retried round is one entry, its defeat is counted here)
 *     candidates: [{ name, vsCode, winRate?, hullLeft? }] the client's simulated shortlist, best counter first (1..4) }
 *
 *   200 { source: 'jev', index, ghost: { name, vsCode }, intent, confidence }
 *   200 { source: 'sim', reason }   use your own simulation pick (Jev off, limited, failed, unsure)
 *   400 { error: 'bad_json' | 'bad_payload' | 'bad_round' | 'bad_history' | 'bad_candidates' }
 *   413 { error: 'too_large' }
 *
 * The client ranks the round's pool with `@core/counterPick` while the player builds (a dozen clashes
 * would not fit the 10ms CPU of a free Worker); the server never simulates. It re-checks every
 * candidate (legal code, fair cap of the round), derives the allowed intent labels from the player's
 * own last build, and lets Jev choose. Free play is not ranked, so a client lying about its own
 * shortlist only changes its own opponent. One Jev call per network per JEV_COUNTER_LIMIT_SECONDS;
 * nothing is cached across players. The key never leaves `env`.
 */

import { decodeVsCode, isLegalBuildForRound } from '../../packages/core/src/codec';
import type { GhostRecord } from '../../packages/core/src/contracts';
import { COUNTER_K, counterIntentOptions, isCounterRound, isFairCounterBuild } from '../../packages/core/src/counterPick';
import { ipKey, json, rateLimited, readCapped } from '../lib/edge';
import { JEV_COUNTER_TIMEOUT_MS, jevModeFor, logFallback, pickCounterWithJev, type CounterCandidate, type CounterPlayer, type JevEnv, type JevFallbackReason } from '../lib/jevClient';
import { sanitizeName } from '../lib/names';

export type Env = JevEnv;

export const COUNTER_MAX_BYTES = 2048;
export const COUNTER_MAX_HISTORY = 5;
export const COUNTER_MAX_DEFEATS = 5;
export const JEV_COUNTER_LIMIT_SECONDS = 10;
const CODE_RE = /^[A-Z0-9]{6,18}$/;

type Parsed =
  | { readonly ok: true; readonly round: number; readonly player: CounterPlayer; readonly candidates: CounterCandidate[] }
  | { readonly ok: false; readonly error: string };

/** Strict body check; anything off is a 400, never a silent fix. */
export function parseCounterBody(text: string): Parsed {
  let body: { v?: unknown; round?: unknown; history?: unknown; defeats?: unknown; candidates?: unknown } | null;
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return { ok: false, error: 'bad_json' };
  }
  if (!body || typeof body !== 'object' || body.v !== 1) return { ok: false, error: 'bad_payload' };
  const round = body.round;
  if (typeof round !== 'number' || !isCounterRound(round)) return { ok: false, error: 'bad_round' };
  // A run cannot lose more than its integrity cells; a little slack costs nothing (it only shapes what Jev is told).
  const defeats = body.defeats;
  if (defeats !== undefined && (typeof defeats !== 'number' || !Number.isInteger(defeats) || defeats < 0 || defeats > COUNTER_MAX_DEFEATS)) {
    return { ok: false, error: 'bad_history' };
  }

  const history = body.history;
  if (!Array.isArray(history) || history.length < 1 || history.length > COUNTER_MAX_HISTORY) return { ok: false, error: 'bad_history' };
  const rounds: CounterPlayer['rounds'][number][] = [];
  for (const raw of history) {
    const h = raw as { round?: unknown; won?: unknown; vsCode?: unknown } | null;
    if (!h || typeof h.round !== 'number' || !Number.isInteger(h.round) || h.round < 1 || h.round >= round) return { ok: false, error: 'bad_history' };
    if (typeof h.won !== 'boolean' || typeof h.vsCode !== 'string' || !CODE_RE.test(h.vsCode)) return { ok: false, error: 'bad_history' };
    // Oldest first, one entry per settled round: the last entry is the build Jev counters.
    const prev = rounds[rounds.length - 1];
    if (prev && h.round <= prev.round) return { ok: false, error: 'bad_history' };
    const decoded = decodeVsCode(h.vsCode);
    if (!decoded || !isLegalBuildForRound(decoded, h.round)) return { ok: false, error: 'bad_history' };
    rounds.push({ round: h.round, won: h.won, build: decoded.build });
  }

  const list = body.candidates;
  if (!Array.isArray(list) || list.length < 1 || list.length > COUNTER_K) return { ok: false, error: 'bad_candidates' };
  const seen = new Set<string>();
  const candidates: CounterCandidate[] = [];
  for (const raw of list) {
    const c = raw as { name?: unknown; vsCode?: unknown; winRate?: unknown; hullLeft?: unknown } | null;
    if (!c || typeof c.vsCode !== 'string' || !CODE_RE.test(c.vsCode) || seen.has(c.vsCode)) return { ok: false, error: 'bad_candidates' };
    const name = sanitizeName(c.name);
    const decoded = decodeVsCode(c.vsCode);
    if (!name || !decoded || !isLegalBuildForRound(decoded, round) || !isFairCounterBuild(decoded.build, round)) return { ok: false, error: 'bad_candidates' };
    // Both simulation figures are optional shares; anything else is a lie about the client's own shortlist.
    for (const share of [c.winRate, c.hullLeft]) {
      if (share !== undefined && (typeof share !== 'number' || !Number.isFinite(share) || share < 0 || share > 1)) return { ok: false, error: 'bad_candidates' };
    }
    seen.add(c.vsCode);
    const ghost: GhostRecord = {
      name,
      vsCode: c.vsCode,
      round,
      chassis: decoded.build.chassis,
      loadout: decoded.build.loadout,
      stars: decoded.build.stars,
      overclock: decoded.build.overclock,
    };
    candidates.push({
      ghost,
      ...(typeof c.winRate === 'number' ? { winRate: c.winRate } : {}),
      ...(typeof c.hullLeft === 'number' ? { hullLeft: c.hullLeft } : {}),
    });
  }
  return { ok: true, round, player: { rounds, ...(typeof defeats === 'number' ? { defeats } : {}) }, candidates };
}

export interface CounterDeps {
  readonly fetchImpl?: typeof fetch;
  readonly onFallback?: (reason: JevFallbackReason) => void;
  /** Overrides `JEV_COUNTER_TIMEOUT_MS` (tests only). */
  readonly timeoutMs?: number;
}

export async function handleCounter(request: Request, env: Env, deps: CounterDeps = {}): Promise<Response> {
  const text = await readCapped(request, COUNTER_MAX_BYTES);
  if (text === null) return json({ error: 'too_large' }, 413);
  const parsed = parseCounterBody(text);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const onFallback = deps.onFallback ?? logFallback;
  const sim = (reason: JevFallbackReason | 'rate_limited') => json({ source: 'sim', reason });

  if (!jevModeFor(env, parsed.round, true)) return sim('disabled');
  const ip = await ipKey(request);
  if (await rateLimited('counter', ip, JEV_COUNTER_LIMIT_SECONDS)) return sim('rate_limited');

  const last = parsed.player.rounds[parsed.player.rounds.length - 1].build;
  let reason: JevFallbackReason = 'http_error';
  const pick = await pickCounterWithJev(
    env,
    parsed.round,
    parsed.candidates,
    parsed.player,
    counterIntentOptions(last),
    (r) => {
      reason = r;
      onFallback(r);
    },
    deps.fetchImpl ?? fetch,
    deps.timeoutMs ?? JEV_COUNTER_TIMEOUT_MS,
  );
  if (!pick) return sim(reason);
  const ghost = parsed.candidates[pick.index].ghost;
  return json({ source: 'jev', index: pick.index, ghost: { name: ghost.name, vsCode: ghost.vsCode }, intent: pick.intentKey, confidence: pick.confidence });
}

export const onRequestPost: PagesFunction<Env> = async (context) => handleCounter(context.request, context.env);
