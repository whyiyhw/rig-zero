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

interface D1Result<T = unknown> {
  readonly results: T[];
  readonly success: boolean;
  readonly meta?: { readonly changes?: number; readonly rows_written?: number; readonly rows_read?: number };
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}
