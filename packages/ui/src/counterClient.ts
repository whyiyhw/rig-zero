/**
 * Targeted difficulty client (v0.4): hands the simulated shortlist and the settled builds (one per
 * round, see `settledLaunches`) to POST /api/counter and reads back Jev's choice. Never throws; anything unexpected (offline,
 * timeout, 4xx/5xx, a choice outside the shortlist, an unknown intent) resolves to `null` and the
 * caller keeps its own simulation pick. `?test=1` stays offline unless `live` is set by the entry
 * (localhost e2e only).
 */

import { AI_INTENT_KEYS, type AiIntentKey } from '@core/clashTypes';

export const COUNTER_PATH = '/api/counter';
/** Server gives Jev 2.5s; a little slack for the round trip. */
export const COUNTER_TIMEOUT_MS = 3500;

/** One launch of the run, as the run log keeps them. */
export interface SettledLaunch {
  readonly round: number;
  readonly won: boolean;
  readonly vsCode: string;
}

/**
 * The settled rounds before `round`, oldest first and one per round: the build of the round's last
 * launch and whether that launch won. The run log holds every launch, so a round that was lost and
 * then taken on the retry is in it twice; the endpoint takes one entry per round (and refuses a
 * repeated round), so the launch that decided the round is the one kept. The defeat itself is not
 * an entry: it is counted by the caller (`defeats`).
 */
export function settledLaunches(clashes: readonly SettledLaunch[], round: number): SettledLaunch[] {
  const lastOfRound = new Map<number, SettledLaunch>();
  for (const c of clashes) if (c.round < round) lastOfRound.set(c.round, c);
  return [...lastOfRound.values()].slice(-5);
}

export interface CounterRequest {
  readonly round: number;
  readonly history: readonly SettledLaunch[];
  /** Rounds lost so far (integrity cells spent): what the history, one entry per round, cannot say. */
  readonly defeats: number;
  readonly candidates: readonly { readonly name: string; readonly vsCode: string; readonly winRate: number; readonly hullLeft?: number }[];
}

export interface CounterAnswer {
  readonly index: number;
  readonly vsCode: string;
  readonly intent: AiIntentKey;
  readonly confidence: number;
}

export interface CounterClientOptions {
  /** false = do not touch the network (test mode); default true. */
  readonly live?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly endpoint?: string;
}

export async function requestCounter(req: CounterRequest, options: CounterClientOptions = {}): Promise<CounterAnswer | null> {
  if (options.live === false || req.candidates.length === 0 || req.history.length === 0) return null;
  const doFetch = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!doFetch) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, options.timeoutMs ?? COUNTER_TIMEOUT_MS);
  });
  const call = (async (): Promise<CounterAnswer | null> => {
    try {
      const res = await doFetch(options.endpoint ?? COUNTER_PATH, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ v: 1, round: req.round, history: req.history.slice(-5), defeats: req.defeats, candidates: req.candidates.slice(0, 4) }),
      });
      const type = res.headers?.get?.('content-type') ?? '';
      if (!res.ok || !type.toLowerCase().includes('application/json')) return null;
      const body = (await res.json()) as { source?: unknown; index?: unknown; intent?: unknown; confidence?: unknown; ghost?: { vsCode?: unknown } } | null;
      if (!body || body.source !== 'jev') return null;
      const index = body.index;
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= req.candidates.length) return null;
      const vsCode = req.candidates[index].vsCode;
      if (body.ghost && body.ghost.vsCode !== vsCode) return null;
      if (!(AI_INTENT_KEYS as readonly unknown[]).includes(body.intent)) return null;
      const confidence = typeof body.confidence === 'number' && Number.isFinite(body.confidence) ? body.confidence : 0;
      return { index, vsCode, intent: body.intent as AiIntentKey, confidence };
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([call, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
