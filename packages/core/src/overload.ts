/**
 * Overload levels (v0.3): the after-the-run ladder. Clearing a run at level N unlocks N + 1; each
 * level adds exactly one rule a player can read in one line, on top of every rule below it.
 *
 *   1  opponents overclock +0.15
 *   2  the round-6 opponent overclocks another +0.35
 *   3  the top socket stays shut all run (one socket fewer)
 *   4  opponents overclock another +0.15
 *   5  round 5 hands out no part
 *
 * Every rule only touches the opponent's overclock or the draft's own belts and sockets, so an overloaded
 * opponent is still a legal machine for its round (`isLegalBuildForRound` never looks at the
 * overclock past round 1) and a free run's clash log stays replayable on the server.
 *
 * The daily challenge never uses a level (everyone plays the same run).
 */

import type { ClashTarget, SlotId } from './clashTypes';
import { OVERCLOCK_MAX, ROUND_COUNT, snapOverclock } from './parts';

export const OVERLOAD_MAX = 5;

/** Index + 1 = the level that adds the rule. */
export const OVERLOAD_RULES = ['foeOc', 'finalOc', 'lockSlot', 'foeOc2', 'noR5Pick'] as const;
export type OverloadRule = (typeof OVERLOAD_RULES)[number];
/**
 * The socket `lockSlot` keeps shut for the whole run: the top socket (toys, crowns, welders).
 * Measured against the other base sockets it is the one a first-time player feels most at level 3
 * (core barely moves the novice curve, front makes the skilled curve go up).
 */
export const OVERLOAD_LOCKED_SLOT: SlotId = 'top';

/** Opponent overclock added by `foeOc` (and again by `foeOc2`). */
export const OVERLOAD_FOE_OC = 0.15;
/** Extra overclock of the round-6 opponent under `finalOc`. */
export const OVERLOAD_FINAL_OC = 0.35;
/** The round that hands out no part under `noR5Pick`. */
export const OVERLOAD_SKIPPED_PICK_ROUND = 5;

/** 0..OVERLOAD_MAX; anything else (NaN, negative, fractions) is rounded down and clamped. */
export function clampOverload(level: unknown): number {
  const n = typeof level === 'number' && Number.isFinite(level) ? Math.trunc(level) : 0;
  return Math.min(OVERLOAD_MAX, Math.max(0, n));
}

/** The rule a level adds (level 1..OVERLOAD_MAX), or null for level 0. */
export function overloadRuleOf(level: number): OverloadRule | null {
  const l = clampOverload(level);
  return l === 0 ? null : OVERLOAD_RULES[l - 1];
}

/** Every rule active at `level`, lowest first. */
export function overloadRules(level: number): OverloadRule[] {
  return OVERLOAD_RULES.slice(0, clampOverload(level));
}

/** True when `rule` is part of `level` (it was added by that level or a lower one). */
export function overloadHas(level: number, rule: OverloadRule): boolean {
  return OVERLOAD_RULES.indexOf(rule) < clampOverload(level);
}

/** Sockets the player may use at `level`: `lockSlot` keeps one base socket shut. */
export function overloadOpenSlots(slots: readonly SlotId[], level: number): SlotId[] {
  return overloadHas(level, 'lockSlot') ? slots.filter((s) => s !== OVERLOAD_LOCKED_SLOT) : slots.slice();
}

/** Overclock added to the opponent of `round` at `level`. */
export function overloadFoeOcBonus(round: number, level: number): number {
  let bonus = 0;
  if (overloadHas(level, 'foeOc')) bonus += OVERLOAD_FOE_OC;
  if (overloadHas(level, 'foeOc2')) bonus += OVERLOAD_FOE_OC;
  if (overloadHas(level, 'finalOc') && Math.trunc(round) === ROUND_COUNT) bonus += OVERLOAD_FINAL_OC;
  return bonus;
}

/** The opponent as `level` fields it: same parts, a hotter knob (snapped to a detent, capped). The wall is a wall. */
export function overloadTarget(target: ClashTarget, round: number, level: number): ClashTarget {
  if (target.kind !== 'ghost') return target;
  const bonus = overloadFoeOcBonus(round, level);
  if (bonus <= 0) return target;
  const overclock = snapOverclock(Math.min(OVERCLOCK_MAX, target.build.overclock + bonus));
  return { ...target, build: { ...target.build, overclock } };
}

/** True when `round` hands out its regular pick at `level` (`noR5Pick` skips round 5's). */
export function overloadKeepsPick(round: number, level: number): boolean {
  return !(overloadHas(level, 'noR5Pick') && Math.trunc(round) === OVERLOAD_SKIPPED_PICK_ROUND);
}
