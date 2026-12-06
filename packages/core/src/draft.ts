/**
 * RIG-0 v2 run structure: six rounds, the round-3 refit, the regular-vs-bounty
 * choice, weighted 3-pick-1 conveyors, same-id star stacking and the two-cell
 * repair rule.
 *
 * Every transition is a pure function that returns the next state, or null
 * when the move is not allowed. The entry point owns the state; tests can
 * replay a whole run from a seed.
 */

import {
  BASE_SLOT_IDS,
  EXT_SLOT_IDS,
  PART_IDS,
  SLOT_IDS,
  type ChassisId,
  type ClashResult,
  type ClashTarget,
  type EnemyIntel,
  type Loadout,
  type MachineBuild,
  type PartId,
  type Rarity,
  type RoundStatus,
  type SlotId,
  type StarLevel,
  type WinReason,
} from './clashTypes';
import { CHASSIS_SPECS, PART_SPECS, PICK_BUDGET_BY_ROUND, ROUND_COUNT, makeBuild, pickCost, snapOverclock, suggestSlot } from './parts';
import { intelOf } from './synergy';
import { CLASH_TICK_HZ, SETTLE_TICKS, createClashRng } from './clash';
import { encodeVsCode, isLegalBuildForRound } from './codec';
import type { GhostRecord } from './contracts';

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

/** Pause between a round's verdict and the next build phase. */
export const ROUND_CLEAR_MS = 950;
/** A run ends in a scrap certificate only when both cells are gone. */
export const INTEGRITY_CELLS = 2;
export const KNOB_UNLOCK_ROUND = 2;
/** The refit: pick 1 of the 3 chassis. */
export const CHASSIS_ROUND = 3;
/** Regular shift vs bounty is offered from here ... */
export const BOUNTY_OPEN_ROUND = 3;
/** ... up to here. The final round is the boss or a `?vs=` challenger. */
export const BOUNTY_LAST_ROUND = 5;
/** Rounds 1-5 each hand out one regular pick; the final round has none. */
export const LAST_PICK_ROUND = 5;
export const CONVEYOR_SIZE = 3;
/** Seconds a player is assumed to spend reading the defeat tip and re-arranging. */
export const REPAIR_SECONDS = 18;

export interface RoundPlan {
  readonly round: number;
  /** Round 1 is the wordless dummy wall. */
  readonly wall: boolean;
  /** A regular conveyor is offered before the launch. */
  readonly pick: boolean;
  readonly knob: boolean;
  readonly chassisChoice: boolean;
  readonly bountyChoice: boolean;
  /** Seconds a first-time player is assumed to spend assembling this round. */
  readonly buildSeconds: number;
}

/**
 * Per-round assembly budget. A round is a quick look at 3 cards, a drag
 * and a knob turn; round 3 adds a chassis card and the bounty toggle, and the
 * final round is a tune-and-launch. These are the numbers the run-time
 * estimate is built from, so the six of them sit in one place.
 */
const BUILD_SECONDS: readonly number[] = [15, 30, 42, 38, 38, 24];

export const ROUND_PLANS: readonly RoundPlan[] = Array.from({ length: ROUND_COUNT }, (_, i) => {
  const round = i + 1;
  const bounty = round >= BOUNTY_OPEN_ROUND && round <= BOUNTY_LAST_ROUND;
  return {
    round,
    wall: round === 1,
    pick: round <= LAST_PICK_ROUND,
    knob: round >= KNOB_UNLOCK_ROUND,
    chassisChoice: round === CHASSIS_ROUND,
    bountyChoice: bounty,
    buildSeconds: BUILD_SECONDS[i],
  };
});

export function roundPlan(round: number): RoundPlan {
  return ROUND_PLANS[Math.min(ROUND_COUNT, Math.max(1, Math.trunc(round) || 1)) - 1];
}

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

export interface GhostPreset {
  readonly name: string;
  readonly build: MachineBuild;
}

