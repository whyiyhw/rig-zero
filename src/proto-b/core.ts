/**
 * RIG-0 PROTO-B — deterministic 2.5D single-track clash core.
 *
 * Zero-dependency pure TypeScript: no `three`, no DOM, no Worker.
 * Fixed 120 Hz tick + seeded Mulberry32 PRNG => identical seeds replay bit-for-bit.
 *
 * World model (2.5D): x = position along the single rail, y = height above the rail,
 * pitch = nose-up angle of a machine. z (depth toward the camera) is visual only but is
 * still integrated here so debris scatter replays identically.
 *
 * Rules of thumb used below:
 * - Machines charge head-on from opposite spawn points; thrust ramps up over a short ignition.
 * - Impact energy is the kinetic energy of the closing speed over the reduced mass.
 * - Parts are both armour and weapon: damage routes through them before the chassis.
 * - A machine loses when it is shoved past its home rail end or its chassis gives out.
 */

export const PART_IDS = ['rocket', 'anvil', 'spring', 'magnet', 'bomb', 'duck_head'] as const;
export type PartId = (typeof PART_IDS)[number];
export const SLOT_IDS = ['front', 'top', 'back', 'core'] as const;
export type SlotId = (typeof SLOT_IDS)[number];
export type Side = 'player' | 'enemy';
export type Loadout = Partial<Record<SlotId, PartId>>;

export interface PartSpec {
  readonly id: PartId;
  readonly label: string;
  /** kg */
  readonly mass: number;
  /** N of thrust at 1.0x */
  readonly thrust: number;
  /** Outgoing impact multiplier (additive with other parts) */
  readonly power: number;
  /** Durability */
  readonly hp: number;
  /** Where the conveyor auto-installs it */
  readonly slot: SlotId;
}

export const PART_SPECS: Readonly<Record<PartId, PartSpec>> = {
  rocket: { id: 'rocket', label: '火箭', mass: 4, thrust: 155, power: 1, hp: 60, slot: 'back' },
  anvil: { id: 'anvil', label: '铁砧', mass: 16, thrust: 0, power: 2, hp: 120, slot: 'front' },
  spring: { id: 'spring', label: '弹簧', mass: 6, thrust: 0, power: 1.1, hp: 60, slot: 'front' },
  magnet: { id: 'magnet', label: '磁铁', mass: 9, thrust: 0, power: 1, hp: 75, slot: 'front' },
  bomb: { id: 'bomb', label: '炸弹', mass: 6, thrust: 0, power: 1, hp: 20, slot: 'core' },
  duck_head: { id: 'duck_head', label: '鸭头', mass: 2, thrust: 0, power: 1, hp: 35, slot: 'top' },
};

// ---------------------------------------------------------------------------
// Tunables (exported so tests and balance probes read the same numbers)
// ---------------------------------------------------------------------------
export const TICK_HZ = 120;
export const DT = 1 / TICK_HZ;
/** Hard cap before the integrity verdict (6 s of sim time) */
export const MAX_TICKS = 720;
/** Flying-debris grace period after the verdict */
export const SETTLE_TICKS = 150;
/** A machine whose centre passes this far behind its own spawn side has left the rail */
export const TRACK_HALF = 5.6;
/** The rail physically ends here; anything beyond falls off */
export const TRACK_END = 5.9;
export const SPAWN_X = 3.4;
export const CAR_HALF = 0.7;
export const CAR_NOSE_Y = 0.5;
export const CAR_TOP = 0.92;
export const CHASSIS_MASS = 24;
export const CHASSIS_HP = 90;
/** Factory wheel motors: guarantees every chassis can still crawl forward */
export const BASE_THRUST = 40;

export const WALL_COLUMNS = 3;
export const WALL_ROWS = 6;
export const WALL_BLOCK_COUNT = WALL_COLUMNS * WALL_ROWS;
export const BLOCK_MASS = 1.6;
const BLOCK_W = 0.6;
const BLOCK_H = 0.42;
const WALL_X0 = 2.7;
const WALL_COL_GAP = 0.64;
/** Near face of the dummy wall's last column: a machine whose nose reaches it has broken through */
const WALL_BRAKE_X = WALL_X0 + (WALL_COLUMNS - 1) * WALL_COL_GAP - BLOCK_W / 2;

export const OVERCLOCK_MIN = 1;
export const OVERCLOCK_MAX = 2;
/** Knob detent spacing (also the quantisation used by the ?vs= code) */
export const OVERCLOCK_STEP = 0.05;
/** Above this the heat gauge enters the red zone */
export const RED_ZONE_OC = 1.4;
/** Shake-off probability at the far end of the red zone */
export const SHAKEOFF_CHANCE_MAX = 0.35;
export const CRIT_MULT = 1.5;

const GRAVITY = 12.5;
const THRUST_RAMP_SEC = 0.35;
const RESTITUTION = 0.5;
/** Thrust cut after a hit so machines separate and ram again instead of grinding */
const RATTLE_SEC = 0.36;
/** Rolling resistance (1/s): enough to stop a coasting machine, too small to notice under thrust */
const ROLL_FRICTION = 0.12;
const BRAKE_FRICTION = 6;
const HIT_MIN_VREL = 0.6;
const SPRING_VY = 4.6;
/** Backward impulse of the spring ram (N·s): heavy machines fly far less */
const SPRING_IMPULSE = 110;
const SPRING_SLAM_FACTOR = 0.55;
const BOMB_MULT = 1.5;
const BLAST_RADIUS = 2.8;
const BLAST_KICK = 45;
const MAGNET_RANGE = 2.4;
/** Parts heavier than this are bolted down too well to be yanked */
const MAGNET_MAX_MASS = 12;
const DUCK_CRIT_CHANCE = 0.4;
const DMG_PER_JOULE = 0.03;
/** Extra knockback per point of damage taken (m/s per HP, before inverse mass) */
const STAGGER_K = 1.3;
const PITCH_PER_ACCEL = 0.022;
const PITCH_MAX = 0.26;
const PITCH_K = 90;
const PITCH_C = 7;
const RAIL_HALF_Z = 0.7;
const DESK_Y = -0.35;

