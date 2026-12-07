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
} from '../index';
import { sweepNovice } from './noviceBots';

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
  // Measured after tuning (1,000 runs per policy, knob untouched, no bounty, plain re-launch after defeat):
  //   random picks: pass R2 0.85, R3 0.83, R4 0.29, R5 0.15, R6 0.03
  //   rarest-card : pass R2 0.79, R3 0.68, R4 0.09, R5 0.04, R6 0.00
  // Before tuning: random R2 0.53 / R3 0.41; rarest R2 0.50 / R3 0.10.
  it('lets a first-time player clear R2 (>=70%) and R3 (>=50%) but keeps R5-R6 hard', { timeout: 60000 }, () => {
    for (const kind of ['random', 'rarest'] as const) {
      const s = sweepNovice(kind, 1000);
      expect(s.pass[1], `${kind} R2`).toBeGreaterThanOrEqual(0.7);
      expect(s.pass[2], `${kind} R3`).toBeGreaterThanOrEqual(0.5);
      expect(s.pass[4], `${kind} R5`).toBeLessThanOrEqual(0.5);
      expect(s.factory, `${kind} factory`).toBeLessThanOrEqual(0.2);
    }
  });

  it('a skilled player (counter rig, knob turned) is still not stonewalled late', () => {
    const wins = samplePair(counterRig(1.4), BOSS_GHOST.build, 100, 15000);
    expect(wins / 100).toBeGreaterThanOrEqual(0.3);
  });
});
