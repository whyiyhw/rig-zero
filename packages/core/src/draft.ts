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
  BASE_PART_IDS,
  BASE_SLOT_IDS,
  EXT_SLOT_IDS,
  SLOT_IDS,
  UNLOCKABLE_PART_IDS,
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
import { CHASSIS_SPECS, OVERCLOCK_MAX, PART_SPECS, PICK_BUDGET_BY_ROUND, ROUND_COUNT, makeBuild, pickCost, snapOverclock, suggestSlot } from './parts';
import { intelOf } from './synergy';
import { CLASH_TICK_HZ, SETTLE_TICKS, createClashRng } from './clash';
import { isLegalBuildForRound } from './codec';
import { SEED_GHOSTS } from './seedGhosts';
import { clampOverload, overloadKeepsPick, overloadOpenSlots, overloadTarget } from './overload';

export { SEED_GHOSTS };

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
/** An endless run tops out here: the ladder keeps climbing but the counter stops. */
export const ENDLESS_MAX_ROUND = 999;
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
 * Round 6 boss. A standard hull with a starred duck, an anvil and a magnet at
 * 1.40x (the top of the blue band): heavy and patient, but no extra thruster and no crawler
 * armour, so a first-time machine that got this far has a real chance.
 * It is a reading check rather than a slugfest: oil, a wedge or a stolen
 * thruster take it apart, a straight brawl is a coin toss.
 */
