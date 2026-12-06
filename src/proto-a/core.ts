/**
 * RIG-0 // PROTO-A — Synthesis Reactor rule + physics core.
 *
 * Deterministic, dependency-free TypeScript: this module imports nothing and touches no
 * rendering, DOM or Worker API. The same seed plus the same command/tick sequence always
 * yields a bit-identical snapshot (IEEE-754 arithmetic only — no trig, host clocks or
 * Math.random).
 *
 * Model: a 2.5D chamber (width x height, single-unit depth) filled with circle rigid bodies
 * advanced by a fixed-step sequential-impulse solver. Same-tier units fuse on contact, the
 * fused unit emits a radial shockwave, chains multiply score, HEAT punishes idle drops and a
 * scripted ghost rival lobs scrap into the chamber.
 */

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Fixed simulation step in seconds. */
export const STEP = 1 / 120;
/** Upper bound of fixed steps consumed by one `advance()` call (spiral-of-death guard). */
export const MAX_STEPS_PER_ADVANCE = 48;

export const CHAMBER_W = 6.8;
export const CHAMBER_H = 9;
/** Overflow line height (core units). Units lingering above it trigger MELTDOWN. */
export const LINE_Y = 7.3;
/** Spawn height of a dropped unit's top edge. */
export const DROP_TOP = CHAMBER_H - 0.15;
export const DROP_COOLDOWN = 0.42;
/** Opening pulls whose drop x is locked to the chamber centre. */
export const GUIDE_DROPS = 3;
/** Scripted feed for the guided pulls: T1, T1, T2 → guarantees two growing fusions. */
export const GUIDE_QUEUE: readonly number[] = [0, 0, 1];
/** Probability that a rolled feed unit is T2 (otherwise T1). */
export const T2_DROP_CHANCE = 0.3;

export const HEAT_MAX = 100;
export const HEAT_DROP = 8;
export const HEAT_OVERCLOCK = 14;
export const HEAT_MERGE = 12;
export const HEAT_CHAIN_STEP = 6;
/** Window (sim seconds) in which a follow-up fusion extends the current chain. */
export const CHAIN_WINDOW = 1;
/** Continuous dwell above the line (sim seconds) before the chamber overflows. */
export const OVERFLOW_SEC = 1.3;
/** Let the discovery moment breathe before the blueprint choice pauses the sim. */
export const BLUEPRINT_DELAY = 1.1;
/** Sim seconds between two MELTDOWN bursts. */
export const BURST_INTERVAL = 0.12;
export const REPORT_DELAY = 0.9;
export const SCRAP_SCORE = 100;

export const TIER_COUNT = 6;
/** Score of a fused unit by tier, before the chain multiplier. */
export const BASE_SCORE: readonly number[] = [10, 30, 90, 270, 810, 2430];
export const TIER_RADIUS: readonly number[] = [0.3, 0.42, 0.57, 0.76, 1, 1.3];
export const TIER_NAME: readonly string[] = [
  'SCREW WORM',
  'WIND-UP DUCK',
  'CAPACITOR CAN',
  'MAG-CORE CUBE',
  'TURBINE',
  'ZERO CORE',
];
/** Mass grows with the square of the radius (2.5D discs), T1 === 1. */
export const TIER_MASS: readonly number[] = TIER_RADIUS.map((r) => (r / TIER_RADIUS[0]) ** 2);
/** Shockwave radius of a fusion, indexed by the fused unit's tier (index 0 unused). */
export const SHOCK_RADIUS: readonly number[] = [0, 1.5, 1.8, 2.2, 2.7, 3.3];
/** Accent colour per tier (hex) shared by FX, LED nameplate and HUD. */
export const TIER_COLOR: readonly number[] = [0xa8f000, 0xff6b1a, 0x19b8ff, 0xff3fa4, 0x7b5cff, 0x22e568];
export const SCRAP_COLOR = 0xffa23a;
export const SCRAP_RADIUS = 0.34;
const SCRAP_MASS = 1.6;