/** Part anchor positions in chassis-local space (+x = nose) */
export const SLOT_OFFSETS: Readonly<Record<SlotId, readonly [number, number]>> = {
  front: [0.74, 0.46],
  top: [-0.26, 0.86],
  back: [-0.8, 0.5],
  core: [0.26, 0.86],
};

export interface WallBlockLayout {
  readonly id: number;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
}

/** Static grid of the 18 dummy blocks; column 0 is the face the player hits first. */
export function wallLayout(): readonly WallBlockLayout[] {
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

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------
interface Rng {
  next(): number;
  range(min: number, max: number): number;
  int(minInclusive: number, maxExclusive: number): number;
}

function createRng(seed: number): Rng {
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
// Build maths
// ---------------------------------------------------------------------------
export interface BuildStats {
  readonly mass: number;
  /** Total thrust in N at the given overclock */
  readonly thrust: number;
  readonly power: number;
  readonly maxHp: number;
  readonly partCount: number;
  readonly hasRocket: boolean;
  readonly hasSpring: boolean;
  readonly hasMagnet: boolean;
  readonly hasBomb: boolean;
  readonly hasDuck: boolean;
  /** 0..1 heat shown on the gauge */
  readonly heat: number;
  readonly redZone: boolean;
  readonly shakeOffChance: number;
}

export function clampOverclock(oc: number): number {
  if (!Number.isFinite(oc)) return OVERCLOCK_MIN;
  return Math.min(OVERCLOCK_MAX, Math.max(OVERCLOCK_MIN, oc));
}

/** 0 at 1.0x, 1 at 2.0x */
export function heatOf(oc: number): number {
  return clampOverclock(oc) - OVERCLOCK_MIN;
}

export function isRedZone(oc: number): boolean {
  return clampOverclock(oc) > RED_ZONE_OC;
}

/** Linear from 0 just above the red line to SHAKEOFF_CHANCE_MAX at 2.0x */
export function shakeOffChance(oc: number): number {
  const v = clampOverclock(oc);
  if (v <= RED_ZONE_OC) return 0;
  return ((v - RED_ZONE_OC) / (OVERCLOCK_MAX - RED_ZONE_OC)) * SHAKEOFF_CHANCE_MAX;
}

export function massOfLoadout(loadout: Loadout): number {
  let mass = CHASSIS_MASS;
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (p) mass += PART_SPECS[p].mass;
  }
  return mass;
}

export function maxHpOfLoadout(loadout: Loadout): number {
  let hp = CHASSIS_HP;
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (p) hp += PART_SPECS[p].hp;
  }
  return hp;
}

export function powerOfLoadout(loadout: Loadout): number {
  let power = 1;
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (p) power += PART_SPECS[p].power - 1;
  }
  return power;
}

export function computeBuildStats(loadout: Loadout, overclock: number): BuildStats {
  const oc = clampOverclock(overclock);
  let rocketThrust = 0;
  let partCount = 0;
  let hasSpring = false;
  let hasMagnet = false;
  let hasBomb = false;
  let hasDuck = false;
  let hasRocket = false;
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (!p) continue;
    partCount++;
    if (p === 'rocket') {
      // Stacked rockets share the same fuel line: each extra one adds 60%
      rocketThrust += PART_SPECS.rocket.thrust * (hasRocket ? 0.6 : 1);
      hasRocket = true;
    } else if (p === 'spring') hasSpring = true;
    else if (p === 'magnet') hasMagnet = true;
    else if (p === 'bomb') hasBomb = true;
    else if (p === 'duck_head') hasDuck = true;
  }
  // Single expression shared with the live sim so prediction and reality agree bit-for-bit
  const thrust = BASE_THRUST + rocketThrust * oc;
  return {
    mass: massOfLoadout(loadout),
    thrust,
    power: powerOfLoadout(loadout),
    maxHp: maxHpOfLoadout(loadout),
    partCount,
    hasRocket,
    hasSpring,
    hasMagnet,
    hasBomb,
    hasDuck,
    heat: heatOf(oc),
    redZone: isRedZone(oc),
    shakeOffChance: shakeOffChance(oc),
  };
}

/** Where a conveyor part lands when tapped: its home slot, else the first free one. */
export function suggestSlot(loadout: Loadout, part: PartId): SlotId | null {
  const preferred = PART_SPECS[part].slot;
  if (!loadout[preferred]) return preferred;
  for (const slot of SLOT_IDS) {
    if (!loadout[slot]) return slot;
  }
  return null;
}

/** Seeded 3-of-6 conveyor offer (distinct parts). */
export function pickConveyorParts(seed: number, count = 3): PartId[] {
  const rng = createRng((seed ^ 0x5bd1e995) | 0);
  const pool = [...PART_IDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, Math.min(count, pool.length));
}

/** "鸭头火箭铁砧机" style model name derived from the installed parts. */
export function modelTitle(loadout: Loadout): string {
  let name = '';
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (p) name += PART_SPECS[p].label;
  }
  return `${name || '裸底盘'}机`;
}

// ---------------------------------------------------------------------------
// ?vs=CODE challenge codec (reversible)
// ---------------------------------------------------------------------------
/** 32 unambiguous symbols: no I, O, 0, 1 */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_SLOT_CHARS = PART_IDS.length + 1; // empty + one per part
const CODE_OC_STEPS = Math.round((OVERCLOCK_MAX - OVERCLOCK_MIN) / OVERCLOCK_STEP); // 20

