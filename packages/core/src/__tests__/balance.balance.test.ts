/**
 * 10,000-clash deterministic balance & tempo probe.
 *
 * Proves 3 invariants before Batch 1 can merge:
 * 1. An intentional lightweight counter rig beats a heavy crawler >= 30% of
 *    the time (underdog reversals work, no linear stat steamroll).
 * 2. The same light chassis without counter parts scores much lower (choices
 *    matter).
 * 3. Full six-round runs finish without locks, NaNs or out-of-budget runtimes
 *    (average pace within 3.5 - 4.5 minutes).
 */
import { describe, expect, it } from 'vitest';
import {
  BOSS_GHOST,
  chooseBounty,
  chooseChassis,
  createDraft,
  estimateRunSeconds,
  installOffer,
  installedParts,
  leverLocked,
  makeBuild,
  resolveClash,
  retryRound,
  runClashLean,
  setOverclock,
  type ClashTarget,
  type DraftState,
  type MachineBuild,
  type PartId,
  UNLOCKABLE_PART_IDS,
} from '../index';
import { SEED_GHOSTS, counterCandidates, rankCounters, simCounterPick } from '../index';
import type { GhostRecord } from '../index';
import { sweepNovice } from './noviceBots';

const names = (list: readonly { ghost: GhostRecord }[]): string[] => list.map((s) => s.ghost.name);

const ghost = (build: MachineBuild): ClashTarget => ({ kind: 'ghost', name: '@PROBE', build });

const heavyCrawler = (oc: number): MachineBuild =>
  makeBuild(
    { back: 'rocket', ext_front: 'anvil', top: 'buzzsaw', core: 'magnet', ext_rear: 'twin_turbo' },
    { chassis: 'crawler', overclock: oc },
  );

const heavyStd = (oc: number): MachineBuild =>
  makeBuild(
    { back: 'rocket', front: 'anvil', top: 'buzzsaw', core: 'magnet', ext_rear: 'duck_head' },
    { overclock: oc },
  );

const counterRig = (oc: number): MachineBuild =>
  makeBuild(
    { back: 'rocket', front: 'oil_sprayer', top: 'wedge', core: 'mag_thief' },
    { chassis: 'feather', overclock: oc },
  );

const mirrorCounterRig = (oc: number): MachineBuild =>
  makeBuild(
    { back: 'rocket', front: 'oil_sprayer', top: 'wedge', core: 'reflect_mirror' },
    { chassis: 'feather', overclock: oc },
  );

const naiveLightRig = (oc: number): MachineBuild =>
  makeBuild(
    { back: 'rocket', front: 'spring', top: 'duck_head', core: 'bomb' },
    { chassis: 'feather', overclock: oc },
  );

function samplePair(player: MachineBuild, foe: MachineBuild, count: number, seedBase: number): number {
  let wins = 0;
  for (let i = 0; i < count; i++) {
    const out = runClashLean({ player, target: ghost(foe), seed: seedBase + i });
    expect(Number.isFinite(out.result.endTick)).toBe(true);
    expect(Number.isFinite(out.snapshot.player.x)).toBe(true);
    expect(Number.isFinite(out.snapshot.player.hp)).toBe(true);
    expect(out.snapshot.enemy).not.toBeNull();
    expect(Number.isFinite(out.snapshot.enemy!.x)).toBe(true);
    if (out.result.winner === 'player') wins++;
  }
  return wins;
}

const WISH_ORDER: readonly PartId[] = [
  'rocket',
  'anvil',
  'duck_head',
  'magnet',
  'twin_turbo',
  'buzzsaw',
  'mini_welder',
  'spring',
  'bomb',
  'wedge',
  'oil_sprayer',
  'gas_canister',
  'firework',
  'inflatable_hammer',
  'toaster_eject',
  'scream_chicken',
  'reflect_mirror',
  'crown_beacon',
  'chrono_watch',
  'microwave_core',
  'nitro_brake',
  'warp_thruster',
  'suction_grapple',
  'mag_thief',
];

