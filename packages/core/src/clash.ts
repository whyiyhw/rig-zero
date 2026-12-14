/**
 * RIG-0 v2 deterministic 2.5D single-track clash solver.
 *
 * Zero-dependency pure TypeScript. Fixed 120 Hz tick plus a seeded PRNG, so the
 * same seed replays bit-for-bit on every machine.
 *
 * World model (2.5D): x = position along the single rail, y = height above the
 * rail, pitch = nose-up angle. z (depth) is integrated only so debris scatter
 * replays identically.
 *
 * The charge phase runs through a small set of shared pure functions
 * (`stepChargeKinematics` and its neighbours). The live solver and the LED
 * predictor both call them, which is what makes the predicted first impact
 * equal the real one: it is the same code reading the same numbers.
 */

import {
  BASE_SLOT_IDS,
  PART_IDS,
  SLOT_IDS,
  type AudioTag,
  type BreakCause,
  type CarSnapshot,
  type ChassisId,
  type Clash,
  type ClashConfig,
  type ClashEvent,
  type ClashResult,
  type ClashRun,
  type ClashSnapshot,
  type ClashTarget,
  type DebrisState,
  type MachineBuild,
  type PartId,
  type PartSnapshot,
  type RailSpan,
  type Side,
  type SlotId,
  type StarLevel,
  type TrackMod,
  type WinReason,
} from './clashTypes';
import {
  BASE_THRUST,
  OVERCLOCK_BLUE_MAX,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  OVERCLOCK_RED_MIN,
  OVERCLOCK_YELLOW_MIN,
  PART_SPECS,
  SLOT_OFFSETS,
  TURBO_GROWTH_CAP,
  clampOverclock,
  computeBuildStats,
  hasPerk,
  installedParts,
  partMass,
  partMaxHp,
  partPower,
  starEffectMult,
  thrustersFromParts,
  type BuildStats,
  type ChassisSpec,
  type InstalledPart,
  type ThrusterEntry,
} from './parts';
import {
  JUGGERNAUT_KNOCKBACK_MULT,
  JUGGERNAUT_TERRAIN_MULT,
  MAG_THIEF_MAX_MASS,
  OIL_HEAVY_MASS,
  THERMO_SHRAPNEL_HP,
  TOYBOX_CRIT_BONUS,
  TOYBOX_IMBALANCE_SEC,
  TOYBOX_STACK_BONUS,
  TOYBOX_STACK_CAP,
  TRICKSTER_EFFECT_MULT,
  TRICKSTER_LIFT_THRESHOLD,
  armorDivisor,
  blastBonus,
  synergyOf,
  synergyOfParts,
  tricksterUnderdog,
  type SynergyState,
} from './synergy';

// ---------------------------------------------------------------------------
// Tunables (exported so tests and balance probes read the same numbers)
// ---------------------------------------------------------------------------

export const CLASH_TICK_HZ = 120;
export const CLASH_DT = 1 / CLASH_TICK_HZ;
/** Hard cap before the integrity verdict (6 s of sim time). */
export const CLASH_MAX_TICKS = 720;
/** Flying-debris grace period after the verdict (about 0.6 s). */
export const SETTLE_TICKS = 75;
/** A machine whose centre passes this far from centre, either way, has left the rail. */
export const TRACK_HALF = 5.6;
/** The rail physically ends here; anything beyond falls off. */
export const TRACK_END = 5.9;
export const SPAWN_X = 3.4;
export const CAR_HALF = 0.7;
export const CAR_NOSE_Y = 0.5;
export const CAR_TOP = 0.92;

// ----- track modifiers ------------------------------------------------------
/** `shortTrack`: rail, spawn and out-of-bounds line shrink by this factor (broken-bridge span). */
export const SHORT_TRACK_SCALE = 0.78;
/** `redHeat`: yellow/red shake-off risk is multiplied by this. */
export const REDHEAT_SHAKEOFF_MULT = 1.6;
/** No multiplier may ever push the ignition rattle above this (a part must be able to stay on). */
export const SHAKEOFF_CHANCE_CAP = 0.9;
/** `fastClock`: hard cap on sim ticks (4.5 s instead of the stock 6 s). */
export const FAST_CLOCK_TICKS = 540;

/** Physical span of one clash, re-exported from `clashTypes` for solver callers. */
export type { RailSpan };

const DEFAULT_RAIL: RailSpan = { half: TRACK_HALF, end: TRACK_END, spawn: SPAWN_X };

/** Rail geometry for a track modifier; `undefined` returns the stock 5.6 m half-rail untouched. */
export function railSpanOf(trackMod?: TrackMod): RailSpan {
  if (trackMod !== 'shortTrack') return DEFAULT_RAIL;
  return { half: TRACK_HALF * SHORT_TRACK_SCALE, end: TRACK_END * SHORT_TRACK_SCALE, spawn: SPAWN_X * SHORT_TRACK_SCALE };
}

/** Tick cap before the integrity verdict for a track modifier. */
export function maxTicksOf(trackMod?: TrackMod): number {
  return trackMod === 'fastClock' ? FAST_CLOCK_TICKS : CLASH_MAX_TICKS;
}

const GRAVITY = 12.5;
const THRUST_RAMP_SEC = 0.35;
export const RESTITUTION = 0.5;
/** Thrust cut after a hit so machines separate and ram again instead of grinding. */
export const RATTLE_SEC = 0.36;
/** Rolling resistance (1/s): enough to stop a coasting machine, too small to notice under thrust. */
const ROLL_FRICTION = 0.12;
const BRAKE_FRICTION = 6;
export const HIT_MIN_VREL = 0.6;
export const DMG_PER_JOULE = 0.03;
/** Extra knockback per point of damage taken (m/s per HP, before inverse mass). */
export const STAGGER_K = 1.3;
const PITCH_PER_ACCEL = 0.022;
const PITCH_MAX = 0.26;
const PITCH_K = 90;
const PITCH_C = 7;
const RAIL_HALF_Z = 0.7;
const DESK_Y = -0.35;
const NOSE_HIGH_MARGIN = 0.1;

// ----- overclock zones ------------------------------------------------------
/** Last detent of the yellow zone. */
const OVERCLOCK_YELLOW_MAX = 2;
export const SHAKEOFF_YELLOW: readonly [number, number] = [0.04, 0.24];
export const SHAKEOFF_RED: readonly [number, number] = [0.28, 0.52];
/** Armour-pierce multiplier across the red zone: 1.3x -> 2.1x. */
export const ARMOR_PIERCE_RED: readonly [number, number] = [1.3, 2.1];
/** No combination of pierce sources may send more than this share of a hit straight to the chassis. */
export const PIERCE_CAP = 0.75;
export const CRIT_MULT = 1.5;

// ----- weight ratio ---------------------------------------------------------
export const WEIGHT_RATIO_MIN = 1;
export const WEIGHT_RATIO_MAX = 2.6;
export const WEIGHT_FLOOR_KG = 12;

// ----- lifts ----------------------------------------------------------------
export const LIFT_VY_MAX = 7;
const SPRING_VY = 3.6;
const WEDGE_VY = 3.2;
const SPRING_IMPULSE = 110;
/** Horizontal launch speed of a wedge scoop, before the weight ratio. */
export const WEDGE_LAUNCH_SPEED = 1;
/** A wedge that gets under its foe deflects part of the shove upward, softening its own recoil. */
export const WEDGE_SCOOP_RECOIL = 0.75;
export const SPRING_SLAM_FACTOR = 0.55;
export const SPRING_LV3_SLAM_BONUS = 1.55;
const WEDGE_LV3_DISTANCE_MULT = 1.45;
const LIFT_MIN_VY = 0.5;

// ----- verdicts -------------------------------------------------------------
export const FEATHER_BUFFER_MULT = 0.5;
/** Both machines leaving the rail within this span is a mutual out, decided on integrity. */
export const DOUBLE_OUT_TICKS = 30;

// ----- oil ------------------------------------------------------------------
export const OIL_DURATION_SEC = 2.6;
/** Slick span relative to the enemy's nose, forward positive. */
export const OIL_ZONE_FROM = -0.4;
export const OIL_ZONE_TO = 1.6;
export const OIL_THRUST_MULT = 0.18;
/** Grip loss factor on the `oilFloor` track modifier for non-crawler chassis. */
export const OIL_FLOOR_SLIP_FACTOR = 0.35;
/** Resistances can at most halve a terrain slowdown: juggernaut and crawler never stack into immunity. */
export const TERRAIN_MULT_FLOOR = 0.5;
const OIL_BURN_DPS = 9;
const OIL_BURN_SEC = 1.5;

// ----- parts ----------------------------------------------------------------
export const TOASTER_LEAK_MULT = 0.65;
const TOASTER_RIDE = 0.2;
export const CHRONO_SELF_STAGGER_MULT = 0.5;
const CHRONO_FOE_STAGGER_MULT = 1.5;
export const CHRONO_SAVE_HP = 18;
export const SCREAM_COOLDOWN_SEC = 0.25;
export const SCREAM_STEP = 0.2;
export const SCREAM_CAP = 0.8;
export const SCREAM_KNOCK_M = 0.35;
const SCREAM_KNOCK_SEC = 0.25;
export const REFLECT_BASE = 0.5;
export const REFLECT_LV3 = 0.75;
export const REFLECT_CAP = 1.4;
export const REFLECT_SELF_DR = 0.3;
export const MAG_THIEF_FULL_THRUST = 90;
export const MAG_THIEF_THRUST_SEC = 2.5;
/** Slot priority for a theft. `core` is deliberately absent. */
export const MAG_THIEF_PRIORITY: readonly SlotId[] = ['back', 'top', 'front', 'ext_front', 'ext_rear'];
export const MAGNET_RANGE = 2.4;
export const MAGNET_MAX_MASS = 12;
export const MAGNET_LV3_MAX_MASS = 17;
export const GAS_MISSILE_HP = 26;
export const GAS_LV3_KICK = 2.2;
export const BUZZSAW_SEGMENTS = 3;
export const BUZZSAW_SEGMENT_DMG = 10;
export const BUZZSAW_ARMOR_BONUS = 1.6;
export const BUZZSAW_LV3_HEAL = 18;
export const GRAPPLE_RANGE = 2.6;
const GRAPPLE_PULL = 60;
export const GRAPPLE_CUT_SEC = 0.25;
const GRAPPLE_DRAG_SEC = 0.9;
const GRAPPLE_DRAG_ACC = 5;
const GRAPPLE_DIP = 1.6;
export const GRAPPLE_LV3_RIP = 24;
export const MICROWAVE_PIERCE_PER_STEP = 0.1;
const MICROWAVE_STEP_OC = 0.1;
export const MICROWAVE_STALL_SEC = 0.5;
const ROCKET_BURN_DPS = 9;
const ROCKET_BURN_SEC = 1.5;
const NITRO_TRIGGER_SEC = 0.15;
const NITRO_BRAKE_TICKS = 9;
const NITRO_BURST = 1.6;
export const NITRO_LV3_FREEZE_SEC = 0.5;
export const OVEREXTEND_MIN_VREL = 9;
export const OVEREXTEND_SEC = 0.5;
const OVEREXTEND_VULN = 1.25;
const WARP_PULSE_SEC = 0.35;
const WARP_KICK = 2.2;
const WARP_LV3_RECOIL = 0.5;
const FIREWORK_PULSE_FIRST_SEC = 0.2;
const FIREWORK_PULSE_EVERY_SEC = 0.5;
const FIREWORK_KICK = 0.4;
export const FIREWORK_CRACKERS = 3;
export const FIREWORK_LV3_CRACKERS = 6;
const FIREWORK_CRACKER_DMG = 5;
export const WELDER_PERIOD_SEC = 1;
export const WELDER_CHASSIS_HP = 4;
export const WELDER_PART_HP = 4;
export const WELDER_DR = 0.08;
export const WELD_PLATE_ABSORB = 0.35;
export const HAMMER_KNOCK_MULT = 1.5;
export const HAMMER_SELF_RECOIL = 0.6;
export const HAMMER_LV3_STALL_SEC = 0.45;
const HAMMER_TILT = 3;
const WEDGE_SELF_STAGGER_MULT = 0.5;
const TOYBOX_IMBALANCE_GRIP = 0.5;
const DEATH_BLAST_RAW = 400;
export const BOMB_MULT = 1.45;
const BLAST_RADIUS = 2.8;
const BLAST_KICK = 45;
export const DUCK_CRIT_CHANCE = 0.4;
export const DUCK_LV3_CRIT_CHANCE = 0.65;
export const CROWN_PROC_MULT = 1.18;
const CRIT_CHANCE_CAP = 0.95;

