/**
 * "Targeted" difficulty (v0.4): the opponent of a regular round is chosen to counter how the
 * player has been building. Free play only; the daily stays the same run for everyone.
 *
 * The deterministic half lives here and is shared by the client (which ranks the round's pool
 * while the player builds), the server (which validates what Jev may choose from), and the
 * balance probe (which plays "targeted" with this exact pick):
 *
 * 1. `counterCandidates`: the round's own opponents, legal for the round and capped
 *    (`isFairCounterBuild`: the on-ramp caps of R2/R3 plus an overclock / star ceiling for R4/R5),
 *    de-duplicated, the lighter half after an earlier loss (same mercy as normal play), spread over
 *    at most `COUNTER_POOL_MAX` by heft.
 * 2. `scoreCounter` / `rankCounters`: the player's last settled build against each candidate over
 *    `COUNTER_SEEDS` fixed seeds; lowest player win rate first, then the closest fight (how much
 *    hull each side had left), lighter breaks ties, so a toss-up never escalates to the heaviest
 *    machine.
 * 3. `counterIntent` / `counterIntentOptions`: the closed intent label shown on the opponent card,
 *    derived from the player's own build, never free text.
 *
 * Imports stay inside this folder (`./`), so `functions/` can share it.
 */

import { AI_INTENT_KEYS, SLOT_IDS, type AiIntentKey, type ClashTarget, type MachineBuild, type SynergyId } from './clashTypes';
import { decodeVsCode, isLegalBuildForRound } from './codec';
import { runClashLean } from './clash';
import type { GhostRecord } from './contracts';
import { adaptivePool, ghostHeft } from './matchmaker';
import { overloadTarget } from './overload';
import { PART_SPECS } from './parts';
import { isTameGhostBuild } from './seedGhosts';

