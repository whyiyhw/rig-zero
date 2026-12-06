/**
 * Async ghost pool endpoint (Cloudflare Pages Functions + KV).
 *
 *   GET  /api/ghosts?round=2..6&limit=6[&history=<json>]
 *   POST /api/ghosts   { vsCode, name, round, final }
 *
 * GET never writes KV. Writes happen only in POST, behind an edge
 * `caches.default` rate limit (zero KV cost, no in-memory IP map).
 */

import type { AiTag, ChassisId, GhostSource } from '../../packages/core/src/clashTypes';
import { PART_SPECS } from '../../packages/core/src/parts';
import { decodeVsCode, isLegalBuildForRound, type VsCode } from '../../packages/core/src/codec';
import type { GhostRecord } from '../../packages/core/src/contracts';
import { SEED_GHOSTS } from '../../packages/core/src/seedGhosts';
import { jevModeFor, logFallback, pickWithJev, type JevEnv, type JevSummary } from '../lib/jevClient';

export interface Env extends JevEnv {
  RIG0_GHOSTS?: KVNamespace;
  GHOSTS_MODE?: string;
}

interface StoredGhost {
  readonly name: string;
  readonly vsCode: string;
  readonly t: number;
}

export const SHARDS = 4;
export const SHARD_KEEP = 60;
export const KV_TTL_SECONDS = 2592000;
export const MAX_POST_BYTES = 1024;
export const POST_LIMIT_SECONDS = 15;
export const JEV_LIMIT_SECONDS = 10;
export const FEED_CACHE_SECONDS = 30;
const CACHE_ORIGIN = 'https://rig-zero.internal';
const NAME_MAX = 16;

const shardKey = (round: number, shard: number): string => `bucket:r${round}:s${shard}`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function ghostsMode(env: Env): 'on' | 'readonly' | 'off' {
  return env.GHOSTS_MODE === 'off' || env.GHOSTS_MODE === 'readonly' ? env.GHOSTS_MODE : 'on';
}

// ---------------------------------------------------------------------------
// Nickname filter: built at runtime from fragments so the source carries no plain word list.
// ---------------------------------------------------------------------------

const BLOCKED_FRAGMENTS: readonly (readonly string[])[] = [
  ['fu', 'ck'],
  ['sh', 'it'],
  ['bi', 'tch'],
  ['cu', 'nt'],
  ['nig', 'ger'],
  ['傻', '逼'],
  ['操', '你'],
  ['他', '妈'],
];
const BLOCKED_RE = new RegExp(BLOCKED_FRAGMENTS.map((f) => f.join('')).join('|'), 'i');

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const kept = Array.from(raw)
    .filter((ch) => /[A-Za-z0-9_@\- 一-龥]/.test(ch))
    .join('')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  if (kept.length === 0 || BLOCKED_RE.test(kept.replace(/[_\- ]/g, ''))) return null;
  return kept;
}

// ---------------------------------------------------------------------------
// History summary (settled rounds only)
// ---------------------------------------------------------------------------

function parseHistory(raw: string | null): { round: number; won: boolean; vsCode?: string }[] {
  if (!raw || raw.length > 1024) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const out: { round: number; won: boolean; vsCode?: string }[] = [];
    for (const h of list.slice(0, 6)) {
      const e = h as { round?: unknown; won?: unknown; vsCode?: unknown } | null;
      if (!e || typeof e.round !== 'number' || !Number.isInteger(e.round) || e.round < 1 || e.round > 6) continue;
      const entry: { round: number; won: boolean; vsCode?: string } = { round: e.round, won: e.won === true };
      if (typeof e.vsCode === 'string' && /^[A-Z0-9]{6,18}$/.test(e.vsCode)) entry.vsCode = e.vsCode;
      out.push(entry);
    }
    return out;
  } catch {
    return [];
  }
}

export function summarize(history: readonly { round: number; won: boolean; vsCode?: string }[], round: number): JevSummary {
  const settled = history.filter((h) => h.round < round).map((h) => ({ round: h.round, won: h.won }));
  const last = [...history].reverse().find((h) => h.vsCode && decodeVsCode(h.vsCode));
  const decoded = last?.vsCode ? decodeVsCode(last.vsCode) : null;
  let chassis: ChassisId | null = null;
  let dominant: string | null = null;
  let overclock: JevSummary['overclock'] = 'none';
  if (decoded) {
    chassis = decoded.build.chassis;
    const counts = new Map<string, number>();
    for (const part of Object.values(decoded.build.loadout)) {
      if (part) counts.set(PART_SPECS[part].synergy, (counts.get(PART_SPECS[part].synergy) ?? 0) + 1);
    }
    let best = 0;
    for (const [syn, n] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (n > best) {
        best = n;
        dominant = syn;
      }
    }
    overclock = decoded.build.overclock >= 1.6 ? 'high' : decoded.build.overclock > 1.05 ? 'low' : 'none';
  }
  return { settled, chassis, dominant, overclock, losses: settled.filter((h) => !h.won).length };
}

const summaryBucket = (s: JevSummary): string => [s.losses, s.chassis ?? '-', s.dominant ?? '-', s.overclock].join('.');

// ---------------------------------------------------------------------------
// KV + candidates
// ---------------------------------------------------------------------------

function ghostFromCode(name: string, vsCode: string, round: number): GhostRecord | null {
  const decoded: VsCode | null = decodeVsCode(vsCode);
  if (!decoded || !isLegalBuildForRound(decoded, round)) return null;
  return {
    name,
    vsCode,
    round,
    chassis: decoded.build.chassis,
    loadout: decoded.build.loadout,
    stars: decoded.build.stars,
    overclock: decoded.build.overclock,
  };
}