export const BOSS_GHOST: GhostPreset = preset(
  '@UNIT_00_PRIME',
  {
    back: 'rocket',
    front: 'anvil',
    top: 'duck_head',
    core: 'magnet',
  },
  {
    chassis: 'standard',
    stars: { top: 2 },
    overclock: 1.4,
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

/** Endless laps: lap 1 = rounds 7-12, lap 2 = 13-18, and so on. */
export function endlessLap(round: number): number {
  return Math.max(1, Math.ceil(Math.trunc(round) / ROUND_COUNT) - 1);
}

const ENDLESS_STAR_ORDER: readonly SlotId[] = ['front', 'top', 'core', 'back'];

/**
 * The foe of an endless round. Every lap of six reuses the story cast, one step hotter: the boss
 * waits on the lap's last round, the overclock climbs toward the red band, stars stack on a fixed
 * slot order and the hull is fortified one piece per lap (the crawler from lap 3) until nothing is
 * left to add. Deterministic in `(seed, round)`, so a saved ladder replays exactly.
 */
export function endlessTargetFor(state: DraftState, round: number): ClashTarget {
  const r = Math.trunc(round);
  const lap = endlessLap(r);
  const isBoss = r % ROUND_COUNT === 0;
  const base = isBoss
    ? BOSS_GHOST
    : [...REGULAR_GHOSTS, ...BOUNTY_GHOSTS][Math.abs(((state.seed >>> 0) ^ Math.imul(r, 0x9e3779b1)) | 0) % (REGULAR_GHOSTS.length + BOUNTY_GHOSTS.length)];
  const overclock = snapOverclock(Math.min(OVERCLOCK_MAX, base.build.overclock + 0.1 * lap));
  const stars: Partial<Record<SlotId, StarLevel>> = { ...base.build.stars };
  let ups = Math.min(8, lap - 1 + (isBoss ? 1 : 0));
  for (const s of ENDLESS_STAR_ORDER) {
    if (ups <= 0) break;
    if (!base.build.loadout[s]) continue;
    const cur = stars[s] ?? 1;
    if (cur < 3) {
      const add = Math.min(3 - cur, ups);
      stars[s] = (cur + add) as StarLevel;
      ups -= add;
    }
  }
  // Fortify the hull with the laps: the wall converges on a maxed crawler, so the summit takes a
  // real machine and the ladder cannot be out-staminaed.
  const loadout: Loadout = { ...base.build.loadout };
  const fill = (slot: SlotId, part: PartId, fromLap: number): void => {
    if (lap >= fromLap && !loadout[slot]) loadout[slot] = part;
  };
  fill('front', 'anvil', 2);
  fill('top', 'buzzsaw', 3);
  fill('core', 'magnet', 4);
  fill('ext_rear', 'twin_turbo', 5);
  fill('ext_front', 'anvil', 6);
  fill('back', 'rocket', 8);
  const chassis = lap >= 3 ? 'crawler' : base.build.chassis;
  const build: MachineBuild = { chassis, loadout, overclock, stars };
  const name = lap >= 2 ? `${base.name}·N${lap}` : base.name;
  return { kind: 'ghost', name, build };
}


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
  { C: 50, R: 50, E: 0, L: 0 },
  { C: 30, R: 55, E: 15, L: 0 },
  { C: 15, R: 40, E: 35, L: 10 },
  { C: 15, R: 40, E: 35, L: 10 },
];
/**
 * Endless belts get hotter with every lap of six: the last row repeats forever.
 * Index 0 is endless cycle 1 (rounds 7-11); story rounds never look here.
 */
export const ENDLESS_RARITY_WEIGHTS: readonly (Readonly<Record<Rarity, number>>)[] = [
  { C: 10, R: 35, E: 38, L: 17 },
  { C: 8, R: 30, E: 40, L: 22 },
  { C: 6, R: 26, E: 42, L: 26 },
  { C: 5, R: 22, E: 43, L: 30 },
];
export const BOUNTY_RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { C: 0, R: 0, E: 55, L: 45 };

/** Belt rarity row for `round`: the story table, then the endless ladder (capped at its last row). */
function rarityWeightsForRound(round: number): Readonly<Record<Rarity, number>> {
  if (round <= ROUND_COUNT) return RARITY_WEIGHTS_BY_ROUND[Math.min(round, LAST_PICK_ROUND) - 1];
  const cycle = Math.max(1, Math.ceil(round / ROUND_COUNT) - 1);
  return ENDLESS_RARITY_WEIGHTS[Math.min(ENDLESS_RARITY_WEIGHTS.length - 1, cycle - 1)];
}

const TIER_SALT: Readonly<Record<ConveyorTier, number>> = {
  starter: 0x1a2b3c,
  regular: 0x51ed27,
  bounty: 0x7f4a1d,
  repair: 0x3c6ef3,
};

const STARTER_OFFER: ConveyorOffer = { uid: 'r1-rocket', part: 'rocket', rarity: 'C', bonus: false };

/** Only real unlockable ids, each once, in table order (anything else is dropped). */
export function cleanExtraParts(extra: readonly unknown[] | null | undefined): PartId[] {
  if (!extra || extra.length === 0) return [];
  return UNLOCKABLE_PART_IDS.filter((id) => extra.includes(id));
}

/**
 * Seeded, weighted, distinct 3-pick-1. Deterministic for a given round, seed, tier and pool.
 * The pool is the 24 base parts plus `extraParts` (out-of-run unlocks, free play only); with no
 * extras it is exactly the pool every run had before the unlocks existed, so daily challenges and
 * their server replay draw the same belts.
 */
export function rollConveyor(round: number, seed: number, tier: ConveyorTier, extraParts: readonly PartId[] = []): ConveyorOffer[] {
  if (tier === 'starter') return [STARTER_OFFER];
  const rng = createClashRng(((seed >>> 0) ^ Math.imul(round + 1, 0x9e3779b1) ^ TIER_SALT[tier]) | 0);
  const weights = tier === 'bounty' ? BOUNTY_RARITY_WEIGHTS : rarityWeightsForRound(round);
  const pool: PartId[] = [...BASE_PART_IDS, ...cleanExtraParts(extraParts)];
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
  /** One entry per round played; endless rounds extend past the story six. */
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
  /** `'endless_top'` = the ladder was ridden to `ENDLESS_MAX_ROUND` and survived. */
  readonly outcome: 'factory' | 'scrap' | 'endless_top' | null;
  readonly defeatReason: WinReason | null;
  readonly history: readonly RoundRecord[];
  readonly target: ClashTarget;
  /** Machine handed in through `?vs=CODE`; it waits in round 6. */
  readonly vs: MachineBuild | null;
  /** True once the run has ridden past the story finale into the endless ladder. */
  readonly endless: boolean;
  /**
   * Every regular pick of this round (a bounty round has two belts), oldest first: the belt each
   * came from, the socket it sits in now and what that socket held before. Kept until the round is
   * won or the run ends, so a lost round's picks can still come off on the repair bench.
   * Empty / absent otherwise.
   */
  readonly roundPicks?: readonly LastPick[];
  /** Overload level of this run (`./overload`); 0 / absent = the plain run. */
  readonly overload?: number;
  /** Out-of-run unlocks that join the belts (free play only); absent = the 24 base parts. */
  readonly extraParts?: readonly PartId[];
}

export interface LastPick {
  readonly belt: readonly ConveyorOffer[];
  readonly part: PartId;
  readonly slot: SlotId;
  readonly kind: 'new' | 'star' | 'replace';
  /** What `slot` held before the pick (null = empty). */
  readonly prev: { readonly part: PartId; readonly star: StarLevel } | null;
}

export interface DraftOptions {
  readonly vs?: MachineBuild | null;
  /** Overload level 0..OVERLOAD_MAX (free play). */
  readonly overload?: number;
  /** Unlocked parts that may show up on the belts (free play). */
  readonly extraParts?: readonly PartId[];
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
    unlockedSlots: overloadOpenSlots(BASE_SLOT_IDS, options.overload ?? 0),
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
    endless: false,
    overload: clampOverload(options.overload ?? 0),
    extraParts: cleanExtraParts(options.extraParts),
  };
  return enterRound(base, 1, false);
}