export interface VsCode {
  readonly loadout: Loadout;
  readonly overclock: number;
}

/** Snap an arbitrary knob reading onto the detents used by the codec. */
export function snapOverclock(oc: number): number {
  const v = clampOverclock(oc);
  const idx = Math.round(((v - OVERCLOCK_MIN) / (OVERCLOCK_MAX - OVERCLOCK_MIN)) * CODE_OC_STEPS);
  return OVERCLOCK_MIN + idx / CODE_OC_STEPS;
}

function overclockIndex(oc: number): number {
  return Math.round(
    ((clampOverclock(oc) - OVERCLOCK_MIN) / (OVERCLOCK_MAX - OVERCLOCK_MIN)) * CODE_OC_STEPS,
  );
}

/**
 * 6 characters: [front][top][back][core] (A = empty, B..G = part) + overclock detent + checksum.
 */
export function encodeVsCode(loadout: Loadout, overclock = OVERCLOCK_MIN): string {
  let body = '';
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    body += CODE_ALPHABET[p ? PART_IDS.indexOf(p) + 1 : 0];
  }
  body += CODE_ALPHABET[overclockIndex(overclock)];
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += CODE_ALPHABET.indexOf(body[i]) * (i + 1);
  return body + CODE_ALPHABET[sum % CODE_ALPHABET.length];
}

export function decodeVsCode(code: string): VsCode | null {
  const clean = code.trim().toUpperCase();
  if (clean.length !== 6) return null;
  const idx: number[] = [];
  for (const ch of clean) {
    const v = CODE_ALPHABET.indexOf(ch);
    if (v < 0) return null;
    idx.push(v);
  }
  let sum = 0;
  for (let i = 0; i < 5; i++) sum += idx[i] * (i + 1);
  if (CODE_ALPHABET[sum % CODE_ALPHABET.length] !== clean[5]) return null;
  const loadout: Loadout = {};
  for (let i = 0; i < SLOT_IDS.length; i++) {
    const v = idx[i];
    if (v >= CODE_SLOT_CHARS) return null;
    if (v > 0) loadout[SLOT_IDS[i]] = PART_IDS[v - 1];
  }
  const ocIdx = idx[4];
  if (ocIdx > CODE_OC_STEPS) return null;
  return { loadout, overclock: OVERCLOCK_MIN + ocIdx / CODE_OC_STEPS };
}

// ---------------------------------------------------------------------------
// Targets & ghosts
// ---------------------------------------------------------------------------
export interface GhostPreset {
  readonly name: string;
  readonly loadout: Loadout;
  readonly overclock: number;
}

/**
 * Rounds 2-5 opponents. Their overclock is a real knob reading, so it stays inside 1.0x-2.0x
 * (anything lower would silently be clamped back up to 1.0x by the car itself).
 */
export const GHOSTS: readonly GhostPreset[] = [
  { name: '@DUCK_LORD', loadout: { back: 'rocket', top: 'duck_head' }, overclock: 1 },
  { name: '@ANVIL_99', loadout: { back: 'rocket', front: 'anvil' }, overclock: 1 },
  { name: '@MAGNETO', loadout: { back: 'rocket', front: 'magnet', top: 'duck_head' }, overclock: 1.2 },
  { name: '@UNIT_00', loadout: { back: 'rocket', front: 'anvil', top: 'duck_head', core: 'bomb' }, overclock: 1.15 },
];

export type ClashTarget =
  | { readonly kind: 'wall' }
  | {
      readonly kind: 'ghost';
      readonly name: string;
      readonly loadout: Loadout;
      readonly overclock: number;
    };

/** Round 1 = dummy wall, rounds 2-5 = ghosts (a ?vs= code replaces the final opponent). */
export function targetForRound(round: number, vsOverride: VsCode | null = null): ClashTarget {
  if (round <= 1) return { kind: 'wall' };
  if (round >= 5 && vsOverride) {
    return {
      kind: 'ghost',
      name: `@GHOST·${encodeVsCode(vsOverride.loadout, vsOverride.overclock)}`,
      loadout: { ...vsOverride.loadout },
      overclock: vsOverride.overclock,
    };
  }
  const ghost = GHOSTS[Math.min(GHOSTS.length - 1, Math.max(0, round - 2))];
  return { kind: 'ghost', name: ghost.name, loadout: { ...ghost.loadout }, overclock: ghost.overclock };
}

export interface ClashConfig {
  readonly player: Loadout;
  readonly overclock: number;
  readonly target: ClashTarget;
  readonly seed: number;
}

// ---------------------------------------------------------------------------
// Events & snapshots
// ---------------------------------------------------------------------------
export type AudioTag = 'quack' | 'anvil' | 'spring' | 'bomb';

export interface DebrisState {
  readonly id: number;
  readonly kind: 'part' | 'junk';
  readonly part: PartId | null;
  /** Colour/shape variant for junk blocks and captured-part lookups */
  readonly variant: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Tumble in the rail plane */
  rot: number;
  spin: number;
  /** Roll around the rail axis (visual) */
  roll: number;
  rollSpin: number;
  rest: boolean;
}

export type WinReason = 'wall_cleared' | 'out_of_bounds' | 'core_destroyed' | 'timeout';

