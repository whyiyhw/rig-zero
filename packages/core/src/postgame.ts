/**
 * After-the-run loop (v0.3): what a finished run unlocks, and what the next run starts with.
 *
 * - Overload ladder: clearing a free run at level N unlocks N + 1 (`./overload`).
 * - Out-of-run parts: 3 extra parts join the free-play belts once their condition is met.
 * - Daily challenge: always the plain run (no level, no unlocked part), so every player of the
 *   day faces the same belts and opponents and the server can replay the log.
 *
 * Pure: the entry owns storage (`META_STORAGE_KEY`) and passes the parsed progress in.
 */

import { UNLOCKABLE_PART_IDS, type PartId, type UnlockablePartId } from './clashTypes';
import type { DraftOptions } from './draft';
import { OVERLOAD_MAX, clampOverload } from './overload';
import { ENDLESS_MAX_ROUND } from './draft';
import { ROUND_COUNT } from './parts';

export const META_STORAGE_KEY = 'rig0.meta.v1';

export type PlayMode = 'free' | 'daily';

export interface MetaProgress {
  readonly v: 1;
  /** Highest overload level the player may pick (0 = only the plain run). */
  readonly overload: number;
  /** Out-of-run parts unlocked so far, table order. */
  readonly parts: readonly UnlockablePartId[];
  /** Free runs cleared (any level). */
  readonly clears: number;
  /** Daily challenges finished (any result). */
  readonly dailyRuns: number;
  /** Deepest endless round ever reached (client-side only; 0 = never ridden). */
  readonly endlessBest: number;
}

export const EMPTY_META: MetaProgress = { v: 1, overload: 0, parts: [], clears: 0, dailyRuns: 0, endlessBest: 0 };

export type UnlockCondition =
  | { readonly kind: 'firstClear' }
  | { readonly kind: 'overloadClear'; readonly level: number }
  | { readonly kind: 'daily' };

/** One condition per unlockable part, in table order. */
export const UNLOCK_RULES: Readonly<Record<UnlockablePartId, UnlockCondition>> = {
  bumper_pad: { kind: 'firstClear' },
  jet_skates: { kind: 'overloadClear', level: 2 },
  party_horn: { kind: 'daily' },
};

const count = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(1_000_000, Math.trunc(n)) : 0);

/** Anything read from storage, made safe: unknown fields dropped, numbers clamped, parts filtered. */
export function parseMeta(raw: unknown): MetaProgress {
  const r = raw as Partial<Record<keyof MetaProgress, unknown>> | null;
  if (!r || typeof r !== 'object' || r.v !== 1) return EMPTY_META;
  const parts = Array.isArray(r.parts) ? UNLOCKABLE_PART_IDS.filter((id) => (r.parts as unknown[]).includes(id)) : [];
  return { v: 1, overload: clampOverload(r.overload), parts, clears: count(r.clears), dailyRuns: count(r.dailyRuns), endlessBest: count(r.endlessBest) };
}

export interface RunOutcome {
  readonly mode: PlayMode;
  /** Level the run was played at (ignored for the daily). */
  readonly overload: number;
  /** All six rounds won. */
  readonly cleared: boolean;
}

export interface MetaSettlement {
  readonly progress: MetaProgress;
  /** Parts this run unlocked (show "new part" once). */
  readonly newParts: readonly UnlockablePartId[];
  /** The overload level this run unlocked, or null. */
  readonly newOverload: number | null;
}

function meets(c: UnlockCondition, run: RunOutcome): boolean {
  if (c.kind === 'daily') return run.mode === 'daily';
  if (run.mode !== 'free' || !run.cleared) return false;
  return c.kind === 'firstClear' || clampOverload(run.overload) >= c.level;
}

/** Fold one finished run into the progress. */
export function settleMeta(progress: MetaProgress, run: RunOutcome): MetaSettlement {
  const level = clampOverload(run.overload);
  let overload = progress.overload;
  let newOverload: number | null = null;
  if (run.mode === 'free' && run.cleared && level >= overload && overload < OVERLOAD_MAX) {
    overload = Math.min(OVERLOAD_MAX, level + 1);
    newOverload = overload;
  }
  const newParts = UNLOCKABLE_PART_IDS.filter((id) => !progress.parts.includes(id) && meets(UNLOCK_RULES[id], run));
  const parts = UNLOCKABLE_PART_IDS.filter((id) => progress.parts.includes(id) || newParts.includes(id));
  return {
    progress: {
      v: 1,
      overload,
      parts,
      clears: progress.clears + (run.mode === 'free' && run.cleared ? 1 : 0),
      dailyRuns: progress.dailyRuns + (run.mode === 'daily' ? 1 : 0),
      endlessBest: progress.endlessBest,
    },
    newParts,
    newOverload,
  };
}

/** Deepest endless round reached so far (kept in the meta, never reported anywhere). */
export function settleEndlessBest(progress: MetaProgress, round: number): MetaProgress {
  const best = Math.min(ENDLESS_MAX_ROUND, Math.max(0, Math.trunc(round) || 0));
  if (best <= progress.endlessBest) return progress;
  return { ...progress, endlessBest: best };
}

/**
 * Draft options of the next run. The daily ignores the level and the unlocks entirely; free play
 * uses the requested level (never above what is unlocked) and every unlocked part.
 */
export function draftOptionsFor(mode: PlayMode, progress: MetaProgress, level: number): DraftOptions {
  if (mode === 'daily') return {};
  return { overload: Math.min(clampOverload(level), progress.overload), extraParts: progress.parts.slice() };
}

/** Level the "play again" button of a finished free run offers: the next one after a clear, else the same. */
export function nextRunLevel(progress: MetaProgress, played: number, cleared: boolean): number {
  const l = clampOverload(played);
  return cleared ? Math.min(progress.overload, l + 1) : Math.min(progress.overload, l);
}

// ---------------------------------------------------------------------------
// Daily share card
// ---------------------------------------------------------------------------

export const SHARE_WIN = '✅';
export const SHARE_LOSS = '❌';
export const SHARE_UNREACHED = '⬜';

/**
 * One group per round, clashes in order (`✅`, `❌✅` for a retry, ...), `⬜` for rounds never reached.
 * `clashes` are `{ round, won }` in play order.
 */
export function shareGrid(clashes: readonly { readonly round: number; readonly won: boolean }[]): string {
  const groups: string[] = [];
  for (let r = 1; r <= ROUND_COUNT; r++) {
    const mine = clashes.filter((c) => c.round === r);
    groups.push(mine.length === 0 ? SHARE_UNREACHED : mine.map((c) => (c.won ? SHARE_WIN : SHARE_LOSS)).join(''));
  }
  return groups.join(' ');
}

/** Rounds cleared (0..6) from the clash list. */
export function roundsCleared(clashes: readonly { readonly round: number; readonly won: boolean }[]): number {
  return new Set(clashes.filter((c) => c.won).map((c) => c.round)).size;
}

/** Board tag the server gives a player who never typed a name (same hash as `functions/api/runs.ts`). */
export function defaultBoardName(clientId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < clientId.length; i++) h = Math.imul(h ^ clientId.charCodeAt(i), 0x01000193);
  return `UNIT_${1000 + ((h >>> 0) % 9000)}`;
}

export function isUnlockablePart(id: PartId): id is UnlockablePartId {
  return (UNLOCKABLE_PART_IDS as readonly string[]).includes(id);
}
