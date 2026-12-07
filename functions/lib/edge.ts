/**
 * Edge helpers shared by the stats endpoints: JSON responses, a capped streaming body
 * reader, and `caches.default` rate limits keyed by a salted SHA-256 of the client IP.
 *
 * The hash only ever lives in edge cache keys: it is never written to D1, and the raw IP is
 * never stored anywhere. Counters are per colo (the Cache API is not global), so the daily
 * caps are approximate by design.
 */

export const CACHE_ORIGIN = 'https://rig-zero.internal';
/** Code constant on purpose (no secret): it only keeps cache keys from being plain IP hashes. */
const IP_SALT = 'rig0-stats-ip-v1';

export function json(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl },
  });
}

/** Reads the body up to `maxBytes`; `null` as soon as it goes past (the stream is cancelled). */
export async function readCapped(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function ipKey(request: Request): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${IP_SALT}|${ip}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** True when this IP already hit `kind` within `seconds`; otherwise marks it and returns false. */
export async function rateLimited(kind: string, ip: string, seconds: number): Promise<boolean> {
  try {
    const key = new Request(`${CACHE_ORIGIN}/rl/${kind}/${ip}`);
    if (await caches.default.match(key)) return true;
    await caches.default.put(key, new Response('1', { headers: { 'cache-control': `max-age=${seconds}` } }));
  } catch {
    // No cache available: never block the request.
  }
  return false;
}

/**
 * Per-IP, per-day counter: true once `kind` has been used `cap` times today by this IP
 * (in this colo); otherwise counts this use and returns false.
 */
export async function overDailyCap(kind: string, ip: string, day: string, cap: number, secondsLeft: number): Promise<boolean> {
  try {
    const key = new Request(`${CACHE_ORIGIN}/cap/${kind}/${day}/${ip}`);
    const hit = await caches.default.match(key);
    const used = hit ? Number(await hit.text()) || 0 : 0;
    if (used >= cap) return true;
    await caches.default.put(key, new Response(String(used + 1), { headers: { 'cache-control': `max-age=${Math.max(60, Math.ceil(secondsLeft))}` } }));
  } catch {
    // No cache available: never block the request.
  }
  return false;
}