// ----- dummy wall -----------------------------------------------------------
export const WALL_COLUMNS = 3;
export const WALL_ROWS = 6;
export const WALL_BLOCK_COUNT = WALL_COLUMNS * WALL_ROWS;
export const BLOCK_MASS = 1.6;
const BLOCK_W = 0.6;
const BLOCK_H = 0.42;
const WALL_X0 = 2.7;
const WALL_COL_GAP = 0.64;
/** Near face of the dummy wall's last column: a machine whose nose reaches it has broken through. */
const WALL_BRAKE_X = WALL_X0 + (WALL_COLUMNS - 1) * WALL_COL_GAP - BLOCK_W / 2;

function wallFrontX(): number {
  return WALL_X0 - BLOCK_W / 2;
}

export interface WallBlockLayout {
  readonly id: number;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
}

/** Static grid of the 18 dummy blocks; column 0 is the face the player hits first. */
export function wallLayout(): WallBlockLayout[] {
  const out: WallBlockLayout[] = [];
  let id = 0;
  for (let col = 0; col < WALL_COLUMNS; col++) {
    for (let row = 0; row < WALL_ROWS; row++) {
      out.push({ id, col, row, x: WALL_X0 + col * WALL_COL_GAP, y: BLOCK_H / 2 + row * BLOCK_H });
      id++;
    }
  }
  return out;
}

function normalizeAngle(a: number): number {
  const m = a % (Math.PI * 2);
  return m > Math.PI ? m - Math.PI * 2 : m < -Math.PI ? m + Math.PI * 2 : m;
}

function groundHeight(x: number, z: number, railEnd: number = TRACK_END): number {
  return Math.abs(x) <= railEnd && Math.abs(z) <= RAIL_HALF_Z ? 0 : DESK_Y;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------

export interface ClashRng {
  next(): number;
  range(min: number, max: number): number;
  int(minInclusive: number, maxExclusive: number): number;
}

export function createClashRng(seed: number): ClashRng {
  let state = (seed | 0) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range(min, max) {
      return min + (max - min) * next();
    },
    int(minInclusive, maxExclusive) {
      return minInclusive + Math.floor(next() * (maxExclusive - minInclusive));
    },
  };
}

// ---------------------------------------------------------------------------
// Overclock risk model
// ---------------------------------------------------------------------------

export type OverclockZone = 'blue' | 'yellow' | 'red';

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * Math.min(1, Math.max(0, t));
}

/** Blue 1.00x-1.40x, yellow 1.45x-2.00x, supercritical red 2.05x-2.55x. */
export function overclockZone(oc: number): OverclockZone {
  const v = clampOverclock(oc);
  if (v < OVERCLOCK_YELLOW_MIN) return 'blue';
  if (v < OVERCLOCK_RED_MIN) return 'yellow';
  return 'red';
}

export function isRedZone(oc: number): boolean {
  return overclockZone(oc) === 'red';
}

/** 0 at 1.00x, 1 at 2.55x: the reading shown on the heat gauge. */
export function overclockHeat(oc: number): number {
  return (clampOverclock(oc) - OVERCLOCK_MIN) / (OVERCLOCK_MAX - OVERCLOCK_MIN);
}

/** Blue zone 0%, yellow 4% -> 24%, red 28% -> 52%. `mult` serves track modifiers (`redHeat`). */
export function shakeOffChance(oc: number, mult = 1): number {
  const v = clampOverclock(oc);
  const base = ((): number => {
    if (v < OVERCLOCK_YELLOW_MIN) return 0;
    if (v < OVERCLOCK_RED_MIN) {
      return lerp(SHAKEOFF_YELLOW[0], SHAKEOFF_YELLOW[1], (v - OVERCLOCK_YELLOW_MIN) / (OVERCLOCK_YELLOW_MAX - OVERCLOCK_YELLOW_MIN));
    }
    return lerp(SHAKEOFF_RED[0], SHAKEOFF_RED[1], (v - OVERCLOCK_RED_MIN) / (OVERCLOCK_MAX - OVERCLOCK_RED_MIN));
  })();
  return base <= 0 || mult === 1 ? base : Math.min(SHAKEOFF_CHANCE_CAP, base * mult);
}

/** Shake-off multiplier a track modifier applies to the ignition rattle. */
export function shakeOffMultOf(trackMod?: TrackMod): number {
  return trackMod === 'redHeat' ? REDHEAT_SHAKEOFF_MULT : 1;
}

/** Armour-pierce multiplier: 1 below the red zone, then 1.3x at 2.05x up to 2.1x at 2.55x. */
export function armorPierceMult(oc: number): number {
  const v = clampOverclock(oc);
  if (v < OVERCLOCK_RED_MIN) return 1;
  return lerp(ARMOR_PIERCE_RED[0], ARMOR_PIERCE_RED[1], (v - OVERCLOCK_RED_MIN) / (OVERCLOCK_MAX - OVERCLOCK_RED_MIN));
}

/** Share of impact damage that skips the front line and lands on the chassis. */
export function armorPierceFraction(oc: number): number {
  const m = armorPierceMult(oc);
  return m <= 1 ? 0 : 1 - 1 / m;
}

/** microwave_core: +10% pierce for every 0.1x above the end of the blue zone. */
export function microwavePierce(oc: number): number {
  const v = clampOverclock(oc);
  return v <= OVERCLOCK_BLUE_MAX ? 0 : ((v - OVERCLOCK_BLUE_MAX) / MICROWAVE_STEP_OC) * MICROWAVE_PIERCE_PER_STEP;
}

/**
 * Quality-feedback ratio: how much heavier the foe is than this machine, on a
 * 12 kg floor so featherweights are not punished twice.
 */
export function weightRatio(selfMass: number, foeMass: number): number {
  return Math.min(WEIGHT_RATIO_MAX, Math.max(WEIGHT_RATIO_MIN, foeMass / Math.max(WEIGHT_FLOOR_KG, selfMass)));
}

// ---------------------------------------------------------------------------
// Shared charge kinematics: the live solver AND the predictor call these
// ---------------------------------------------------------------------------

export interface PulseKick {
  /** Tick the kick fires. */
  readonly at: number;
  /** m/s added along the charging direction. */
  readonly kick: number;
  readonly slot: SlotId;
  readonly id: PartId;
}

export interface NitroState {
  /** 0 = armed, 1 = braking, 2 = burst done. */
  phase: 0 | 1 | 2;
  until: number;
  burst: number;
}

/**
 * Minimal motion state of a charging machine. The solver's car extends it, the
 * predictor builds bare ones, and every approach-phase rule below is written
 * against this shape only.
 */
export interface ChargeBody {
  tick: number;
  /** +1 charges toward +x, -1 toward -x. */
  dir: number;
  x: number;
  vx: number;
  mass: number;
  power: number;
  overclock: number;
  chassisMass: number;
  capturedMass: number;
  /** Parts still bolted on, in slot order. */
  installed: readonly InstalledPart[];
  /** Lv.3 crown_beacon multiplier carried by this machine. */
  crown: number;
  thrusters: readonly ThrusterEntry[];
  pulses: readonly PulseKick[];
  pulseIdx: number;
  thrustUtil: number;
  /** Multiplier on rolling drag and slick slowdown. */
  terrain: number;
  readonly chassisId: ChassisId;
  /** Thrust multiplier for this tick: 1 = dry treads. */
  grip: number;
  thrustCut: number;
  thrustNow: number;
  nitro: NitroState | null;
  fadeMult: number;
  fadeUntil: number;
  bonusThrust: number;
  bonusUntil: number;
  magnetLimit: number;
  magnetDone: boolean;
  frontId: PartId | null;
  frontSlot: SlotId | null;
  frontMass: number;
  grapple: boolean;
  grappleArmed: boolean;
  grappleDragUntil: number;
  imbalanceUntil: number;
  slipping: boolean;
  wasSlipping: boolean;
  /** False once airborne, out or destroyed: no approach-phase interactions. */
  engaged: boolean;
}

