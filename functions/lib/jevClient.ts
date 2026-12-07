/**
 * Optional Jev opponent director (Batch 4A), on TypeSafe's Jev decisions model
 * (`typesafe/jev-1.14-20261014`) through OpenRouter's `/api/alpha/decisions`.
 * Jev is not a chat model: it answers typed questions about a state. We ask two
 * `choice` questions: which of the shortlisted opponents to field, and which
 * intent label fits that pick.
 *
 * Contract:
 * - runs in the background (waitUntil), one outbound request per cache miss, at
 *   most four pre-filtered legal candidates (the shortlist comes from
 *   `@core/matchmaker`, lighter after a lost round);
 * - the pick must pass `isLegalBuildForRound` and `isTameGhostBuild`, otherwise
 *   it is discarded; a low-confidence answer is discarded too, and the caller
 *   keeps its deterministic pick;
 * - every failure resolves to `null` plus a redacted reason enum. Nothing here
 *   logs or returns the key, the Authorization header, env, or the upstream body.
 */

import { AI_INTENT_KEYS, SLOT_IDS, type AiIntentKey, type MachineBuild } from '../../packages/core/src/clashTypes';
import { PART_SPECS } from '../../packages/core/src/parts';
import { decodeVsCode, isLegalBuildForRound } from '../../packages/core/src/codec';
import type { GhostRecord } from '../../packages/core/src/contracts';
import { ghostHeft } from '../../packages/core/src/matchmaker';
import { isTameGhostBuild } from '../../packages/core/src/seedGhosts';

export type JevFallbackReason = 'timeout' | 'http_error' | 'illegal_build' | 'low_confidence' | 'disabled';
export type JevMode = 'matchmaker' | 'nemesis' | 'counter';

export interface JevEnv {
  readonly JEV_API_KEY?: string;
  readonly JEV_MODE?: string;
  readonly JEV_API_URL?: string;
  readonly JEV_MODEL?: string;
  readonly JEV_BG_TIMEOUT_MS?: string;
}

/** Redacted, settled-rounds-only summary of the player's run. Never the current build. */
export interface JevSummary {
  readonly settled: readonly { readonly round: number; readonly won: boolean }[];
  readonly chassis: string | null;
  readonly dominant: string | null;
  readonly overclock: 'none' | 'low' | 'high';
  readonly losses: number;
}

export interface JevPick {
  readonly ghost: GhostRecord;
  readonly intentKey: AiIntentKey;
  readonly mode: JevMode;
  /** Jev's own confidence in the opponent pick, 0..1. */
  readonly confidence: number;
}

export const JEV_DEFAULT_URL = 'https://openrouter.ai/api/alpha/decisions';
export const JEV_DEFAULT_MODEL = 'typesafe/jev-1.14-20261014';
export const JEV_DEFAULT_BG_TIMEOUT_MS = 5000;
export const JEV_MIN_BG_TIMEOUT_MS = 1000;
export const JEV_MAX_BG_TIMEOUT_MS = 8000;
export const JEV_MAX_CANDIDATES = 4;
/** Below this the opponent answer is treated as a shrug and the deterministic pick stands. */
export const JEV_MIN_CONFIDENCE = 0.3;
const JEV_REFERER = 'https://rig-zero.pages.dev';
const JEV_TITLE = 'RIG-0';
const INTEGRITY_CELLS = 2;

/** Background (waitUntil) upstream budget; never sits on the player's critical path. */
export function jevBgTimeoutMs(env: JevEnv): number {
  const raw = Number(env.JEV_BG_TIMEOUT_MS);
  const base = env.JEV_BG_TIMEOUT_MS !== undefined && env.JEV_BG_TIMEOUT_MS !== '' && Number.isFinite(raw) ? raw : JEV_DEFAULT_BG_TIMEOUT_MS;
  return Math.min(JEV_MAX_BG_TIMEOUT_MS, Math.max(JEV_MIN_BG_TIMEOUT_MS, Math.round(base)));
}

/** Which Jev mode applies to this round, or null when it must stay off. */
export function jevModeFor(env: JevEnv, round: number, hasHistory: boolean): JevMode | null {
  if (!env.JEV_API_KEY) return null;
  const mode = env.JEV_MODE;
  if (mode !== 'on' && mode !== 'matchmaker_only') return null;
  if (round < 2 || round > 6) return null;
  if (mode === 'on' && hasHistory && (round === 4 || round === 6)) return 'nemesis';
  return 'matchmaker';
}

