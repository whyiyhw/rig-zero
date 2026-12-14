/**
 * RIG-0 v2 part, star, chassis and slot tables plus the build maths that
 * feeds the solver, the LED predictor and the challenge codec.
 *
 * Numbers here are the single source of truth: nothing downstream may hard-code
 * a mass, thrust or durability figure.
 */

import {
  BASE_SLOT_IDS,
  EXT_SLOT_IDS,
  PART_IDS,
  SLOT_IDS,
  UNLOCKABLE_PART_IDS,
  type ChassisId,
  type Loadout,
  type MachineBuild,
  type PartFamily,
  type PartId,
  type Rarity,
  type SlotId,
  type StarLevel,
  type StarMap,
  type SynergyId,
} from './clashTypes';

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

export interface PartSpec {
  readonly id: PartId;
  readonly family: PartFamily;
  /** Where the conveyor installs it when the player just taps. */
  readonly slot: SlotId;
  readonly rarity: Rarity;
  readonly synergy: SynergyId;
  /** kg at Lv.1 */
  readonly mass: number;
  /** Durability at Lv.1 */
  readonly hp: number;
  /** N of thrust at 1.0x overclock and Lv.1 (0 for non-thrusters) */
  readonly thrust: number;
  /** Outgoing impact multiplier at Lv.1 (1 = neutral) */
  readonly power: number;
}

