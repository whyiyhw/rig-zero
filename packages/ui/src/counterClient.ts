/**
 * Targeted difficulty client (v0.4): hands the simulated shortlist and the settled builds to
 * POST /api/counter and reads back Jev's choice. Never throws; anything unexpected (offline,
 * timeout, 4xx/5xx, a choice outside the shortlist, an unknown intent) resolves to `null` and the
 * caller keeps its own simulation pick. `?test=1` stays offline unless `live` is set by the entry
 * (localhost e2e only).
 */

import { AI_INTENT_KEYS, type AiIntentKey } from '@core/clashTypes';

export const COUNTER_PATH = '/api/counter';
/** Server gives Jev 2.5s; a little slack for the round trip. */
export const COUNTER_TIMEOUT_MS = 3500;

export interface CounterRequest {
  readonly round: number;
  readonly history: readonly { readonly round: number; readonly won: boolean; readonly vsCode: string }[];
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
        body: JSON.stringify({ v: 1, round: req.round, history: req.history.slice(-5), candidates: req.candidates.slice(0, 4) }),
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