export function logFallback(reason: JevFallbackReason): void {
  console.warn(`[jev] fallback:${reason}`);
}

// ---------------------------------------------------------------------------
// Request shape
// ---------------------------------------------------------------------------

const INTENT_CRITERIA: Readonly<Record<AiIntentKey, string>> = {
  anti_heavy: 'The pick is built to beat heavy, armoured machines (crawler hulls, anvils, magnets).',
  anti_trickster: 'The pick is built to beat tricky machines (wedges, oil, thieves, mirrors).',
  anti_thermo: 'The pick is built to beat rocket and blast machines (rockets, gas canisters, bombs, fireworks).',
  anti_overclock: 'The pick is built to punish a player who keeps cranking the overclock knob.',
  anti_toybox: 'The pick is built to beat toy-part machines (springs, ducks, chickens, clocks).',
  balanced_rival: 'The pick is a fair, even rival with no specific counter.',
};

const words = (id: string): string => id.replace(/_/g, ' ');

/** One plain sentence per candidate: hull, parts, stars, knob, and its weight rank in the shortlist. */
export function describeCandidate(ghost: GhostRecord, rank: number, of: number): string {
  const parts = Object.entries(ghost.loadout)
    .filter(([, part]) => !!part)
    .map(([slot, part]) => {
      const star = ghost.stars[slot as keyof typeof ghost.stars] ?? 1;
      return star > 1 ? `${words(part as string)} Lv.${star}` : words(part as string);
    });
  const weight = rank === 1 ? 'lightest' : rank === of ? 'heaviest' : `weight ${rank} of ${of}`;
  return `${words(ghost.chassis)} hull; ${parts.join(', ')}; overclock ${ghost.overclock.toFixed(2)}x; ${weight} of this shortlist.`;
}

function taskFor(mode: JevMode, summary: JevSummary): string {
  const behind = summary.losses > 0;
  const base =
    'You choose the next opponent in a short toy-robot shoving game (six rounds, two integrity cells). ' +
    'The player sees the opponent before building a counter. ';
  const target = behind
    ? 'The player has already lost a round: choose an opponent they can read and beat, lighter rather than heavier. '
    : 'Choose an opponent slightly stronger on paper than the player, but with an obvious counter-play opening. ';
  const nemesis = mode !== 'matchmaker' ? 'This is a grudge match: prefer the pick that best counters how the player has been building. ' : '';
  return base + target + nemesis + 'Then label the intent of your pick.';
}

export function buildJevRequest(
  model: string,
  round: number,
  mode: JevMode,
  pool: readonly GhostRecord[],
  summary: JevSummary,
): { body: Record<string, unknown>; ids: string[] } {
  const ids = pool.map((_, i) => `c${i + 1}`);
  const byHeft = pool.map((g, i) => ({ i, h: ghostHeft(g) })).sort((a, b) => a.h - b.h);
  const rankOf = new Map(byHeft.map((x, r) => [x.i, r + 1]));
  const opponent: Record<string, string> = {};
  pool.forEach((g, i) => {
    opponent[ids[i]] = describeCandidate(g, rankOf.get(i) ?? 1, pool.length);
  });
  return {
    ids,
    body: {
      model,
      state: {
        task: taskFor(mode, summary),
        round,
        roundsTotal: 6,
        mode,
        player: {
          settledRounds: summary.settled,
          lostRounds: summary.losses,
          integrityLeft: Math.max(0, INTEGRITY_CELLS - summary.losses),
          lastHull: summary.chassis,
          dominantStyle: summary.dominant,
          overclockHabit: summary.overclock,
        },
      },
      questions: {
        opponent: { type: 'choice', criteria: opponent },
        intent: { type: 'choice', criteria: { ...INTENT_CRITERIA } },
      },
    },
  };
}

interface ChoiceAnswer {
  readonly choice?: unknown;
  readonly confidence?: unknown;
}

type JevAnswers = { opponent?: ChoiceAnswer; intent?: ChoiceAnswer };