export const PART_SPECS: Readonly<Record<PartId, PartSpec>> = {
  rocket: { id: 'rocket', family: 'propulsion', slot: 'back', rarity: 'C', synergy: 'thermo', mass: 4, hp: 60, thrust: 155, power: 1 },
  firework: { id: 'firework', family: 'propulsion', slot: 'back', rarity: 'C', synergy: 'thermo', mass: 3, hp: 35, thrust: 70, power: 1 },
  twin_turbo: { id: 'twin_turbo', family: 'propulsion', slot: 'back', rarity: 'R', synergy: 'juggernaut', mass: 7, hp: 75, thrust: 60, power: 1 },
  nitro_brake: { id: 'nitro_brake', family: 'propulsion', slot: 'back', rarity: 'E', synergy: 'trickster', mass: 4, hp: 55, thrust: 45, power: 1 },
  gas_canister: { id: 'gas_canister', family: 'propulsion', slot: 'back', rarity: 'R', synergy: 'thermo', mass: 6, hp: 30, thrust: 185, power: 1 },
  warp_thruster: { id: 'warp_thruster', family: 'propulsion', slot: 'back', rarity: 'L', synergy: 'trickster', mass: 3, hp: 50, thrust: 70, power: 1 },
  anvil: { id: 'anvil', family: 'front', slot: 'front', rarity: 'C', synergy: 'juggernaut', mass: 16, hp: 130, thrust: 0, power: 2 },
  spring: { id: 'spring', family: 'front', slot: 'front', rarity: 'C', synergy: 'toybox', mass: 6, hp: 65, thrust: 0, power: 1.1 },
  wedge: { id: 'wedge', family: 'front', slot: 'front', rarity: 'R', synergy: 'trickster', mass: 5, hp: 65, thrust: 0, power: 1.05 },
  oil_sprayer: { id: 'oil_sprayer', family: 'front', slot: 'front', rarity: 'R', synergy: 'trickster', mass: 5, hp: 60, thrust: 0, power: 1 },
  buzzsaw: { id: 'buzzsaw', family: 'front', slot: 'front', rarity: 'E', synergy: 'juggernaut', mass: 8, hp: 80, thrust: 0, power: 1.05 },
  suction_grapple: { id: 'suction_grapple', family: 'front', slot: 'front', rarity: 'L', synergy: 'trickster', mass: 5, hp: 70, thrust: 0, power: 1 },
  bomb: { id: 'bomb', family: 'core', slot: 'core', rarity: 'C', synergy: 'thermo', mass: 6, hp: 22, thrust: 0, power: 1 },
  magnet: { id: 'magnet', family: 'core', slot: 'core', rarity: 'R', synergy: 'juggernaut', mass: 9, hp: 80, thrust: 0, power: 1 },
  reflect_mirror: { id: 'reflect_mirror', family: 'core', slot: 'core', rarity: 'E', synergy: 'trickster', mass: 4, hp: 55, thrust: 0, power: 1 },
  mag_thief: { id: 'mag_thief', family: 'core', slot: 'core', rarity: 'L', synergy: 'trickster', mass: 4, hp: 50, thrust: 0, power: 1 },
  microwave_core: { id: 'microwave_core', family: 'core', slot: 'core', rarity: 'E', synergy: 'thermo', mass: 7, hp: 75, thrust: 0, power: 1 },
  chrono_watch: { id: 'chrono_watch', family: 'core', slot: 'core', rarity: 'L', synergy: 'toybox', mass: 3, hp: 45, thrust: 0, power: 1 },
  duck_head: { id: 'duck_head', family: 'toy', slot: 'top', rarity: 'C', synergy: 'toybox', mass: 2, hp: 40, thrust: 0, power: 1 },
  scream_chicken: { id: 'scream_chicken', family: 'toy', slot: 'top', rarity: 'R', synergy: 'toybox', mass: 2, hp: 35, thrust: 0, power: 1 },
  toaster_eject: { id: 'toaster_eject', family: 'toy', slot: 'top', rarity: 'E', synergy: 'toybox', mass: 5, hp: 60, thrust: 0, power: 1 },
  inflatable_hammer: { id: 'inflatable_hammer', family: 'toy', slot: 'top', rarity: 'C', synergy: 'toybox', mass: 3, hp: 50, thrust: 0, power: 1 },
  mini_welder: { id: 'mini_welder', family: 'toy', slot: 'top', rarity: 'R', synergy: 'juggernaut', mass: 7, hp: 75, thrust: 0, power: 1 },
  crown_beacon: { id: 'crown_beacon', family: 'toy', slot: 'top', rarity: 'L', synergy: 'toybox', mass: 4, hp: 65, thrust: 0, power: 1 },
  // Out-of-run unlocks (v0.3): plain stat parts, no special behaviour, each a readable trade-off.
  bumper_pad: { id: 'bumper_pad', family: 'front', slot: 'front', rarity: 'R', synergy: 'juggernaut', mass: 10, hp: 150, thrust: 0, power: 1.4 },
  jet_skates: { id: 'jet_skates', family: 'propulsion', slot: 'back', rarity: 'R', synergy: 'trickster', mass: 2, hp: 40, thrust: 125, power: 1 },
  party_horn: { id: 'party_horn', family: 'toy', slot: 'top', rarity: 'C', synergy: 'toybox', mass: 2, hp: 55, thrust: 0, power: 1.08 },
};

export const PART_COUNT = PART_IDS.length;

// ---------------------------------------------------------------------------
// Star levels
// ---------------------------------------------------------------------------

/** Lv.2 / Lv.3 durability and active-effect multiplier. */
export const STAR_EFFECT_MULT = 1.35;
/** Lv.3 multiplier for unlockable plain-stat parts (`bumper_pad`, `jet_skates`, `party_horn`), which carry no active perk. */
export const UNLOCKABLE_STAR3_MULT = 1.55;
/** Lv.2 / Lv.3 mass multiplier for every family except trickster. */
export const STAR_MASS_MULT = 1.15;

export function starEffectMult(star: StarLevel): number {
  return star >= 2 ? STAR_EFFECT_MULT : 1;
}

/** Part-aware effect multiplier: keeps `starEffectMult` unchanged while giving the 3 plain unlockables real ★3 scaling. */
export function partStarMult(part: PartId, star: StarLevel): number {
  if (star === 3 && (UNLOCKABLE_PART_IDS as readonly string[]).includes(part)) return UNLOCKABLE_STAR3_MULT;
  return starEffectMult(star);
}

/** Trickster parts never gain mass when starred: the weight gap is their weapon. */
export function starMassMult(part: PartId, star: StarLevel): number {
  return PART_SPECS[part].synergy !== 'trickster' && star >= 2 ? STAR_MASS_MULT : 1;
}