async function readShard(kv: KVNamespace, round: number, shard: number): Promise<StoredGhost[]> {
  try {
    const raw = await kv.get(shardKey(round, shard), 'json');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (g): g is StoredGhost => !!g && typeof (g as StoredGhost).name === 'string' && typeof (g as StoredGhost).vsCode === 'string',
    );
  } catch {
    return [];
  }
}

async function readPool(kv: KVNamespace, round: number): Promise<GhostRecord[]> {
  const shards = await Promise.all(Array.from({ length: SHARDS }, (_, s) => readShard(kv, round, s)));
  const seen = new Set<string>();
  const out: GhostRecord[] = [];
  for (const g of shards.flat().sort((a, b) => (b.t ?? 0) - (a.t ?? 0))) {
    const name = sanitizeName(g.name);
    if (!name || seen.has(g.vsCode)) continue;
    const rec = ghostFromCode(name, g.vsCode, round);
    if (!rec) continue;
    seen.add(g.vsCode);
    out.push(rec);
  }
  return out;
}

function shuffle<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Edge cache helpers (caches.default; no KV involved)
// ---------------------------------------------------------------------------

const clientIp = (request: Request): string => request.headers.get('CF-Connecting-IP') || 'anon';

async function limited(kind: string, request: Request, seconds: number): Promise<boolean> {
  try {
    const key = new Request(`${CACHE_ORIGIN}/rl/${kind}/${encodeURIComponent(clientIp(request))}`);
    if (await caches.default.match(key)) return true;
    await caches.default.put(key, new Response('1', { headers: { 'cache-control': `max-age=${seconds}` } }));
  } catch {
    // No cache available: do not block the request.
  }
  return false;
}

// ---------------------------------------------------------------------------
// GET
// ---------------------------------------------------------------------------

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const round = Number(url.searchParams.get('round'));
  if (!Number.isInteger(round) || round < 2 || round > 6) return json({ error: 'bad_round' }, 400);
  const limitRaw = Number(url.searchParams.get('limit'));
  const limit = Number.isInteger(limitRaw) ? Math.min(6, Math.max(1, limitRaw)) : 6;

  const empty = (source: GhostSource) => json({ source, round, ghosts: [] });
  if (ghostsMode(env) === 'off') return empty('disabled');
  const kv = env.RIG0_GHOSTS;
  if (!kv) return empty('unbound');

  const history = parseHistory(url.searchParams.get('history'));
  const summary = summarize(history, round);
  const cacheKey = new Request(`${CACHE_ORIGIN}/feed/${round}/${limit}/${summaryBucket(summary)}`);
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) return new Response(await hit.text(), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  } catch {
    // Cache miss path below.
  }

  const pool = await readPool(kv, round);
  let source: GhostSource = pool.length > 0 ? 'kv' : 'empty';
  let ghosts: GhostRecord[] = shuffle(pool).slice(0, limit);

  const mode = jevModeFor(env, round, history.length > 0);
  if (mode) {
    if (await limited('jev', request, JEV_LIMIT_SECONDS)) {
      logFallback('disabled');
    } else {
      const seeds = SEED_GHOSTS.filter((g) => g.round === round);
      const candidates = shuffle([...pool, ...seeds]).slice(0, 4);
      const pick = await pickWithJev(env, round, mode, candidates, summary);
      if (pick) {
        const aiTag: AiTag = { provider: 'jev', mode: pick.mode, intentKey: pick.intentKey };
        // Exactly one ghost: the client picks from this list, and it must be the Jev one.
        ghosts = [{ ...pick.ghost, aiTag }];
        source = 'jev';
      }
    }
  }

  const body = JSON.stringify({ source, round, ghosts });
  if (source === 'kv' || source === 'jev') {
    try {
      context.waitUntil(
        caches.default.put(
          cacheKey,
          new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${FEED_CACHE_SECONDS}` } }),
        ),
      );
    } catch {
      // Caching is best effort.
    }
  }
  return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
};

// ---------------------------------------------------------------------------
// POST
// ---------------------------------------------------------------------------

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (ghostsMode(env) !== 'on') return json({ ok: false, source: 'disabled' });
  const kv = env.RIG0_GHOSTS;
  if (!kv) return json({ ok: false, source: 'unbound' });

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_POST_BYTES) return json({ ok: false, error: 'too_large' }, 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_POST_BYTES) return json({ ok: false, error: 'too_large' }, 413);

  if (await limited('post', request, POST_LIMIT_SECONDS)) return json({ ok: false, error: 'rate_limited' }, 429);

  let payload: { vsCode?: unknown; name?: unknown; round?: unknown } | null;
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    return json({ ok: false, error: 'bad_json' }, 400);
  }
  const round = payload?.round;
  if (typeof payload?.vsCode !== 'string' || typeof round !== 'number' || !Number.isInteger(round) || round < 2 || round > 6) {
    return json({ ok: false, error: 'bad_payload' }, 400);
  }
  const name = sanitizeName(payload.name);
  if (!name) return json({ ok: false, error: 'bad_name' }, 400);
  const vsCode = payload.vsCode.trim().toUpperCase();
  if (!ghostFromCode(name, vsCode, round)) return json({ ok: false, error: 'illegal_build' }, 400);

  try {
    const shard = Math.floor(Math.random() * SHARDS);
    const existing = await readShard(kv, round, shard);
    const next: StoredGhost[] = [{ name, vsCode, t: Date.now() }, ...existing.filter((g) => g.vsCode !== vsCode)].slice(0, SHARD_KEEP);
    await kv.put(shardKey(round, shard), JSON.stringify(next), { expirationTtl: KV_TTL_SECONDS });
    return json({ ok: true });
  } catch {
    // Over the daily write quota or KV hiccup: stay quiet and report not stored.
    return json({ ok: false, error: 'store_failed' });
  }
};