function pickConveyor(state: DraftState): DraftState {
  const belt = state.conveyors[0];
  const owned = new Set(installedParts(state.build).map((p) => p.id));
  let best = belt[0];
  let bestRank = 999;
  for (const offer of belt) {
    const rank = WISH_ORDER.indexOf(offer.part);
    const adjusted = rank < 0 ? 999 : rank + (owned.has(offer.part) ? 4 : 0);
    if (adjusted < bestRank) {
      best = offer;
      bestRank = adjusted;
    }
  }
  const next = installOffer(state, best.uid, null);
  if (next) return next;
  for (const slot of state.unlockedSlots) {
    if (state.build.loadout[slot]) {
      const swapped = installOffer(state, best.uid, slot);
      if (swapped) return swapped;
    }
  }
  return state;
}

/** Stepest fall between two neighbouring rounds of a cumulative pass curve (R2..R6). */
const maxDrop = (pass: readonly number[]): number => {
  let worst = 0;
  for (let r = 2; r < 6; r++) worst = Math.max(worst, pass[r - 1] - pass[r]);
  return worst;
};

function playCampaign(seed: number, oc: number, chaseBounty: boolean): { state: DraftState; clashes: number } {
  let st = createDraft(seed);
  let guard = 0;
  let clashes = 0;
  while (st.phase !== 'done' && guard++ < 60) {
    if (st.phase === 'repair') {
      st = retryRound(st)!;
      continue;
    }
    if (st.conveyors.length > 0) {
      st = pickConveyor(st);
      continue;
    }
    if (st.round === 3 && st.build.chassis === 'standard') {
      const ids = installedParts(st.build).map((p) => p.id);
      const heavyCount = ids.filter((id) => ['anvil', 'buzzsaw', 'magnet', 'twin_turbo', 'mini_welder'].includes(id)).length;
      st = chooseChassis(st, heavyCount >= 2 ? 'crawler' : 'standard') ?? st;
    }
    if (chaseBounty && st.round >= 3 && st.round <= 5) {
      st = chooseBounty(st, 'bounty') ?? st;
    }
    if (st.round >= 2) st = setOverclock(st, oc) ?? st;
    expect(leverLocked(st)).toBe(false);
    const run = runClashLean({ player: st.build, target: st.target, seed: seed * 31 + st.round * 7 + st.attempts });
    clashes++;
    expect(Number.isFinite(run.result.endTick)).toBe(true);
    st = resolveClash(st, run.result, run.result.endTick / 120, 1);
  }
  expect(st.phase).toBe('done');
  return { state: st, clashes };
}

describe('10,000-clash balance and tempo probe', () => {
  it('passes 10,000 deterministic runs with >=30% light counter win rate and 3.5-4.5m run pace', { timeout: 30000 }, () => {
    let totalClashes = 0;

    // 1. 2,500 light-counter vs heavy-crawler clashes across overclock bands.
    let counterCrawlerWins = 0;
    const crawlerBands: readonly [number, number][] = [
      [1.0, 625],
      [1.4, 625],
      [1.8, 625],
      [2.0, 625],
    ];
    for (const [oc, count] of crawlerBands) {
      counterCrawlerWins += samplePair(counterRig(oc), heavyCrawler(oc), count, 1000 + Math.round(oc * 100));
      totalClashes += count;
    }
    const counterCrawlerRate = counterCrawlerWins / 2500;
    expect(counterCrawlerRate).toBeGreaterThanOrEqual(0.3);

    // 2. 2,500 mirror-counter vs standard heavy clashes.
    let mirrorStdWins = 0;
    for (const [oc, count] of crawlerBands) {
      mirrorStdWins += samplePair(mirrorCounterRig(oc), heavyStd(oc), count, 5000 + Math.round(oc * 100));
      totalClashes += count;
    }
    const mirrorStdRate = mirrorStdWins / 2500;
    expect(mirrorStdRate).toBeGreaterThanOrEqual(0.3);

    // 3. 2,500 naive lightweight vs heavy crawler & standard heavy (must underperform counters).
    let naiveWins = 0;
    for (const [oc, count] of [
      [1.0, 625],
      [1.4, 625],
    ] as const) {
      naiveWins += samplePair(naiveLightRig(oc), heavyCrawler(oc), count, 9000 + Math.round(oc * 100));
      naiveWins += samplePair(naiveLightRig(oc), heavyStd(oc), count, 11000 + Math.round(oc * 100));
      totalClashes += count * 2;
    }
    const naiveRate = naiveWins / 2500;
    expect(counterCrawlerRate).toBeGreaterThan(naiveRate + 0.15);

    // 4. Campaign tempo & completion sweep (>= 2,500 campaign clashes -> >= 10,000 total).
    let campaignClashes = 0;
    let totalSeconds = 0;
    let campaignRuns = 0;
    let seed = 1;
    while (campaignClashes < 2500) {
      const chaseBounty = seed % 5 === 0;
      const oc = seed % 3 === 0 ? 1.8 : 1.4;
      const { state, clashes } = playCampaign(seed, oc, chaseBounty);
      campaignClashes += clashes;
      totalClashes += clashes;
      totalSeconds += estimateRunSeconds(state);
      campaignRuns++;
      seed++;
    }

    // Spot-check counter rig against R6 BOSS_GHOST.
    const bossCounterWins = samplePair(counterRig(1.4), BOSS_GHOST.build, 100, 15000);
    totalClashes += 100;
    expect(bossCounterWins / 100).toBeGreaterThanOrEqual(0.3);

    const avgMinutes = totalSeconds / campaignRuns / 60;
    expect(avgMinutes).toBeGreaterThanOrEqual(3.5);
    expect(avgMinutes).toBeLessThanOrEqual(4.5);
    expect(totalClashes).toBeGreaterThanOrEqual(10000);
  });
});