/** The opponent of `round` with the run's overload applied. */
function targetOf(state: DraftState, round: number, bounty: boolean): ClashTarget {
  const base = round > ROUND_COUNT ? endlessTargetFor(state, round) : targetForRound(round, bounty, state.vs);
  return overloadTarget(base, round, state.overload ?? 0);
}

function enterRound(state: DraftState, round: number, withBountyBonus: boolean): DraftState {
  const conveyors: ConveyorOffer[][] = [];
  const extra = state.extraParts ?? [];
  if (withBountyBonus) conveyors.push(rollConveyor(round, state.seed, 'bounty', extra));
  if (round === 1) conveyors.push(rollConveyor(round, state.seed, 'starter'));
  else if (round > ROUND_COUNT) conveyors.push(rollConveyor(round, state.seed, 'regular', extra));
  else if (round <= LAST_PICK_ROUND && overloadKeepsPick(round, state.overload ?? 0)) conveyors.push(rollConveyor(round, state.seed, 'regular', extra));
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
    target: targetOf(state, round, false),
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
  const before = state.build.loadout;
  const beforeStar = (s: SlotId): StarLevel => state.build.stars[s] ?? 1;
  let landed: SlotId | null = null;

  if (slot === null) {
    const same = SLOT_IDS.find((s) => loadout[s] === offer.part);
    const stackable = SLOT_IDS.find((s) => loadout[s] === offer.part && starAt(s) < 3);
    if (!repair && stackable !== undefined) {
      stars[stackable] = (starAt(stackable) + 1) as StarLevel;
      landed = stackable;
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
      landed = target;
    } else {
      const target = suggestSlot(loadout, offer.part, state.unlockedSlots);
      if (target === null) return null;
      loadout[target] = offer.part;
      stars[target] = 1;
      landed = target;
    }
  } else {
    if (!state.unlockedSlots.includes(slot)) return null;
    if (repair && loadout[slot] === undefined) return null;
    // The same part at Lv.3 cannot take another copy (it would only knock the stars back to 1).
    if (!repair && loadout[slot] === offer.part && starAt(slot) >= 3) return null;
    const stacks = !repair && loadout[slot] === offer.part && starAt(slot) < 3;
    if (stacks) stars[slot] = (starAt(slot) + 1) as StarLevel;
    else {
      const keepStar = repair && loadout[slot] === offer.part ? starAt(slot) : 1;
      loadout[slot] = offer.part;
      stars[slot] = keepStar;
    }
  }

  if (landed === null) landed = slot;
  const prevPart = landed ? before[landed] : undefined;
  const pick: LastPick | null =
    repair || !landed
      ? null
      : {
          belt,
          part: offer.part,
          slot: landed,
          kind: prevPart === offer.part ? 'star' : prevPart ? 'replace' : 'new',
          prev: prevPart ? { part: prevPart, star: beforeStar(landed) } : null,
        };

  return {
    ...state,
    build: { ...state.build, loadout, stars },
    conveyors: state.conveyors.slice(1),
    picksTaken: state.picksTaken + (repair ? 0 : 1),
    repairSwapsLeft: repair ? state.repairSwapsLeft - 1 : state.repairSwapsLeft,
    roundPicks: pick ? [...(state.roundPicks ?? []), pick] : (state.roundPicks ?? []),
  };
}

/**
 * The pick a take-off on `slot` would undo: the latest of this round's picks that landed there, as
 * long as its part still sits there (a later pick on the same socket has to come off first).
 * On the repair bench a pick from a one-card belt (round 1's starter) stays: taking it off would
 * only close the bench for the very same part.
 */