const preset = (name: string, loadout: Loadout, options: Parameters<typeof makeBuild>[1] = {}): GhostPreset => ({
  name,
  build: makeBuild(loadout, options),
});

/** Rounds 2-5 on the regular shift: one clear idea each, beatable with a modest build. */
export const REGULAR_GHOSTS: readonly GhostPreset[] = [
  preset('@DUCK_LORD', { back: 'rocket', top: 'duck_head' }),
  preset('@ANVIL_99', { back: 'rocket', front: 'anvil' }),
  preset('@MAGNETO', { back: 'rocket', front: 'magnet', top: 'duck_head' }, { overclock: 1.2 }),
  preset('@UNIT_00', { back: 'rocket', front: 'anvil', top: 'duck_head', core: 'bomb' }, { overclock: 1.15 }),
];

/** Rounds 3-5 on the bounty: heavier than the round calls for, each with a readable weakness. */
export const BOUNTY_GHOSTS: readonly GhostPreset[] = [
  preset('@RUST_BUCKET', { back: 'rocket', front: 'anvil', top: 'buzzsaw' }, { overclock: 1.45 }),
  preset(
    '@MAG_BARON',
    { back: 'rocket', core: 'magnet', front: 'anvil', top: 'duck_head' },
    { chassis: 'crawler', overclock: 1.25 },
  ),
  preset(
    '@TURBO_TITAN',
    { back: 'rocket', ext_rear: 'twin_turbo', front: 'anvil', core: 'magnet', top: 'buzzsaw' },
    { chassis: 'crawler', overclock: 1.25 },
  ),
];

/**
 * Round 6 boss. A crawler with a starred duck and a modest 1.10x:
 * heavy, armoured and patient. It is a reading check rather than a slugfest:
 * oil, a wedge or a stolen thruster take it apart, a straight brawl does not.
 */
export const BOSS_GHOST: GhostPreset = preset(
  '@UNIT_00_PRIME',
  {
    back: 'rocket',
    ext_rear: 'twin_turbo',
    front: 'anvil',
    top: 'duck_head',
    core: 'magnet',
  },
  {
    chassis: 'crawler',
    stars: { top: 2 },
    overclock: 1.1,
  },
);

/** Round 1 is the wall; round 6 is the boss or the `?vs=` challenger; rounds 3-5 offer the bounty. */
export function targetForRound(round: number, bounty: boolean, vs?: MachineBuild | null): ClashTarget {
  const r = Math.trunc(round);
  if (r <= 1) return { kind: 'wall' };
  if (r >= ROUND_COUNT) {
    return vs ? { kind: 'ghost', name: '@CHALLENGER', build: vs } : { kind: 'ghost', name: BOSS_GHOST.name, build: BOSS_GHOST.build };
  }
  // The bounty only exists from the round that offers the choice.
  if (bounty && r >= BOUNTY_OPEN_ROUND) {
    const g = BOUNTY_GHOSTS[Math.min(BOUNTY_GHOSTS.length - 1, Math.max(0, r - BOUNTY_OPEN_ROUND))];
    return { kind: 'ghost', name: g.name, build: g.build, bounty: true };
  }
  const g = REGULAR_GHOSTS[Math.min(REGULAR_GHOSTS.length - 1, Math.max(0, r - 2))];
  return { kind: 'ghost', name: g.name, build: g.build };
}

// ---------------------------------------------------------------------------
// Local seed ghosts (offline fallback pool, twenty humorous regulars)
// ---------------------------------------------------------------------------

type SeedGhostRow = readonly [
  name: string,
  round: number,
  chassis: ChassisId,
  parts: readonly (readonly [SlotId, PartId])[],
  stars: readonly (readonly [SlotId, StarLevel])[],
  overclock: number,
];