describe('novice on-ramp (v0.2.2)', () => {
  // Cumulative pass rate per round (R2..R6), 1,000 runs per policy, plain re-launch after a defeat.
  // Offline opponents come from `pickFromPool` (lighter half after a lost round), which is also the
  // deterministic stand-in for Jev's matchmaker.
  //
  //                      R2    R3    R4    R5    R6 (factory)
  //   v0.2.1 random      0.53  0.41  -     -     -
  //   v0.2.2a random     0.85  0.83  0.29  0.15  0.03   <- the R3->R4 cliff
  //   v0.2.2a rarest     0.79  0.68  0.09  0.04  0.00
  //   now random         0.85  0.82  0.76  0.63  0.45
  //   now rarest         0.78  0.69  0.50  0.34  0.16
  //   now random @1.4x   1.00  1.00  0.97  0.87  0.76
  //   now skilled @1.4x  1.00  0.99  0.98  0.87  0.67
  //   v0.3 skilled @1.4x 1.00  1.00  0.98  0.90  0.71   (the skilled bot now uses the repair re-roll)
  it('a first-time player (knob untouched) climbs a smooth curve: no round drops more than 0.2', { timeout: 60000 }, () => {
    const random = sweepNovice('random', 1000);
    expect(random.pass[1], 'random R2').toBeGreaterThanOrEqual(0.8);
    expect(random.pass[2], 'random R3').toBeGreaterThanOrEqual(0.7);
    expect(random.pass[3], 'random R4').toBeGreaterThanOrEqual(0.55);
    expect(random.pass[4], 'random R5').toBeGreaterThanOrEqual(0.45);
    expect(random.pass[5], 'random R6').toBeGreaterThanOrEqual(0.33);
    expect(random.pass[5], 'random R6').toBeLessThanOrEqual(0.48);
    expect(maxDrop(random.pass), 'random worst drop').toBeLessThanOrEqual(0.2);

    const rarest = sweepNovice('rarest', 1000);
    expect(rarest.pass[1], 'rarest R2').toBeGreaterThanOrEqual(0.7);
    expect(rarest.pass[2], 'rarest R3').toBeGreaterThanOrEqual(0.6);
    expect(maxDrop(rarest.pass), 'rarest worst drop').toBeLessThanOrEqual(0.2);
  });

  it('turning the knob or drafting well helps, but the final round is never a formality', { timeout: 60000 }, () => {
    const skilled = sweepNovice('skilled', 1000, 1.4);
    expect(skilled.factory, 'skilled factory').toBeGreaterThanOrEqual(0.5);
    expect(skilled.factory, 'skilled factory').toBeLessThanOrEqual(0.85);
    const knob = sweepNovice('random', 1000, 1.4);
    expect(knob.factory, 'random @1.4x factory').toBeLessThanOrEqual(0.85);
  });

  it('a skilled player (counter rig, knob turned) is still not stonewalled late', () => {
    const wins = samplePair(counterRig(1.4), BOSS_GHOST.build, 100, 15000);
    expect(wins / 100).toBeGreaterThanOrEqual(0.3);
  });
});

