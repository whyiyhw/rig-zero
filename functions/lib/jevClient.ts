/**
 * Optional Jev opponent director (Batch 4A), served through OpenRouter's
 * OpenAI-compatible chat/completions.
 *
 * Contract:
 * - runs in the background (waitUntil), one outbound request per cache miss, at most four pre-filtered legal
 *   candidates, the model only picks one and names an intent;
 * - the pick must pass `isLegalBuildForRound`, otherwise it is discarded;
 * - every failure resolves to `null` plus a redacted reason enum. Nothing
 *   here logs or returns the key, the Authorization header, env, or the
 *   upstream body.
 */

import { AI_INTENT_KEYS, type AiIntentKey } from '../../packages/core/src/clashTypes';
import { decodeVsCode, isLegalBuildForRound } from '../../packages/core/src/codec';
import type { GhostRecord } from '../../packages/core/src/contracts';

export type JevFallbackReason = 'timeout' | 'http_error' | 'illegal_build' | 'disabled';
export type JevMode = 'matchmaker' | 'nemesis';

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
}

export const JEV_DEFAULT_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const JEV_DEFAULT_MODEL = 'minimax/minimax-m3.1-flash';
export const JEV_DEFAULT_BG_TIMEOUT_MS = 5000;
export const JEV_MIN_BG_TIMEOUT_MS = 1000;
export const JEV_MAX_BG_TIMEOUT_MS = 8000;
export const JEV_MAX_CANDIDATES = 4;
const JEV_REFERER = 'https://rig-zero.pages.dev';
const JEV_TITLE = 'RIG-0';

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

const SYSTEM_PROMPT =
  'You direct opponent selection for a toy-robot arena game. ' +
  'Reply with one strict JSON object and nothing else: {"choice":"<candidate id>","intentKey":"<one of the allowed keys>"}. ' +
  'Pick the candidate that is slightly stronger on paper than the player but leaves a counter-play opening, ' +
  'and fits how tight the player integrity is.';

function describe(ghost: GhostRecord, id: string): Record<string, unknown> {
  return { id, chassis: ghost.chassis, loadout: ghost.loadout, stars: ghost.stars, overclock: ghost.overclock };
}

function extractJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function isTimeoutError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * Ask Jev to pick one of `candidates` (already legal for `round`, at most four).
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

  const ids = pool.map((_, i) => `c${i + 1}`);
  const body = {
    model: env.JEV_MODEL || JEV_DEFAULT_MODEL,
    temperature: 0.2,
    max_tokens: 120,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: JSON.stringify({
          mode,
          round,
          allowedIntentKeys: AI_INTENT_KEYS,
          player: summary,
          candidates: pool.map((g, i) => describe(g, ids[i])),
        }),
      },
    ],
  };

  const ms = jevBgTimeoutMs(env);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });

  let text: string;
  try {
    const request = (async (): Promise<string | 'http_error'> => {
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
      const json = (await res.json()) as { choices?: { message?: { content?: unknown } }[] } | null;
      const content = json?.choices?.[0]?.message?.content;
      return typeof content === 'string' ? content : '';
    })();
    // The race also covers a fetch that ignores its abort signal.
    const first = await Promise.race([request, deadline]);
    if (first === 'timeout') {
      request.catch(() => undefined);
      onFallback('timeout');
      return null;
    }
    if (first === 'http_error') {
      onFallback('http_error');
      return null;
    }
    text = first;
    if (text.trim() === '') {
      onFallback('http_error');
      return null;
    }
  } catch (err) {
    onFallback(isTimeoutError(err) ? 'timeout' : 'http_error');
    return null;
  } finally {
    clearTimeout(timer);
  }

  const parsed = extractJsonObject(text) as { choice?: unknown; intentKey?: unknown } | null;
  if (!parsed || typeof parsed !== 'object') {
    onFallback('http_error');
    return null;
  }
  const index = typeof parsed?.choice === 'string' ? ids.indexOf(parsed.choice) : -1;
  const intent = parsed?.intentKey;
  const intentKey = (AI_INTENT_KEYS as readonly unknown[]).includes(intent) ? (intent as AiIntentKey) : null;
  if (index < 0 || !intentKey) {
    onFallback('illegal_build');
    return null;
  }
  const picked = pool[index];
  if (!isLegalBuildForRound(decodeVsCode(picked.vsCode), round)) {
    onFallback('illegal_build');
    return null;
  }
  return { ghost: picked, intentKey, mode };
}
