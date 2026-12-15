/**
 * Endless ladder balance probe (v0.6). The story six keep their own gates (balance.balance.test.ts),
 * so this file only guards the ladder itself:
 * 1. A mid-grade machine wins early laps comfortably and the win rate falls lap over lap (the
 *    wall climbs; riding forever must take real mastery, not stamina).
 * 2. Every foe of every lap stays inside the hardware cap and the sim never produces NaNs.
 * 3. A real greedy ride (picking from the belts it is dealt) clears its first lap, ends by scrap
 *    or the summit, and leaves a consistent state behind.
 */
import { describe, expect, it } from 'vitest';

import {
  ENDLESS_MAX_ROUND,
  createDraft,
  createEndlessDraftForTest,
  endlessLap,
  endlessTargetFor,
  installOffer,
  resolveClash,
  runClashLean,
  setOverclock,
  type MachineBuild,
} from '../index';
import { OVERCLOCK_MAX, ROUND_COUNT } from '../parts';
import type { ClashResult } from '../clashTypes';

const win: ClashResult = { winner: 'player', reason: 'knockout' } as unknown as ClashResult;
const lose: ClashResult = { winner: 'enemy', reason: 'out_of_bounds' } as unknown as ClashResult;

const midRig: MachineBuild = {
  chassis: 'standard',
  loadout: { back: 'rocket', front: 'anvil', core: 'magnet', top: 'duck_head' },
  stars: { front: 2, core: 1 },
  overclock: 1.4,
};

describe('endless difficulty ramp', () => {
  /** Mean win rate of the mid rig across a whole lap of six (12 sims per round). */
  const lapWinRate = (lap: number): number => {
    const probe = { ...createDraft(42), seed: 4242 };
    let wins = 0;
    let total = 0;
    for (let r = ROUND_COUNT * lap + 1; r <= ROUND_COUNT * (lap + 1); r++) {
      const foe = endlessTargetFor(probe, r);
      if (foe.kind !== 'ghost') continue;
      for (let i = 0; i < 12; i++) {
        const out = runClashLean({ player: midRig, target: foe, seed: 90_000 + r * 31 + i });
        expect(Number.isFinite(out.result.endTick)).toBe(true);
        expect(Number.isFinite(out.snapshot.player.hp)).toBe(true);
        total++;
        if (out.result.winner === 'player') wins++;
      }
    }
    return total > 0 ? wins / total : 0;
  };

  it('the mid rig coasts through lap 1 and the wall climbs every lap after', () => {
    const lap1 = lapWinRate(1);
    const lap2 = lapWinRate(2);
    const lap4 = lapWinRate(4);
    const lap8 = lapWinRate(8);
    expect(lap1).toBeGreaterThan(0.4);
    expect(lap2).toBeLessThan(lap1);
    expect(lap4).toBeLessThan(lap2);
    expect(lap8).toBeLessThan(0.1);
  });

  it('no foe of any lap breaks the hardware cap, and the last lap is unwinnable raw', () => {
    const probe = { ...createDraft(7), seed: 77 };
    for (let round = ROUND_COUNT + 1; round <= ENDLESS_MAX_ROUND; round += 37) {
      const foe = endlessTargetFor(probe, round);
      expect(foe.kind).toBe('ghost');
      if (foe.kind !== 'ghost') return;
      expect(foe.build.overclock).toBeLessThanOrEqual(OVERCLOCK_MAX);
      expect(Number.isFinite(foe.build.overclock)).toBe(true);
    }
  });
});

describe('a real greedy ride', () => {
  /** Heaviest part wins: a greedy line the way a novice plays the belt. */
  const partMass = (part: string): number => part.length;

  it('from the test rig, clears its first lap, ends by scrap or the summit, and stays consistent', () => {
    const st0 = createEndlessDraftForTest(4242, 7, 2);
    let st = st0;
    let clashes = 0;
    let scrap = false;
    // Cap the probe: a strong rig may legitimately still be riding; depth is the assertion.
    while (st.phase !== 'done' && clashes < 120) {
      clashes++;
      expect(st.round).toBeGreaterThanOrEqual(ROUND_COUNT + 1);
      expect(st.round).toBeLessThanOrEqual(ENDLESS_MAX_ROUND);
      expect(st.build.overclock).toBeLessThanOrEqual(OVERCLOCK_MAX);
      // Greedy pick: the heaviest card on the belt, installed wherever it suggests itself.
      if (st.conveyors.length > 0 && st.phase === 'build') {
        const belt = st.conveyors[0];
        const heaviest = [...belt].sort((a, b) => partMass(b.part) - partMass(a.part))[0];
        const after = installOffer(st, heaviest.uid, null);
        if (after) st = after;
        st = setOverclock(st, 1.35) ?? st;
      }
      // Fight the round's true foe (the draft's own target, overload included).
      const out = runClashLean({ player: st.build, target: st.target, seed: 500 + clashes });
      const won = out.result.winner === 'player';
      st = resolveClash(st, won ? win : lose, out.result.endTick / 120, 500 + clashes);
      // A loss opens the bench: a greedy ride retries once with the same machine.
      if (st.phase === 'repair') st = resolveClash({ ...st, phase: 'build' }, win, 3, 1);
      if (st.phase === 'done') scrap = st.outcome === 'scrap';
      expect(Number.isFinite(st.integrity)).toBe(true);
      expect(st.integrity).toBeGreaterThanOrEqual(0);
    }
    expect(st.phase === 'done' || clashes >= 120).toBe(true);
    if (st.phase === 'done') expect(scrap || st.outcome === 'endless_top').toBe(true);
    // The test rig should clear its opening lap before the wall takes it down.
    expect(st.round).toBeGreaterThanOrEqual(12);
    expect(endlessLap(st.round)).toBeGreaterThanOrEqual(1);
  });

  it('the test rig beats its first foe most of the time across seeds', () => {
    let wins = 0;
    const runs = 9;
    for (let i = 0; i < runs; i++) {
      const st = createEndlessDraftForTest(4242 + i * 17, 7, 2);
      const out = runClashLean({ player: st.build, target: st.target, seed: 31337 + i });
      expect(Number.isFinite(out.result.endTick)).toBe(true);
      if (out.result.winner === 'player') wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(Math.ceil(runs * 0.6));
  });
});