describe('overload ladder and out-of-run parts (v0.3)', () => {
  // Factory rate of the skilled yardstick (wish-list drafter, hull pick, repair re-roll, knob at 1.4x),
  // 1,000 runs per level:
  //
  //   level      0     1     2     3     4     5
  //   skilled    0.71  0.63  0.54  0.44  0.41  0.28
  //   first-time 0.45  0.34  0.29  0.20  0.16  0.12   (random taps, knob untouched)
  //
  // Level 3 shuts the top socket: the rule a first-time player feels most (it was "no repair
  // re-roll" before, which only a re-rolling player notices: first-time 0.29 -> 0.29).
  it('every level up is harder for a skilled player, but levels 1-3 stay well within reach', { timeout: 120000 }, () => {
    const factory = [0, 1, 2, 3].map((overload) => sweepNovice('skilled', 1000, 1.4, 1, { overload }).factory);
    for (let l = 1; l <= 3; l++) {
      expect(factory[l], `L${l} < L${l - 1}`).toBeLessThan(factory[l - 1]);
      expect(factory[l - 1] - factory[l], `L${l - 1} -> L${l} step`).toBeLessThanOrEqual(0.15);
    }
    expect(factory[1], 'L1').toBeGreaterThanOrEqual(0.5);
    expect(factory[3], 'L3').toBeGreaterThanOrEqual(0.4);
  });

  it('a first-time player feels every level up to 3, level 3 clearly', { timeout: 120000 }, () => {
    const factory = [0, 1, 2, 3].map((overload) => sweepNovice('random', 1000, 1, 1, { overload }).factory);
    for (let l = 1; l <= 3; l++) expect(factory[l], `novice L${l} < L${l - 1}`).toBeLessThan(factory[l - 1]);
    expect(factory[2] - factory[3], 'novice L2 -> L3').toBeGreaterThanOrEqual(0.05);
  });

  it('the top level is a real wall yet not a closed door', { timeout: 60000 }, () => {
    const top = sweepNovice('skilled', 1000, 1.4, 1, { overload: 5 }).factory;
    expect(top).toBeGreaterThanOrEqual(0.15);
    expect(top).toBeLessThanOrEqual(0.4);
  });

  it('unlocked parts on the belts keep the first-time on-ramp inside the same guard rails', { timeout: 60000 }, () => {
    const extraParts = [...UNLOCKABLE_PART_IDS];
    const random = sweepNovice('random', 1000, 1, 1, { extraParts });
    expect(random.pass[1], 'random R2').toBeGreaterThanOrEqual(0.8);
    expect(random.pass[2], 'random R3').toBeGreaterThanOrEqual(0.7);
    expect(random.pass[3], 'random R4').toBeGreaterThanOrEqual(0.55);
    expect(random.pass[4], 'random R5').toBeGreaterThanOrEqual(0.45);
    expect(random.pass[5], 'random R6').toBeGreaterThanOrEqual(0.33);
    expect(random.pass[5], 'random R6').toBeLessThanOrEqual(0.48);
    const skilled = sweepNovice('skilled', 1000, 1.4, 1, { extraParts });
    expect(skilled.factory, 'skilled factory').toBeGreaterThanOrEqual(0.5);
    expect(skilled.factory, 'skilled factory').toBeLessThanOrEqual(0.85);
  });
});