const GRAVITY = 34;
const SOLVER_ITERS = 8;
const BODY_RESTITUTION = 0.12;
const WALL_RESTITUTION = 0.2;
const BODY_FRICTION = 0.25;
/** Horizontal damping per solver iteration for bodies touching the floor. */
const FLOOR_GRIP = 0.987;
/** Floor static friction: slower horizontal speeds snap to rest. */
const REST_SPEED = 0.06;
/** Horizontal speeds this small are numerical residue and snap to zero. */
const DRIFT_EPS = 0.012;
const SLOP = 0.01;
const BAUMGARTE = 0.6;
/** Impacts slower than this do not bounce (keeps resting stacks still). */
const BOUNCE_MIN_SPEED = 1.2;
const MAX_SPEED = 40;
const MERGE_EPS = 0.04;
const MERGE_AGE = 0.05;
const MAX_BODIES = 90;
const SHOCK_KICK = 9;
const MAG_RANGE = 4;
const MAG_PULL = 40;

const GHOST_FIRST_SEC = 9;
const GHOST_PERIOD_SEC = 13;
const GHOST_WARN_SEC = 1.4;
const GHOST_MAX_CHAIN = 5;

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type Phase = 'running' | 'blueprint' | 'meltdown' | 'report';
export type BodyKind = 'unit' | 'scrap';
export type MeltdownReason = 'overheat' | 'overflow';
export type BlueprintId = 'mag_coil' | 'gearbox' | 'cooling_fan' | 'splitter' | 'prism';

export const BLUEPRINT_IDS: readonly BlueprintId[] = [
  'mag_coil',
  'gearbox',
  'cooling_fan',
  'splitter',
  'prism',
];

export interface BlueprintInfo {
  readonly id: BlueprintId;
  readonly name: string;
  readonly effect: string;
}

export const BLUEPRINT_INFO: readonly BlueprintInfo[] = [
  { id: 'mag_coil', name: 'MAG-COIL', effect: 'Same-tier units pull together' },
  { id: 'gearbox', name: 'GEARBOX', effect: 'Chain multiplier x2' },
  { id: 'cooling_fan', name: 'COOLING FAN', effect: 'All cooling x2' },
  { id: 'splitter', name: 'SPLITTER', effect: 'T3+ fusions eject 2x T1' },
  { id: 'prism', name: 'PRISM', effect: 'Shockwave radius +50%' },
];

export interface BodyState {
  readonly id: number;
  readonly kind: BodyKind;
  /** 0-based tier; `-1` for scrap. */
  readonly tier: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly r: number;
  readonly overclocked: boolean;
}

export interface GhostState {
  /** 0..1 fill of the rival's chain meter. */
  readonly progress: number;
  readonly chain: number;
  /** True while the scrap impact point is telegraphed. */
  readonly warning: boolean;
  readonly warnX: number;
  readonly cycle: number;
}

export interface ReactorSnapshot {
  readonly phase: Phase;
  /** Sim seconds since start. */
  readonly time: number;
  readonly score: number;
  readonly heat: number;
  /** Chain index of the latest fusion; 0 once the chain window lapsed. */
  readonly chainIdx: number;
  readonly chainTimer: number;
  readonly maxChain: number;
  readonly merges: number;
  readonly drops: number;
  readonly overclockDrops: number;
  readonly scrapCleared: number;
  readonly guideDropsLeft: number;
  readonly nextTier: number;
  readonly discovered: readonly boolean[];
  readonly codexCount: number;
  readonly highestTier: number;
  readonly blueprints: readonly BlueprintId[];
  /** Current 3-choose-1 offer while `phase === 'blueprint'`. */
  readonly offer: readonly BlueprintId[];
  readonly meltdownReason: MeltdownReason | null;
  readonly dropCooldown: number;
  /** Longest current dwell above the overflow line. */
  readonly maxOverT: number;
  readonly burstLeft: number;
  readonly bodies: readonly BodyState[];
  readonly ghost: GhostState;
}

