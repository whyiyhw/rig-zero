/**
 * Novice-play simulators shared by the balance probe. They mimic what a first-time
 * player does: tap a card (random, or "rarest looks best"), never touch the overclock
 * knob, ignore the bounty toggle, and re-launch after a defeat without re-arranging.
 *
 * The regular-shift opponent is chosen exactly like `src/main.ts` does offline:
 * `pickFromPool` over `SEED_GHOSTS` of the round (lighter half after an earlier loss), or, with
 * `options.targeted`, the simulated best counter to the player's last launched build (v0.4).
 */
import {
  SEED_GHOSTS,
  createDraft,
  installOffer,
  resolveClash,
  retryRound,
  runClashLean,
  chooseChassis,
  PART_SPECS,
  SLOT_IDS,
  createClashRng,
  type ClashTarget,
  type DraftState,
  type GhostRecord,
  type PartId,
  lossesBefore,
  pickFromPool,
  overloadTarget,
  repairReshuffle,
  simCounterPick,
  type MachineBuild,
} from '../index';

/** `skilled` is the yardstick on the other end: a wish-list drafter who also picks the hull. */
export type NoviceKind = 'random' | 'rarest' | 'skilled';

const WISH_ORDER: readonly PartId[] = [
  'rocket', 'anvil', 'duck_head', 'magnet', 'twin_turbo', 'buzzsaw', 'mini_welder', 'spring', 'bomb', 'wedge', 'oil_sprayer',
  'gas_canister', 'firework', 'inflatable_hammer', 'toaster_eject', 'scream_chicken', 'reflect_mirror', 'crown_beacon',
  'chrono_watch', 'microwave_core', 'nitro_brake', 'warp_thruster', 'suction_grapple', 'mag_thief',
];
const HEAVY: readonly PartId[] = ['anvil', 'buzzsaw', 'magnet', 'twin_turbo', 'mini_welder'];
/** Parts off the wish list (the out-of-run unlocks) rank last. */
const wishRank = (part: PartId): number => {
  const i = WISH_ORDER.indexOf(part);
  return i < 0 ? WISH_ORDER.length : i;
};

/**
 * The skilled player's repair bench: re-roll the belt once (when the run still allows it) and swap
 * the lowest-ranked installed part for the best offer, if that offer ranks higher.
 */
function skilledRepair(st: DraftState): DraftState {
  const rolled = repairReshuffle(st);
  if (!rolled || rolled.conveyors.length === 0) return st;
  const belt = rolled.conveyors[0];
  let best = belt[0];
  for (const o of belt) if (wishRank(o.part) < wishRank(best.part)) best = o;
  let worst: (typeof SLOT_IDS)[number] | null = null;
  for (const slot of SLOT_IDS) {
    const p = rolled.build.loadout[slot];
    if (p && (worst === null || wishRank(p) > wishRank(rolled.build.loadout[worst]!))) worst = slot;
  }
  if (worst === null || wishRank(best.part) >= wishRank(rolled.build.loadout[worst]!)) return { ...rolled, conveyors: [] };
  return installOffer(rolled, best.uid, worst) ?? { ...rolled, conveyors: [] };
}

const RARITY_RANK = { C: 0, R: 1, E: 2, L: 3 } as const;

export function seedGhostTarget(d: DraftState): ClashTarget {
  if (d.round < 2 || d.round >= 6) return d.target;
  const pool = SEED_GHOSTS.filter((g) => g.round === d.round) as GhostRecord[];
  const g = pickFromPool(pool, d.seed, d.round, lossesBefore(d.history, d.round));
  if (!g) return d.target;
  // Same as the entry: a re-picked opponent gets the run's overload too (the draft's own target already has it).
  return overloadTarget({ kind: 'ghost', name: g.name, build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock } }, d.round, d.overload ?? 0);
}

export interface NoviceRun {
  readonly reached: number; // highest round entered
  readonly firstTryWins: boolean[]; // index = round-1 (undefined = not reached)
  readonly cleared: boolean[]; // round eventually cleared
  readonly outcome: 'factory' | 'scrap' | 'endless_top';
}

function takeOffer(st: DraftState, kind: NoviceKind, rng: ReturnType<typeof createClashRng>): DraftState {
  const belt = st.conveyors[0];
  let pick = belt[Math.floor(rng.next() * belt.length) % belt.length];
  if (kind === 'skilled') {
    const owned = new Set(Object.values(st.build.loadout));
    let bestRank = Infinity;
    for (const o of belt) {
      const rank = wishRank(o.part) + (owned.has(o.part) ? 4 : 0);
      if (rank < bestRank) {
        bestRank = rank;
        pick = o;
      }
    }
  } else if (kind === 'rarest') {
    let best = -1;
    for (const o of belt) {
      const r = RARITY_RANK[PART_SPECS[o.part].rarity];
      if (r > best) {
        best = r;
        pick = o;
      }
    }
  }
  const tapped = installOffer(st, pick.uid, null);
  if (tapped) return tapped;
  for (const slot of SLOT_IDS) {
    if (st.build.loadout[slot]) {
      const swapped = installOffer(st, pick.uid, slot);
      if (swapped) return swapped;
    }
  }
  return { ...st, conveyors: st.conveyors.slice(1) };
}

