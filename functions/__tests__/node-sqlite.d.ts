// Minimal typing for Node's built-in SQLite (tests only: backs the fake D1).
declare module 'node:sqlite' {
  export interface StatementSync {
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    /** User-defined SQL function (Node >= 22.13). */
    function(name: string, options: { deterministic?: boolean }, fn: (...args: unknown[]) => unknown): void;
    close(): void;
  }
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
}
