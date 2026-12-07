/**
 * Novice-play simulators shared by the balance probe. They mimic what a first-time
 * player does: tap a card (random, or "rarest looks best"), never touch the overclock
 * knob, ignore the bounty toggle, and re-launch after a defeat without re-arranging.
 *
 * The regular-shift opponent is chosen exactly like `src/main.ts` does offline:
 * `pickFromPool` over `SEED_GHOSTS` of the round (lighter half after an earlier loss).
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
} from '../index';

/** `skilled` is the yardstick on the other end: a wish-list drafter who also picks the hull. */
export type NoviceKind = 'random' | 'rarest' | 'skilled';

const WISH_ORDER: readonly PartId[] = [
  'rocket', 'anvil', 'duck_head', 'magnet', 'twin_turbo', 'buzzsaw', 'mini_welder', 'spring', 'bomb', 'wedge', 'oil_sprayer',
  'gas_canister', 'firework', 'inflatable_hammer', 'toaster_eject', 'scream_chicken', 'reflect_mirror', 'crown_beacon',
  'chrono_watch', 'microwave_core', 'nitro_brake', 'warp_thruster', 'suction_grapple', 'mag_thief',
];
const HEAVY: readonly PartId[] = ['anvil', 'buzzsaw', 'magnet', 'twin_turbo', 'mini_welder'];

const RARITY_RANK = { C: 0, R: 1, E: 2, L: 3 } as const;

export function seedGhostTarget(d: DraftState): ClashTarget {
  if (d.round < 2 || d.round >= 6) return d.target;
  const pool = SEED_GHOSTS.filter((g) => g.round === d.round) as GhostRecord[];
  const g = pickFromPool(pool, d.seed, d.round, lossesBefore(d.history, d.round));
  if (!g) return d.target;
  return { kind: 'ghost', name: g.name, build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock } };
}

export interface NoviceRun {
  readonly reached: number; // highest round entered
  readonly firstTryWins: boolean[]; // index = round-1 (undefined = not reached)
  readonly cleared: boolean[]; // round eventually cleared
  readonly outcome: 'factory' | 'scrap';
}

function takeOffer(st: DraftState, kind: NoviceKind, rng: ReturnType<typeof createClashRng>): DraftState {
  const belt = st.conveyors[0];
  let pick = belt[Math.floor(rng.next() * belt.length) % belt.length];
  if (kind === 'skilled') {
    const owned = new Set(Object.values(st.build.loadout));
    let bestRank = Infinity;
    for (const o of belt) {
      const rank = WISH_ORDER.indexOf(o.part) + (owned.has(o.part) ? 4 : 0);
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

export function playNovice(seed: number, kind: NoviceKind, overclock = 1): NoviceRun {
  const rng = createClashRng((seed * 2654435761) | 0);
  let st = createDraft(seed);
  const firstTryWins: boolean[] = Array(6).fill(false);
  const cleared: boolean[] = Array(6).fill(false);
  let reached = 1;
  let guard = 0;
  while (st.phase !== 'done' && guard++ < 80) {
    if (st.phase === 'repair') {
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
    const target = seedGhostTarget(st);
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

export function sweepNovice(kind: NoviceKind, runs: number, overclock = 1, seedBase = 1): NoviceStats {
  const pass = Array(6).fill(0);
  const first = Array(6).fill(0);
  let factory = 0;
  for (let i = 0; i < runs; i++) {
    const r = playNovice(seedBase + i, kind, overclock);
    for (let k = 0; k < 6; k++) {
      if (r.cleared[k]) pass[k]++;
      if (r.firstTryWins[k]) first[k]++;
    }
    if (r.outcome === 'factory') factory++;
  }
  return { n: runs, pass: pass.map((v) => v / runs), firstTry: first.map((v) => v / runs), factory: factory / runs };
}