function isTimeoutError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** One decisions call; null (plus a redacted reason) on timeout, HTTP error or an unreadable body. */
async function askJev(
  env: JevEnv,
  key: string,
  body: Record<string, unknown>,
  ms: number,
  onFallback: (reason: JevFallbackReason) => void,
  fetchImpl: typeof fetch,
): Promise<JevAnswers | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  try {
    const request = (async (): Promise<JevAnswers | null | 'http_error'> => {
      const res = await fetchImpl(env.JEV_API_URL || JEV_DEFAULT_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(ms),
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
          'HTTP-Referer': JEV_REFERER,
          'X-Title': JEV_TITLE,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) return 'http_error';
      const json = (await res.json()) as { answers?: JevAnswers } | null;
      return json && typeof json.answers === 'object' && json.answers !== null ? json.answers : null;
    })();
    // The race also covers a fetch that ignores its abort signal.
    const first = await Promise.race([request, deadline]);
    if (first === 'timeout') {
      request.catch(() => undefined);
      onFallback('timeout');
      return null;
    }
    if (first === 'http_error' || first === null) {
      onFallback('http_error');
      return null;
    }
    return first;
  } catch (err) {
    onFallback(isTimeoutError(err) ? 'timeout' : 'http_error');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask Jev to pick one of `candidates` (already legal for `round`, at most four used).
 * Returns the pick, or null plus a redacted reason via `onFallback`.
 */
export async function pickWithJev(
  env: JevEnv,
  round: number,
  mode: JevMode,
  candidates: readonly GhostRecord[],
  summary: JevSummary,
  onFallback: (reason: JevFallbackReason) => void = logFallback,
  fetchImpl: typeof fetch = fetch,
): Promise<JevPick | null> {
  const key = env.JEV_API_KEY;
  if (!key) {
    onFallback('disabled');
    return null;
  }
  const pool = candidates.slice(0, JEV_MAX_CANDIDATES);
  if (pool.length === 0) {
    onFallback('disabled');
    return null;
  }

  const { body, ids } = buildJevRequest(env.JEV_MODEL || JEV_DEFAULT_MODEL, round, mode, pool, summary);
  const answers = await askJev(env, key, body, jevBgTimeoutMs(env), onFallback, fetchImpl);
  if (!answers) return null;

  const opponent = answers?.opponent;
  const intent = answers?.intent;
  if (!opponent || !intent) {
    onFallback('http_error');
    return null;
  }
  const index = typeof opponent.choice === 'string' ? ids.indexOf(opponent.choice) : -1;
  const intentKey = (AI_INTENT_KEYS as readonly unknown[]).includes(intent.choice) ? (intent.choice as AiIntentKey) : null;
  if (index < 0 || !intentKey) {
    onFallback('illegal_build');
    return null;
  }
  const confidence = typeof opponent.confidence === 'number' && Number.isFinite(opponent.confidence) ? opponent.confidence : 0;
  if (confidence < JEV_MIN_CONFIDENCE) {
    onFallback('low_confidence');
    return null;
  }
  const picked = pool[index];
  const decoded = decodeVsCode(picked.vsCode);
  if (!decoded || !isLegalBuildForRound(decoded, round) || !isTameGhostBuild(decoded.build, round)) {
    onFallback('illegal_build');
    return null;
  }
  return { ghost: picked, intentKey, mode, confidence };
}

// ---------------------------------------------------------------------------
// Targeted difficulty (v0.4): Jev picks the counter from the client's simulated shortlist
// ---------------------------------------------------------------------------

/** Foreground budget of a targeted pick: the player is building meanwhile, the client waits ~3.5s. */
export const JEV_COUNTER_TIMEOUT_MS = 2500;

export interface CounterCandidate {
  readonly ghost: GhostRecord;
  /** Player win rate against it in the client's simulation (0..1), when given. */
  readonly winRate?: number;
  /** Player's hull share left in that simulation (0..1), when given. */
  readonly hullLeft?: number;
}

export interface CounterPlayer {
  /** Settled rounds, oldest first, one per round: the build of the round's last launch and whether it won. */
  readonly rounds: readonly { readonly round: number; readonly won: boolean; readonly build: MachineBuild }[];
  /** Rounds lost so far (integrity cells spent). Absent only for a client that does not say: the lost entries are counted then. */
  readonly defeats?: number;
}

export interface CounterPick {
  readonly index: number;
  readonly intentKey: AiIntentKey;
  readonly confidence: number;
}

/** Plain words for one of the player's settled builds (sockets in their fixed order, so a decoded build reads like a fresh one). */
export function describeBuild(build: MachineBuild): string {
  const parts = SLOT_IDS.filter((slot) => !!build.loadout[slot]).map((slot) => {
    const part = build.loadout[slot] as string;
    const star = build.stars[slot] ?? 1;
    const syn = PART_SPECS[part as keyof typeof PART_SPECS]?.synergy;
    return `${words(part)}${star > 1 ? ` Lv.${star}` : ''}${syn ? ` (${syn})` : ''}`;
  });
  return `${words(build.chassis)} hull; ${parts.length > 0 ? parts.join(', ') : 'no parts'}; overclock ${build.overclock.toFixed(2)}x.`;
}

export function buildCounterRequest(
  model: string,
  round: number,
  candidates: readonly CounterCandidate[],
  player: CounterPlayer,
  intents: readonly AiIntentKey[],
): { body: Record<string, unknown>; ids: string[]; intents: AiIntentKey[] } {
  const pool = candidates.slice(0, JEV_MAX_CANDIDATES);
  const ids = pool.map((_, i) => `c${i + 1}`);
  const opponent: Record<string, string> = {};
  pool.forEach((c, i) => {
    const sim =
      typeof c.winRate === 'number'
        ? ` In simulation the player's last build wins ${Math.round(c.winRate * 100)}% against it` +
          (typeof c.hullLeft === 'number' ? ` and keeps about ${Math.round(c.hullLeft * 100)}% of its hull` : '') +
          '.'
        : '';
    const g = c.ghost;
    opponent[ids[i]] = `${describeBuild({ chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock })}${sim}`;
  });
  const allowed = intents.filter((k, i) => (AI_INTENT_KEYS as readonly string[]).includes(k) && intents.indexOf(k) === i);
  const intent: Record<string, string> = {};
  for (const k of allowed) intent[k] = INTENT_CRITERIA[k];
  const losses = typeof player.defeats === 'number' ? player.defeats : player.rounds.filter((r) => !r.won).length;
  return {
    ids,
    intents: allowed,
    body: {
      model,
      state: {
        task:
          'You choose the next opponent in a short toy-robot shoving game (six rounds, two integrity cells). ' +
          'The player picked the hard "targeted" difficulty: choose the opponent that best counters how the player has been building. ' +
          'Lower player win rates in simulation are better counters, but the player still adds one part this round after seeing the opponent, ' +
          'so prefer a counter that leaves an opening over one that is simply the heaviest. Then label which habit of the player your pick punishes.',
        round,
        roundsTotal: 6,
        player: {
          settledRounds: player.rounds.map((r) => ({ round: r.round, won: r.won, build: describeBuild(r.build) })),
          lostRounds: losses,
          integrityLeft: Math.max(0, INTEGRITY_CELLS - losses),
        },
      },
      questions: {
        opponent: { type: 'choice', criteria: opponent },
        intent: { type: 'choice', criteria: intent },
      },
    },
  };
}

/**
 * Ask Jev which of the (validated, fair) `candidates` counters the player best and why, the "why"
 * from `intents` only. Null plus a redacted reason on any failure; the caller then keeps the
 * simulation's first pick.
 */
export async function pickCounterWithJev(
  env: JevEnv,
  round: number,
  candidates: readonly CounterCandidate[],
  player: CounterPlayer,
  intents: readonly AiIntentKey[],
  onFallback: (reason: JevFallbackReason) => void = logFallback,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = JEV_COUNTER_TIMEOUT_MS,
): Promise<CounterPick | null> {
  const key = env.JEV_API_KEY;
  const pool = candidates.slice(0, JEV_MAX_CANDIDATES);
  if (!key || pool.length === 0) {
    onFallback('disabled');
    return null;
  }
  const req = buildCounterRequest(env.JEV_MODEL || JEV_DEFAULT_MODEL, round, pool, player, intents);
  if (req.intents.length === 0) {
    onFallback('disabled');
    return null;
  }
  const answers = await askJev(env, key, req.body, timeoutMs, onFallback, fetchImpl);
  if (!answers) return null;
  const opponent = answers.opponent;
  const intent = answers.intent;
  if (!opponent || !intent) {
    onFallback('http_error');
    return null;
  }
  const index = typeof opponent.choice === 'string' ? req.ids.indexOf(opponent.choice) : -1;
  const intentKey = (req.intents as readonly unknown[]).includes(intent.choice) ? (intent.choice as AiIntentKey) : null;
  if (index < 0 || !intentKey) {
    onFallback('illegal_build');
    return null;
  }
  const confidence = typeof opponent.confidence === 'number' && Number.isFinite(opponent.confidence) ? opponent.confidence : 0;
  if (confidence < JEV_MIN_CONFIDENCE) {
    onFallback('low_confidence');
    return null;
  }
  return { index, intentKey, confidence };
}
