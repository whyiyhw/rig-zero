/**
 * In-memory D1 for tests, backed by Node's real SQLite (`node:sqlite`), so the
 * migration and every SQL statement in the endpoints run for real.
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

declare const process: { cwd(): string };

export interface FakeD1 {
  readonly db: D1Database;
  readonly sqlite: DatabaseSync;
  readonly prepared: string[];
}

export function makeD1(): FakeD1 {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(`${process.cwd()}/migrations/0001_init.sql`, 'utf8'));
  const prepared: string[] = [];
  const statement = (sql: string, params: unknown[]): D1PreparedStatement => ({
    bind: (...values: unknown[]) => statement(sql, values),
    first: async <T>() => (sqlite.prepare(sql).get(...params) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...params) as T[], success: true }),
    run: async () => {
      const r = sqlite.prepare(sql).run(...params);
      return { results: [], success: true, meta: { changes: Number(r.changes) } };
    },
  });
  const db: D1Database = {
    prepare: (sql: string) => {
      prepared.push(sql);
      return statement(sql, []);
    },
    batch: async (stmts) => Promise.all(stmts.map((s) => s.run())),
  };
  return { db, sqlite, prepared };
}