export type ClashEvent =
  | {
      readonly type: 'shakeoff';
      readonly car: Side;
      readonly slot: SlotId;
      readonly part: PartId;
      readonly debrisId: number;
    }
  | {
      readonly type: 'magnet_yank';
      readonly car: Side;
      readonly target: Side;
      readonly part: PartId;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'hit';
      readonly x: number;
      readonly y: number;
      /** Raw kinetic energy of the closing speed (J) */
      readonly energy: number;
      /** Raw energy x player power x crit, i.e. what the LED ticker shows (J) */
      readonly joules: number;
      readonly crit: boolean;
      readonly combo: number;
      readonly tags: readonly AudioTag[];
      readonly playerDealt: number;
      readonly enemyDealt: number;
      /** Whose nose rode high enough to strike the other machine's top slot first */
      readonly highHit: Side | null;
    }
  | {
      readonly type: 'wall_break';
      readonly index: number;
      readonly cause: 'direct' | 'topple' | 'blast';
      readonly x: number;
      readonly y: number;
      readonly joules: number;
      readonly debrisId: number;
      readonly combo: number;
    }
  | {
      readonly type: 'break';
      readonly car: Side;
      readonly slot: SlotId;
      readonly part: PartId;
      readonly cause: 'hit' | 'slam' | 'bomb' | 'destroyed';
      readonly debrisId: number;
    }
  | { readonly type: 'second_slam'; readonly car: Side; readonly x: number; readonly joules: number; readonly combo: number }
  | {
      readonly type: 'bomb_blast';
      readonly car: Side;
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly energy: number;
      readonly joules: number;
      readonly combo: number;
    }
  | { readonly type: 'out_of_bounds'; readonly car: Side }
  | { readonly type: 'core_destroyed'; readonly car: Side }
  | { readonly type: 'end'; readonly winner: Side; readonly reason: WinReason };

export interface ClashResult {
  readonly winner: Side;
  readonly reason: WinReason;
  readonly decideTick: number;
  readonly blocksBroken: number;
  readonly maxHitEnergy: number;
  readonly totalEnergy: number;
  readonly maxCombo: number;
}

export interface PartSnapshot {
  readonly id: PartId;
  readonly hp: number;
  readonly maxHp: number;
}

export interface CarSnapshot {
  readonly side: Side;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly pitch: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly mass: number;
  /** Current thrust in N (0 while rattling / airborne) */
  readonly thrustNow: number;
  readonly thrustMax: number;
  readonly destroyed: boolean;
  readonly out: boolean;
  readonly launched: boolean;
  readonly hitFlash: number;
  readonly parts: Partial<Record<SlotId, PartSnapshot>>;
  /** Opponent parts ripped away by a magnet */
  readonly captured: readonly PartId[];
}

export interface BlockSnapshot {
  readonly id: number;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly falling: boolean;
  readonly tilt: number;
}

export interface ClashSnapshot {
  readonly tick: number;
  readonly time: number;
  readonly player: CarSnapshot;
  readonly enemy: CarSnapshot | null;
  readonly debris: readonly DebrisState[];
  readonly blocks: readonly BlockSnapshot[];
  readonly combo: number;
  readonly totalEnergy: number;
  readonly maxHitEnergy: number;
  readonly blocksBroken: number;
  readonly done: boolean;
  readonly result: ClashResult | null;
}

export interface Clash {
  readonly target: ClashTarget;
  /** Advance exactly one tick and return everything that happened */
  step(): ClashEvent[];
  getSnapshot(): ClashSnapshot;
  isDone(): boolean;
  getResult(): ClashResult | null;
}

export interface ClashRun {
  readonly result: ClashResult;
  readonly events: readonly ClashEvent[];
  readonly snapshot: ClashSnapshot;
}

// ---------------------------------------------------------------------------
// Shared charge integration — used by BOTH the live sim and the predictor so
// the LED "predicted impact energy" equals the real first impact exactly.
// ---------------------------------------------------------------------------
interface ChargeBody {
  readonly dir: number;
  readonly mass: number;
  readonly thrust: number;
  vx: number;
  x: number;
}

function chargeTick(b: ChargeBody, friction: number, ramp: number): void {
  b.vx -= b.vx * friction * DT;
  b.vx += ((b.dir * b.thrust * ramp) / b.mass) * DT;
  b.x += b.vx * DT;
}

function wallFrontX(): number {
  return WALL_X0 - BLOCK_W / 2;
}

/**
 * Forward-integrates the charge phase only (no RNG, no parts breaking) and returns the
 * delivered energy of the first impact in joules: raw closing energy x player power.
 */