export const DIFFICULTIES = ['normal', 'targeted'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export function isDifficulty(value: unknown): value is Difficulty {
  return (DIFFICULTIES as readonly unknown[]).includes(value);
}

/** Candidates Jev chooses from (the top of the ranking). */
export const COUNTER_K = 4;
/** Most candidates the client simulates per round (CPU: COUNTER_POOL_MAX x COUNTER_SEEDS clashes). */
export const COUNTER_POOL_MAX = 8;
/** Fixed seeds per candidate; the average is the player's win rate against it. */
export const COUNTER_SEEDS = 2;
/** Regular rounds that take a targeted pick (R1 is the wall, R6 the boss). */
export const COUNTER_FIRST_ROUND = 2;
export const COUNTER_LAST_ROUND = 5;
/** Highest overclock a targeted opponent may run at, by round (R2/R3 = the on-ramp caps). */
export const COUNTER_OC_CAP: Readonly<Record<number, number>> = { 2: 1.25, 3: 1.3, 4: 1.5, 5: 1.6 };
/** Highest star level on any part of a targeted opponent (R2/R3 stay unstarred through the tame cap). */
export const COUNTER_MAX_STAR = 2;

export function isCounterRound(round: number): boolean {
  return Number.isInteger(round) && round >= COUNTER_FIRST_ROUND && round <= COUNTER_LAST_ROUND;
}

/** True when a build may be served as a targeted opponent of `round`: no crushing machines. */
export function isFairCounterBuild(build: Pick<MachineBuild, 'chassis' | 'stars' | 'overclock'>, round: number): boolean {
  if (!isCounterRound(round)) return false;
  if (!isTameGhostBuild(build, round)) return false;
  if (build.overclock > (COUNTER_OC_CAP[round] ?? 1.3) + 1e-9) return false;
  return Object.values(build.stars).every((s) => (s ?? 1) <= COUNTER_MAX_STAR);
}

const buildOf = (g: GhostRecord): MachineBuild => ({ chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock });

/**
 * The pool a targeted pick is made from: only opponents filed under `round`, whose code is legal for
 * the round (read from the code, the endpoint's own hard check) and fair, one per code, the lighter
 * half after an earlier loss, then at most `COUNTER_POOL_MAX` spread from the lightest to the heaviest.
 */
export function counterCandidates(pool: readonly GhostRecord[], round: number, losses: number): GhostRecord[] {
  const seen = new Set<string>();
  const fair = pool.filter((g) => {
    if (g.round !== round || seen.has(g.vsCode)) return false;
    seen.add(g.vsCode);
    const decoded = decodeVsCode(g.vsCode);
    return !!decoded && isLegalBuildForRound(decoded, round) && isFairCounterBuild(decoded.build, round);
  });
  const ranked = adaptivePool(fair, losses);
  if (ranked.length <= COUNTER_POOL_MAX) return ranked;
  const picks = new Set<number>();
  for (let i = 0; i < COUNTER_POOL_MAX; i++) picks.add(Math.round((i * (ranked.length - 1)) / (COUNTER_POOL_MAX - 1)));
  return [...picks].map((i) => ranked[i]);
}

/** Fixed seeds of a round's targeted ranking (independent of the run, so a retry ranks the same). */
export function counterSeeds(round: number): number[] {
  return Array.from({ length: COUNTER_SEEDS }, (_, i) => 0x5eed + round * 977 + i * 131);
}

export interface CounterScore {
  readonly ghost: GhostRecord;
  /** Player win rate over the fixed seeds, 0..1. */
  readonly winRate: number;
  /**
   * How close the fights were: the opponent's hull share left minus the player's at the end of each
   * seed, averaged (-1..1). Higher = the opponent did better; it tells two beaten candidates apart
   * (one that left the player nearly whole, one that nearly took the round).
   */
  readonly margin: number;
  /** The player's hull share left at the end of each seed, averaged (0..1). */
  readonly hullLeft: number;
  readonly heft: number;
}

/** Hull each side had left at the end of a clash: the opponent's share and the player's. */
export function clashHull(out: ReturnType<typeof runClashLean>): { readonly foe: number; readonly player: number } {
  const share = (car: { readonly hp: number; readonly maxHp: number } | null): number => (car && car.maxHp > 0 ? Math.max(0, car.hp) / car.maxHp : 0);
  return { foe: share(out.snapshot.enemy), player: share(out.snapshot.player) };
}

/** The opponent's hull share left minus the player's at the end of a clash (positive = it did better). */
export function clashMargin(out: ReturnType<typeof runClashLean>): number {
  const h = clashHull(out);
  return h.foe - h.player;
}

/** One candidate: the player's build against it (with the run's overload) over the fixed seeds. */
export function scoreCounter(ghost: GhostRecord, player: MachineBuild, round: number, overload = 0): CounterScore {
  const target: ClashTarget = overloadTarget({ kind: 'ghost', name: ghost.name, build: buildOf(ghost) }, round, overload);
  let wins = 0;
  let margin = 0;
  let hullLeft = 0;
  const seeds = counterSeeds(round);
  for (const seed of seeds) {
    const out = runClashLean({ player, target, seed });
    if (out.result.winner === 'player') wins++;
    const hull = clashHull(out);
    margin += hull.foe - hull.player;
    hullLeft += hull.player;
  }
  return { ghost, winRate: wins / seeds.length, margin: margin / seeds.length, hullLeft: hullLeft / seeds.length, heft: ghostHeft(ghost) };
}

/** Lowest player win rate first, then the closest fights; lighter, then name, breaks ties. */
export function sortCounterScores(scores: readonly CounterScore[]): CounterScore[] {
  return [...scores].sort((a, b) => a.winRate - b.winRate || b.margin - a.margin || a.heft - b.heft || a.ghost.name.localeCompare(b.ghost.name));
}

export function rankCounters(candidates: readonly GhostRecord[], player: MachineBuild, round: number, overload = 0): CounterScore[] {
  return sortCounterScores(candidates.map((g) => scoreCounter(g, player, round, overload)));
}

/** The deterministic targeted pick (the sim fallback): the top of the ranking. */
export function simCounterPick(pool: readonly GhostRecord[], player: MachineBuild, round: number, losses: number, overload = 0): CounterScore | null {
  const ranked = rankCounters(counterCandidates(pool, round, losses), player, round, overload);
  return ranked[0] ?? null;
}

// ---------------------------------------------------------------------------
// Intent labels (closed enum; the client renders them through i18n)
// ---------------------------------------------------------------------------

export type OverclockHabit = 'none' | 'low' | 'high';

export function overclockHabit(oc: number): OverclockHabit {
  return oc >= 1.6 ? 'high' : oc > 1.05 ? 'low' : 'none';
}

/** Synergy family the build leans on hardest (ties: alphabetical), or null for an empty build. */
export function leaningSynergy(build: MachineBuild): SynergyId | null {
  const counts = new Map<SynergyId, number>();
  for (const slot of SLOT_IDS) {
    const part = build.loadout[slot];
    if (part) counts.set(PART_SPECS[part].synergy, (counts.get(PART_SPECS[part].synergy) ?? 0) + 1);
  }
  let best: SynergyId | null = null;
  let n = 0;
  for (const [syn, c] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (c > n) {
      n = c;
      best = syn;
    }
  }
  return best;
}

export const SYNERGY_COUNTER: Readonly<Record<SynergyId, AiIntentKey>> = {
  juggernaut: 'anti_heavy',
  trickster: 'anti_trickster',
  thermo: 'anti_thermo',
  toybox: 'anti_toybox',
};

/** Labels Jev may put on a targeted pick: only the ones that describe this player's build. */
export function counterIntentOptions(build: MachineBuild): AiIntentKey[] {
  const out: AiIntentKey[] = [];
  const syn = leaningSynergy(build);
  if (syn) out.push(SYNERGY_COUNTER[syn]);
  if (overclockHabit(build.overclock) !== 'none') out.push('anti_overclock');
  out.push('balanced_rival');
  return out.filter((k, i) => (AI_INTENT_KEYS as readonly string[]).includes(k) && out.indexOf(k) === i);
}

/**
 * The sim fallback's label: a hot knob first, then the main family of the build, else
 * "studied your build" (only a machine without parts gets there).
 */
export function counterIntent(build: MachineBuild): AiIntentKey {
  if (overclockHabit(build.overclock) === 'high') return 'anti_overclock';
  const syn = leaningSynergy(build);
  return syn ? SYNERGY_COUNTER[syn] : 'balanced_rival';
}