describe('targeted opponents (v0.4)', () => {
  // Cumulative pass rate per round (R2..R6), 1,000 runs per policy. "targeted" is the opt-in hard
  // setting of free play: every regular round fields the simulated best counter to the build the
  // player last launched with (`simCounterPick`, the pick the entry fields at once and that Jev then
  // chooses around), with the fair pool and the lighter-half-after-a-loss rule of `counterPick.ts`.
  //
  //                        R2    R3    R4    R5    R6 (factory)
  //   random   normal    0.85  0.82  0.76  0.63  0.45
  //   random   targeted  0.78  0.72  0.62  0.42  0.35
  //   skilled  normal    1.00  1.00  0.98  0.90  0.71
  //   skilled  targeted  1.00  1.00  0.96  0.76  0.64
  const targeted = { targeted: true };
  // Both probes read the same four sweeps; each is played once.
  const played = new Map<string, ReturnType<typeof sweepNovice>>();
  const sweep = (kind: 'random' | 'skilled', oc: number, options: { targeted?: boolean } = {}): ReturnType<typeof sweepNovice> => {
    const key = `${kind}:${oc}:${options.targeted ? 1 : 0}`;
    let stats = played.get(key);
    if (!stats) played.set(key, (stats = sweepNovice(kind, 1000, oc, 1, options)));
    return stats;
  };
  it('is harder than normal: every regular round for a first-time player, the late ones for a skilled player', { timeout: 60000 }, () => {
    const random = sweep('random', 1);
    const randomT = sweep('random', 1, targeted);
    for (let r = 2; r <= 5; r++) expect(randomT.pass[r - 1], `random R${r}`).toBeLessThan(random.pass[r - 1]);
    expect(randomT.factory).toBeLessThan(random.factory);
    const skilled = sweep('skilled', 1.4);
    const skilledT = sweep('skilled', 1.4, targeted);
    for (const r of [4, 5]) expect(skilledT.pass[r - 1], `skilled R${r}`).toBeLessThan(skilled.pass[r - 1]);
    expect(skilledT.factory).toBeLessThan(skilled.factory);
    // a step a player can feel, not a rounding error
    expect(random.factory - randomT.factory, 'first-time factory').toBeGreaterThanOrEqual(0.05);
    expect(skilled.factory - skilledT.factory, 'skilled factory').toBeGreaterThanOrEqual(0.05);
  });

  it('but stays inside the guard rails: the on-ramp holds, no round is a wall, no cliff, good play still clears it', { timeout: 60000 }, () => {
    const randomT = sweep('random', 1, targeted);
    // the first two rounds stay a ramp (normal asks 0.8 / 0.7 there)
    expect(randomT.pass[1], 'targeted R2').toBeGreaterThanOrEqual(0.7);
    expect(randomT.pass[2], 'targeted R3').toBeGreaterThanOrEqual(0.6);
    expect(randomT.pass[3], 'targeted R4').toBeGreaterThanOrEqual(0.5);
    expect(randomT.pass[4], 'targeted R5').toBeGreaterThanOrEqual(0.3);
    expect(randomT.pass[5], 'targeted R6').toBeGreaterThanOrEqual(0.25);
    expect(randomT.factory, 'first-time factory').toBeGreaterThanOrEqual(0.3);
    // the hard setting may climb a little steeper than the default curve (0.2), never as a cliff
    expect(maxDrop(randomT.pass), 'targeted worst drop').toBeLessThanOrEqual(0.25);
    const skilledT = sweep('skilled', 1.4, targeted);
    expect(skilledT.factory, 'skilled factory').toBeGreaterThanOrEqual(0.5);
    expect(maxDrop(skilledT.pass), 'skilled worst drop').toBeLessThanOrEqual(0.25);
  });

  it('after a lost round the counter is picked from the lighter half only (the mercy rule of normal play)', () => {
    // with five fair R4 seeds a loss leaves only the lighter half (3), the lightest of the clean pool
    const seeds = SEED_GHOSTS.filter((g) => g.round === 4);
    const player = makeBuild({ back: 'rocket', front: 'gas_canister', top: 'firework', core: 'bomb' }, { overclock: 1 });
    const clean = counterCandidates(seeds, 4, 0).map((g) => g.name);
    const afterLoss = counterCandidates(seeds, 4, 1).map((g) => g.name);
    expect(clean).toHaveLength(5);
    expect(afterLoss).toHaveLength(3);
    expect(clean.slice(0, 3)).toEqual(afterLoss);
    expect(simCounterPick(seeds, player, 4, 2)?.ghost.name).toBe(names(rankCounters(counterCandidates(seeds, 4, 2), player, 4))[0]);
  });
});
