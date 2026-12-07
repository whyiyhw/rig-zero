/**
 * Single-source local seed ghosts: twenty humorous regulars, rounds 2..6.
 *
 * Shared by the client fallback (`packages/ui`) and the cloud endpoint
 * (`functions/`), so this module imports from this folder only, via `./`.
 */

import type { ChassisId, Loadout, PartId, SlotId, StarLevel } from './clashTypes';
import { encodeVsCode } from './codec';
import type { GhostRecord } from './contracts';
import { makeBuild } from './parts';

type SeedGhostRow = readonly [
  name: string,
  round: number,
  chassis: ChassisId,
  parts: readonly (readonly [SlotId, PartId])[],
  stars: readonly (readonly [SlotId, StarLevel])[],
  overclock: number,
];

const SEED_GHOST_ROWS: readonly SeedGhostRow[] = [
  // Rounds 2-3 are the on-ramp: a first-time player (random or "rarest card" picks, knob untouched)
  // should clear them most of the time. Tuned against `noviceBots.ts` in the balance suite.
  ['@DUCK_LORD', 2, 'standard', [['back', 'rocket'], ['top', 'duck_head']], [], 1],
  ['@SPRINGY_BOI', 2, 'standard', [['back', 'firework'], ['front', 'spring']], [], 1],
  ['@RUST_ROCKET', 2, 'standard', [['back', 'firework'], ['core', 'bomb']], [], 1.25],
  ['@NOODLE_ARM', 2, 'standard', [['back', 'rocket'], ['top', 'duck_head']], [], 1.05],
  ['@TOAST_TITAN', 3, 'feather', [['back', 'firework'], ['top', 'duck_head'], ['front', 'spring']], [], 1.1],
  ['@OIL_CAN_SAM', 3, 'standard', [['back', 'firework'], ['front', 'oil_sprayer'], ['top', 'duck_head']], [], 1],
  ['@WELD_HOG', 3, 'standard', [['back', 'rocket'], ['front', 'anvil'], ['top', 'duck_head']], [], 1],
  ['@QUACKEN', 3, 'standard', [['back', 'firework'], ['top', 'duck_head'], ['core', 'bomb']], [], 1],
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue-to-yellow band.
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue-to-yellow band.
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  // Rounds 4-5: one readable idea each, no starred parts, knob in the blue band (R4) or just past it (R5).
  ['@MAG_BARON', 4, 'standard', [['back', 'rocket'], ['core', 'magnet'], ['front', 'spring']], [], 1],
  ['@WEDGE_WEDNESDAY', 4, 'standard', [['back', 'firework'], ['front', 'wedge'], ['top', 'duck_head']], [], 1],
  ['@TURBO_GRANDMA', 4, 'crawler', [['back', 'rocket'], ['front', 'spring'], ['top', 'duck_head']], [], 1],
  ['@SCREAM_BEAN', 4, 'standard', [['back', 'rocket'], ['top', 'scream_chicken'], ['front', 'spring'], ['core', 'chrono_watch']], [], 1],
  ['@PICKLE_MECH', 4, 'standard', [['back', 'gas_canister'], ['front', 'buzzsaw'], ['top', 'duck_head']], [], 1.15],
  ['@BUCKET_O_BOLTS', 5, 'crawler', [['back', 'rocket'], ['front', 'anvil'], ['top', 'duck_head'], ['core', 'bomb']], [], 1],
  ['@WAVE_DAD', 5, 'standard', [['back', 'rocket'], ['core', 'microwave_core'], ['front', 'wedge'], ['top', 'toaster_eject']], [], 1.5],
  ['@CROWN_JULEP', 5, 'feather', [['back', 'warp_thruster'], ['top', 'crown_beacon'], ['front', 'suction_grapple'], ['core', 'reflect_mirror']], [], 1.7],
  ['@SIR_CLANKS', 5, 'crawler', [['back', 'twin_turbo'], ['front', 'buzzsaw'], ['core', 'magnet'], ['top', 'mini_welder']], [], 1.1],
  [
    '@POCKET_THUNDER',
    6,
    'crawler',
    [['back', 'gas_canister'], ['ext_rear', 'rocket'], ['front', 'anvil'], ['top', 'duck_head'], ['core', 'bomb']],
    [['back', 2], ['front', 2], ['top', 2]],
    2.1,
  ],
  [
    '@MIRROR_MINT',
    6,
    'feather',
    [['back', 'warp_thruster'], ['front', 'wedge'], ['top', 'scream_chicken'], ['core', 'reflect_mirror']],
    [['back', 2], ['front', 2], ['core', 2]],
    2.2,
  ],
  [
    '@LUNCHBOX_PRIME',
    6,
    'standard',
    [['back', 'rocket'], ['front', 'spring'], ['top', 'toaster_eject'], ['core', 'mag_thief'], ['ext_rear', 'firework']],
    [['back', 3], ['front', 2]],
    1.9,
  ],
];

/** Rounds whose opponents are capped so no feed (kv pool, Jev pick) can out-muscle the on-ramp. */
export const TAME_GHOST_LAST_ROUND = 3;
/** Highest overclock an on-ramp opponent may run at, by round. */
export const TAME_GHOST_OC_CAP: Readonly<Record<number, number>> = { 2: 1.25, 3: 1.3 };

/**
 * True when a build is soft enough to be served as the round-2/3 opponent: capped overclock,
 * no crawler hull, no starred parts. Later rounds are unrestricted here (the codec's pick budget applies).
 */
export function isTameGhostBuild(build: { chassis: ChassisId; stars: Partial<Record<SlotId, StarLevel>>; overclock: number }, round: number): boolean {
  if (round > TAME_GHOST_LAST_ROUND) return true;
  const cap = TAME_GHOST_OC_CAP[round] ?? 1.3;
  if (build.overclock > cap + 1e-9) return false;
  if (build.chassis === 'crawler') return false;
  return Object.values(build.stars).every((s) => (s ?? 1) <= 1);
}

function seedGhostOf(row: SeedGhostRow): GhostRecord {
  const loadout: Loadout = {};
  for (const [slot, part] of row[3]) loadout[slot] = part;
  const stars: Partial<Record<SlotId, StarLevel>> = {};
  for (const [slot, star] of row[4]) stars[slot] = star;
  const build = makeBuild(loadout, { chassis: row[2], stars, overclock: row[5] });
  return {
    name: row[0],
    vsCode: encodeVsCode(build),
    round: row[1],
    chassis: build.chassis,
    loadout: build.loadout,
    stars: build.stars,
    overclock: build.overclock,
  };
}

/** Twenty local opponents the client falls back to when the feed is unavailable. */
export const SEED_GHOSTS: readonly GhostRecord[] = SEED_GHOST_ROWS.map(seedGhostOf);