export type ReactorEvent =
  | { readonly type: 'drop'; readonly id: number; readonly tier: number; readonly x: number; readonly overclock: boolean }
  | { readonly type: 'unlock' }
  | {
      readonly type: 'merge';
      readonly id: number;
      readonly tier: number;
      readonly x: number;
      readonly y: number;
      readonly chain: number;
      readonly score: number;
      readonly overclock: boolean;
      readonly isNew: boolean;
      readonly radius: number;
    }
  | { readonly type: 'eject'; readonly id: number; readonly x: number; readonly y: number }
  | { readonly type: 'scrap_shatter'; readonly x: number; readonly y: number; readonly score: number }
  | { readonly type: 'ghost_warning'; readonly x: number; readonly chain: number }
  | { readonly type: 'ghost_drop'; readonly id: number; readonly x: number; readonly chain: number }
  | { readonly type: 'blueprint_offer'; readonly options: readonly BlueprintId[] }
  | { readonly type: 'blueprint_pick'; readonly id: BlueprintId }
  | { readonly type: 'chain_end'; readonly chain: number }
  | { readonly type: 'meltdown'; readonly reason: MeltdownReason }
  | {
      readonly type: 'burst';
      readonly x: number;
      readonly y: number;
      readonly tier: number;
      readonly kind: BodyKind;
      readonly score: number;
      readonly left: number;
    }
  | { readonly type: 'report' };

export interface ReactorOptions {
  /** Scripted feed (0-based tiers). Unset → guided queue plus seeded rolls. */
  readonly queue?: readonly number[];
  /** Guided centre-locked pulls at the start. Defaults to `GUIDE_DROPS`. */
  readonly guideDrops?: number;
  /** Enable the ghost rival. Defaults to true. */
  readonly ghost?: boolean;
  /** Bolt-on blueprints pre-installed on the chassis. */
  readonly blueprints?: readonly BlueprintId[];
}

