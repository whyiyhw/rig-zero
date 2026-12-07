/**
 * Server-side replay of a reported run (pure; used by `functions/api/runs.ts`).
 *
 * The clash solver is deterministic: (player build, target, seed) fully decides the
 * result, with no player input during the clash. So a run is reported as its clash
 * log and the score is recomputed here; the client's own J figure is never trusted.
 *
 * What is checked:
 * - progression: starts at round 1; after a claimed win the next clash is the next round,
 *   after a claimed loss it is the same round again; at most `MAX_LOG_CLASHES` clashes;
 * - round 1 is the wall, rounds 2..6 face a ghost code that is legal for that round;
 * - the player's build is legal for the round (`isLegalBuildForRound`);
 * - daily runs: every clash seed equals `dailyClashSeed(day, round, attempt)`.
 *
 * A claimed winner that the replay disagrees with counts as a mismatch (float drift
 * between JS engines is possible, so one mismatch is tolerated by the board, not here).
 */

import { runClashLean } from './clash';
import type { ClashTarget, MachineBuild } from './clashTypes';
import { decodeVsCode, isLegalBuildForRound } from './codec';
import { dailyClashSeed, runScore, runStage } from './daily';
import { ROUND_COUNT } from './parts';

/** Target code for the round-1 wall. */
export const WALL_TARGET = 'WALL';
/** 6 rounds + integrity retries, with generous headroom. */
export const MAX_LOG_CLASHES = 12;

export type RunMode = 'daily' | 'free';

export interface ClashLogEntry {
  readonly round: number;
  readonly seed: number;
  /** `encodeVsCode(build)` of the player's build as launched. */
  readonly player: string;
  /** `WALL_TARGET` in round 1, otherwise `encodeVsCode` of the opponent's build. */
  readonly target: string;
  /** What the player saw. */
  readonly won: boolean;
}

export type ReplayFailure =
  | 'empty'
  | 'too_long'
  | 'bad_entry'
  | 'bad_progression'
  | 'illegal_player'
  | 'illegal_target'
  | 'bad_seed';

export interface ReplaySummary {
  readonly ok: true;
  readonly reached: number;
  readonly cleared: boolean;
  readonly stage: number;
  readonly score: number;
  readonly totalJ: number;
  readonly maxHitJ: number;
  readonly clashes: number;
  readonly losses: number;
  readonly mismatches: number;
  /** Compact per-clash outcome as the player saw it, e.g. `1W2L2W3W`. */
  readonly rounds: string;
}

export type ReplayResult = ReplaySummary | { readonly ok: false; readonly reason: ReplayFailure };

const isUint32 = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

function targetFor(round: number, code: string): ClashTarget | null {
  if (round === 1) return code === WALL_TARGET ? { kind: 'wall' } : null;
  if (code === WALL_TARGET) return null;
  const decoded = decodeVsCode(code);
  if (!decoded || !isLegalBuildForRound(decoded, round)) return null;
  return { kind: 'ghost', name: 'REPLAY', build: decoded.build };
}

/** Shape check only (no replay): the entry has the right fields and types. */
export function isClashLogEntry(raw: unknown): raw is ClashLogEntry {
  const e = raw as Partial<ClashLogEntry> | null;
  return (
    !!e &&
    typeof e === 'object' &&
    Number.isInteger(e.round) &&
    (e.round as number) >= 1 &&
    (e.round as number) <= ROUND_COUNT &&
    isUint32(e.seed) &&
    typeof e.player === 'string' &&
    e.player.length <= 32 &&
    typeof e.target === 'string' &&
    e.target.length <= 32 &&
    typeof e.won === 'boolean'
  );
}

export function replayRun(log: readonly unknown[], mode: RunMode, day: string): ReplayResult {
  if (log.length === 0) return { ok: false, reason: 'empty' };
  if (log.length > MAX_LOG_CLASHES) return { ok: false, reason: 'too_long' };
  if (!log.every(isClashLogEntry)) return { ok: false, reason: 'bad_entry' };
  const entries = log as readonly ClashLogEntry[];

  // Progression first: cheap, and it fixes the attempt index of every clash.
  const attempts: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (i === 0) {
      if (e.round !== 1) return { ok: false, reason: 'bad_progression' };
      attempts.push(0);
      continue;
    }
    const prev = entries[i - 1];
    if (prev.won && prev.round >= ROUND_COUNT) return { ok: false, reason: 'bad_progression' };
    const expected = prev.won ? prev.round + 1 : prev.round;
    if (e.round !== expected) return { ok: false, reason: 'bad_progression' };
    attempts.push(prev.won ? 0 : attempts[i - 1] + 1);
  }

  let totalJ = 0;
  let maxHitJ = 0;
  let losses = 0;
  let mismatches = 0;
  let rounds = '';
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const decoded = decodeVsCode(e.player);
    if (!decoded || !isLegalBuildForRound(decoded, e.round)) return { ok: false, reason: 'illegal_player' };
    const target = targetFor(e.round, e.target);
    if (!target) return { ok: false, reason: 'illegal_target' };
    if (mode === 'daily' && e.seed !== dailyClashSeed(day, e.round, attempts[i])) return { ok: false, reason: 'bad_seed' };
    const player: MachineBuild = decoded.build;
    const { result } = runClashLean({ player, target, seed: e.seed });
    totalJ += result.totalEnergy;
    maxHitJ = Math.max(maxHitJ, result.maxHitEnergy);
    if ((result.winner === 'player') !== e.won) mismatches++;
    if (!e.won) losses++;
    rounds += `${e.round}${e.won ? 'W' : 'L'}`;
  }

  const last = entries[entries.length - 1];
  const reached = last.round;
  const cleared = last.round === ROUND_COUNT && last.won;
  const stage = runStage(reached, cleared);
  const total = Math.round(totalJ);
  return {
    ok: true,
    reached,
    cleared,
    stage,
    score: runScore(stage, total),
    totalJ: total,
    maxHitJ: Math.round(maxHitJ),
    clashes: entries.length,
    losses,
    mismatches,
    rounds,
  };
}
