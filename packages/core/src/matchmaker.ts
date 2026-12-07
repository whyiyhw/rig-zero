/**
 * Opponent director, deterministic half. The same rules run in each of these places:
 * the client's offline pick (`src/main.ts`), the cloud endpoint that hands Jev
 * its shortlist (`functions/api/ghosts.ts`), and the balance probe.
 *
 * - `ghostHeft` is a static weight-class score: hull + parts HP, the
 *   mass (x3), and a little of the thrust at its overclock. Cheap enough for the
 *   edge endpoint (no clash simulation on the server).
 * - After a lost round the shortlist keeps only the lighter half of the pool,
 *   so a player who is down one integrity cell meets something they can read
 *   and beat. A clean run sees the whole pool.
 *
 * Imports stay inside this folder (`./`), so `functions/` can share it.
 */

import { SLOT_IDS, type ChassisId, type Loadout, type SlotId, type StarLevel } from './clashTypes';
import { CHASSIS_SPECS, partMass, partMaxHp, partThrust } from './parts';

export interface HeftInput {
  readonly chassis: ChassisId;
  readonly loadout: Loadout;
  readonly stars: Partial<Record<SlotId, StarLevel>>;
  readonly overclock: number;
}

/** Static weight class of a machine; higher is harder to shove. */
export function ghostHeft(build: HeftInput): number {
  const hull = CHASSIS_SPECS[build.chassis];
  let hp = hull.hp;
  let mass = hull.mass;
  let thrust = 0;
  for (const slot of SLOT_IDS) {
    const part = build.loadout[slot];
    if (!part) continue;
    const star = build.stars[slot] ?? 1;
    hp += partMaxHp(part, star);
    mass += partMass(part, star);
    thrust += partThrust(part, star);
  }
  return Math.round(hp + 3 * mass + 0.3 * thrust * build.overclock);
}

/** Rounds lost before `round` (a retry inside the round does not reshuffle its opponent). */
export function lossesBefore(history: readonly { round: number; won: boolean }[], round: number): number {
  return history.filter((h) => h.round < round && !h.won).length;
}

/**
 * The shortlist for a round: the pool sorted by heft (name breaks ties), cut to the lighter
 * half after any earlier loss. Never empty when the pool is not.
 */
export function adaptivePool<T extends HeftInput & { readonly name: string }>(pool: readonly T[], losses: number): T[] {
  const sorted = [...pool].sort((a, b) => ghostHeft(a) - ghostHeft(b) || a.name.localeCompare(b.name));
  if (losses <= 0 || sorted.length <= 1) return sorted;
  return sorted.slice(0, Math.ceil(sorted.length / 2));
}

/** Offline pick: deterministic index into the shortlist, as the client has always done. */
export function pickFromPool<T extends HeftInput & { readonly name: string }>(
  pool: readonly T[],
  seed: number,
  round: number,
  losses: number,
): T | null {
  const list = adaptivePool(pool, losses);
  if (list.length === 0) return null;
  return list[((seed >>> 0) + round * 7919) % list.length];
}
