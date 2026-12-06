/**
 * Minimal Cloudflare Pages Functions typings (no extra npm dependency).
 * Only the surface this folder touches is declared.
 */

interface KVNamespace {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface CacheStorage {
  readonly default: Cache;
}

interface EventContext<Env> {
  readonly request: Request;
  readonly env: Env;
  waitUntil(promise: Promise<unknown>): void;
}

type PagesFunction<Env = unknown> = (context: EventContext<Env>) => Response | Promise<Response>;