export interface Reactor {
  /** Read-only copy of the full simulation state. */
  getSnapshot(): ReactorSnapshot;
  /** Advances sim time in fixed steps and returns everything that happened. */
  advance(dt: number): ReactorEvent[];
  /**
   * Drops the next feed unit at `x` (clamped inside the chamber). `overclock` doubles the
   * score of the fusion this unit takes part in but costs more HEAT. Returns false while the
   * reactor cools down, is paused or has already melted down.
   */
  drop(x: number, overclock?: boolean): boolean;
  /** Resolves the pending 3-choose-1 offer. Returns false for offers that are not open. */
  chooseBlueprint(id: BlueprintId): boolean;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

interface Body {
  readonly id: number;
  readonly kind: BodyKind;
  readonly tier: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly r: number;
  readonly mass: number;
  readonly invMass: number;
  overclocked: boolean;
  overT: number;
  age: number;
  alive: boolean;
}

/** Mulberry32 — the only randomness source inside the core. */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Clamps a drop point so a unit of `tier` stays clear of the chamber walls. */
export function clampDropX(x: number, tier: number): number {
  const r = TIER_RADIUS[tier] ?? TIER_RADIUS[0];
  return clamp(x, -CHAMBER_W / 2 + r, CHAMBER_W / 2 - r);
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createReactor(seed: number, options: ReactorOptions = {}): Reactor {
  const rng = createRng(seed);
  const halfW = CHAMBER_W / 2;

  let phase: Phase = 'running';
  let time = 0;
  let acc = 0;
  let score = 0;
  let heat = 0;
  let chainIdx = 0;
  let chainTimer = 0;
  let maxChain = 0;
  let merges = 0;
  let drops = 0;
  let overclockDrops = 0;
  let scrapCleared = 0;
  let guideDropsLeft = options.guideDrops ?? GUIDE_DROPS;
  let dropCooldown = 0;
  let maxOverT = 0;
  let pendingPicks = 0;
  let blueprintDelay = 0;
  let nextId = 1;
  let meltdownReason: MeltdownReason | null = null;

  const queue: number[] = options.queue ? [...options.queue] : [...GUIDE_QUEUE];
  const discovered: boolean[] = new Array<boolean>(TIER_COUNT).fill(false);
  /** Tiers already produced by a fusion — drives the NEW UNIT stamp and blueprint picks. */
  const fusedTiers: boolean[] = new Array<boolean>(TIER_COUNT).fill(false);
  let codexCount = 0;
  let highestTier = 0;
  const owned = new Set<BlueprintId>(options.blueprints ?? []);
  let offer: BlueprintId[] = [];

  const bodies: Body[] = [];
  const pending: Body[] = [];
  let events: ReactorEvent[] = [];

  // Meltdown sequencing
  let burstQueue: number[] = [];
  let burstT = 0;
  let reportT = 0;

  const ghost = {
    enabled: options.ghost ?? true,
    cycle: 0,
    timer: 0,
    progress: 0,
    chain: 1,
    warning: false,
    warnX: 0,
  };

  // -------------------------------------------------------------------------
  // Bodies
  // -------------------------------------------------------------------------

  const makeBody = (
    kind: BodyKind,
    tier: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
  ): Body => {
    const r = kind === 'scrap' ? SCRAP_RADIUS : TIER_RADIUS[tier];
    const mass = kind === 'scrap' ? SCRAP_MASS : TIER_MASS[tier];
    return {
      id: nextId++,
      kind,
      tier,
      x,
      y,
      vx,
      vy,
      r,
      mass,
      invMass: 1 / mass,
      overclocked: false,
      overT: 0,
      age: 0,
      alive: true,
    };
  };

  // -------------------------------------------------------------------------
  // Rules
  // -------------------------------------------------------------------------

  const has = (id: BlueprintId): boolean => owned.has(id);

  const rollTier = (): number => (rng() < T2_DROP_CHANCE ? 1 : 0);

  /** Records a tier in the codex once it has been seen in the chamber or the bay. */
  const see = (tier: number): void => {
    if (tier < 0 || discovered[tier]) return;
    discovered[tier] = true;
    codexCount++;
    if (tier > highestTier) highestTier = tier;
  };

  /** Feed tiers on display in the preview bay count as seen before the first drop. */
  const reveal = (tier: number): void => {
    if (tier < 2) see(tier);
  };

  const openBlueprint = (): void => {
    const pool = shuffle(BLUEPRINT_IDS.filter((id) => !owned.has(id)));
    if (pool.length === 0) {
      pendingPicks = 0;
      return;
    }
    offer = pool.slice(0, 3);
    phase = 'blueprint';
    events.push({ type: 'blueprint_offer', options: [...offer] });
  };

  const shuffle = <T>(items: T[]): T[] => {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  };

  const addHeat = (delta: number): void => {
    heat = clamp(heat + delta, 0, HEAT_MAX);
  };

  const startMeltdown = (reason: MeltdownReason): void => {
    phase = 'meltdown';
    meltdownReason = reason;
    chainIdx = 0;
    chainTimer = 0;
    burstT = 0;
    reportT = 0;
    // Burst from the top of the pile downwards; ties resolve by id for determinism.
    burstQueue = bodies
      .filter((b) => b.alive)
      .sort((a, b) => b.y - a.y || a.id - b.id)
      .map((b) => b.id);
    events.push({ type: 'meltdown', reason });
  };

  /**
   * Radial impulse away from a fusion; scrap inside the radius shatters. Units sharing the
   * fused tier are immune — they are the next link of a chain and must stay in contact.
   */
  const shockwave = (cx: number, cy: number, radius: number, tier: number): void => {
    for (const b of bodies) {
      if (!b.alive) continue;
      const dx = b.x - cx;
      const dy = b.y - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const reach = radius + b.r;
      if (d > reach) continue;

      if (b.kind === 'scrap') {
        b.alive = false;
        score += SCRAP_SCORE;
        scrapCleared++;
        events.push({ type: 'scrap_shatter', x: b.x, y: b.y, score: SCRAP_SCORE });
        continue;
      }
      if (b.tier === tier) continue;

      const falloff = 1 - d / reach;
      const nx = d > 1e-6 ? dx / d : 0;
      const ny = d > 1e-6 ? dy / d : 1;
      const kick = (SHOCK_KICK * (0.35 + 0.65 * falloff)) / Math.sqrt(b.mass);
      b.vx += nx * kick;
      b.vy += ny * kick + kick * 0.25;
    }
  };

  const fuse = (a: Body, b: Body): void => {
    const tier = a.tier + 1;
    const r = TIER_RADIUS[tier];
    const wa = a.mass / (a.mass + b.mass);
    const wb = 1 - wa;
    // The fused unit is wider than its ingredients: clamp its birth point so it never
    // spawns embedded in a wall or the floor for a step.
    const cx = clamp(a.x * wa + b.x * wb, -halfW + r, halfW - r);
    const cy = clamp(a.y * wa + b.y * wb, r, CHAMBER_H - r);
    const overclock = a.overclocked || b.overclocked;
    a.alive = false;
    b.alive = false;
    const fused = makeBody('unit', tier, cx, cy, (a.vx + b.vx) * 0.2, (a.vy + b.vy) * 0.2);
    pending.push(fused);

    chainIdx = chainTimer > 0 ? chainIdx + 1 : 1;
    chainTimer = CHAIN_WINDOW;
    if (chainIdx > maxChain) maxChain = chainIdx;
    merges++;

    const points = BASE_SCORE[tier] * chainIdx * (has('gearbox') ? 2 : 1) * (overclock ? 2 : 1);
    score += points;
    addHeat(-((HEAT_MERGE + (chainIdx - 1) * HEAT_CHAIN_STEP) * (has('cooling_fan') ? 2 : 1)));

    const radius = SHOCK_RADIUS[tier] * (has('prism') ? 1.5 : 1);
    // NEW UNIT = first time this tier is fused (the bay only ever previews T1/T2). The same
    // moment unlocks a bolt-on blueprint from T3 on.
    const isNew = !fusedTiers[tier];
    if (isNew) {
      fusedTiers[tier] = true;
      see(tier);
      if (tier >= 2) {
        pendingPicks++;
        blueprintDelay = BLUEPRINT_DELAY;
      }
    }
    shockwave(cx, cy, radius, tier);

    if (has('splitter') && tier >= 2) {
      for (const dir of [-1, 1]) {
        const r1 = TIER_RADIUS[0];
        const ex = clamp(cx + dir * (r + r1 + 0.05), -halfW + r1, halfW - r1);
        const ey = Math.min(cy + 0.1, CHAMBER_H - r1);
        const byproduct = makeBody('unit', 0, ex, ey, dir * 4.2, 3.2);
        pending.push(byproduct);
        events.push({ type: 'eject', id: byproduct.id, x: ex, y: ey });
      }
    }

    events.push({
      type: 'merge',
      id: fused.id,
      tier,
      x: cx,
      y: cy,
      chain: chainIdx,
      score: points,
      overclock,
      isNew,
      radius,
    });
  };

  // -------------------------------------------------------------------------
  // Solver
  // -------------------------------------------------------------------------

  const applyForces = (): void => {
    for (const b of bodies) {
      if (!b.alive) continue;
      b.vy -= GRAVITY * STEP;
    }
    if (!has('mag_coil')) return;
    // MAG-COIL: same-tier units inside the range accelerate toward each other.
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (!a.alive || a.kind !== 'unit') continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (!b.alive || b.kind !== 'unit' || b.tier !== a.tier) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > MAG_RANGE || d < 1e-6) continue;
        const pull = MAG_PULL * (1 - d / MAG_RANGE) * STEP;
        const nx = dx / d;
        const ny = dy / d;
        a.vx += nx * pull;
        a.vy += ny * pull;
        b.vx -= nx * pull;
        b.vy -= ny * pull;
      }
    }
  };

  const integrate = (): void => {
    for (const b of bodies) {
      if (!b.alive) continue;
      const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (speed > MAX_SPEED) {
        const s = MAX_SPEED / speed;
        b.vx *= s;
        b.vy *= s;
      }
      if (b.vx < DRIFT_EPS && b.vx > -DRIFT_EPS) b.vx = 0;
      b.x += b.vx * STEP;
      b.y += b.vy * STEP;
      b.age += STEP;
    }
  };

  const constrainToBounds = (b: Body, first: boolean): void => {
    const e = first ? WALL_RESTITUTION : 0;
    if (b.x - b.r < -halfW) {
      b.x = -halfW + b.r;
      if (b.vx < 0 && -b.vx > BOUNCE_MIN_SPEED) b.vx = -b.vx * e;
      else if (b.vx < 0) b.vx = 0;
    } else if (b.x + b.r > halfW) {
      b.x = halfW - b.r;
      if (b.vx > BOUNCE_MIN_SPEED) b.vx = -b.vx * e;
      else if (b.vx > 0) b.vx = 0;
    }
    // The slop tolerance keeps grounded bodies inside this branch on every solver
    // iteration, so the floor grip is really applied per iteration.
    if (b.y - b.r < SLOP) {
      b.y = b.r;
      if (b.vy < 0 && -b.vy > BOUNCE_MIN_SPEED) b.vy = -b.vy * e;
      else if (b.vy < 0) b.vy = 0;
      b.vx *= FLOOR_GRIP;
      if (b.vx < REST_SPEED && b.vx > -REST_SPEED) b.vx = 0;
    } else if (b.y + b.r > CHAMBER_H) {
      b.y = CHAMBER_H - b.r;
      if (b.vy > 0) b.vy = 0;
    }
  };

  /**
   * Sequential impulses + positional correction over circle pairs, walls and floor.
   * Restitution is applied on the first iteration only so stacks do not pump energy.
   */
  const solve = (): void => {
    const n = bodies.length;
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      const first = iter === 0;
      for (let i = 0; i < n; i++) {
        const a = bodies[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < n; j++) {
          const b = bodies[j];
          if (!b.alive) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const rs = a.r + b.r;
          if (dx > rs || dx < -rs || dy > rs || dy < -rs) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rs * rs) continue;

          let nx: number;
          let ny: number;
          let pen: number;
          if (d2 < 1e-9) {
            // Coincident centres: separate along a deterministic axis.
            nx = 1;
            ny = 0;
            pen = rs;
          } else {
            const d = Math.sqrt(d2);
            nx = dx / d;
            ny = dy / d;
            pen = rs - d;
          }
          const invSum = a.invMass + b.invMass;

          const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rvn < 0) {
            const e = first && rvn < -BOUNCE_MIN_SPEED ? BODY_RESTITUTION : 0;
            const jn = (-(1 + e) * rvn) / invSum;
            a.vx -= jn * nx * a.invMass;
            a.vy -= jn * ny * a.invMass;
            b.vx += jn * nx * b.invMass;
            b.vy += jn * ny * b.invMass;

            const tx = -ny;
            const ty = nx;
            const rvt = (b.vx - a.vx) * tx + (b.vy - a.vy) * ty;
            const maxFriction = BODY_FRICTION * jn;
            const jt = clamp(-rvt / invSum, -maxFriction, maxFriction);
            a.vx -= jt * tx * a.invMass;
            a.vy -= jt * ty * a.invMass;
            b.vx += jt * tx * b.invMass;
            b.vy += jt * ty * b.invMass;
          }

          const corr = (Math.max(pen - SLOP, 0) * BAUMGARTE) / invSum;
          a.x -= corr * nx * a.invMass;
          a.y -= corr * ny * a.invMass;
          b.x += corr * nx * b.invMass;
          b.y += corr * ny * b.invMass;
        }
      }
      // Bounds run for every body (the pair loop never visits the last one as `a`).
      for (let i = 0; i < n; i++) {
        if (bodies[i].alive) constrainToBounds(bodies[i], first);
      }
    }
  };

  /** Touching same-tier units fuse. Pair order is the array order, so it is deterministic. */
  const detectFusions = (): void => {
    const n = bodies.length;
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      if (!a.alive || a.kind !== 'unit' || a.tier >= TIER_COUNT - 1 || a.age < MERGE_AGE) continue;
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j];
        if (!b.alive || b.kind !== 'unit' || b.tier !== a.tier || b.age < MERGE_AGE) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const reach = a.r + b.r + MERGE_EPS;
        if (dx * dx + dy * dy <= reach * reach) {
          fuse(a, b);
          break;
        }
      }
    }
  };

  const commit = (): void => {
    if (pending.length === 0) return;
    let w = 0;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.alive) bodies[w++] = b;
    }
    bodies.length = w;
    for (const b of pending) bodies.push(b);
    pending.length = 0;
  };

  // -------------------------------------------------------------------------
  // Ghost rival
  // -------------------------------------------------------------------------

  const stepGhost = (): void => {
    if (!ghost.enabled || guideDropsLeft > 0) return;
    ghost.timer += STEP;

    if (ghost.warning) {
      if (ghost.timer >= GHOST_WARN_SEC) {
        const scrap = makeBody('scrap', -1, ghost.warnX, DROP_TOP - SCRAP_RADIUS, 0, 0);
        bodies.push(scrap);
        ghost.warning = false;
        ghost.timer = 0;
        ghost.progress = 0;
        ghost.cycle++;
        events.push({ type: 'ghost_drop', id: scrap.id, x: ghost.warnX, chain: ghost.chain });
      }
      return;
    }

    const period = ghost.cycle === 0 ? GHOST_FIRST_SEC : GHOST_PERIOD_SEC;
    ghost.progress = Math.min(1, ghost.timer / period);
    if (ghost.timer >= period) {
      ghost.warning = true;
      ghost.timer = 0;
      ghost.chain = Math.min(GHOST_MAX_CHAIN, 2 + Math.floor(ghost.cycle / 2));
      ghost.warnX = rng() * (CHAMBER_W - 1.4) - (halfW - 0.7);
      events.push({ type: 'ghost_warning', x: ghost.warnX, chain: ghost.chain });
    }
  };

  // -------------------------------------------------------------------------
  // Stepping
  // -------------------------------------------------------------------------

  const stepMeltdown = (): void => {
    if (burstQueue.length === 0) {
      reportT += STEP;
      if (reportT >= REPORT_DELAY) {
        phase = 'report';
        events.push({ type: 'report' });
      }
      return;
    }
    burstT += STEP;
    while (burstT >= BURST_INTERVAL && burstQueue.length > 0) {
      burstT -= BURST_INTERVAL;
      const id = burstQueue.shift() as number;
      const idx = bodies.findIndex((b) => b.id === id);
      if (idx < 0) continue;
      const b = bodies[idx];
      bodies.splice(idx, 1);
      const points = b.kind === 'unit' ? BASE_SCORE[b.tier] : 0;
      score += points;
      events.push({
        type: 'burst',
        x: b.x,
        y: b.y,
        tier: b.tier,
        kind: b.kind,
        score: points,
        left: burstQueue.length,
      });
    }
  };

  const stepOnce = (): void => {
    time += STEP;
    if (phase === 'meltdown') {
      stepMeltdown();
      return;
    }

    if (dropCooldown > 0) dropCooldown = Math.max(0, dropCooldown - STEP);
    if (chainTimer > 0) {
      chainTimer -= STEP;
      if (chainTimer <= 0) {
        chainTimer = 0;
        events.push({ type: 'chain_end', chain: chainIdx });
        chainIdx = 0;
      }
    }

    if (pendingPicks > 0) {
      blueprintDelay -= STEP;
      if (blueprintDelay <= 0) {
        pendingPicks--;
        openBlueprint();
        return;
      }
    }

    applyForces();
    integrate();
    solve();
    detectFusions();
    commit();

    stepGhost();

    maxOverT = 0;
    for (const b of bodies) {
      b.overT = b.y + b.r > LINE_Y ? b.overT + STEP : 0;
      if (b.overT > maxOverT) maxOverT = b.overT;
    }
    if (maxOverT >= OVERFLOW_SEC) startMeltdown('overflow');
  };

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  reveal(queue[0]);

  return {
    getSnapshot(): ReactorSnapshot {
      return {
        phase,
        time,
        score,
        heat,
        chainIdx,
        chainTimer,
        maxChain,
        merges,
        drops,
        overclockDrops,
        scrapCleared,
        guideDropsLeft,
        nextTier: queue[0] ?? 0,
        discovered: [...discovered],
        codexCount,
        highestTier,
        blueprints: [...owned],
        offer: [...offer],
        meltdownReason,
        dropCooldown,
        maxOverT,
        burstLeft: burstQueue.length,
        bodies: bodies.map((b) => ({
          id: b.id,
          kind: b.kind,
          tier: b.tier,
          x: b.x,
          y: b.y,
          vx: b.vx,
          vy: b.vy,
          r: b.r,
          overclocked: b.overclocked,
        })),
        ghost: {
          progress: ghost.progress,
          chain: ghost.chain,
          warning: ghost.warning,
          warnX: ghost.warnX,
          cycle: ghost.cycle,
        },
      };
    },

    advance(dt: number): ReactorEvent[] {
      if (phase === 'running' || phase === 'meltdown') {
        acc += clamp(dt, 0, 0.5);
        let steps = 0;
        while (acc >= STEP && steps < MAX_STEPS_PER_ADVANCE) {
          stepOnce();
          acc -= STEP;
          steps++;
          if (phase !== 'running' && phase !== 'meltdown') {
            acc = 0;
            break;
          }
        }
        if (steps >= MAX_STEPS_PER_ADVANCE) acc = 0;
      }
      const out = events;
      events = [];
      return out;
    },

    drop(x: number, overclock = false): boolean {
      if (phase !== 'running' || dropCooldown > 0 || bodies.length + pending.length >= MAX_BODIES) {
        return false;
      }
      const locked = guideDropsLeft > 0;
      const oc = overclock && !locked;
      const tier = queue.shift() ?? rollTier();
      queue.push(rollTier());

      const px = clampDropX(locked ? 0 : x, tier);
      const unit = makeBody('unit', tier, px, DROP_TOP - TIER_RADIUS[tier], 0, 0);
      unit.overclocked = oc;
      bodies.push(unit);

      dropCooldown = DROP_COOLDOWN;
      drops++;
      if (oc) overclockDrops++;
      addHeat(oc ? HEAT_OVERCLOCK : HEAT_DROP);

      if (locked) {
        guideDropsLeft--;
        if (guideDropsLeft === 0) events.push({ type: 'unlock' });
      }
      see(tier);
      reveal(queue[0]);
      events.push({ type: 'drop', id: unit.id, tier, x: px, overclock: oc });
      if (heat >= HEAT_MAX) startMeltdown('overheat');
      return true;
    },

    chooseBlueprint(id: BlueprintId): boolean {
      if (phase !== 'blueprint' || !offer.includes(id)) return false;
      owned.add(id);
      offer = [];
      events.push({ type: 'blueprint_pick', id });
      if (pendingPicks > 0) {
        pendingPicks--;
        openBlueprint();
      } else {
        phase = 'running';
      }
      return true;
    },
  };
}
