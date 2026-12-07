/**
 * Edge helpers shared by the stats endpoints: JSON responses, a capped streaming body
 * reader, and `caches.default` rate limits keyed by a salted SHA-256 of the client network.
 *
 * Network = the IPv4 address, or the IPv6 /64 prefix (one subscriber usually owns a whole
 * /64, so rotating addresses inside it does not buy new quota). The hash only ever lives in
 * edge cache keys: it is never written to D1, and the raw IP is never stored anywhere.
 * Counters are per colo (the Cache API is not global) and not atomic, so every limit here is
 * approximate by design.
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

/** Expanded first four hextets of an IPv6 address, or null when it is not one. */
function ipv6Prefix64(ip: string): string | null {
  let text = ip.trim().toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  if (!text.includes(':')) return null;
  // Embedded IPv4 tail: only the prefix matters, so count it as two zero hextets.
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) text = `${text.slice(0, -v4[1].length)}0:0`;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups
    .slice(0, 4)
    .map((g) => g.padStart(4, '0'))
    .join(':');
}

/** What a rate limit counts: the IPv4 address, or the IPv6 /64. Exported for tests. */
export function networkOf(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip.trim());
  if (mapped) return mapped[1];
  const v6 = ipv6Prefix64(ip);
  return v6 ? `${v6}::/64` : ip.trim();
}

export async function ipKey(request: Request): Promise<string> {
  const ip = request.headers.get('CF-Connecting-IP') || 'anon';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${IP_SALT}|${networkOf(ip)}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function bump(key: Request, cap: number, ttlSeconds: number): Promise<boolean> {
  try {
    const hit = await caches.default.match(key);
    const used = hit ? Number(await hit.text()) || 0 : 0;
    if (used >= cap) return true;
    await caches.default.put(key, new Response(String(used + 1), { headers: { 'cache-control': `max-age=${Math.max(1, Math.ceil(ttlSeconds))}` } }));
  } catch {
    // No cache available: never block the request.
  }
  return false;
}

/**
 * Fixed-window burst limit: true once this network used `kind` `burst` times in the current
 * `seconds` window; otherwise counts this use and returns false.
 */
export function rateLimited(kind: string, ip: string, seconds: number, burst = 1, nowMs = Date.now()): Promise<boolean> {
  const window = Math.floor(nowMs / (seconds * 1000));
  return bump(new Request(`${CACHE_ORIGIN}/rl/${kind}/${ip}/${window}`), burst, seconds);
}

/** Per-network, per-day counter: true once `kind` has been used `cap` times today (in this colo). */
export function overDailyCap(kind: string, ip: string, day: string, cap: number, secondsLeft: number): Promise<boolean> {
  return bump(new Request(`${CACHE_ORIGIN}/cap/${kind}/${day}/${ip}`), cap, Math.max(60, secondsLeft));
}

/**
 * Per-network, per-day set of board identities (client ids) in the edge cache: true when
 * `clientId` already holds a slot or one was free (and is now taken), false once `cap`
 * identities hold one. Same approximation as the other counters (per colo, not atomic); kept
 * out of D1 so nothing derived from an IP, not even a salted hash, is ever stored there.
 */
export async function claimIdentity(ip: string, day: string, clientId: string, cap: number, secondsLeft: number): Promise<boolean> {
  const key = new Request(`${CACHE_ORIGIN}/ids/${day}/${ip}`);
  try {
    const hit = await caches.default.match(key);
    const held = hit ? ((await hit.json()) as string[]) : [];
    if (held.includes(clientId)) return true;
    if (held.length >= cap) return false;
    await caches.default.put(
      key,
      new Response(JSON.stringify([...held, clientId]), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${Math.max(60, Math.ceil(secondsLeft))}` } }),
    );
  } catch {
    // No cache available: never block the request.
  }
  return true;
}