const SEED_GHOST_ROWS: readonly SeedGhostRow[] = [
  ['@DUCK_LORD', 2, 'standard', [['back', 'rocket'], ['top', 'duck_head']], [], 1],
  ['@SPRINGY_BOI', 2, 'standard', [['back', 'rocket'], ['front', 'spring']], [], 1.1],
  ['@RUST_ROCKET', 2, 'standard', [['back', 'firework'], ['core', 'bomb']], [], 1.25],
  ['@NOODLE_ARM', 2, 'standard', [['back', 'rocket'], ['top', 'inflatable_hammer']], [], 1],
  ['@TOAST_TITAN', 3, 'feather', [['back', 'rocket'], ['top', 'toaster_eject'], ['front', 'spring']], [], 1.3],
  ['@OIL_CAN_SAM', 3, 'standard', [['back', 'rocket'], ['front', 'oil_sprayer'], ['core', 'bomb']], [], 1.2],
  ['@WELD_HOG', 3, 'crawler', [['back', 'rocket'], ['front', 'anvil'], ['top', 'mini_welder']], [], 1.15],
  ['@QUACKEN', 3, 'standard', [['back', 'rocket'], ['top', 'duck_head'], ['ext_rear', 'firework']], [], 1.4],
  ['@MAG_BARON', 4, 'crawler', [['back', 'rocket'], ['core', 'magnet'], ['front', 'anvil'], ['top', 'duck_head']], [], 1.25],
  [
    '@WEDGE_WEDNESDAY',
    4,
    'feather',
    [['back', 'warp_thruster'], ['front', 'wedge'], ['top', 'scream_chicken'], ['core', 'mag_thief']],
    [],
    1.6,
  ],
  ['@TURBO_GRANDMA', 4, 'crawler', [['back', 'rocket'], ['ext_rear', 'twin_turbo'], ['front', 'anvil'], ['top', 'mini_welder']], [], 1.3],
  [
    '@SCREAM_BEAN',
    4,
    'standard',
    [['back', 'rocket'], ['top', 'scream_chicken'], ['front', 'spring'], ['core', 'chrono_watch']],
    [],
    1.45,
  ],
  ['@PICKLE_MECH', 4, 'standard', [['back', 'gas_canister'], ['ext_rear', 'rocket'], ['front', 'buzzsaw'], ['top', 'duck_head']], [], 1.5],
  [
    '@BUCKET_O_BOLTS',
    5,
    'crawler',
    [['back', 'rocket'], ['front', 'anvil'], ['top', 'duck_head'], ['core', 'magnet']],
    [['back', 2], ['front', 2]],
    1.35,
  ],
  [
    '@WAVE_DAD',
    5,
    'standard',
    [['back', 'rocket'], ['core', 'microwave_core'], ['front', 'wedge'], ['top', 'toaster_eject'], ['ext_rear', 'nitro_brake']],
    [],
    2.05,
  ],
  [
    '@CROWN_JULEP',
    5,
    'feather',
    [['back', 'warp_thruster'], ['top', 'crown_beacon'], ['front', 'suction_grapple'], ['core', 'reflect_mirror']],
    [],
    1.7,
  ],
  [
    '@SIR_CLANKS',
    5,
    'crawler',
    [['back', 'twin_turbo'], ['ext_rear', 'rocket'], ['front', 'buzzsaw'], ['core', 'magnet'], ['top', 'mini_welder']],
    [['core', 2]],
    1.3,
  ],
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

// ---------------------------------------------------------------------------
// Conveyor
// ---------------------------------------------------------------------------

export type ConveyorTier = 'starter' | 'regular' | 'bounty' | 'repair';
export type BountyMode = 'regular' | 'bounty';

export interface ConveyorOffer {
  readonly uid: string;
  readonly part: PartId;
  readonly rarity: Rarity;
  /** From the purple-and-gold belt a beaten bounty drops. */
  readonly bonus: boolean;
}

/** Draw weights per rarity, indexed by round - 1. Zero means never offered. */
export const RARITY_WEIGHTS_BY_ROUND: readonly (Readonly<Record<Rarity, number>>)[] = [
  { C: 1, R: 0, E: 0, L: 0 },
  { C: 70, R: 30, E: 0, L: 0 },
  { C: 40, R: 40, E: 20, L: 0 },
  { C: 20, R: 40, E: 30, L: 10 },
  { C: 10, R: 35, E: 40, L: 15 },
  { C: 10, R: 35, E: 40, L: 15 },
];
export const BOUNTY_RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { C: 0, R: 0, E: 55, L: 45 };

const TIER_SALT: Readonly<Record<ConveyorTier, number>> = {
  starter: 0x1a2b3c,
  regular: 0x51ed27,
  bounty: 0x7f4a1d,
  repair: 0x3c6ef3,
};

const STARTER_OFFER: ConveyorOffer = { uid: 'r1-rocket', part: 'rocket', rarity: 'C', bonus: false };

/** Seeded, weighted, distinct 3-pick-1. Deterministic for a given round, seed and tier. */
export function rollConveyor(round: number, seed: number, tier: ConveyorTier): ConveyorOffer[] {
  if (tier === 'starter') return [STARTER_OFFER];
  const rng = createClashRng(((seed >>> 0) ^ Math.imul(round + 1, 0x9e3779b1) ^ TIER_SALT[tier]) | 0);
  const weights = tier === 'bounty' ? BOUNTY_RARITY_WEIGHTS : RARITY_WEIGHTS_BY_ROUND[Math.min(round, LAST_PICK_ROUND) - 1];
  const pool = PART_IDS.slice();
  const out: ConveyorOffer[] = [];
  while (out.length < CONVEYOR_SIZE && pool.length > 0) {
    let total = 0;
    for (const id of pool) total += weights[PART_SPECS[id].rarity];
    let ticket = rng.next() * total;
    let at = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      ticket -= weights[PART_SPECS[pool[i]].rarity];
      if (ticket < 0) {
        at = i;
        break;
      }
    }
    const part = pool.splice(at, 1)[0];
    out.push({
      uid: `${tier}-r${round}-${out.length}-${part}`,
      part,
      rarity: PART_SPECS[part].rarity,
      bonus: tier === 'bounty',
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Draft state
// ---------------------------------------------------------------------------

export type DraftPhase = 'build' | 'repair' | 'done';

export interface RoundRecord {
  readonly round: number;
  readonly won: boolean;
  readonly bounty: boolean;
  readonly reason: WinReason;
  /** Sim seconds the clash ran, verdict and settle included. */
  readonly clashSeconds: number;
  /** True when this was a retry after a repair. */
  readonly retry: boolean;
  readonly seed: number;
}

export interface DraftState {
  readonly seed: number;
  readonly round: number;
  readonly phase: DraftPhase;
  readonly integrity: number;
  readonly build: MachineBuild;
  /** Slots the player may install into right now. */
  readonly unlockedSlots: readonly SlotId[];
  /** Six entries, one per round. */
  readonly roundStatus: readonly RoundStatus[];
  /** Belts still to pick from; the first one is on the rollers. */
  readonly conveyors: readonly (readonly ConveyorOffer[])[];
  readonly bounty: BountyMode;
  readonly bountiesWon: number;
  readonly picksTaken: number;
  readonly reshufflesLeft: number;
  readonly repairSwapsLeft: number;
  /** Launches spent on the current round beyond the first. */
  readonly attempts: number;
  readonly outcome: 'factory' | 'scrap' | null;
  readonly defeatReason: WinReason | null;
  readonly history: readonly RoundRecord[];
  readonly target: ClashTarget;
  /** Machine handed in through `?vs=CODE`; it waits in round 6. */
  readonly vs: MachineBuild | null;
}

export interface DraftOptions {
  readonly vs?: MachineBuild | null;
}

/** Slots a player may occupy: base four, plus what the refit and beaten bounties opened. */
export function unlockedSlotsFor(round: number, chassis: ChassisId, bountyWins: number): SlotId[] {
  const open = new Set<SlotId>(BASE_SLOT_IDS);
  if (round >= CHASSIS_ROUND) {
    for (const s of CHASSIS_SPECS[chassis].extSlots) open.add(s);
    let wins = bountyWins;
    for (const s of EXT_SLOT_IDS) {
      if (wins <= 0) break;
      if (!open.has(s)) {
        open.add(s);
        wins--;
      }
    }
  }
  return SLOT_IDS.filter((s) => open.has(s));
}

/** The draft's own build must always pass the endpoint's poison filter for its round. */
export function isDraftBuildLegal(state: DraftState): boolean {
  return isLegalBuildForRound({ build: state.build, version: 2 }, state.round);
}

/** True while the lever must stay dark: nothing to launch with, or a pick still waiting. */
export function leverLocked(state: DraftState): boolean {
  if (state.phase !== 'build') return true;
  if (state.conveyors.length > 0) return true;
  return Object.keys(state.build.loadout).length === 0;
}

export function currentIntel(state: DraftState): EnemyIntel | null {
  const t = state.target;
  return t.kind === 'ghost' ? intelOf(t.name, t.build, t.bounty === true || state.bounty === 'bounty') : null;
}

/**
 * Estimated wall-clock length of the run so far: assembly budgets for every
 * round reached, each clash with its settle and clear pause, and each repair.
 */
export function estimateRunSeconds(state: DraftState): number {
  let seconds = 0;
  for (let i = 0; i < ROUND_COUNT; i++) {
    if (state.roundStatus[i] !== 'pending') seconds += ROUND_PLANS[i].buildSeconds;
  }
  const overhead = SETTLE_TICKS / CLASH_TICK_HZ + ROUND_CLEAR_MS / 1000;
  for (const rec of state.history) {
    seconds += rec.clashSeconds + overhead;
    if (rec.retry) seconds += REPAIR_SECONDS;
  }
  return seconds;
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

export function createDraft(seed: number, options: DraftOptions = {}): DraftState {
  const base: DraftState = {
    seed: seed >>> 0,
    round: 1,
    phase: 'build',
    integrity: INTEGRITY_CELLS,
    build: makeBuild({}),
    unlockedSlots: [...BASE_SLOT_IDS],
    roundStatus: Array.from({ length: ROUND_COUNT }, () => 'pending' as RoundStatus),
    conveyors: [],
    bounty: 'regular',
    bountiesWon: 0,
    picksTaken: 0,
    reshufflesLeft: 0,
    repairSwapsLeft: 0,
    attempts: 0,
    outcome: null,
    defeatReason: null,
    history: [],
    target: { kind: 'wall' },
    vs: options.vs ? { ...options.vs, loadout: { ...options.vs.loadout }, stars: { ...options.vs.stars } } : null,
  };
  return enterRound(base, 1, false);
}

function enterRound(state: DraftState, round: number, withBountyBonus: boolean): DraftState {
  const conveyors: ConveyorOffer[][] = [];
  if (withBountyBonus) conveyors.push(rollConveyor(round, state.seed, 'bounty'));
  if (round === 1) conveyors.push(rollConveyor(round, state.seed, 'starter'));
  else if (round <= LAST_PICK_ROUND) conveyors.push(rollConveyor(round, state.seed, 'regular'));
  const roundStatus = state.roundStatus.slice() as RoundStatus[];
  roundStatus[round - 1] = 'active';
  return {
    ...state,
    round,
    phase: 'build',
    roundStatus,
    conveyors,
    bounty: 'regular',
    attempts: 0,
    reshufflesLeft: 0,
    repairSwapsLeft: 0,
    target: targetForRound(round, false, state.vs),
  };
}

/**
 * Take one offer off the belt.
 *
 * A tap (`slot` null) prefers stacking: if a copy of the part is already
 * installed below Lv.3 it gains a star, even with every slot full. A drag onto
 * a slot installs there: onto the same part it stacks, onto an empty or a
 * different part it installs or replaces.
 *
 * During a repair the same offer can only replace a part that is already
 * installed, so a retry never adds a net part.
 */
export function installOffer(state: DraftState, uid: string, slot: SlotId | null): DraftState | null {
  if (state.phase === 'done' || state.conveyors.length === 0) return null;
  const belt = state.conveyors[0];
  const offer = belt.find((o) => o.uid === uid);
  if (!offer) return null;
  const repair = state.phase === 'repair';
  if (repair && state.repairSwapsLeft <= 0) return null;

  const loadout: Loadout = { ...state.build.loadout };
  const stars: Partial<Record<SlotId, StarLevel>> = { ...state.build.stars };
  const starAt = (s: SlotId): StarLevel => stars[s] ?? 1;

  if (slot === null) {
    const same = SLOT_IDS.find((s) => loadout[s] === offer.part);
    const stackable = SLOT_IDS.find((s) => loadout[s] === offer.part && starAt(s) < 3);
    if (!repair && stackable !== undefined) {
      stars[stackable] = (starAt(stackable) + 1) as StarLevel;
    } else if (repair) {
      const home = PART_SPECS[offer.part].slot;
      const target =
        (loadout[home] && loadout[home] !== offer.part ? home : undefined) ??
        SLOT_IDS.find((s) => loadout[s] !== undefined && loadout[s] !== offer.part) ??
        same;
      if (target === undefined) return null;
      const keepStar = loadout[target] === offer.part ? starAt(target) : 1;
      loadout[target] = offer.part;
      stars[target] = keepStar;
    } else {
      const target = suggestSlot(loadout, offer.part, state.unlockedSlots);
      if (target === null) return null;
      loadout[target] = offer.part;
      stars[target] = 1;
    }
  } else {
    if (!state.unlockedSlots.includes(slot)) return null;
    if (repair && loadout[slot] === undefined) return null;
    const stacks = !repair && loadout[slot] === offer.part && starAt(slot) < 3;
    if (stacks) stars[slot] = (starAt(slot) + 1) as StarLevel;
    else {
      const keepStar = repair && loadout[slot] === offer.part ? starAt(slot) : 1;
      loadout[slot] = offer.part;
      stars[slot] = keepStar;
    }
  }

  return {
    ...state,
    build: { ...state.build, loadout, stars },
    conveyors: state.conveyors.slice(1),
    picksTaken: state.picksTaken + (repair ? 0 : 1),
    repairSwapsLeft: repair ? state.repairSwapsLeft - 1 : state.repairSwapsLeft,
  };
}

/** Move an installed part to another unlocked slot, swapping if one is there. Always free. */
export function movePart(state: DraftState, from: SlotId, to: SlotId): DraftState | null {
  if (state.phase === 'done' || from === to) return null;
  if (!state.unlockedSlots.includes(from) || !state.unlockedSlots.includes(to)) return null;
  const moving = state.build.loadout[from];
  if (moving === undefined) return null;
  const displaced = state.build.loadout[to];
  const loadout: Loadout = { ...state.build.loadout };
  const stars: Partial<Record<SlotId, StarLevel>> = { ...state.build.stars };
  loadout[to] = moving;
  stars[to] = state.build.stars[from] ?? 1;
  if (displaced === undefined) {
    delete loadout[from];
    delete stars[from];
  } else {
    loadout[from] = displaced;
    stars[from] = state.build.stars[to] ?? 1;
  }
  return { ...state, build: { ...state.build, loadout, stars } };
}

/** Turn the overclock knob. Locked in round 1: the first launch is always 1.00x. */
export function setOverclock(state: DraftState, overclock: number): DraftState | null {
  if (state.phase === 'done' || state.round < KNOB_UNLOCK_ROUND) return null;
  if (!Number.isFinite(overclock)) return null;
  return { ...state, build: { ...state.build, overclock: snapOverclock(overclock) } };
}

/** Round-3 refit. Any number of changes until the lever is pulled. */
export function chooseChassis(state: DraftState, chassis: ChassisId): DraftState | null {
  if (state.phase !== 'build' || state.round !== CHASSIS_ROUND) return null;
  if (!CHASSIS_SPECS[chassis]) return null;
  const unlockedSlots = unlockedSlotsFor(state.round, chassis, state.bountiesWon);
  for (const slot of SLOT_IDS) {
    if (state.build.loadout[slot] && !unlockedSlots.includes(slot)) return null;
  }
  return { ...state, build: { ...state.build, chassis }, unlockedSlots };
}

/** Regular shift or the bounty. Offered from round 3 until the final. */
export function chooseBounty(state: DraftState, mode: BountyMode): DraftState | null {
  const plan = roundPlan(state.round);
  if (state.phase !== 'build' || !plan.bountyChoice || mode === state.bounty) return null;
  return { ...state, bounty: mode, target: targetForRound(state.round, mode === 'bounty', state.vs) };
}

/**
 * Fold the clash verdict into the run. A win advances (a beaten bounty also
 * opens one extension slot and queues a purple-and-gold belt); a loss spends
 * one integrity cell and opens the repair bench, or ends the run when the
 * last cell goes.
 */
export function resolveClash(state: DraftState, result: ClashResult, clashSeconds: number, seed = 0): DraftState {
  if (state.phase !== 'build') return state;
  const round = state.round;
  const bounty = state.bounty === 'bounty' && roundPlan(round).bountyChoice;
  const won = result.winner === 'player';
  const history = [
    ...state.history,
    { round, won, bounty, reason: result.reason, clashSeconds, retry: state.attempts > 0, seed },
  ];
  if (won) {
    const roundStatus = state.roundStatus.slice() as RoundStatus[];
    roundStatus[round - 1] = state.attempts > 0 ? 'avenged' : 'won';
    const bountiesWon = state.bountiesWon + (bounty ? 1 : 0);
    const wonState: DraftState = { ...state, roundStatus, history, bountiesWon };
    if (round >= ROUND_COUNT) return { ...wonState, phase: 'done', outcome: 'factory', conveyors: [] };
    const next = enterRound(wonState, round + 1, bounty);
    return { ...next, unlockedSlots: unlockedSlotsFor(next.round, next.build.chassis, bountiesWon) };
  }

  const integrity = state.integrity - 1;
  if (integrity <= 0) {
    const roundStatus = state.roundStatus.slice() as RoundStatus[];
    roundStatus[round - 1] = 'failed';
    return { ...state, history, integrity: 0, roundStatus, phase: 'done', outcome: 'scrap', defeatReason: result.reason, conveyors: [] };
  }
  return {
    ...state,
    history,
    integrity,
    phase: 'repair',
    defeatReason: result.reason,
    conveyors: [],
    reshufflesLeft: 1,
    repairSwapsLeft: 1,
  };
}

/** Repair option A: re-roll the belt once. Its offers may only swap an installed part out. */
export function repairReshuffle(state: DraftState): DraftState | null {
  if (state.phase !== 'repair' || state.reshufflesLeft <= 0) return null;
  return { ...state, conveyors: [rollConveyor(state.round, state.seed + state.attempts * 7919 + 1, 'repair')], reshufflesLeft: 0 };
}

/** Repair option B is free re-arranging (`movePart` / `setOverclock`); this returns to the lever. */
export function retryRound(state: DraftState): DraftState | null {
  if (state.phase !== 'repair') return null;
  return { ...state, phase: 'build', conveyors: [], attempts: state.attempts + 1 };
}

/** Picks a build has spent: one per part, one per star above Lv.1. */
export function buildCost(state: DraftState): number {
  return pickCost(state.build.loadout, state.build.stars);
}

/** Largest pick budget a legal build can have spent by the current round. */
export function pickBudget(state: DraftState): number {
  return PICK_BUDGET_BY_ROUND[state.round] ?? 0;
}
