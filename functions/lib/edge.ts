/**
 * Edge helpers shared by the stats endpoints: JSON responses and a `caches.default`
 * rate limit keyed by a SHA-256 of (IP, client id). The hash only ever lives in the
 * edge cache key; it is never written to D1 and the raw IP is never stored anywhere.
 */

export const CACHE_ORIGIN = 'https://rig-zero.internal';

export function json(body: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** True when this (IP, client) already hit `kind` within `seconds`; otherwise marks it and returns false. */
export async function rateLimited(kind: string, request: Request, clientId: string, seconds: number): Promise<boolean> {
  try {
    const ip = request.headers.get('CF-Connecting-IP') || 'anon';
    const key = new Request(`${CACHE_ORIGIN}/rl/${kind}/${await sha256Hex(`${ip}|${clientId}`)}`);
    if (await caches.default.match(key)) return true;
    await caches.default.put(key, new Response('1', { headers: { 'cache-control': `max-age=${seconds}` } }));
  } catch {
    // No cache available: never block the request.
  }
  return false;
}