/**
 * Targeted difficulty (v0.4), the deterministic half exactly as `src/main.ts` fields it: the round's
 * pool ranked against the build the player last launched with (`simCounterPick`), the run's overload
 * included. Nothing fair in the pool (or no launch yet) keeps the normal pick.
 */
function targetedTarget(st: DraftState, last: MachineBuild): ClashTarget {
  const pool = SEED_GHOSTS.filter((g) => g.round === st.round) as GhostRecord[];
  const losses = lossesBefore(st.history, st.round);
  const pick = simCounterPick(pool, last, st.round, losses, st.overload ?? 0);
  const g: GhostRecord | undefined = pick?.ghost ?? (pickFromPool(pool, st.seed, st.round, losses) as GhostRecord | null) ?? undefined;
  if (!g) return st.target;
  // Same as the entry: a re-picked opponent gets the run's overload too (the draft's own target already has it).
  return overloadTarget({ kind: 'ghost', name: g.name, build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock } }, st.round, st.overload ?? 0);
}

/** Free-play options of the run: overload level, unlocked parts (v0.3) and targeted opponents (v0.4). */
export interface NoviceRunOptions {
  readonly overload?: number;
  readonly extraParts?: readonly PartId[];
  /** "Targeted" opponents: every regular round fields the simulated best counter to the player's last launched build. */
  readonly targeted?: boolean;
}

export function playNovice(seed: number, kind: NoviceKind, overclock = 1, options: NoviceRunOptions = {}): NoviceRun {
  const rng = createClashRng((seed * 2654435761) | 0);
  let st = createDraft(seed, { overload: options.overload, extraParts: options.extraParts });
  const firstTryWins: boolean[] = Array(6).fill(false);
  const cleared: boolean[] = Array(6).fill(false);
  let reached = 1;
  let guard = 0;
  /** The build the player last launched with (what a targeted pick is ranked against). */
  let last: MachineBuild | null = null;
  /** The opponent of a round is picked once, on its first launch: a retry keeps it (as in the entry). */
  const targetOfRound = new Map<number, ClashTarget>();
  while (st.phase !== 'done' && guard++ < 80) {
    if (st.phase === 'repair') {
      if (kind === 'skilled') st = skilledRepair(st);
      st = retryRound(st)!;
      continue;
    }
    if (st.conveyors.length > 0) {
      st = takeOffer(st, kind, rng);
      continue;
    }
    if (st.round === 3 && kind === 'random') {
      const options = ['standard', 'feather', 'crawler'] as const;
      st = chooseChassis(st, options[Math.floor(rng.next() * 3) % 3]) ?? st;
    }
    if (st.round === 3 && kind === 'skilled' && st.build.chassis === 'standard') {
      const heavy = Object.values(st.build.loadout).filter((p) => p && HEAVY.includes(p)).length;
      if (heavy >= 2) st = chooseChassis(st, 'crawler') ?? st;
    }
    reached = Math.max(reached, st.round);
    const build = overclock > 1 && st.round >= 2 ? { ...st.build, overclock } : st.build;
    let target = targetOfRound.get(st.round);
    if (!target) {
      const regular = st.round >= 2 && st.round < 6 && st.bounty === 'regular';
      target = options.targeted && regular && last ? targetedTarget(st, last) : seedGhostTarget(st);
      if (st.round >= 2 && st.round < 6) targetOfRound.set(st.round, target);
    }
    last = build;
    const run = runClashLean({ player: build, target, seed: seed * 31 + st.round * 7 + st.attempts });
    const won = run.result.winner === 'player';
    if (won) {
      cleared[st.round - 1] = true;
      if (st.attempts === 0) firstTryWins[st.round - 1] = true;
    }
    st = resolveClash(st, run.result, run.result.endTick / 120, 1);
  }
  return { reached, firstTryWins, cleared, outcome: st.outcome ?? 'scrap' };
}

export interface NoviceStats {
  readonly n: number;
  /** P(round cleared eventually) conditional on nothing: the player "passes" the round. */
  readonly pass: number[];
  readonly firstTry: number[];
  readonly factory: number;
}

export function sweepNovice(kind: NoviceKind, runs: number, overclock = 1, seedBase = 1, options: NoviceRunOptions = {}): NoviceStats {
  const pass = Array(6).fill(0);
  const first = Array(6).fill(0);
  let factory = 0;
  for (let i = 0; i < runs; i++) {
    const r = playNovice(seedBase + i, kind, overclock, options);
    for (let k = 0; k < 6; k++) {
      if (r.cleared[k]) pass[k]++;
      if (r.firstTryWins[k]) first[k]++;
    }
    if (r.outcome === 'factory') factory++;
  }
  return { n: runs, pass: pass.map((v) => v / runs), firstTry: first.map((v) => v / runs), factory: factory / runs };
}