function pickAt(state: DraftState, slot: SlotId): number {
  const picks = state.roundPicks ?? [];
  for (let i = picks.length - 1; i >= 0; i--) {
    if (picks[i].slot !== slot) continue;
    if (state.build.loadout[slot] !== picks[i].part) return -1;
    return state.phase === 'repair' && picks[i].belt.length <= 1 ? -1 : i;
  }
  return -1;
}

/**
 * Take this round's pick back: the socket gets back what it held (empty, the lower star, or the
 * replaced part) and the belt returns to the rollers. Earlier rounds' parts cannot be taken off,
 * only replaced.
 *
 * The round is not over after a loss, so its picks can still come off on the repair bench: that
 * closes the bench like `retryRound` (an unused re-roll is dropped) and the returned belt has to
 * be picked from again before the lever unlocks.
 */
export function uninstallThisRound(state: DraftState, slot?: SlotId): DraftState | null {
  if (state.phase !== 'build' && state.phase !== 'repair') return null;
  const picks = state.roundPicks ?? [];
  if (picks.length === 0) return null;
  const at = slot ?? picks[picks.length - 1].slot;
  const idx = pickAt(state, at);
  if (idx < 0) return null;
  const pick = picks[idx];
  const loadout: Loadout = { ...state.build.loadout };
  const stars: Partial<Record<SlotId, StarLevel>> = { ...state.build.stars };
  if (pick.prev) {
    loadout[pick.slot] = pick.prev.part;
    stars[pick.slot] = pick.prev.star;
  } else {
    delete loadout[pick.slot];
    delete stars[pick.slot];
  }
  const next: DraftState = {
    ...state,
    build: { ...state.build, loadout, stars },
    picksTaken: Math.max(0, state.picksTaken - 1),
    roundPicks: picks.filter((_, i) => i !== idx),
  };
  if (state.phase === 'repair') {
    return { ...next, phase: 'build', conveyors: [pick.belt], attempts: state.attempts + 1, reshufflesLeft: 0, repairSwapsLeft: 0 };
  }
  return { ...next, conveyors: [pick.belt, ...state.conveyors] };
}

/** Sockets whose part can be taken off right now (this round's picks, latest per socket). */
export function undoableSlots(state: DraftState): SlotId[] {
  if (state.phase !== 'build' && state.phase !== 'repair') return [];
  const out: SlotId[] = [];
  for (const p of state.roundPicks ?? []) if (!out.includes(p.slot) && pickAt(state, p.slot) >= 0) out.push(p.slot);
  return out;
}

/** The most recent pick's socket when it can come off, else null. */
export function undoableSlot(state: DraftState): SlotId | null {
  const picks = state.roundPicks ?? [];
  if ((state.phase !== 'build' && state.phase !== 'repair') || picks.length === 0) return null;
  const last = picks[picks.length - 1].slot;
  return pickAt(state, last) >= 0 ? last : null;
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
  // This round's picks follow their parts; whatever they displaced stays where it was put back.
  const roundPicks = (state.roundPicks ?? []).map((p) => (p.slot === from ? { ...p, slot: to } : p.slot === to ? { ...p, slot: from } : p));
  return { ...state, build: { ...state.build, loadout, stars }, roundPicks };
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
  const unlockedSlots = overloadOpenSlots(unlockedSlotsFor(state.round, chassis, state.bountiesWon), state.overload ?? 0);
  for (const slot of SLOT_IDS) {
    if (state.build.loadout[slot] && !unlockedSlots.includes(slot)) return null;
  }
  return { ...state, build: { ...state.build, chassis }, unlockedSlots };
}

/** Regular shift or the bounty. Offered from round 3 until the final. */
export function chooseBounty(state: DraftState, mode: BountyMode): DraftState | null {
  const plan = roundPlan(state.round);
  if (state.phase !== 'build' || !plan.bountyChoice || mode === state.bounty) return null;
  return { ...state, bounty: mode, target: targetOf(state, state.round, mode === 'bounty') };
}

/**
 * Fold the clash verdict into the run. A win advances (a beaten bounty also
 * opens one extension slot and queues a purple-and-gold belt); a loss spends
 * one integrity cell and opens the repair bench, or ends the run when the
 * last cell goes.
 *
 * A win (or the end of the run) makes this round's picks final; after a loss
 * the round goes on, so they stay undoable on the repair bench.
 */