/** Scheduled velocity kicks: warp_thruster fires once at 0.35 s, firework pulses every 0.5 s. */
export function pulsesOf(list: readonly InstalledPart[], crown: number): PulseKick[] {
  const out: PulseKick[] = [];
  for (const p of list) {
    const mult = starEffectMult(p.star) * crown;
    if (p.id === 'warp_thruster') {
      out.push({ at: Math.round(WARP_PULSE_SEC * CLASH_TICK_HZ), kick: WARP_KICK * mult, slot: p.slot, id: p.id });
    } else if (p.id === 'firework') {
      const every = Math.round(FIREWORK_PULSE_EVERY_SEC * CLASH_TICK_HZ);
      for (let at = Math.round(FIREWORK_PULSE_FIRST_SEC * CLASH_TICK_HZ); at <= CLASH_MAX_TICKS; at += every) {
        out.push({ at, kick: FIREWORK_KICK * mult, slot: p.slot, id: p.id });
      }
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out;
}

/**
 * Re-derives every mass, thrust and feature value from the parts currently
 * bolted on. Called on build, after a part is lost, and after a theft.
 */
export function refreshCharge(b: ChargeBody): void {
  const list = b.installed;
  b.thrusters = thrustersFromParts(list, b.crown);
  b.pulses = pulsesOf(list, b.crown);
  b.pulseIdx = 0;
  while (b.pulseIdx < b.pulses.length && b.pulses[b.pulseIdx].at <= b.tick) b.pulseIdx++;
  let mass = b.chassisMass + b.capturedMass;
  let power = 1;
  for (const p of list) {
    mass += partMass(p.id, p.star);
    power += partPower(p.id, p.star) - 1;
  }
  b.mass = mass;
  b.power = power;
  const magnet = list.find((p) => p.id === 'magnet');
  b.magnetLimit = magnet ? (magnet.star === 3 ? MAGNET_LV3_MAX_MASS : MAGNET_MAX_MASS) : 0;
  const front = list.find((p) => p.slot === 'front') ?? list.find((p) => p.slot === 'ext_front');
  b.frontId = front ? front.id : null;
  b.frontSlot = front ? front.slot : null;
  b.frontMass = front ? partMass(front.id, front.star) : 0;
  b.grapple = list.some((p) => p.id === 'suction_grapple');
  if (b.nitro !== null && !list.some((p) => p.id === 'nitro_brake')) b.nitro = null;
}

/** Build the charge state of a machine sitting still at `x`. */
export function makeChargeBody(build: MachineBuild, stats: BuildStats, dir: number, x: number): ChargeBody {
  const list = installedParts(build);
  const b: ChargeBody = {
    tick: 0,
    dir,
    x,
    vx: 0,
    mass: stats.mass,
    power: stats.power,
    overclock: stats.overclock,
    chassisMass: stats.chassis.mass,
    capturedMass: 0,
    installed: list,
    crown: stats.crownMult,
    thrusters: [],
    pulses: [],
    pulseIdx: 0,
    thrustUtil: stats.chassis.thrustUtil,
    terrain: terrainOf(stats.chassis.terrainMult, synergyOf(build).level.juggernaut >= 2),
    chassisId: stats.chassis.id,
    grip: 1,
    thrustCut: 0,
    thrustNow: 0,
    nitro: list.some((p) => p.id === 'nitro_brake') ? { phase: 0, until: 0, burst: NITRO_BURST * stats.crownMult } : null,
    fadeMult: 1,
    fadeUntil: -1,
    bonusThrust: 0,
    bonusUntil: -1,
    magnetLimit: 0,
    magnetDone: false,
    frontId: null,
    frontSlot: null,
    frontMass: 0,
    grapple: false,
    grappleArmed: list.some((p) => p.id === 'suction_grapple'),
    grappleDragUntil: -1,
    imbalanceUntil: -1,
    slipping: false,
    wasSlipping: false,
    engaged: true,
  };
  refreshCharge(b);
  return b;
}

/** Rolling-drag and slick multiplier: chassis trait times the juggernaut perk, never below the floor. */
export function terrainOf(chassisMult: number, juggernautPerk: boolean): number {
  return Math.max(TERRAIN_MULT_FLOOR, chassisMult * (juggernautPerk ? JUGGERNAUT_TERRAIN_MULT : 1));
}

function tickChargeTimers(b: ChargeBody): void {
  if (b.thrustCut > 0) b.thrustCut = Math.max(0, b.thrustCut - CLASH_DT);
}

/**
 * One tick of powered charge: ignition ramp, thrust over mass, rolling drag,
 * scheduled velocity kicks, nitro brake-then-burst, then position.
 */
export function stepChargeKinematics(b: ChargeBody, tick: number): void {
  const t = tick * CLASH_DT;
  const ramp = Math.min(1, t / THRUST_RAMP_SEC);
  const nitro = b.nitro;
  if (nitro !== null && nitro.phase === 1) {
    b.thrustNow = 0;
    b.vx -= b.vx * BRAKE_FRICTION * CLASH_DT;
    if (tick >= nitro.until) {
      nitro.phase = 2;
      b.vx += b.dir * nitro.burst;
    }
  } else {
    let sum = 0;
    for (let i = 0; i < b.thrusters.length; i++) {
      const th = b.thrusters[i];
      sum += th.base * th.weight * (1 + Math.min(th.growth * t, TURBO_GROWTH_CAP));
    }
    if (tick <= b.bonusUntil) sum += b.bonusThrust;
    let thrust = (BASE_THRUST + sum * b.overclock) * ramp * b.grip * b.thrustUtil;
    if (tick <= b.fadeUntil) thrust *= b.fadeMult;
    b.thrustNow = thrust;
    b.vx -= b.vx * ROLL_FRICTION * b.terrain * CLASH_DT;
    b.vx += ((b.dir * thrust) / b.mass) * CLASH_DT;
  }
  while (b.pulseIdx < b.pulses.length && b.pulses[b.pulseIdx].at <= tick) {
    b.vx += b.dir * b.pulses[b.pulseIdx].kick;
    b.pulseIdx++;
  }
  b.x += b.vx * CLASH_DT;
}

/** Ground motion for one tick: powered charge, or a coast while the engine is cut or braking. */
export function stepGroundMotion(b: ChargeBody, tick: number, braking: boolean): void {
  if (!braking && b.thrustCut <= 0) {
    stepChargeKinematics(b, tick);
    return;
  }
  b.thrustNow = 0;
  b.vx -= b.vx * (braking ? BRAKE_FRICTION : ROLL_FRICTION) * b.terrain * CLASH_DT;
  b.x += b.vx * CLASH_DT;
}

// ---------------------------------------------------------------------------
// Shared pre-contact rules
// ---------------------------------------------------------------------------

export interface OilZoneState {
  readonly owner: Side;
  readonly x0: number;
  readonly x1: number;
  /** Last tick the slick is still wet. */
  readonly until: number;
  lit: boolean;
}

/** Slick duration in ticks; the trickster two-piece bonus stretches it by 25%. */
export function oilDurationTicks(trickster: boolean): number {
  return Math.round(OIL_DURATION_SEC * (trickster ? TRICKSTER_EFFECT_MULT : 1) * CLASH_TICK_HZ);
}

/**
 * Last tick a slick laid at ignition is still wet. It is sprayed on tick 1 and
 * stays for exactly its duration, so the two values coincide.
 */
function oilZoneUntil(trickster: boolean): number {
  return oilDurationTicks(trickster);
}

/**
 * The slick a sprayer lays in the enemy's half of the rail, mirrored by the
 * sprayer's direction: from 1.6 m ahead of the enemy's nose to 0.4 m behind it.
 */
export function oilZoneFor(sprayerDir: number, owner: Side, until: number, spawnX: number = SPAWN_X): OilZoneState {
  const enemyNose = sprayerDir * (spawnX - CAR_HALF);
  const ahead = enemyNose - sprayerDir * OIL_ZONE_TO;
  const behind = enemyNose - sprayerDir * OIL_ZONE_FROM;
  return { owner, x0: Math.min(ahead, behind), x1: Math.max(ahead, behind), until, lit: false };
}

function oilZonesOf(side: Side, dir: number, build: MachineBuild, spawnX: number = SPAWN_X): OilZoneState[] {
  if (!installedParts(build).some((p) => p.id === 'oil_sprayer')) return [];
  return [oilZoneFor(dir, side, oilZoneUntil(synergyOf(build).level.trickster >= 1), spawnX)];
}

type ApproachNote =
  | { readonly kind: 'oil_slip'; readonly car: Side }
  | { readonly kind: 'magnet_yank'; readonly car: Side; readonly part: PartId; readonly slot: SlotId }
  | { readonly kind: 'grapple'; readonly car: Side };

function applyGrip(b: ChargeBody, side: Side, zones: readonly OilZoneState[], notes: ApproachNote[] | null, trackMod?: TrackMod): void {
  b.grip = 1;
  b.slipping = false;
  if (trackMod === 'oilFloor' && b.chassisId !== 'crawler') {
    b.grip *= 1 - OIL_FLOOR_SLIP_FACTOR * b.terrain;
  }
  for (const zone of zones) {
    if (zone.owner === side || b.tick > zone.until) continue;
    if (b.x < zone.x0 || b.x > zone.x1) continue;
    // Light machines keep their grip. Heavy ones slip, and the heavy
    // synergies only halve the loss: never a full immunity.
    if (b.mass <= OIL_HEAVY_MASS) continue;
    b.grip *= 1 - (1 - OIL_THRUST_MULT) * b.terrain;
    b.slipping = true;
  }
  if (b.slipping && !b.wasSlipping && notes !== null) notes.push({ kind: 'oil_slip', car: side });
  b.wasSlipping = b.slipping;
  if (b.tick <= b.imbalanceUntil) b.grip *= TOYBOX_IMBALANCE_GRIP;
}

function applyMagnet(car: ChargeBody, carSide: Side, opp: ChargeBody, gap: number, notes: ApproachNote[] | null): void {
  if (car.magnetLimit <= 0 || car.magnetDone) return;
  if (gap > MAGNET_RANGE || gap < -0.2) return;
  const slot = opp.frontSlot;
  const part = opp.frontId;
  if (slot === null || part === null || opp.frontMass <= 0 || opp.frontMass > car.magnetLimit) return;
  car.magnetDone = true;
  car.capturedMass += opp.frontMass;
  opp.installed = opp.installed.filter((p) => p.slot !== slot);
  refreshCharge(opp);
  refreshCharge(car);
  if (notes) notes.push({ kind: 'magnet_yank', car: carSide, part, slot });
}

function applyGrapple(car: ChargeBody, carSide: Side, opp: ChargeBody, gap: number, notes: ApproachNote[] | null): void {
  if (!car.grapple) return;
  const tick = car.tick;
  if (car.grappleArmed && gap <= GRAPPLE_RANGE) {
    car.grappleArmed = false;
    // The rope reels the foe in and interrupts its drive; the winch braces against the rail.
    opp.vx += (opp.dir * GRAPPLE_PULL) / opp.mass;
    opp.thrustCut = Math.max(opp.thrustCut, GRAPPLE_CUT_SEC);
    car.grappleDragUntil = tick + Math.round(GRAPPLE_DRAG_SEC * CLASH_TICK_HZ);
    if (notes) notes.push({ kind: 'grapple', car: carSide });
  }
  // After the yank the cable stays taut: the foe cannot back out of reach.
  if (tick <= car.grappleDragUntil && gap > 0 && gap <= GRAPPLE_RANGE) {
    opp.vx += opp.dir * GRAPPLE_DRAG_ACC * (1 - gap / GRAPPLE_RANGE) * CLASH_DT;
  }
}

function applyNitro(b: ChargeBody, gap: number, closing: number): void {
  const n = b.nitro;
  if (n === null || n.phase !== 0) return;
  if (gap / Math.max(closing, 1e-6) <= NITRO_TRIGGER_SEC) {
    n.phase = 1;
    n.until = b.tick + NITRO_BRAKE_TICKS;
  }
}

/** Pre-contact rules for a pair, in the exact order the solver runs them. */
function approachTick(p: ChargeBody, e: ChargeBody, zones: readonly OilZoneState[], notes: ApproachNote[] | null, trackMod?: TrackMod): void {
  tickChargeTimers(p);
  tickChargeTimers(e);
  applyGrip(p, 'player', zones, notes, trackMod);
  applyGrip(e, 'enemy', zones, notes, trackMod);
  const gap = e.x - CAR_HALF - (p.x + CAR_HALF);
  if (gap > 0 && p.engaged && e.engaged) {
    applyMagnet(p, 'player', e, gap, notes);
    applyMagnet(e, 'enemy', p, gap, notes);
    applyGrapple(p, 'player', e, gap, notes);
    applyGrapple(e, 'enemy', p, gap, notes);
    const closing = p.vx - e.vx;
    if (closing > 0) {
      applyNitro(p, gap, closing);
      applyNitro(e, gap, closing);
    }
  }
}

export interface ContactCheck {
  readonly kind: 'none' | 'rest' | 'hit';
  readonly vRel: number;
  readonly mu: number;
}

const NO_CONTACT: ContactCheck = { kind: 'none', vRel: 0, mu: 0 };

/**
 * Splits an overlap by inverse mass so the lighter machine yields more and the
 * two can never pass through each other, then reports how this tick stands:
 * no overlap, a resting contact, or a real closing hit.
 */
export function separateAndCheck(p: ChargeBody, e: ChargeBody): ContactCheck {
  const gap = e.x - CAR_HALF - (p.x + CAR_HALF);
  if (gap > 0) return NO_CONTACT;
  const pen = -gap;
  const total = p.mass + e.mass;
  p.x -= pen * (e.mass / total);
  e.x += pen * (p.mass / total);
  const vRel = p.vx - e.vx;
  if (vRel <= 0) return { kind: 'rest', vRel, mu: 0 };
  const mu = (p.mass * e.mass) / total;
  if (vRel < HIT_MIN_VREL) {
    const j = mu * vRel;
    p.vx -= j / p.mass;
    e.vx += j / e.mass;
    return { kind: 'rest', mu, vRel };
  }
  return { kind: 'hit', vRel, mu };
}

// ---------------------------------------------------------------------------
// Predictor
// ---------------------------------------------------------------------------

/**
 * Forward-integrates the charge phase only (no RNG, no parts breaking) and
 * returns the delivered energy of the first impact in joules: raw closing
 * energy x player power. The live solver runs the same functions on the same
 * numbers, so this is exactly what the first hit event will report.
 */
export function predictImpactEnergy(player: MachineBuild, target: ClashTarget, trackMod?: TrackMod): number {
  const stats = computeBuildStats(player);
  const rail = railSpanOf(trackMod);
  const maxTicks = maxTicksOf(trackMod);
  const p = makeChargeBody(player, stats, 1, -rail.spawn);

  if (target.kind === 'wall') {
    const front = wallFrontX();
    for (let tick = 1; tick <= maxTicks; tick++) {
      p.tick = tick;
      tickChargeTimers(p);
      applyGrip(p, 'player', [], null, trackMod);
      applyNitro(p, front - (p.x + CAR_HALF), p.vx);
      stepGroundMotion(p, tick, false);
      if (p.x + CAR_HALF >= front) break;
    }
    return 0.5 * p.mass * p.vx * p.vx * stats.power;
  }

  const e = makeChargeBody(target.build, computeBuildStats(target.build), -1, rail.spawn);
  const zones = [...oilZonesOf('player', 1, player, rail.spawn), ...oilZonesOf('enemy', -1, target.build, rail.spawn)];
  for (let tick = 1; tick <= maxTicks; tick++) {
    p.tick = tick;
    e.tick = tick;
    approachTick(p, e, zones, null, trackMod);
    stepGroundMotion(p, tick, false);
    stepGroundMotion(e, tick, false);
    const contact = separateAndCheck(p, e);
    if (contact.kind === 'hit') return 0.5 * contact.mu * contact.vRel * contact.vRel * stats.power;
    if (Math.abs(p.x) > rail.half || Math.abs(e.x) > rail.half) return 0;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Solver internals
// ---------------------------------------------------------------------------

export type HitLine = 'mid' | 'high' | 'over';

/** Nose-to-tail grind: every slot in turn, then the chassis. */
const ROUTE_MID: readonly SlotId[] = SLOT_IDS;
/** A high hit lands on the roof first. */
const ROUTE_HIGH: readonly SlotId[] = ['top', 'ext_rear', 'ext_front', 'front', 'back', 'core'];
/** toaster_eject rides above the front line: it never touches `front` / `ext_front`. */
const ROUTE_OVER: readonly SlotId[] = ['top', 'core', 'back', 'ext_rear'];

function isFrontLine(slot: SlotId): boolean {
  return slot === 'front' || slot === 'ext_front';
}

interface PartRuntime {
  readonly id: PartId;
  readonly star: StarLevel;
  readonly maxHp: number;
  hp: number;
}

interface CarSim extends ChargeBody {
  readonly side: Side;
  readonly name: string;
  readonly chassis: ChassisSpec;
  readonly chassisHp: number;
  readonly maxHp: number;
  /** Slots this machine can bolt a stolen part onto. */
  readonly installSlots: readonly SlotId[];
  y: number;
  vy: number;
  pitch: number;
  omega: number;
  hp: number;
  /** Punched through the dummy wall: engine off and braking for the rest of the round. */
  braked: boolean;
  launched: boolean;
  slamArmed: boolean;
  slamDamage: number;
  slamJoules: number;
  destroyed: boolean;
  out: boolean;
  outTick: number;
  hitFlash: number;
  parts: Partial<Record<SlotId, PartRuntime>>;
  /** Opponent parts ripped away by a magnet: mass only. */
  readonly captured: InstalledPart[];
  syn: SynergyState;
  burnDps: number;
  burnUntil: number;
  weldPlate: boolean;
  toastBlock: number;
  /** Set at build time by a Lv.3 chrono_watch and spent once; it outlives the part. */
  saveArmed: boolean;
  saveUsed: boolean;
  screamReadyTick: number;
  screamBonus: number;
  stacks: number;
  overextendUntil: number;
  hitsDealt: number;
  lastRaw: number;
}

interface BlockSim {
  readonly id: number;
  readonly col: number;
  readonly row: number;
  x: number;
  y: number;
  alive: boolean;
  falling: boolean;
  vx: number;
  vy: number;
  tilt: number;
}

interface DamageOpts {
  readonly pierce: number;
  readonly cause: BreakCause;
  /** False for reflected damage: it never benefits from "damage taken" reducers. */
  readonly taken: boolean;
  /** An impact hit: counts as an independent hit event and respects hit-only modifiers. */
  readonly impact: boolean;
  /** Ignores the welder's shield (Lv.3 firework crackers). */
  readonly breakShield: boolean;
}

/**
 * Crit chance of a machine: the duck's base, plus the toybox two-piece bonus,
 * widened by a crown. Capped so a proc is never a certainty.
 */
export function critChanceOf(syn: SynergyState, duckStar: 0 | StarLevel, crown: boolean): number {
  let chance = duckStar === 3 ? DUCK_LV3_CRIT_CHANCE : duckStar > 0 ? DUCK_CRIT_CHANCE : 0;
  if (syn.level.toybox >= 1) chance += TOYBOX_CRIT_BONUS;
  if (crown) chance *= CROWN_PROC_MULT;
  return Math.min(CRIT_CHANCE_CAP, chance);
}

function installedFromParts(parts: Partial<Record<SlotId, PartRuntime>>): InstalledPart[] {
  const out: InstalledPart[] = [];
  for (const slot of SLOT_IDS) {
    const pr = parts[slot];
    if (pr) out.push({ slot, id: pr.id, star: pr.star });
  }
  return out;
}

class ClashSolver {
  readonly target: ClashTarget;
  private readonly trackMod?: TrackMod;
  /** Rail geometry this clash runs on (`shortTrack` shrinks it, everything else uses the stock rail). */
  private readonly rail: RailSpan;
  /** Hard cap before the integrity verdict for this clash. */
  private readonly maxTicks: number;
  private readonly rng: ClashRng;
  private tickCount = 0;
  private finished = false;
  private winner: Side | null = null;
  private reason: WinReason | null = null;
  private decideTick = 0;
  private settleUntil = 0;
  private combo = 0;
  private totalEnergy = 0;
  private maxHitEnergy = 0;
  private maxCombo = 0;
  private blocksBroken = 0;
  private nextDebrisId = 1;
  private firstHitDone = false;
  private readonly debris: DebrisState[] = [];
  private readonly blocks: BlockSim[] = [];
  private readonly oil: OilZoneState[] = [];
  private readonly player: CarSim;
  private readonly enemy: CarSim | null;
  private cache: ClashSnapshot | null = null;

  constructor(cfg: ClashConfig) {
    this.target = cfg.target;
    this.trackMod = cfg.trackMod;
    this.rail = railSpanOf(cfg.trackMod);
    this.maxTicks = maxTicksOf(cfg.trackMod);
    this.rng = createClashRng(cfg.seed);
    this.player = this.createCar('player', cfg.player, 'UNIT-0');
    this.enemy = cfg.target.kind === 'ghost' ? this.createCar('enemy', cfg.target.build, cfg.target.name) : null;
    if (cfg.target.kind === 'wall') {
      for (const b of wallLayout()) {
        this.blocks.push({ ...b, alive: true, falling: false, vx: 0, vy: 0, tilt: 0 });
      }
    }
  }

  // ----- lifecycle ---------------------------------------------------------

  step(): ClashEvent[] {
    if (this.finished) return [];
    this.cache = null;
    const ev: ClashEvent[] = [];
    this.tickCount++;
    if (this.tickCount === 1) this.onLaunch(ev);

    this.tickTimers(this.player, ev);
    if (this.enemy) this.tickTimers(this.enemy, ev);
    this.preContact(ev);
    this.integrateCar(this.player, ev);
    if (this.enemy) this.integrateCar(this.enemy, ev);
    this.updateDebris();

    if (this.enemy) this.resolveContact(ev);
    else this.updateWall(ev);

    this.enforceOrder();
    this.checkBounds(ev);
    this.settleVerdict(ev);
    this.checkTimeout(ev);

    if (this.winner !== null && this.tickCount >= this.settleUntil) this.finished = true;
    return ev;
  }

  isDone(): boolean {
    return this.finished;
  }

  getResult(): ClashResult | null {
    if (this.winner === null || this.reason === null) return null;
    return {
      winner: this.winner,
      reason: this.reason,
      decideTick: this.decideTick,
      endTick: this.finished ? this.tickCount : this.settleUntil,
      blocksBroken: this.blocksBroken,
      maxHitEnergy: this.maxHitEnergy,
      totalEnergy: this.totalEnergy,
      maxCombo: this.maxCombo,
    };
  }

  getSnapshot(): ClashSnapshot {
    if (this.cache) return this.cache;
    const snap: ClashSnapshot = {
      tick: this.tickCount,
      time: this.tickCount * CLASH_DT,
      player: this.snapCar(this.player),
      enemy: this.enemy ? this.snapCar(this.enemy) : null,
      debris: this.debris.map((d) => ({ ...d })),
      oil: this.oil
        .filter((z) => this.tickCount <= z.until)
        .map((z) => ({
          owner: z.owner,
          x0: z.x0,
          x1: z.x1,
          left: (z.until - this.tickCount) / CLASH_TICK_HZ,
          lit: z.lit,
        })),
      blocks: this.blocks
        .filter((b) => b.alive)
        .map((b) => ({ id: b.id, col: b.col, row: b.row, x: b.x, y: b.y, falling: b.falling, tilt: b.tilt })),
      combo: this.combo,
      totalEnergy: this.totalEnergy,
      maxHitEnergy: this.maxHitEnergy,
      blocksBroken: this.blocksBroken,
      done: this.finished,
      result: this.getResult(),
      rail: this.rail,
      maxTicks: this.maxTicks,
    };
    this.cache = snap;
    return snap;
  }

  // ----- construction ------------------------------------------------------

  private createCar(side: Side, build: MachineBuild, name: string): CarSim {
    const stats = computeBuildStats(build);
    const dir = side === 'player' ? 1 : -1;
    const base = makeChargeBody(build, stats, dir, side === 'player' ? -this.rail.spawn : this.rail.spawn);
    const parts: Partial<Record<SlotId, PartRuntime>> = {};
    for (const p of base.installed) {
      const maxHp = partMaxHp(p.id, p.star) * stats.crownMult;
      parts[p.slot] = { id: p.id, star: p.star, maxHp, hp: maxHp };
    }
    const baseSlots: readonly SlotId[] = BASE_SLOT_IDS;
    const installSlots = SLOT_IDS.filter((s) => baseSlots.includes(s) || stats.chassis.extSlots.includes(s));
    return {
      ...base,
      side,
      name,
      chassis: stats.chassis,
      chassisHp: stats.chassis.hp,
      maxHp: stats.maxHp,
      installSlots,
      y: 0,
      vy: 0,
      pitch: 0,
      omega: 0,
      hp: stats.chassis.hp,
      braked: false,
      launched: false,
      slamArmed: false,
      slamDamage: 0,
      slamJoules: 0,
      destroyed: false,
      out: false,
      outTick: -1,
      hitFlash: 0,
      parts,
      captured: [],
      syn: synergyOfParts(base.installed),
      burnDps: 0,
      burnUntil: -1,
      weldPlate: hasPerk(build, 'mini_welder'),
      toastBlock: hasPerk(build, 'toaster_eject') ? 1 : 0,
      saveArmed: hasPerk(build, 'chrono_watch'),
      saveUsed: false,
      screamReadyTick: 0,
      screamBonus: 0,
      stacks: 0,
      overextendUntil: -1,
      hitsDealt: 0,
      lastRaw: 0,
      wasSlipping: false,
    };
  }

  private cars(): CarSim[] {
    return this.enemy ? [this.player, this.enemy] : [this.player];
  }

  private other(car: CarSim): CarSim | null {
    return car === this.player ? this.enemy : this.player;
  }

  /** First live part with the given id, in slot order. */
  private live(car: CarSim, id: PartId): PartRuntime | null {
    for (const slot of SLOT_IDS) {
      const pr = car.parts[slot];
      if (pr && pr.id === id) return pr;
    }
    return null;
  }

  /** Star level of a live part, or 0 when it is not installed. */
  private liveStar(car: CarSim, id: PartId): StarLevel | 0 {
    return this.live(car, id)?.star ?? 0;
  }

  private hasThermo(car: CarSim): boolean {
    return car.installed.some((p) => PART_SPECS[p.id].synergy === 'thermo');
  }

  private recalc(car: CarSim): void {
    car.installed = installedFromParts(car.parts);
    car.capturedMass = car.captured.reduce((sum, p) => sum + partMass(p.id, p.star), 0);
    car.syn = synergyOfParts(car.installed);
    car.terrain = terrainOf(car.chassis.terrainMult, car.syn.level.juggernaut >= 2);
    refreshCharge(car);
  }

  // ----- bookkeeping -------------------------------------------------------

  private bumpCombo(): number {
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    return this.combo;
  }

  private addEnergy(joules: number): void {
    if (joules > 0) this.totalEnergy += joules;
    if (joules > this.maxHitEnergy) this.maxHitEnergy = joules;
  }

  private decide(winner: Side, reason: WinReason, ev: ClashEvent[]): void {
    if (this.winner !== null) return;
    this.winner = winner;
    this.reason = reason;
    this.decideTick = this.tickCount;
    this.settleUntil = this.tickCount + SETTLE_TICKS;
    ev.push({ type: 'end', winner, reason });
  }

  private verdictPending(): boolean {
    if (this.winner !== null) return true;
    if (this.player.out || this.player.destroyed) return true;
    return this.enemy !== null && (this.enemy.out || this.enemy.destroyed);
  }

  /** Remaining durability (chassis + parts) as a fraction of the starting pool. */
  private integrityRatio(car: CarSim): number {
    let hp = car.hp;
    for (const slot of SLOT_IDS) hp += car.parts[slot]?.hp ?? 0;
    return hp / car.maxHp;
  }

  private byIntegrity(): Side {
    const e = this.enemy;
    return this.integrityRatio(this.player) >= (e ? this.integrityRatio(e) : 0) ? 'player' : 'enemy';
  }

  private spawnDebris(init: Omit<DebrisState, 'id'>): DebrisState {
    const d: DebrisState = { id: this.nextDebrisId++, ...init };
    this.debris.push(d);
    return d;
  }

  // ----- launch ------------------------------------------------------------

  /** Supercritically overclocked machines can rattle one part loose at ignition, then oil is laid. */
  private onLaunch(ev: ClashEvent[]): void {
    const shakeMult = shakeOffMultOf(this.trackMod);
    for (const car of this.cars()) {
      const chance = shakeOffChance(car.overclock, shakeMult);
      if (chance <= 0 || this.rng.next() >= chance) continue;
      const slots = SLOT_IDS.filter((s) => car.parts[s] !== undefined);
      if (slots.length === 0) continue;
      const slot = slots[this.rng.int(0, slots.length)];
      const pr = car.parts[slot];
      if (!pr) continue;
      const debrisId = this.detachPart(car, slot, 'shakeoff', ev);
      ev.push({ type: 'shakeoff', car: car.side, slot, part: pr.id, star: pr.star, debrisId });
    }
    for (const car of this.cars()) {
      const sprayer = this.live(car, 'oil_sprayer');
      if (!sprayer) continue;
      const zone = oilZoneFor(car.dir, car.side, oilZoneUntil(car.syn.level.trickster >= 1), this.rail.spawn);
      this.oil.push(zone);
      ev.push({ type: 'oil_spray', car: car.side, x0: zone.x0, x1: zone.x1, until: zone.until });
    }
  }

  // ----- per-tick integration ---------------------------------------------

  private tickTimers(car: CarSim, ev: ClashEvent[]): void {
    car.engaged = !car.destroyed && !car.out && !car.launched;
    if (car.hitFlash > 0) car.hitFlash = Math.max(0, car.hitFlash - CLASH_DT * 2.5);
    if (car.burnUntil >= this.tickCount && !car.destroyed) {
      // A burn is a lingering effect, not an independent hit: it never winds a scream chicken.
      this.applyDamage(car, this.other(car), car.burnDps * CLASH_DT, 'mid', { pierce: 0, cause: 'burn', taken: true, impact: false, breakShield: false }, ev);
    }
    if (this.tickCount % Math.round(WELDER_PERIOD_SEC * CLASH_TICK_HZ) === 0) {
      const welder = this.live(car, 'mini_welder');
      if (welder && !car.destroyed) {
        const mult = starEffectMult(welder.star);
        car.hp = Math.min(car.chassisHp, car.hp + WELDER_CHASSIS_HP * mult);
        for (const slot of SLOT_IDS) {
          const pr = car.parts[slot];
          if (pr && isFrontLine(slot)) pr.hp = Math.min(pr.maxHp, pr.hp + WELDER_PART_HP * mult);
        }
      }
    }
  }

  /** Grip, magnets, grapples and nitro: everything deterministic that happens before contact. */
  private preContact(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    const notes: ApproachNote[] = [];
    if (e) {
      p.tick = this.tickCount;
      e.tick = this.tickCount;
      approachTick(p, e, this.oil, notes, this.trackMod);
    } else {
      p.tick = this.tickCount;
      tickChargeTimers(p);
      applyGrip(p, 'player', this.oil, notes, this.trackMod);
      applyNitro(p, wallFrontX() - (p.x + CAR_HALF), p.vx);
    }
    for (const note of notes) {
      if (note.kind === 'oil_slip') {
        ev.push({ type: 'oil_slip', car: note.car });
      } else if (note.kind === 'grapple') {
        const yanker = note.car === 'player' ? p : e;
        const victim = note.car === 'player' ? e : p;
        if (yanker && victim) {
          victim.omega -= GRAPPLE_DIP;
          ev.push({ type: 'grapple', car: note.car, target: victim.side });
          // Lv.3: the cup bites into a front-line part on its way in.
          if (this.liveStar(yanker, 'suction_grapple') === 3) this.ripFrontLine(victim, GRAPPLE_LV3_RIP, ev);
        }
      } else {
        const yanker = note.car === 'player' ? p : e;
        const victim = note.car === 'player' ? e : p;
        if (!yanker || !victim) continue;
        const pr = victim.parts[note.slot];
        if (!pr) continue;
        delete victim.parts[note.slot];
        yanker.captured.push({ slot: note.slot, id: pr.id, star: pr.star });
        this.recalc(victim);
        this.recalc(yanker);
        ev.push({
          type: 'magnet_yank',
          car: yanker.side,
          target: victim.side,
          part: pr.id,
          slot: note.slot,
          x: victim.x + victim.dir * SLOT_OFFSETS[note.slot][0],
          y: SLOT_OFFSETS[note.slot][1] + victim.y,
        });
      }
    }
  }

  private integrateCar(car: CarSim, ev: ClashEvent[]): void {
    const onRail = Math.abs(car.x) <= this.rail.end;
    const grounded = onRail && car.y <= 1e-6 && car.vy <= 0;
    // Engines cut at the verdict (and after a wall punch-through): the winner rolls to a stop.
    const braking = car.braked || this.verdictPending();
    if (grounded && !car.destroyed && !car.out) {
      stepGroundMotion(car, this.tickCount, braking);
    } else {
      car.thrustNow = 0;
      car.vx -= car.vx * (braking ? BRAKE_FRICTION : ROLL_FRICTION) * car.terrain * CLASH_DT;
      car.x += car.vx * CLASH_DT;
    }

    if (!grounded) {
      car.vy -= GRAVITY * CLASH_DT;
      car.y += car.vy * CLASH_DT;
      if (onRail && !car.out && car.y <= 0) this.land(car, ev);
    }

    if (grounded && !car.out) {
      // Nose lifts with acceleration and bobs back on its suspension
      const eq = car.thrustNow > 0 ? Math.min(PITCH_MAX, PITCH_PER_ACCEL * (car.thrustNow / car.mass)) : 0;
      car.omega += (PITCH_K * (eq - car.pitch) - PITCH_C * car.omega) * CLASH_DT;
    }
    car.pitch += car.omega * CLASH_DT;
  }

  private land(car: CarSim, ev: ClashEvent[]): void {
    car.y = 0;
    if (!car.launched) {
      car.vy = 0;
      return;
    }
    car.pitch = normalizeAngle(car.pitch);
    if (!car.slamArmed) {
      car.launched = false;
      car.vy = 0;
      car.omega *= 0.35;
      return;
    }
    // Second slam: a spring or wedge flung this machine up, the rail finishes the job
    car.slamArmed = false;
    const slamDamage = car.slamDamage;
    car.slamDamage = 0;
    const combo = this.bumpCombo();
    this.addEnergy(car.slamJoules);
    ev.push({ type: 'second_slam', car: car.side, x: car.x, joules: car.slamJoules, combo });
    car.hitFlash = 1;
    if (!car.destroyed) {
      const foe = this.other(car);
      const dealt = this.applyDamage(car, foe, slamDamage, 'mid', { pierce: 0, cause: 'slam', taken: true, impact: true, breakShield: false }, ev);
      if (dealt > 0 && foe) this.onTookHit(car, foe, dealt, ev);
    }
    car.vy = 1.5; // small hop, lands again and settles
    car.omega *= -0.5;
  }

  // ----- dummy wall --------------------------------------------------------

  private updateWall(ev: ClashEvent[]): void {
    const car = this.player;
    // Punch-through: the engine cuts once the nose reaches the last column (that column is
    // struck on the same tick), so the machine rolls to a stop in the wreckage.
    if (car.x + CAR_HALF >= WALL_BRAKE_X) car.braked = true;
    if (!car.destroyed && car.vx > 0) {
      const front = car.x + CAR_HALF;
      const noseTop = CAR_TOP + Math.max(0, car.pitch) * CAR_HALF;
      const struckCols: boolean[] = [false, false, false];
      let direct = 0;
      for (const b of this.blocks) {
        if (!b.alive || b.falling) continue;
        if (front < b.x - BLOCK_W / 2 || front > b.x + BLOCK_W / 2 + 0.2) continue;
        if (b.y + BLOCK_H / 2 <= 0.02 || b.y - BLOCK_H / 2 >= noseTop) continue;
        const joules = direct === 0 ? 0.5 * car.mass * car.vx * car.vx * car.power : 0.5 * BLOCK_MASS * car.vx * car.vx;
        this.breakBlock(b, 'direct', joules, car.vx, ev);
        direct++;
        struckCols[b.col] = true;
      }
      if (direct > 0) {
        car.vx = (car.mass * car.vx) / (car.mass + direct * BLOCK_MASS);
        car.omega -= 2.2;
        if (this.live(car, 'bomb')) this.detonate(car, 0.5 * car.mass * car.vx * car.vx, ev, null);
        car.hitFlash = Math.max(car.hitFlash, 0.6);
        // Everything stacked above the crushed rows loses support and topples
        for (const b of this.blocks) {
          if (!b.alive || b.falling || !struckCols[b.col]) continue;
          b.falling = true;
          b.vy = this.rng.range(0.6, 2.4);
          b.vx = car.vx * this.rng.range(0.25, 0.5);
        }
      }
    }
    for (const b of this.blocks) {
      if (!b.alive || !b.falling) continue;
      b.vy -= GRAVITY * CLASH_DT;
      b.y += b.vy * CLASH_DT;
      b.x += b.vx * CLASH_DT;
      b.tilt += (b.col % 2 === 0 ? 1 : -1) * 3.2 * CLASH_DT;
      if (b.y <= BLOCK_H / 2) {
        this.breakBlock(b, 'topple', 0.5 * BLOCK_MASS * (b.vy * b.vy + b.vx * b.vx), b.vx, ev);
      }
    }
    if (this.blocksBroken >= WALL_BLOCK_COUNT) this.decide('player', 'wall_cleared', ev);
  }

  private breakBlock(b: BlockSim, cause: 'direct' | 'topple' | 'blast', joules: number, along: number, ev: ClashEvent[]): void {
    b.alive = false;
    this.blocksBroken++;
    const combo = this.bumpCombo();
    this.addEnergy(joules);
    let vx: number;
    let vy: number;
    if (cause === 'direct') {
      vx = along * this.rng.range(0.55, 1.0);
      vy = this.rng.range(2.5, 7);
    } else if (cause === 'topple') {
      vx = along + this.rng.range(-1.5, 1.5);
      vy = this.rng.range(1.5, 4.5);
    } else {
      vx = this.rng.range(-6, 6);
      vy = this.rng.range(4, 9);
    }
    const d = this.spawnDebris({
      kind: 'junk',
      part: null,
      variant: b.id,
      x: b.x,
      y: b.y,
      z: 0,
      vx,
      vy,
      vz: this.rng.range(-1.5, 4.5),
      rot: 0,
      spin: this.rng.range(-14, 14),
      roll: 0,
      rollSpin: this.rng.range(-9, 9),
      rest: false,
    });
    ev.push({ type: 'wall_break', index: b.id, cause, x: b.x, y: b.y, joules, debrisId: d.id, combo });
  }

  // ----- machine vs machine ------------------------------------------------

  private resolveContact(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e || !p.engaged || !e.engaged) return;
    const contact = separateAndCheck(p, e);
    if (contact.kind === 'hit') this.resolveHit(contact.vRel, contact.mu, ev);
  }

  /** Whatever their state, the player always stays on the left of the enemy. */
  private enforceOrder(): void {
    const p = this.player;
    const e = this.enemy;
    if (!e) return;
    const pen = 2 * CAR_HALF - (e.x - p.x);
    if (pen <= 0) return;
    const pAir = p.launched && p.y > 1e-6;
    const eAir = e.launched && e.y > 1e-6;
    if (pAir && !eAir) {
      e.x += pen;
    } else if (eAir && !pAir) {
      p.x -= pen;
    } else {
      const total = p.mass + e.mass;
      p.x -= pen * (e.mass / total);
      e.x += pen * (p.mass / total);
    }
  }

  private resolveHit(vRel: number, mu: number, ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e) return;
    const first = !this.firstHitDone;
    this.firstHitDone = true;
    const raw = 0.5 * mu * vRel * vRel;
    p.lastRaw = raw;
    e.lastRaw = raw;

    // First impact opens with the atomic theft: both thieves read one snapshot.
    if (first) this.resolveThieves(ev);

    const pToaster = this.live(p, 'toaster_eject');
    const eToaster = this.live(e, 'toaster_eject');
    const pNose = CAR_NOSE_Y + Math.sin(p.pitch) * CAR_HALF + (pToaster ? TOASTER_RIDE : 0);
    const eNose = CAR_NOSE_Y + Math.sin(e.pitch) * CAR_HALF + (eToaster ? TOASTER_RIDE : 0);
    const highHit: Side | null = pNose - eNose > NOSE_HIGH_MARGIN ? 'player' : eNose - pNose > NOSE_HIGH_MARGIN ? 'enemy' : null;

    const pCrit = this.rollCrit(p);
    const eCrit = this.rollCrit(e);
    const playerDealt = raw * DMG_PER_JOULE * p.power * (pCrit ? CRIT_MULT + p.screamBonus : 1);
    const enemyDealt = raw * DMG_PER_JOULE * e.power * (eCrit ? CRIT_MULT + e.screamBonus : 1);

    // Momentum-conserving core impulse...
    const j = (1 + RESTITUTION) * mu * vRel;
    const pScoops = this.canWedgeLift(p, e);
    const eScoops = this.canWedgeLift(e, p);
    const kbP = this.knockMultOf(p, e, first, pScoops);
    const kbE = this.knockMultOf(e, p, first, eScoops);
    // The weight ratio widens the extra stagger only; the momentum term itself stays conserved.
    const wrP = this.borrowMultOf(e);
    const wrE = this.borrowMultOf(p);
    p.vx -= (j / p.mass) * kbP / wrP;
    e.vx += (j / e.mass) * kbE / wrE;
    // ...plus stagger: the harder a machine is hit, the further it is thrown (inverse-mass scaled)
    p.vx -= ((STAGGER_K * enemyDealt) / p.mass) * kbP;
    e.vx += ((STAGGER_K * playerDealt) / e.mass) * kbE;
    const stunP = this.stunMultOf(p, e);
    const stunE = this.stunMultOf(e, p);
    p.thrustCut = RATTLE_SEC * stunP;
    e.thrustCut = RATTLE_SEC * stunE;
    p.omega -= 2.6 * stunP;
    e.omega -= 2.6 * stunE;
    // Read before any part comes off below: the hammers that shaped this blow's knockback.
    const hammerSides: Side[] = [];
    if (this.live(p, 'inflatable_hammer')) {
      e.omega += HAMMER_TILT;
      hammerSides.push('player');
    }
    if (this.live(e, 'inflatable_hammer')) {
      p.omega += HAMMER_TILT;
      hammerSides.push('enemy');
    }

    const tags = this.hitTags(p, e, pCrit || eCrit);
    const joules = raw * p.power * (pCrit ? CRIT_MULT + p.screamBonus : 1);
    const combo = this.bumpCombo();
    this.addEnergy(joules);
    ev.push({
      type: 'hit',
      x: (p.x + e.x) / 2,
      y: CAR_NOSE_Y,
      energy: raw,
      joules,
      crit: pCrit || eCrit,
      combo,
      tags,
      playerDealt,
      enemyDealt,
      highHit,
      first,
      knock: { onPlayer: kbP, onEnemy: kbE, hammer: hammerSides },
    });

    if (this.live(p, 'spring')) this.fling(e, p, raw, 'spring', ev);
    if (this.live(e, 'spring')) this.fling(p, e, raw, 'spring', ev);
    if (pScoops) this.fling(e, p, raw, 'wedge', ev);
    if (eScoops) this.fling(p, e, raw, 'wedge', ev);

    // Damage first so freshly torn-off parts are already airborne, then the cores go off
    const lineP: HitLine = pToaster ? 'over' : highHit === 'player' ? 'high' : 'mid';
    const lineE: HitLine = eToaster ? 'over' : highHit === 'enemy' ? 'high' : 'mid';
    this.strike(p, e, playerDealt, lineP, pCrit, ev);
    this.strike(e, p, enemyDealt, lineE, eCrit, ev);

    this.hammerRider(p, e, ev);
    this.hammerRider(e, p, ev);
    if (first) {
      this.firstImpactRiders(p, e, vRel, ev);
      this.firstImpactRiders(e, p, vRel, ev);
    }
    this.grind(p, e, ev);
    this.grind(e, p, ev);
    if (!p.destroyed && this.live(p, 'bomb')) this.detonate(p, raw, ev, e);
    if (!e.destroyed && this.live(e, 'bomb')) this.detonate(e, raw, ev, p);
  }

  private rollCrit(car: CarSim): boolean {
    const duck = this.live(car, 'duck_head');
    const chance = critChanceOf(car.syn, duck ? duck.star : 0, this.live(car, 'crown_beacon') !== null);
    return chance > 0 && this.rng.next() < chance;
  }

  private hitTags(p: CarSim, e: CarSim, crit: boolean): AudioTag[] {
    const tags: AudioTag[] = [];
    const either = (id: PartId, tag: AudioTag): void => {
      if (this.live(p, id) || this.live(e, id)) tags.push(tag);
    };
    if (crit) tags.push('quack');
    either('anvil', 'anvil');
    either('spring', 'spring');
    either('wedge', 'spring');
    either('bomb', 'bomb');
    either('buzzsaw', 'saw');
    either('reflect_mirror', 'mirror');
    either('chrono_watch', 'watch');
    either('toaster_eject', 'toast');
    either('inflatable_hammer', 'hammer');
    either('mag_thief', 'thief');
    return tags;
  }

  /** Knockback multiplier applied to `victim` for a blow from `attacker`; `scooping` when the victim's own wedge got under the attacker. */
  private knockMultOf(victim: CarSim, attacker: CarSim, first: boolean, scooping = false): number {
    let m = victim.chassis.knockbackMult;
    // A wedge that gets under its foe deflects part of the shove upward, softening its own recoil.
    if (scooping) m *= WEDGE_SCOOP_RECOIL;
    if (victim.syn.level.juggernaut >= 2) m *= JUGGERNAUT_KNOCKBACK_MULT;
    const buffer = victim.chassis.bufferX;
    if (buffer !== null && victim.x * victim.dir < -buffer) m *= FEATHER_BUFFER_MULT;
    if (first && this.liveStar(victim, 'warp_thruster') === 3) m *= WARP_LV3_RECOIL;
    if (this.live(victim, 'inflatable_hammer')) m *= HAMMER_SELF_RECOIL;
    if (this.live(attacker, 'inflatable_hammer')) m *= HAMMER_KNOCK_MULT;
    if (this.live(attacker, 'wedge') || this.live(attacker, 'spring') || this.live(attacker, 'reflect_mirror')) {
      m *= weightRatio(attacker.mass, victim.mass);
    }
    return m;
  }

  /** Weight-ratio scaling carried by a wedge, spring or mirror holder's shove. */
  private borrowMultOf(attacker: CarSim): number {
    return this.live(attacker, 'wedge') || this.live(attacker, 'spring') || this.live(attacker, 'reflect_mirror')
      ? weightRatio(attacker.mass, attacker === this.player ? this.enemy!.mass : this.player.mass)
      : 1;
  }

  /** Stun multiplier applied to `victim`'s post-hit thrust cut. */
  private stunMultOf(victim: CarSim, attacker: CarSim): number {
    let m = 1;
    if (this.live(attacker, 'chrono_watch')) m *= CHRONO_FOE_STAGGER_MULT;
    if (this.live(victim, 'chrono_watch')) m *= CHRONO_SELF_STAGGER_MULT;
    if (this.liveStar(victim, 'anvil') === 3) m *= 0.5;
    // A wedge rides its own shove instead of reeling from it.
    if (this.live(victim, 'wedge')) m *= WEDGE_SELF_STAGGER_MULT;
    const buffer = victim.chassis.bufferX;
    if (buffer !== null && victim.x * victim.dir < -buffer) m *= FEATHER_BUFFER_MULT;
    return m;
  }

  private canWedgeLift(from: CarSim, target: CarSim): boolean {
    if (!this.live(from, 'wedge') || target.destroyed || target.out) return false;
    // A wedge only gets under a machine that outweighs it; trickster loosens that bar.
    const bar = from.syn.level.trickster >= 1 ? TRICKSTER_LIFT_THRESHOLD : 1;
    return target.mass > from.mass * bar;
  }

  /** Spring ram / wedge scoop: fling the opponent into the air; it takes a second hit when it lands. */
  private fling(target: CarSim, from: CarSim, raw: number, kind: 'spring' | 'wedge', ev: ClashEvent[]): void {
    if (target.destroyed || target.out) return;
    const under = tricksterUnderdog(from.syn, from.mass, target.mass);
    const base = kind === 'spring' ? SPRING_VY : WEDGE_VY;
    // The heavier the foe, the higher it goes, hard-capped before chassis resistances apply.
    const vy = Math.min(LIFT_VY_MAX, base * weightRatio(from.mass, target.mass) * (1 + under.launch)) * target.chassis.liftMult;
    if (vy < LIFT_MIN_VY) return;
    // The heavier the foe, the farther the scoop throws it: launch speed follows the weight ratio.
    const launch = kind === 'spring' ? SPRING_IMPULSE / target.mass : WEDGE_LAUNCH_SPEED * weightRatio(from.mass, target.mass);
    const reach = kind === 'wedge' && this.liveStar(from, 'wedge') === 3 ? WEDGE_LV3_DISTANCE_MULT : 1;
    target.launched = true;
    target.vy = vy;
    target.vx = from.dir * Math.max(Math.abs(target.vx), launch) * reach * target.chassis.liftMult;
    // One full backflip over the flight time so it lands roughly upright
    target.omega = (Math.PI * 2) / Math.max(0.3, (2 * vy) / GRAVITY);
    target.slamArmed = true;
    const lighterFoe = from.mass < target.mass;
    const slamBonus = kind === 'spring' && this.liveStar(from, 'spring') === 3 && lighterFoe ? SPRING_LV3_SLAM_BONUS : 1;
    target.slamDamage = raw * SPRING_SLAM_FACTOR * slamBonus * DMG_PER_JOULE * from.power;
    target.slamJoules = raw * SPRING_SLAM_FACTOR * slamBonus * from.power;
    target.thrustCut = RATTLE_SEC * 1.6;
    ev.push({ type: 'lift', car: from.side, target: target.side, part: kind, vy });
  }

  /** One impact's damage, the victim's answer to it, and a live mirror's return fire. */
  private strike(attacker: CarSim, victim: CarSim, amount: number, line: HitLine, crit: boolean, ev: ClashEvent[]): void {
    let pierce = armorPierceFraction(attacker.overclock);
    if (this.live(attacker, 'microwave_core')) pierce += microwavePierce(attacker.overclock);
    const dealt = this.applyDamage(victim, attacker, amount, line, { pierce: Math.min(PIERCE_CAP, pierce), cause: 'hit', taken: true, impact: true, breakShield: false }, ev);
    if (dealt > 0) this.onTookHit(victim, attacker, dealt, ev);
    // toybox 3-piece: every crit leaves the enemy slipping and one stack more brittle.
    if (crit && attacker.syn.level.toybox >= 2 && dealt > 0) {
      victim.imbalanceUntil = this.tickCount + Math.round(TOYBOX_IMBALANCE_SEC * CLASH_TICK_HZ);
      victim.stacks = Math.min(TOYBOX_STACK_CAP, victim.stacks + 1);
    }
    this.answerWithMirror(attacker, victim, dealt, ev);
  }

  /** Borrowed force: a live mirror hands part of the damage straight back. */
  private answerWithMirror(attacker: CarSim, victim: CarSim, dealt: number, ev: ClashEvent[]): void {
    const mirror = this.live(victim, 'reflect_mirror');
    if (!mirror || dealt <= 0 || attacker.destroyed) return;
    const scale = mirror.star === 3 ? REFLECT_LV3 : REFLECT_BASE;
    let amount = dealt * scale * weightRatio(victim.mass, attacker.mass);
    // One reflection never exceeds 1.4x the sturdiest part still bolted to the mirror's own machine.
    const cap = REFLECT_CAP * this.highestPartHp(victim);
    const capped = amount > cap;
    if (capped) amount = cap;
    this.applyDamage(attacker, victim, amount, 'mid', { pierce: 0, cause: 'hit', taken: false, impact: false, breakShield: false }, ev);
    ev.push({ type: 'reflect', car: victim.side, amount, capped });
  }

  private highestPartHp(car: CarSim): number {
    let best = 0;
    for (const slot of SLOT_IDS) best = Math.max(best, car.parts[slot]?.maxHp ?? 0);
    return best;
  }

  /** scream_chicken: each independent hit taken winds the team crit multiplier, on a 0.25 s cooldown. */
  private onTookHit(victim: CarSim, attacker: CarSim, dealt: number, ev: ClashEvent[]): void {
    const chicken = this.live(victim, 'scream_chicken');
    if (!chicken || dealt <= 0 || this.tickCount < victim.screamReadyTick) return;
    victim.screamReadyTick = this.tickCount + Math.round(SCREAM_COOLDOWN_SEC * CLASH_TICK_HZ);
    victim.screamBonus = Math.min(SCREAM_CAP, victim.screamBonus + SCREAM_STEP);
    ev.push({ type: 'scream', car: victim.side, bonus: victim.screamBonus });
    if (chicken.star === 3 && !attacker.destroyed) {
      attacker.vx += -attacker.dir * (SCREAM_KNOCK_M / SCREAM_KNOCK_SEC) * this.knockMultOf(attacker, victim, false);
    }
  }

  private stall(victim: CarSim, seconds: number, cause: 'nitro' | 'microwave' | 'hammer' | 'overextend', ev: ClashEvent[]): void {
    victim.thrustCut = Math.max(victim.thrustCut, seconds);
    ev.push({ type: 'stall', car: victim.side, seconds, cause });
  }

  /** inflatable_hammer Lv.3: the second landing blow knocks the enemy's engine out. */
  private hammerRider(attacker: CarSim, victim: CarSim, ev: ClashEvent[]): void {
    if (this.liveStar(attacker, 'inflatable_hammer') !== 3) return;
    attacker.hitsDealt++;
    if (attacker.hitsDealt === 2 && !victim.destroyed) this.stall(victim, HAMMER_LV3_STALL_SEC, 'hammer', ev);
  }

  /** One-shot riders that only fire on the very first impact of a clash. */
  private firstImpactRiders(attacker: CarSim, victim: CarSim, vRel: number, ev: ClashEvent[]): void {
    if (victim.destroyed || victim.out) return;
    if (this.liveStar(attacker, 'rocket') === 3) {
      this.ignite(victim, ROCKET_BURN_DPS * blastBonus(attacker.syn), ROCKET_BURN_SEC, ev);
    }
    const nitro = this.live(attacker, 'nitro_brake');
    if (nitro) {
      // A fast opponent overextends into the brake and is left reeling.
      if (vRel >= OVEREXTEND_MIN_VREL) {
        this.stall(victim, OVEREXTEND_SEC, 'overextend', ev);
        victim.overextendUntil = this.tickCount + Math.round(OVEREXTEND_SEC * CLASH_TICK_HZ);
      }
      if (nitro.star === 3) this.stall(victim, NITRO_LV3_FREEZE_SEC, 'nitro', ev);
    }
    const microwave = this.live(attacker, 'microwave_core');
    if (microwave && microwave.star === 3 && attacker.overclock >= OVERCLOCK_RED_MIN) {
      this.stall(victim, MICROWAVE_STALL_SEC, 'microwave', ev);
      victim.fadeMult = 0.5;
      victim.fadeUntil = this.tickCount + Math.round(MICROWAVE_STALL_SEC * CLASH_TICK_HZ);
    }
    const oil = this.live(attacker, 'oil_sprayer');
    if (oil && oil.star === 3 && this.hasThermo(attacker)) {
      const wet = this.oil.find(
        (z) => z.owner === attacker.side && this.tickCount <= z.until && !z.lit && victim.x >= z.x0 && victim.x <= z.x1,
      );
      if (wet) {
        wet.lit = true;
        ev.push({ type: 'oil_ignite', car: victim.side, dps: OIL_BURN_DPS });
        this.ignite(victim, OIL_BURN_DPS, OIL_BURN_SEC, ev);
      }
    }
  }

  private ignite(victim: CarSim, dps: number, seconds: number, ev: ClashEvent[]): void {
    victim.burnDps = dps;
    victim.burnUntil = this.tickCount + Math.round(seconds * CLASH_TICK_HZ);
    ev.push({ type: 'burn', car: victim.side, dps });
  }

  /** Flat durability loss on the first front-line part, with no hit-line routing. */
  private ripFrontLine(victim: CarSim, amount: number, ev: ClashEvent[]): void {
    if (victim.destroyed) return;
    const slot = victim.parts.front ? 'front' : victim.parts.ext_front ? 'ext_front' : null;
    const target = slot === null ? null : victim.parts[slot];
    if (!target || slot === null) return;
    target.hp -= amount;
    if (target.hp <= 0) this.detachPart(victim, slot, 'hit', ev);
  }

  /** buzzsaw: up to 3 cutting segments per contact, and thick cast iron feeds it. */
  private grind(attacker: CarSim, victim: CarSim, ev: ClashEvent[]): void {
    const saw = this.live(attacker, 'buzzsaw');
    if (!saw || victim.destroyed) return;
    const slot = victim.parts.front ? 'front' : victim.parts.ext_front ? 'ext_front' : null;
    if (slot === null) return;
    const target = victim.parts[slot];
    if (!target) return;
    const damage = BUZZSAW_SEGMENTS * BUZZSAW_SEGMENT_DMG * starEffectMult(saw.star) * (target.id === 'anvil' ? BUZZSAW_ARMOR_BONUS : 1);
    const cut = Math.min(target.hp, damage);
    target.hp -= damage;
    let healed = 0;
    if (target.hp <= 0) {
      this.detachPart(victim, slot, 'saw', ev);
      // Lv.3: sawing a part off feeds the blade's owner 18 HP.
      if (saw.star === 3) {
        healed = Math.min(BUZZSAW_LV3_HEAL, attacker.chassisHp - attacker.hp);
        attacker.hp += healed;
      }
    }
    ev.push({ type: 'saw', car: attacker.side, target: victim.side, segments: BUZZSAW_SEGMENTS, damage: cut, healed });
  }

  /**
   * mag_thief at the first impact. Phase 1: both thieves plan against the same
   * pre-theft snapshot. Phase 2: both plans commit, so neither can rob the
   * other of a part that was already taken in this frame. `core` is never a target.
   */
  private resolveThieves(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e) return;
    const planP = this.live(p, 'mag_thief') ? this.planTheft(p, e) : null;
    const planE = this.live(e, 'mag_thief') ? this.planTheft(e, p) : null;
    if (planP) this.commitTheft(p, e, planP, ev);
    if (planE) this.commitTheft(e, p, planE, ev);
  }

  private planTheft(thief: CarSim, victim: CarSim): { readonly slot: SlotId; readonly id: PartId; readonly star: StarLevel } | null {
    const limit = MAG_THIEF_MAX_MASS * (thief.syn.level.trickster >= 1 ? TRICKSTER_EFFECT_MULT : 1);
    for (const slot of MAG_THIEF_PRIORITY) {
      const pr = victim.parts[slot];
      if (pr && partMass(pr.id, pr.star) <= limit) return { slot, id: pr.id, star: pr.star };
    }
    return null;
  }

  private commitTheft(thief: CarSim, victim: CarSim, plan: { readonly slot: SlotId; readonly id: PartId; readonly star: StarLevel }, ev: ClashEvent[]): void {
    const current = victim.parts[plan.slot];
    if (!current || current.id !== plan.id || current.star !== plan.star) return;
    const copyStar = this.liveStar(thief, 'mag_thief') === 3;
    const star = Math.min(3, plan.star + (copyStar ? 1 : 0)) as StarLevel;
    const home = PART_SPECS[plan.id].slot;
    const open = thief.installSlots.filter((s) => !thief.parts[s]);
    const dest = open.includes(home) ? home : open[0] ?? null;
    if (dest === null) {
      // Every slot is taken: the stolen energy becomes a burst of thrust instead.
      thief.bonusThrust += MAG_THIEF_FULL_THRUST;
      thief.bonusUntil = this.tickCount + Math.round(MAG_THIEF_THRUST_SEC * CLASH_TICK_HZ);
      ev.push({ type: 'thief_steal', car: thief.side, target: victim.side, slot: plan.slot, part: plan.id, star: plan.star, installed: null });
      return;
    }
    const maxHp = partMaxHp(plan.id, star) * thief.crown;
    thief.parts[dest] = { id: plan.id, star, maxHp, hp: Math.min(maxHp, current.hp * (maxHp / current.maxHp)) };
    delete victim.parts[plan.slot];
    this.recalc(victim);
    this.recalc(thief);
    ev.push({ type: 'thief_steal', car: thief.side, target: victim.side, slot: plan.slot, part: plan.id, star, installed: dest });
  }

  /**
   * Self-destruct core: a 1.45x shock, radial scatter of loose junk within the
   * blast radius, bonus damage to the opponent and both machines thrown apart.
   */
  private detonate(car: CarSim, raw: number, ev: ClashEvent[], opp: CarSim | null): void {
    const slot = SLOT_IDS.find((s) => car.parts[s]?.id === 'bomb');
    if (slot === undefined) return;
    delete car.parts[slot];
    this.recalc(car);
    const bx = opp ? (this.player.x + opp.x) / 2 : car.x + car.dir * CAR_HALF;
    const by = 0.75;
    const joules = raw * BOMB_MULT * car.power * blastBonus(car.syn);
    const combo = this.bumpCombo();
    this.addEnergy(joules);
    ev.push({ type: 'bomb_blast', car: car.side, x: bx, y: by, radius: BLAST_RADIUS, energy: raw, joules, combo });

    for (const d of this.debris) {
      const dx = d.x - bx;
      const dy = d.y - by;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > BLAST_RADIUS || dist < 1e-3) continue;
      const k = (1 - dist / BLAST_RADIUS) * 14;
      d.vx += (dx / dist) * k;
      d.vy += (dy / dist) * k + 5;
      d.vz += this.rng.range(-3, 5);
      d.spin += this.rng.range(-12, 12);
      d.rest = false;
    }
    let blasted = 0;
    for (const b of this.blocks) {
      if (!b.alive || b.falling) continue;
      const dx = b.x - bx;
      const dy = b.y - by;
      if (Math.sqrt(dx * dx + dy * dy) <= BLAST_RADIUS) {
        this.breakBlock(b, 'blast', 0.5 * BLOCK_MASS * 36, 0, ev);
        blasted++;
      }
    }
    // Whatever the shockwave undermined loses its footing and comes down
    if (blasted > 0) {
      for (const b of this.blocks) {
        if (!b.alive || b.falling) continue;
        let unsupported = true;
        for (const below of this.blocks) {
          if (below.alive && below.col === b.col && below.row === b.row - 1) unsupported = false;
        }
        if (unsupported) {
          b.falling = true;
          b.vy = this.rng.range(0.4, 1.6);
          b.vx = this.rng.range(-1.2, 1.2);
        }
      }
    }

    car.vx -= (car.dir * BLAST_KICK) / car.mass;
    if (opp && !opp.destroyed) {
      opp.vx += (car.dir * ((BLAST_KICK * 2.2) / opp.mass)) * this.knockMultOf(opp, car, false);
      opp.omega -= 3;
      const dealt = this.applyDamage(
        opp,
        car,
        raw * BOMB_MULT * DMG_PER_JOULE * car.power * blastBonus(car.syn),
        'mid',
        { pierce: 0, cause: 'bomb', taken: true, impact: true, breakShield: false },
        ev,
      );
      if (dealt > 0) this.onTookHit(opp, car, dealt, ev);
    }
  }

  // ----- damage ------------------------------------------------------------

  /**
   * Routes damage through the parts on the hit line and then the chassis.
   * Returns the durability actually removed.
   */
  private applyDamage(
    target: CarSim,
    attacker: CarSim | null,
    amount: number,
    line: HitLine,
    opts: DamageOpts,
    ev: ClashEvent[],
  ): number {
    if (amount <= 0 || target.destroyed) return 0;
    let dmg = amount;
    if (opts.taken) {
      if (this.live(target, 'reflect_mirror')) dmg *= 1 - REFLECT_SELF_DR;
      if (!opts.breakShield && this.live(target, 'mini_welder')) dmg *= 1 - WELDER_DR;
      if (attacker) dmg *= 1 - tricksterUnderdog(target.syn, target.mass, attacker.mass).dr;
    }
    if (opts.impact) {
      if (target.weldPlate && !opts.breakShield) {
        // mini_welder Lv.3: the welded skin takes the first impact for the machine.
        target.weldPlate = false;
        dmg *= 1 - WELD_PLATE_ABSORB;
        ev.push({ type: 'weld_plate', car: target.side });
      }
      if (target.stacks > 0) dmg *= 1 + TOYBOX_STACK_BONUS * target.stacks;
      if (this.tickCount <= target.overextendUntil) dmg *= OVEREXTEND_VULN;
    }

    // Armour pierce lands on the chassis no matter what is bolted in front of it.
    let toChassis = dmg * opts.pierce;
    let through = dmg * (1 - opts.pierce);
    const route = line === 'over' ? ROUTE_OVER : line === 'high' ? ROUTE_HIGH : ROUTE_MID;
    if (line === 'over' && !route.some((s) => target.parts[s])) {
      // Nothing above or behind to catch it: the hit leaks to the chassis at reduced strength.
      through *= TOASTER_LEAK_MULT;
    }
    if (line === 'mid' && target.toastBlock > 0 && opts.taken && through > 0) {
      target.toastBlock--;
      through = 0;
      ev.push({ type: 'toast_block', car: target.side });
    }

    const armor = armorDivisor(target.syn);
    let dealt = 0;
    for (const slot of route) {
      if (through <= 1e-9) break;
      const pr = target.parts[slot];
      if (!pr) continue;
      const div = isFrontLine(slot) ? armor : 1;
      if (pr.hp * div > through) {
        const removed = through / div;
        pr.hp -= removed;
        dealt += removed;
        through = 0;
        break;
      }
      dealt += pr.hp;
      through -= pr.hp * div;
      pr.hp = 0;
      this.detachPart(target, slot, opts.cause, ev);
    }

    const chassisHit = (toChassis + through) / armor;
    if (chassisHit > 0) {
      if (target.hp > chassisHit) {
        target.hp -= chassisHit;
        dealt += chassisHit;
      } else if (target.saveArmed && !target.saveUsed) {
        // chrono_watch Lv.3: the save flag is checked before the chassis is written
        // off. It is armed when the machine is built and spent exactly once.
        dealt += Math.max(0, target.hp - CHRONO_SAVE_HP);
        target.hp = CHRONO_SAVE_HP;
        target.saveUsed = true;
        ev.push({ type: 'chrono_save', car: target.side });
      } else {
        dealt += target.hp;
        target.hp = 0;
        this.destroyCar(target, ev);
      }
    }
    if (dealt > 0 && opts.impact) target.hitFlash = 1;
    return dealt;
  }

  private detachDebris(car: CarSim, slot: SlotId, part: PartId, lift: number): DebrisState {
    const off = SLOT_OFFSETS[slot];
    return this.spawnDebris({
      kind: 'part',
      part,
      variant: PART_IDS.indexOf(part),
      x: car.x + car.dir * off[0],
      y: off[1] + car.y,
      z: 0,
      vx: car.vx * 0.5 + this.rng.range(-2.6, 2.6) + car.dir * this.rng.range(-1, 2.5),
      vy: this.rng.range(lift, lift + 4),
      vz: this.rng.range(-1.5, 4.5),
      rot: car.pitch,
      spin: this.rng.range(-16, 16),
      roll: 0,
      rollSpin: this.rng.range(-9, 9),
      rest: false,
    });
  }

  private detachPart(car: CarSim, slot: SlotId, cause: BreakCause, ev: ClashEvent[]): number {
    const pr = car.parts[slot];
    if (!pr) return 0;
    // Whether thermo's 3-piece perk was live while this part was still bolted on.
    const thermoScatter = car.syn.level.thermo >= 2;
    delete car.parts[slot];
    const d = this.detachDebris(car, slot, pr.id, 4.5);
    this.bumpCombo();
    ev.push({ type: 'break', car: car.side, slot, part: pr.id, star: pr.star, cause, debrisId: d.id });
    this.recalc(car);
    this.onPartLost(car, pr, cause, thermoScatter, ev);
    return d.id;
  }

  /** Parts that bite back on their way out: gas missiles, firework volleys, thermo fragments. */
  private onPartLost(owner: CarSim, part: PartRuntime, cause: BreakCause, thermoScatter: boolean, ev: ClashEvent[]): void {
    const foe = this.other(owner);
    if (!foe || foe.destroyed) return;
    const blast = blastBonus(owner.syn);
    if (part.id === 'gas_canister') {
      if (part.star === 3) foe.vx += (-foe.dir * GAS_LV3_KICK * 60) / foe.mass;
      const dealt = this.applyDamage(foe, owner, GAS_MISSILE_HP * starEffectMult(part.star) * blast, 'mid', { pierce: 0, cause: 'bomb', taken: true, impact: true, breakShield: false }, ev);
      if (dealt > 0) this.onTookHit(foe, owner, dealt, ev);
      ev.push({ type: 'missile', car: owner.side, damage: dealt });
    } else if (part.id === 'firework') {
      const count = part.star === 3 ? FIREWORK_LV3_CRACKERS : FIREWORK_CRACKERS;
      const total = count * FIREWORK_CRACKER_DMG * starEffectMult(part.star) * blast;
      const dealt = this.applyDamage(foe, owner, total, 'high', { pierce: 0, cause: 'bomb', taken: true, impact: true, breakShield: part.star === 3 }, ev);
      if (dealt > 0) this.onTookHit(foe, owner, dealt, ev);
      ev.push({ type: 'cracker', car: owner.side, count });
    } else if (thermoScatter && cause !== 'destroyed') {
      const dealt = this.applyDamage(foe, owner, THERMO_SHRAPNEL_HP, 'mid', { pierce: 0, cause: 'burn', taken: true, impact: true, breakShield: false }, ev);
      if (dealt > 0) this.onTookHit(foe, owner, dealt, ev);
      ev.push({ type: 'shrapnel', car: owner.side, part: part.id, damage: dealt });
    }
  }

  private destroyCar(car: CarSim, ev: ClashEvent[]): void {
    if (car.destroyed) return;
    car.destroyed = true;
    car.thrustNow = 0;
    car.launched = false;
    car.vy = 0;
    // bomb Lv.3 that never went off: detonate in the same frame the chassis gives out.
    const bomb = this.live(car, 'bomb');
    if (bomb && bomb.star === 3) this.detonate(car, Math.max(car.lastRaw, DEATH_BLAST_RAW), ev, this.other(car));
    for (const slot of SLOT_IDS) {
      if (car.parts[slot]) this.detachPart(car, slot, 'destroyed', ev);
    }
    car.omega = 6;
    car.hitFlash = 1;
    ev.push({ type: 'core_destroyed', car: car.side });
  }

  // ----- bounds & verdict --------------------------------------------------

  private checkBounds(ev: ClashEvent[]): void {
    for (const car of this.cars()) {
      if (car.out || car.destroyed || Math.abs(car.x) <= this.rail.half) continue;
      car.out = true;
      car.outTick = this.tickCount;
      ev.push({ type: 'out_of_bounds', car: car.side });
    }
  }

  /**
   * Two-phase verdict. Destructions and outs raised during the tick are all
   * settled first; only then is the round called, so a same-frame trade is
   * judged on what each machine has left rather than on who died first.
   */
  private settleVerdict(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    const pOut = p.out || p.destroyed;
    const eOut = e !== null && (e.out || e.destroyed);
    if (!pOut && !eOut) return;
    if (pOut && eOut && e) {
      const anyDestroyed = p.destroyed || e.destroyed;
      this.decide(this.byIntegrity(), anyDestroyed ? 'mutual_destruction' : 'out_of_bounds', ev);
      return;
    }
    const dead = pOut ? p : e;
    const alive = pOut ? e : p;
    if (!dead || !alive) return;
    if (dead.destroyed) {
      this.decide(alive.side, 'core_destroyed', ev);
      return;
    }
    // A lone out waits a quarter second for the other machine before it is final.
    if (this.tickCount - dead.outTick >= DOUBLE_OUT_TICKS) this.decide(alive.side, 'out_of_bounds', ev);
  }

  private checkTimeout(ev: ClashEvent[]): void {
    if (this.winner !== null || this.tickCount < this.maxTicks) return;
    if (!this.enemy) {
      const cleared = this.blocksBroken >= WALL_BLOCK_COUNT;
      this.decide(cleared ? 'player' : 'enemy', cleared ? 'wall_cleared' : 'timeout', ev);
      return;
    }
    // Ties go to the player: a stalemate is never the audience's fault
    this.decide(this.byIntegrity(), 'timeout', ev);
  }

  // ----- snapshots ---------------------------------------------------------

  private snapCar(car: CarSim): CarSnapshot {
    const parts: Partial<Record<SlotId, PartSnapshot>> = {};
    for (const slot of SLOT_IDS) {
      const pr = car.parts[slot];
      if (pr) parts[slot] = { id: pr.id, star: pr.star, hp: pr.hp, maxHp: pr.maxHp };
    }
    return {
      side: car.side,
      name: car.name,
      chassis: car.chassis.id,
      x: car.x,
      y: car.y,
      vx: car.vx,
      vy: car.vy,
      pitch: car.pitch,
      hp: car.hp,
      maxHp: car.maxHp,
      mass: car.mass,
      thrustNow: car.thrustNow,
      thrustMax: car.thrusters.reduce((sum, th) => sum + th.base * th.weight, 0) * car.overclock + BASE_THRUST,
      stun: car.thrustCut,
      destroyed: car.destroyed,
      out: car.out,
      launched: car.launched,
      hitFlash: car.hitFlash,
      slipping: car.slipping,
      burning: car.burnUntil >= this.tickCount ? car.burnDps : 0,
      parts,
      captured: car.captured.map((c) => c.id),
    };
  }

  // ----- debris ------------------------------------------------------------

  private updateDebris(): void {
    for (const d of this.debris) {
      if (d.rest) continue;
      d.vy -= GRAVITY * CLASH_DT;
      d.x += d.vx * CLASH_DT;
      d.y += d.vy * CLASH_DT;
      d.z += d.vz * CLASH_DT;
      d.rot += d.spin * CLASH_DT;
      d.roll += d.rollSpin * CLASH_DT;
      const gy = groundHeight(d.x, d.z, this.rail.end) + 0.18;
      if (d.y <= gy) {
        d.y = gy;
        if (d.vy < -1.2) {
          d.vy = -d.vy * 0.38;
          d.vx *= 0.7;
          d.vz *= 0.7;
          d.spin *= 0.6;
        } else {
          d.vy = 0;
          d.vx *= 0.86;
          d.vz *= 0.86;
          d.spin *= 0.8;
          d.rollSpin *= 0.8;
          if (Math.abs(d.vx) + Math.abs(d.vz) < 0.15 && Math.abs(d.spin) < 0.8) {
            d.rest = true;
            d.spin = 0;
            d.rollSpin = 0;
            d.vx = 0;
            d.vz = 0;
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function createClash(cfg: ClashConfig): Clash {
  const sim = new ClashSolver(cfg);
  return {
    target: sim.target,
    step: () => sim.step(),
    getSnapshot: () => sim.getSnapshot(),
    isDone: () => sim.isDone(),
    getResult: () => sim.getResult(),
  };
}

/** Runs a clash to completion in one go (tests, fast-forward, replay). */
export function runClash(cfg: ClashConfig): ClashRun {
  const sim = new ClashSolver(cfg);
  const events: ClashEvent[] = [];
  while (!sim.isDone()) events.push(...sim.step());
  const result = sim.getResult();
  if (!result) throw new Error('runClash: simulation finished without a verdict');
  return { result, events, snapshot: sim.getSnapshot() };
}

/** Balance-probe variant: same solve, no event log retained. */
export function runClashLean(cfg: ClashConfig): { readonly result: ClashResult; readonly snapshot: ClashSnapshot } {
  const sim = new ClashSolver(cfg);
  while (!sim.isDone()) sim.step();
  const result = sim.getResult();
  if (!result) throw new Error('runClashLean: simulation finished without a verdict');
  return { result, snapshot: sim.getSnapshot() };
}