export function predictImpactEnergy(player: Loadout, overclock: number, target: ClashTarget): number {
  const stats = computeBuildStats(player, overclock);
  const p: ChargeBody = { dir: 1, mass: stats.mass, thrust: stats.thrust, vx: 0, x: -SPAWN_X };

  if (target.kind === 'wall') {
    for (let t = 1; t <= MAX_TICKS; t++) {
      chargeTick(p, ROLL_FRICTION, Math.min(1, (t * DT) / THRUST_RAMP_SEC));
      if (p.x + CAR_HALF >= wallFrontX()) break;
    }
    return 0.5 * p.mass * p.vx * p.vx * stats.power;
  }

  const gs = computeBuildStats(target.loadout, target.overclock);
  const e: ChargeBody = { dir: -1, mass: gs.mass, thrust: gs.thrust, vx: 0, x: SPAWN_X };
  for (let t = 1; t <= MAX_TICKS; t++) {
    const ramp = Math.min(1, (t * DT) / THRUST_RAMP_SEC);
    chargeTick(p, ROLL_FRICTION, ramp);
    chargeTick(e, ROLL_FRICTION, ramp);
    if (e.x - CAR_HALF - (p.x + CAR_HALF) <= 0) break;
  }
  const vRel = p.vx - e.vx;
  const mu = (p.mass * e.mass) / (p.mass + e.mass);
  return 0.5 * mu * vRel * vRel * stats.power;
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------
interface PartRuntime {
  readonly id: PartId;
  hp: number;
}

interface CarSim {
  readonly side: Side;
  readonly dir: number;
  readonly name: string;
  readonly overclock: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pitch: number;
  omega: number;
  hp: number;
  readonly maxHp: number;
  mass: number;
  thrust: number;
  thrustNow: number;
  thrustCut: number;
  /** Punched through the dummy wall: engine off and braking for the rest of the round */
  braked: boolean;
  parts: Partial<Record<SlotId, PartRuntime>>;
  readonly captured: PartId[];
  magnetDone: boolean;
  launched: boolean;
  slamArmed: boolean;
  slamDamage: number;
  slamJoules: number;
  destroyed: boolean;
  out: boolean;
  hitFlash: number;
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

function normalizeAngle(a: number): number {
  const m = a % (Math.PI * 2);
  return m > Math.PI ? m - Math.PI * 2 : m < -Math.PI ? m + Math.PI * 2 : m;
}

function groundHeight(x: number, z: number): number {
  return Math.abs(x) <= TRACK_END && Math.abs(z) <= RAIL_HALF_Z ? 0 : DESK_Y;
}

function createCar(side: Side, loadout: Loadout, overclock: number, name: string): CarSim {
  const parts: Partial<Record<SlotId, PartRuntime>> = {};
  for (const slot of SLOT_IDS) {
    const p = loadout[slot];
    if (p) parts[slot] = { id: p, hp: PART_SPECS[p].hp };
  }
  const stats = computeBuildStats(loadout, overclock);
  return {
    side,
    dir: side === 'player' ? 1 : -1,
    name,
    overclock: clampOverclock(overclock),
    x: side === 'player' ? -SPAWN_X : SPAWN_X,
    y: 0,
    vx: 0,
    vy: 0,
    pitch: 0,
    omega: 0,
    hp: CHASSIS_HP,
    maxHp: stats.maxHp,
    mass: stats.mass,
    thrust: stats.thrust,
    thrustNow: 0,
    thrustCut: 0,
    braked: false,
    parts,
    captured: [],
    magnetDone: false,
    launched: false,
    slamArmed: false,
    slamDamage: 0,
    slamJoules: 0,
    destroyed: false,
    out: false,
    hitFlash: 0,
  };
}

function hasPart(car: CarSim, id: PartId): boolean {
  for (const slot of SLOT_IDS) {
    if (car.parts[slot]?.id === id) return true;
  }
  return false;
}

function powerOf(car: CarSim): number {
  let power = 1;
  for (const slot of SLOT_IDS) {
    const pr = car.parts[slot];
    if (pr) power += PART_SPECS[pr.id].power - 1;
  }
  return power;
}

class ClashSim {
  readonly target: ClashTarget;
  private readonly rng: Rng;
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
  private readonly debris: DebrisState[] = [];
  private readonly blocks: BlockSim[] = [];
  private readonly player: CarSim;
  private readonly enemy: CarSim | null;
  private cache: ClashSnapshot | null = null;

  constructor(cfg: ClashConfig) {
    this.target = cfg.target;
    this.rng = createRng(cfg.seed);
    this.player = createCar('player', cfg.player, cfg.overclock, 'UNIT-0');
    this.enemy =
      cfg.target.kind === 'ghost'
        ? createCar('enemy', cfg.target.loadout, cfg.target.overclock, cfg.target.name)
        : null;

    if (cfg.target.kind === 'wall') {
      for (const b of wallLayout()) {
        this.blocks.push({ ...b, alive: true, falling: false, vx: 0, vy: 0, tilt: 0 });
      }
    }
  }

  step(): ClashEvent[] {
    if (this.finished) return [];
    this.cache = null;
    const ev: ClashEvent[] = [];
    this.tickCount++;
    if (this.tickCount === 1) this.resolveLaunchRisk(ev);

    this.integrateCar(this.player, ev);
    if (this.enemy) this.integrateCar(this.enemy, ev);
    this.updateDebris();

    if (this.enemy) {
      this.checkMagnets(ev);
      this.resolveContact(ev);
    } else {
      this.updateWall(ev);
    }

    this.checkBounds(ev);
    this.checkTimeout(ev);

    if (this.winner && this.tickCount >= this.settleUntil) this.finished = true;
    return ev;
  }

  isDone(): boolean {
    return this.finished;
  }

  getResult(): ClashResult | null {
    if (!this.winner || !this.reason) return null;
    return {
      winner: this.winner,
      reason: this.reason,
      decideTick: this.decideTick,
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
      time: this.tickCount * DT,
      player: this.snapCar(this.player),
      enemy: this.enemy ? this.snapCar(this.enemy) : null,
      debris: this.debris.map((d) => ({ ...d })),
      blocks: this.blocks
        .filter((b) => b.alive)
        .map((b) => ({ id: b.id, col: b.col, row: b.row, x: b.x, y: b.y, falling: b.falling, tilt: b.tilt })),
      combo: this.combo,
      totalEnergy: this.totalEnergy,
      maxHitEnergy: this.maxHitEnergy,
      blocksBroken: this.blocksBroken,
      done: this.finished,
      result: this.getResult(),
    };
    this.cache = snap;
    return snap;
  }

  private snapCar(car: CarSim): CarSnapshot {
    const parts: Partial<Record<SlotId, PartSnapshot>> = {};
    for (const slot of SLOT_IDS) {
      const pr = car.parts[slot];
      if (pr) parts[slot] = { id: pr.id, hp: pr.hp, maxHp: PART_SPECS[pr.id].hp };
    }
    return {
      side: car.side,
      name: car.name,
      x: car.x,
      y: car.y,
      vx: car.vx,
      vy: car.vy,
      pitch: car.pitch,
      hp: car.hp,
      maxHp: car.maxHp,
      mass: car.mass,
      thrustNow: car.thrustNow,
      thrustMax: car.thrust,
      destroyed: car.destroyed,
      out: car.out,
      launched: car.launched,
      hitFlash: car.hitFlash,
      parts,
      captured: [...car.captured],
    };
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
    if (this.winner) return;
    this.winner = winner;
    this.reason = reason;
    this.decideTick = this.tickCount;
    this.settleUntil = this.tickCount + SETTLE_TICKS;
    ev.push({ type: 'end', winner, reason });
  }

  private recalc(car: CarSim): void {
    let mass = CHASSIS_MASS;
    let rocketThrust = 0;
    let hasRocket = false;
    for (const slot of SLOT_IDS) {
      const pr = car.parts[slot];
      if (!pr) continue;
      mass += PART_SPECS[pr.id].mass;
      if (pr.id === 'rocket') {
        rocketThrust += PART_SPECS.rocket.thrust * (hasRocket ? 0.6 : 1);
        hasRocket = true;
      }
    }
    for (const p of car.captured) mass += PART_SPECS[p].mass;
    car.mass = mass;
    car.thrust = BASE_THRUST + rocketThrust * car.overclock;
  }

  private spawnDebris(init: Omit<DebrisState, 'id'>): DebrisState {
    const d: DebrisState = { id: this.nextDebrisId++, ...init };
    this.debris.push(d);
    return d;
  }

  // ----- launch ------------------------------------------------------------
  /** Overclocking into the red zone can rattle one external part loose at ignition. */
  private resolveLaunchRisk(ev: ClashEvent[]): void {
    const cars = this.enemy ? [this.player, this.enemy] : [this.player];
    for (const car of cars) {
      const chance = shakeOffChance(car.overclock);
      if (chance <= 0 || this.rng.next() >= chance) continue;
      const slots = SLOT_IDS.filter((s) => car.parts[s] !== undefined);
      if (slots.length === 0) continue;
      const slot = slots[this.rng.int(0, slots.length)];
      const pr = car.parts[slot];
      if (!pr) continue;
      delete car.parts[slot];
      this.recalc(car);
      const d = this.detachDebris(car, slot, pr.id, 5.5);
      ev.push({ type: 'shakeoff', car: car.side, slot, part: pr.id, debrisId: d.id });
    }
  }

  // ----- per-tick integration ---------------------------------------------
  private integrateCar(car: CarSim, ev: ClashEvent[]): void {
    if (car.thrustCut > 0) car.thrustCut = Math.max(0, car.thrustCut - DT);
    if (car.hitFlash > 0) car.hitFlash = Math.max(0, car.hitFlash - DT * 2.5);

    const onRail = Math.abs(car.x) <= TRACK_END;
    const grounded = onRail && car.y <= 1e-6 && car.vy <= 0;
    const ramp = Math.min(1, (this.tickCount * DT) / THRUST_RAMP_SEC);
    // Engines cut at the verdict (and after a wall punch-through): the winner rolls to a stop
    // on the rail instead of crawling on until it drops off the far end
    const braking = car.braked || this.winner !== null;
    const canThrust = grounded && !car.destroyed && !car.out && car.thrustCut <= 0 && !braking;

    car.thrustNow = canThrust ? car.thrust * ramp : 0;
    if (canThrust) chargeTick(car, ROLL_FRICTION, ramp);
    else {
      car.vx -= car.vx * (braking ? BRAKE_FRICTION : ROLL_FRICTION) * DT;
      car.x += car.vx * DT;
    }

    if (!grounded) {
      car.vy -= GRAVITY * DT;
      car.y += car.vy * DT;
      if (onRail && !car.out && car.y <= 0) this.land(car, ev);
    }

    if (grounded && !car.out) {
      // Nose lifts with acceleration and bobs back on its suspension
      const eq = car.thrustNow > 0 ? Math.min(PITCH_MAX, PITCH_PER_ACCEL * (car.thrustNow / car.mass)) : 0;
      car.omega += (PITCH_K * (eq - car.pitch) - PITCH_C * car.omega) * DT;
    }
    car.pitch += car.omega * DT;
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
    // Second slam: the spring flung this machine up, the rail finishes the job
    car.slamArmed = false;
    const slamDamage = car.slamDamage;
    car.slamDamage = 0;
    const combo = this.bumpCombo();
    this.addEnergy(car.slamJoules);
    ev.push({ type: 'second_slam', car: car.side, x: car.x, joules: car.slamJoules, combo });
    car.hitFlash = 1;
    if (!car.destroyed) this.applyDamage(car, slamDamage, 'mid', ev, 'slam');
    car.vy = 1.5; // small hop, lands again and settles
    car.omega *= -0.5;
  }

  // ----- dummy wall --------------------------------------------------------
  private updateWall(ev: ClashEvent[]): void {
    const car = this.player;
    // Punch-through: the engine cuts once the nose reaches the last column (that column is
    // struck on the same tick), so the machine rolls to a stop in the wreckage instead of
    // driving off the end of the rail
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
        const joules = direct === 0 ? 0.5 * car.mass * car.vx * car.vx * powerOf(car) : 0.5 * BLOCK_MASS * car.vx * car.vx;
        this.breakBlock(b, 'direct', joules, car.vx, ev);
        direct++;
        struckCols[b.col] = true;
      }
      if (direct > 0) {
        car.vx = (car.mass * car.vx) / (car.mass + direct * BLOCK_MASS);
        car.omega -= 2.2;
        if (hasPart(car, 'bomb')) this.detonate(car, 0.5 * car.mass * car.vx * car.vx, ev, null);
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
      b.vy -= GRAVITY * DT;
      b.y += b.vy * DT;
      b.x += b.vx * DT;
      b.tilt += (b.col % 2 === 0 ? 1 : -1) * 3.2 * DT;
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
    ev.push({
      type: 'wall_break',
      index: b.id,
      cause,
      x: b.x,
      y: b.y,
      joules,
      debrisId: d.id,
      combo,
    });
  }

  // ----- machine vs machine ------------------------------------------------
  private checkMagnets(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e) return;
    const gap = e.x - CAR_HALF - (p.x + CAR_HALF);
    if (gap > MAGNET_RANGE || gap < -0.2) return;
    this.tryYank(p, e, ev);
    this.tryYank(e, p, ev);
  }

  /** A live magnet rips the opponent's front part away and adds its mass to its own machine. */
  private tryYank(car: CarSim, opp: CarSim, ev: ClashEvent[]): void {
    if (car.magnetDone || car.destroyed || opp.destroyed) return;
    if (!hasPart(car, 'magnet')) return;
    const front = opp.parts.front;
    if (!front || PART_SPECS[front.id].mass > MAGNET_MAX_MASS) return;
    car.magnetDone = true;
    delete opp.parts.front;
    car.captured.push(front.id);
    this.recalc(opp);
    this.recalc(car);
    ev.push({
      type: 'magnet_yank',
      car: car.side,
      target: opp.side,
      part: front.id,
      x: opp.x + opp.dir * SLOT_OFFSETS.front[0],
      y: SLOT_OFFSETS.front[1] + opp.y,
    });
  }

  private resolveContact(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e || p.destroyed || e.destroyed || p.out || e.out) return;
    if (p.launched || e.launched) return;
    const gap = e.x - CAR_HALF - (p.x + CAR_HALF);
    if (gap > 0) return;

    // Split the overlap by inverse mass so the lighter machine yields more
    const pen = -gap;
    const total = p.mass + e.mass;
    p.x -= pen * (e.mass / total);
    e.x += pen * (p.mass / total);

    const vRel = p.vx - e.vx;
    if (vRel <= 0) return;
    const mu = (p.mass * e.mass) / total;
    if (vRel < HIT_MIN_VREL) {
      // Resting contact: inelastic impulse, thrust then shoves the coupled pair
      const j = mu * vRel;
      p.vx -= j / p.mass;
      e.vx += j / e.mass;
      return;
    }
    this.resolveHit(vRel, mu, ev);
  }

  private resolveHit(vRel: number, mu: number, ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    if (!e) return;
    const raw = 0.5 * mu * vRel * vRel;
    const pNose = CAR_NOSE_Y + Math.sin(p.pitch) * CAR_HALF;
    const eNose = CAR_NOSE_Y + Math.sin(e.pitch) * CAR_HALF;
    const highHit: Side | null = pNose - eNose > 0.1 ? 'player' : eNose - pNose > 0.1 ? 'enemy' : null;

    const pCrit = hasPart(p, 'duck_head') && this.rng.next() < DUCK_CRIT_CHANCE;
    const eCrit = hasPart(e, 'duck_head') && this.rng.next() < DUCK_CRIT_CHANCE;
    const pPower = powerOf(p);
    const ePower = powerOf(e);
    const playerDealt = raw * DMG_PER_JOULE * pPower * (pCrit ? CRIT_MULT : 1);
    const enemyDealt = raw * DMG_PER_JOULE * ePower * (eCrit ? CRIT_MULT : 1);

    // Momentum-conserving core impulse...
    const j = (1 + RESTITUTION) * mu * vRel;
    p.vx -= j / p.mass;
    e.vx += j / e.mass;
    // ...plus stagger: the harder a machine is hit, the further it is thrown (inverse-mass scaled)
    p.vx -= (STAGGER_K * enemyDealt) / p.mass;
    e.vx += (STAGGER_K * playerDealt) / e.mass;
    p.thrustCut = RATTLE_SEC;
    e.thrustCut = RATTLE_SEC;
    p.omega -= 2.6;
    e.omega -= 2.6;

    const pSpring = hasPart(p, 'spring');
    const eSpring = hasPart(e, 'spring');
    const tags: AudioTag[] = [];
    if (pCrit || eCrit) tags.push('quack');
    if (hasPart(p, 'anvil') || hasPart(e, 'anvil')) tags.push('anvil');
    if (pSpring || eSpring) tags.push('spring');
    if (hasPart(p, 'bomb') || hasPart(e, 'bomb')) tags.push('bomb');

    const joules = raw * pPower * (pCrit ? CRIT_MULT : 1);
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
    });

    if (pSpring) this.fling(e, p, raw);
    if (eSpring) this.fling(p, e, raw);
    // Damage first so freshly torn-off parts are already airborne, then the cores go off
    this.applyDamage(e, playerDealt, highHit === 'player' ? 'high' : 'mid', ev, 'hit');
    this.applyDamage(p, enemyDealt, highHit === 'enemy' ? 'high' : 'mid', ev, 'hit');
    if (hasPart(p, 'bomb')) this.detonate(p, raw, ev, e);
    if (hasPart(e, 'bomb')) this.detonate(e, raw, ev, p);
  }

  /** Spring ram: fling the opponent into the air; it takes a second hit when it lands. */
  private fling(target: CarSim, from: CarSim, raw: number): void {
    if (target.destroyed) return;
    const power = powerOf(from);
    target.launched = true;
    target.vy = SPRING_VY;
    target.vx = from.dir * Math.max(Math.abs(target.vx), SPRING_IMPULSE / target.mass);
    // One full backflip over the flight time so it lands roughly upright
    target.omega = (Math.PI * 2 * GRAVITY) / (2 * SPRING_VY);
    target.slamArmed = true;
    target.slamDamage = raw * SPRING_SLAM_FACTOR * DMG_PER_JOULE * power;
    target.slamJoules = raw * SPRING_SLAM_FACTOR * power;
    target.thrustCut = RATTLE_SEC * 1.6;
  }

  /**
   * Self-destruct core: guaranteed crit on the ticker, radial scatter of loose junk within
   * the blast radius, bonus damage to the opponent and both machines thrown apart.
   */
  private detonate(car: CarSim, raw: number, ev: ClashEvent[], opp: CarSim | null): void {
    const slot = SLOT_IDS.find((s) => car.parts[s]?.id === 'bomb');
    if (!slot) return;
    delete car.parts[slot];
    this.recalc(car);
    const bx = opp ? (this.player.x + opp.x) / 2 : car.x + car.dir * CAR_HALF;
    const by = 0.75;
    const joules = raw * BOMB_MULT * powerOf(car);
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

    car.vx -= car.dir * (BLAST_KICK / car.mass);
    if (opp) {
      opp.vx += car.dir * ((BLAST_KICK * 2.2) / opp.mass);
      opp.omega -= 3;
      if (!opp.destroyed) this.applyDamage(opp, raw * BOMB_MULT * DMG_PER_JOULE * powerOf(car), 'mid', ev, 'bomb');
    }
  }

  // ----- damage ------------------------------------------------------------
  private applyDamage(target: CarSim, amount: number, line: 'high' | 'mid', ev: ClashEvent[], cause: 'hit' | 'slam' | 'bomb'): void {
    if (amount <= 0 || target.destroyed) return;
    target.hitFlash = 1;
    let remaining = amount;
    // A high hit lands on the roof first; everything else grinds through the nose
    const order: readonly SlotId[] = line === 'high' && target.parts.top ? ['top', 'front', 'back', 'core'] : SLOT_IDS;
    for (const slot of order) {
      const pr = target.parts[slot];
      if (!pr) continue;
      if (pr.hp > remaining) {
        pr.hp -= remaining;
        return;
      }
      remaining -= pr.hp;
      pr.hp = 0;
      this.detachPart(target, slot, cause, ev);
      if (remaining <= 1e-9) return;
    }
    target.hp -= remaining;
    if (target.hp <= 0) {
      target.hp = 0;
      this.destroyCar(target, ev);
    }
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

  private detachPart(car: CarSim, slot: SlotId, cause: 'hit' | 'slam' | 'bomb' | 'destroyed', ev: ClashEvent[]): void {
    const pr = car.parts[slot];
    if (!pr) return;
    delete car.parts[slot];
    this.recalc(car);
    const d = this.detachDebris(car, slot, pr.id, 4.5);
    this.bumpCombo();
    ev.push({ type: 'break', car: car.side, slot, part: pr.id, cause, debrisId: d.id });
  }

  private destroyCar(car: CarSim, ev: ClashEvent[]): void {
    if (car.destroyed) return;
    car.destroyed = true;
    car.thrustNow = 0;
    car.launched = false;
    car.vy = 0;
    for (const slot of SLOT_IDS) {
      if (car.parts[slot]) this.detachPart(car, slot, 'destroyed', ev);
    }
    car.omega = 6;
    car.hitFlash = 1;
    ev.push({ type: 'core_destroyed', car: car.side });
    this.decide(car.side === 'player' ? 'enemy' : 'player', 'core_destroyed', ev);
  }

  // ----- bounds & verdict --------------------------------------------------
  private checkBounds(ev: ClashEvent[]): void {
    const p = this.player;
    const e = this.enemy;
    const pOver = !p.out && !p.destroyed && p.x * p.dir < -TRACK_HALF;
    const eOver = e !== null && !e.out && !e.destroyed && e.x * e.dir < -TRACK_HALF;
    if (pOver) {
      p.out = true;
      ev.push({ type: 'out_of_bounds', car: 'player' });
    }
    if (eOver) {
      e!.out = true;
      ev.push({ type: 'out_of_bounds', car: 'enemy' });
    }
    if (!pOver && !eOver) return;
    if (pOver && eOver) {
      // Photo finish: the machine with more left intact takes the round
      this.decide(this.integrityRatio(p) >= this.integrityRatio(e!) ? 'player' : 'enemy', 'out_of_bounds', ev);
      return;
    }
    this.decide(pOver ? 'enemy' : 'player', 'out_of_bounds', ev);
  }

  private checkTimeout(ev: ClashEvent[]): void {
    if (this.winner || this.tickCount < MAX_TICKS) return;
    if (!this.enemy) {
      this.decide(this.blocksBroken >= WALL_BLOCK_COUNT ? 'player' : 'enemy', 'wall_cleared', ev);
      return;
    }
    // Ties go to the player: a stalemate is never the audience's fault
    this.decide(
      this.integrityRatio(this.player) >= this.integrityRatio(this.enemy) ? 'player' : 'enemy',
      'timeout',
      ev,
    );
  }

  /** Remaining durability (chassis + parts) as a fraction of the starting pool. */
  private integrityRatio(car: CarSim): number {
    let hp = car.hp;
    for (const slot of SLOT_IDS) hp += car.parts[slot]?.hp ?? 0;
    return hp / car.maxHp;
  }

  // ----- debris ------------------------------------------------------------
  private updateDebris(): void {
    for (const d of this.debris) {
      if (d.rest) continue;
      d.vy -= GRAVITY * DT;
      d.x += d.vx * DT;
      d.y += d.vy * DT;
      d.z += d.vz * DT;
      d.rot += d.spin * DT;
      d.roll += d.rollSpin * DT;
      const gy = groundHeight(d.x, d.z) + 0.18;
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

export function createClash(cfg: ClashConfig): Clash {
  const sim = new ClashSim(cfg);
  return {
    target: sim.target,
    step: () => sim.step(),
    getSnapshot: () => sim.getSnapshot(),
    isDone: () => sim.isDone(),
    getResult: () => sim.getResult(),
  };
}

/** Runs a clash to completion in one go (tests, balance probes, fast-forward). */
export function runClash(cfg: ClashConfig): ClashRun {
  const sim = new ClashSim(cfg);
  const events: ClashEvent[] = [];
  while (!sim.isDone()) events.push(...sim.step());
  const result = sim.getResult();
  if (!result) throw new Error('runClash: simulation finished without a verdict');
  return { result, events, snapshot: sim.getSnapshot() };
}