export function resolveClash(input: DraftState, result: ClashResult, clashSeconds: number, seed = 0): DraftState {
  if (input.phase !== 'build') return input;
  const state: DraftState = input;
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
    const wonState: DraftState = { ...state, roundStatus, history, bountiesWon, roundPicks: [] };
    if (round >= ROUND_COUNT) {
      // The endless ladder rides on past the story finale; a clean lap repairs the hull.
      if (state.endless) {
        const integrity = round % ROUND_COUNT === 0 ? INTEGRITY_CELLS : state.integrity;
        if (round >= ENDLESS_MAX_ROUND) return { ...wonState, phase: 'done', outcome: 'endless_top', integrity, conveyors: [] };
        const next = enterRound(wonState, round + 1, false);
        return {
          ...next,
          integrity,
          unlockedSlots: overloadOpenSlots(unlockedSlotsFor(next.round, next.build.chassis, bountiesWon), next.overload ?? 0),
        };
      }
      return { ...wonState, phase: 'done', outcome: 'factory', conveyors: [] };
    }
    const next = enterRound(wonState, round + 1, bounty);
    return { ...next, unlockedSlots: overloadOpenSlots(unlockedSlotsFor(next.round, next.build.chassis, bountiesWon), next.overload ?? 0) };
  }

  const integrity = state.integrity - 1;
  if (integrity <= 0) {
    const roundStatus = state.roundStatus.slice() as RoundStatus[];
    roundStatus[round - 1] = 'failed';
    return { ...state, history, integrity: 0, roundStatus, phase: 'done', outcome: 'scrap', defeatReason: result.reason, conveyors: [], roundPicks: [] };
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
  return { ...state, conveyors: [rollConveyor(state.round, state.seed + state.attempts * 7919 + 1, 'repair', state.extraParts ?? [])], reshufflesLeft: 0 };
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

/** Largest pick budget a legal build can have spent by the current round (endless rides at the finale's budget). */
export function pickBudget(state: DraftState): number {
  return PICK_BUDGET_BY_ROUND[Math.min(state.round, ROUND_COUNT)] ?? 0;
}

/**
 * Arm the endless ladder: only a freshly won story run may continue, on the machine it cleared
 * with, at the integrity it has left. Purely client-side — the endless leg is never reported.
 */
export function continueEndless(state: DraftState): DraftState | null {
  if (state.phase !== 'done' || state.outcome !== 'factory' || state.endless) return null;
  const next = enterRound({ ...state, endless: true }, ROUND_COUNT + 1, false);
  return { ...next, unlockedSlots: overloadOpenSlots(unlockedSlotsFor(next.round, next.build.chassis, next.bountiesWon), next.overload ?? 0) };
}

/**
 * `?test=1` only: an endless run standing at `round` (7..ENDLESS_MAX_ROUND) with a mid-grade
 * machine and `integrity` cells, so an e2e can reach deep states without replaying a story run.
 * `weak` fields a bare rocket — a deterministic loss for the scrap-path checks.
 */
export function createEndlessDraftForTest(seed: number, round: number, integrity: number, weak = false): DraftState {
  // A legal story clear first (rides through rounds 1-5, then the finale win), then arm from its done state.
  let st: DraftState = createDraft(seed >>> 0, {});
  const storyWin = { winner: 'player', reason: 'knockout' } as unknown as ClashResult;
  while (st.round < ROUND_COUNT) st = resolveClash(st, storyWin, 3, 1);
  const armed = continueEndless(resolveClash(st, storyWin, 3, 1));
  if (!armed) throw new Error('endless seed failed to arm');
  let state = armed;
  for (let r = ROUND_COUNT + 1; r < Math.trunc(round); r++) {
    const roundStatus = state.roundStatus.slice() as RoundStatus[];
    roundStatus[r - 1] = 'won';
    const integrityAfterWin = r % ROUND_COUNT === 0 ? INTEGRITY_CELLS : state.integrity;
    state = enterRound({ ...state, roundStatus, integrity: integrityAfterWin }, r + 1, false);
  }
  const build = weak
    ? makeBuild({ back: 'rocket' }, {})
    : makeBuild({ back: 'rocket', front: 'anvil', top: 'buzzsaw', core: 'magnet' }, { chassis: 'crawler', stars: { front: 2, core: 1 }, overclock: 1.35 });
  return { ...state, build, integrity: Math.max(1, Math.min(INTEGRITY_CELLS, Math.trunc(integrity) || 1)) };
}