export function partMaxHp(part: PartId, star: StarLevel): number {
  // Cast anvil's Lv.3 perk raises durability to a flat 190.
  if (part === 'anvil' && star === 3) return 190;
  return PART_SPECS[part].hp * partStarMult(part, star);
}

export function partMass(part: PartId, star: StarLevel): number {
  return PART_SPECS[part].mass * starMassMult(part, star);
}

export function partThrust(part: PartId, star: StarLevel): number {
  return PART_SPECS[part].thrust * partStarMult(part, star);
}

export function partPower(part: PartId, star: StarLevel): number {
  return PART_SPECS[part].power * partStarMult(part, star);
}

/** Read-only numbers the info card shows for one part at one star level. */
export interface PartInfo {
  readonly id: PartId;
  readonly star: StarLevel;
  readonly rarity: Rarity;
  readonly family: PartFamily;
  readonly synergy: SynergyId;
  readonly slot: SlotId;
  /** kg, star adjusted */
  readonly mass: number;
  /** durability, star adjusted */
  readonly hp: number;
  /** N at 1.0x overclock (0 for non-thrusters) */
  readonly thrust: number;
  /** outgoing impact multiplier (1 = neutral) */
  readonly power: number;
}

export function partInfoOf(id: PartId, star: StarLevel = 1): PartInfo {
  const spec = PART_SPECS[id];
  return {
    id,
    star,
    rarity: spec.rarity,
    family: spec.family,
    synergy: spec.synergy,
    slot: spec.slot,
    mass: Math.round(partMass(id, star) * 10) / 10,
    hp: Math.round(partMaxHp(id, star)),
    thrust: Math.round(partThrust(id, star)),
    power: Math.round(partPower(id, star) * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Chassis
// ---------------------------------------------------------------------------

export interface ChassisSpec {
  readonly id: ChassisId;
  /** kg */
  readonly mass: number;
  readonly hp: number;
  /** Extension slots the chassis brings by itself. */
  readonly extSlots: readonly SlotId[];
  /** Thrust utilisation: feather gets 25% more acceleration out of the same newtons. */
  readonly thrustUtil: number;
  /** Multiplier on knockback taken. */
  readonly knockbackMult: number;
  /** Multiplier on terrain slowdown (oil slicks). */
  readonly terrainMult: number;
  /** Multiplier on being flung by a wedge or spring. */
  readonly liftMult: number;
  /** Behind this distance from centre, backward impulses and stun are halved. */
  readonly bufferX: number | null;
}

export const CHASSIS_SPECS: Readonly<Record<ChassisId, ChassisSpec>> = {
  standard: {
    id: 'standard',
    mass: 24,
    hp: 95,
    extSlots: ['ext_rear'],
    thrustUtil: 1,
    knockbackMult: 1,
    terrainMult: 1,
    liftMult: 1,
    bufferX: null,
  },
  feather: {
    id: 'feather',
    mass: 14,
    hp: 70,
    extSlots: ['ext_rear'],
    thrustUtil: 1.25,
    knockbackMult: 1,
    terrainMult: 0.5,
    liftMult: 1,
    bufferX: 4.2,
  },
  crawler: {
    id: 'crawler',
    mass: 38,
    hp: 135,
    extSlots: ['ext_front', 'ext_rear'],
    thrustUtil: 1,
    knockbackMult: 0.75,
    // Never a full immunity: slip and lift effects are only halved.
    terrainMult: 0.5,
    liftMult: 0.5,
    bufferX: null,
  },
};

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

/**
 * Part anchor positions in chassis-local space (+x = nose, y = height above
 * the rail). The two extension slots are derived from their base slot so the
 * documented offsets and centre distances cannot drift apart.
 */
export const SLOT_OFFSETS: Readonly<Record<SlotId, readonly [number, number]>> = {
  ext_front: [0.74 + 0.48, 0.46 - 0.14],
  front: [0.74, 0.46],
  top: [-0.26, 0.86],
  core: [0.26, 0.86],
  back: [-0.8, 0.5],
  ext_rear: [-0.8 - 0.46, 0.5 + 0.26],
};

/** `ext_front` sits this far forward and down of `front`. */
export const EXT_FRONT_DELTA: readonly [number, number] = [0.48, -0.14];
/** `ext_rear` sits this far back and up of `back`. */
export const EXT_REAR_DELTA: readonly [number, number] = [-0.46, 0.26];
/** Documented centre distances (metres). */
export const EXT_FRONT_DIST = 0.5;
export const EXT_REAR_DIST = 0.528;
export const TOP_CORE_DIST = 0.52;
/** Every pair of slots keeps at least this far apart so 6 slots stay readable on a 390px wide portrait stage. */
export const MIN_SLOT_CENTER_DIST = 0.5;

export function slotCenterDistance(a: SlotId, b: SlotId): number {
  const pa = SLOT_OFFSETS[a];
  const pb = SLOT_OFFSETS[b];
  return Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
}

/** Smallest distance between any two slot centres. */
export function minSlotCenterDistance(): number {
  let best = Infinity;
  for (let i = 0; i < SLOT_IDS.length; i++) {
    for (let j = i + 1; j < SLOT_IDS.length; j++) {
      best = Math.min(best, slotCenterDistance(SLOT_IDS[i], SLOT_IDS[j]));
    }
  }
  return best;
}

/** Slots a chassis opens without any bounty reward. */
export function chassisSlots(chassis: ChassisId): readonly SlotId[] {
  const ext = CHASSIS_SPECS[chassis].extSlots;
  return SLOT_IDS.filter((s) => ext.includes(s));
}

/**
 * Extension slots a player may legally occupy at the build phase of `round`.
 * Before the round-3 refit only the four base slots exist; `ext_front` needs
 * either the crawler chassis or one beaten bounty.
 */
export function slotsAllowedAt(round: number, chassis: ChassisId): readonly SlotId[] {
  if (round < CHASSIS_UNLOCK_ROUND) return [...BASE_SLOT_IDS];
  const open = new Set<SlotId>(BASE_SLOT_IDS);
  for (const s of CHASSIS_SPECS[chassis].extSlots) open.add(s);
  if (round >= CHASSIS_UNLOCK_ROUND + 1) {
    // A bounty beaten in round 3 unlocks the next extension slot for round 4.
    for (const s of EXT_SLOT_IDS) open.add(s);
  }
  return SLOT_IDS.filter((s) => open.has(s));
}

// ---------------------------------------------------------------------------
// Round economy (shared by the codec's poison filter and the draft)
// ---------------------------------------------------------------------------

export const CHASSIS_UNLOCK_ROUND = 3;
export const RARITY_MIN_ROUND: Readonly<Record<Rarity, number>> = { C: 1, R: 2, E: 3, L: 4 };
/** A run is 6 rounds: wall, workshop rounds, then the final. */
export const ROUND_COUNT = 6;

/**
 * Picks a player can have spent by the build phase of a round, indexed by
 * round. One regular pick per round 1-5, plus one bounty reward per beaten
 * bounty (rounds 3-5). A pick buys either a new part or one star level.
 */
export const PICK_BUDGET_BY_ROUND: readonly number[] = [0, 1, 2, 3, 5, 7, 8];

/** Picks spent by a build: one per installed part plus one per star level above Lv.1. */
export function pickCost(loadout: Loadout, stars: StarMap | undefined): number {
  let cost = 0;
  for (const slot of SLOT_IDS) {
    if (!loadout[slot]) continue;
    cost += 1 + ((stars?.[slot] ?? 1) - 1);
  }
  return cost;
}

// ---------------------------------------------------------------------------
// Overclock knob: 32 detents, 1.00x - 2.55x
// ---------------------------------------------------------------------------

export const OVERCLOCK_MIN = 1;
export const OVERCLOCK_MAX = 2.55;
export const OVERCLOCK_STEP = 0.05;
export const OVERCLOCK_DETENTS = 32;
/** Blue zone ends here: no shake-off risk. */
export const OVERCLOCK_BLUE_MAX = 1.4;
/** Yellow zone starts here: 4% - 24% shake-off. */
export const OVERCLOCK_YELLOW_MIN = 1.45;
/** Supercritical red zone starts here: 28% - 52% shake-off plus armour pierce. */
export const OVERCLOCK_RED_MIN = 2.05;

export function clampOverclock(oc: number): number {
  if (!Number.isFinite(oc)) return OVERCLOCK_MIN;
  return Math.min(OVERCLOCK_MAX, Math.max(OVERCLOCK_MIN, oc));
}

export function overclockFromIndex(index: number): number {
  const i = Math.min(OVERCLOCK_DETENTS - 1, Math.max(0, Math.trunc(index)));
  return Math.round((OVERCLOCK_MIN + i * OVERCLOCK_STEP) * 100) / 100;
}

export function overclockIndexOf(oc: number): number {
  const v = clampOverclock(oc);
  return Math.min(OVERCLOCK_DETENTS - 1, Math.max(0, Math.round((v - OVERCLOCK_MIN) / OVERCLOCK_STEP)));
}

/** Snap an arbitrary knob reading onto the detents used by the codec. */
export function snapOverclock(oc: number): number {
  return overclockFromIndex(overclockIndexOf(oc));
}

// ---------------------------------------------------------------------------
// Build maths
// ---------------------------------------------------------------------------

/** Factory wheel motors: guarantees every chassis can still crawl forward. */
export const BASE_THRUST = 40;
/** Extra thrusters share the main fuel line: each one beyond the strongest adds 60%. */
export const EXTRA_THRUSTER_MULT = 0.6;
/** twin_turbo gains this much thrust per second of charge. */
export const TURBO_RATE = 0.18;
/** Total twin_turbo growth is capped so a long brawl cannot run away. */
export const TURBO_GROWTH_CAP = 0.9;
/** crown_beacon Lv.3: every part's durability and thrust. */
export const CROWN_LV3_MULT = 1.2;

export interface ThrusterEntry {
  readonly slot: SlotId;
  readonly id: PartId;
  readonly star: StarLevel;
  /** N at 1.0x overclock, before time growth. */
  readonly base: number;
  /** Growth per second of charge (0 unless twin_turbo). */
  readonly growth: number;
  /** 1 for the strongest thruster, EXTRA_THRUSTER_MULT for the rest. */
  readonly weight: number;
}

export interface InstalledPart {
  readonly slot: SlotId;
  readonly id: PartId;
  readonly star: StarLevel;
}

/** Minimum a helper needs to look at a machine's parts. */
export type PartView = {
  readonly loadout: Loadout;
  readonly stars?: StarMap | undefined;
};

export function installedParts(build: PartView): InstalledPart[] {
  const out: InstalledPart[] = [];
  for (const slot of SLOT_IDS) {
    const id = build.loadout[slot];
    if (id && PART_SPECS[id]) out.push({ slot, id, star: build.stars?.[slot] ?? 1 });
  }
  return out;
}

export function hasPart(build: PartView, part: PartId): boolean {
  for (const slot of SLOT_IDS) {
    if (build.loadout[slot] === part) return true;
  }
  return false;
}

/** True when a Lv.3 part with the given id sits anywhere on the machine. */
export function hasPerk(build: PartView, part: PartId): boolean {
  for (const p of installedParts(build)) {
    if (p.id === part && p.star === 3) return true;
  }
  return false;
}

/** Durability and thrust multiplier from a Lv.3 crown_beacon. */
export function crownMult(build: PartView): number {
  return hasPerk(build, 'crown_beacon') ? CROWN_LV3_MULT : 1;
}

export function massOfBuild(build: PartView & { readonly chassis?: ChassisId | undefined }): number {
  let mass = (CHASSIS_SPECS[build.chassis ?? 'standard'] ?? CHASSIS_SPECS.standard).mass;
  for (const p of installedParts(build)) mass += partMass(p.id, p.star);
  return mass;
}

/** Thrusters sorted strongest first; ties keep slot order so the pick is stable. */
export function thrustersFromParts(list: readonly InstalledPart[], crown: number): ThrusterEntry[] {
  const out: ThrusterEntry[] = [];
  for (const p of list) {
    if (PART_SPECS[p.id].thrust <= 0) continue;
    out.push({
      slot: p.slot,
      id: p.id,
      star: p.star,
      base: partThrust(p.id, p.star) * crown,
      growth: p.id === 'twin_turbo' ? TURBO_RATE * (p.star === 3 ? 2 : 1) : 0,
      weight: 1,
    });
  }
  out.sort((a, b) => b.base - a.base || SLOT_IDS.indexOf(a.slot) - SLOT_IDS.indexOf(b.slot));
  for (let i = 1; i < out.length; i++) out[i] = { ...out[i], weight: EXTRA_THRUSTER_MULT };
  return out;
}

export function thrustersOf(build: PartView): ThrusterEntry[] {
  return thrustersFromParts(installedParts(build), crownMult(build));
}

/** Thrust in newtons at time `t` seconds of charge and the given overclock. */
export function thrustAt(thrusters: readonly ThrusterEntry[], overclock: number, t: number): number {
  let sum = 0;
  for (let i = 0; i < thrusters.length; i++) {
    const th = thrusters[i];
    sum += th.base * th.weight * (1 + Math.min(th.growth * t, TURBO_GROWTH_CAP));
  }
  return BASE_THRUST + sum * overclock;
}

export interface BuildStats {
  readonly chassis: ChassisSpec;
  /** kg, star adjusted */
  readonly mass: number;
  /** N at the clamped overclock, full ramp, t = 0 */
  readonly thrust: number;
  /** Outgoing impact multiplier */
  readonly power: number;
  /** Chassis + parts durability */
  readonly maxHp: number;
  readonly chassisHp: number;
  readonly partHp: number;
  readonly partCount: number;
  /** Sum of star levels */
  readonly starTotal: number;
  readonly thrusters: readonly ThrusterEntry[];
  readonly crownMult: number;
  readonly overclock: number;
}

export function computeBuildStats(build: MachineBuild): BuildStats {
  const chassis = CHASSIS_SPECS[build.chassis] ?? CHASSIS_SPECS.standard;
  const crown = crownMult(build);
  const parts = installedParts(build);
  let mass = chassis.mass;
  let power = 1;
  let partHp = 0;
  let starTotal = 0;
  for (const p of parts) {
    mass += partMass(p.id, p.star);
    power += partPower(p.id, p.star) - 1;
    partHp += partMaxHp(p.id, p.star) * crown;
    starTotal += p.star;
  }
  const overclock = clampOverclock(build.overclock);
  const thrusters = thrustersOf(build);
  return {
    chassis,
    mass,
    thrust: thrustAt(thrusters, overclock, 0),
    power,
    maxHp: chassis.hp + partHp,
    chassisHp: chassis.hp,
    partHp,
    partCount: parts.length,
    starTotal,
    thrusters,
    crownMult: crown,
    overclock,
  };
}

/**
 * Where a conveyor part lands when tapped: its home slot, else the first free
 * unlocked one. Returns null when every unlocked slot is taken.
 */
export function suggestSlot(
  loadout: Loadout,
  part: PartId,
  unlocked: readonly SlotId[] = SLOT_IDS,
): SlotId | null {
  const home = PART_SPECS[part].slot;
  if (!loadout[home] && unlocked.includes(home)) return home;
  for (const slot of SLOT_IDS) {
    if (!loadout[slot] && unlocked.includes(slot)) return slot;
  }
  return null;
}

/** Convenience builder for tests, seeds and the cloud endpoint. */
export function makeBuild(
  loadout: Loadout,
  options: Partial<Pick<MachineBuild, 'chassis' | 'stars' | 'overclock'>> = {},
): MachineBuild {
  return {
    chassis: options.chassis ?? 'standard',
    loadout: { ...loadout },
    stars: { ...(options.stars ?? {}) },
    overclock: options.overclock ?? OVERCLOCK_MIN,
  };
}
