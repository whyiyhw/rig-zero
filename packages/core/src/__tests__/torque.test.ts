import { describe, expect, it } from 'vitest';
import { GREYBOX_LEVELS, isLevelComplete } from '../levels';
import { canPlaceModule } from '../modifiers';
import { estimateProbabilities, runSpin } from '../sim';
import { compileMachineLUT } from '../torque';
import { SLOT_COUNT, TARGET_SLOT, type PlacementMap } from '../types';

const L1 = GREYBOX_LEVELS[0];
const L2 = GREYBOX_LEVELS[1];

describe('RIG-0 deterministic 1D torque core', () => {
  it('replays identical seeds with zero drift and zero MAX_TICKS clamping', () => {
    const placement: PlacementMap = {
      bottom_1: 'wedge_yellow',
      side_left_0: 'magnet_orange',
    };
    const a = runSpin(L1, placement, 42, true);
    const b = runSpin(L1, placement, 42, true);
    expect(a.slots).toEqual(b.slots);
    expect(a.finalAngles).toEqual(b.finalAngles);
    expect(a.stopTick).toEqual(b.stopTick);
    expect(a.clampedTick).toBe(false);
    expect(a.keyframes?.angles60Hz[0].length).toBeGreaterThan(20);
  });

  it('keeps bare machine near uniform (~12.5% per reel, <=15% goal single-spin)', () => {
    const est = estimateProbabilities(L1, {}, 2048);
    for (let r = 0; r < 3; r++) {
      expect(est.reelTargetProb[r]).toBeGreaterThan(0.08);
      expect(est.reelTargetProb[r]).toBeLessThan(0.18);
    }
    expect(est.goalSingleSpinProb).toBeLessThanOrEqual(0.15);
  });

  it('enforces single-module lift >= +25pp while capping single-reel <= 55% (anti single-module sweep)', () => {
    const bare = estimateProbabilities(L2, {}, 2048);

    const wedgeOnly = estimateProbabilities(L2, { bottom_1: 'wedge_yellow' }, 2048);
    expect(wedgeOnly.reelTargetProb[1] - bare.reelTargetProb[1]).toBeGreaterThanOrEqual(0.25);
    expect(wedgeOnly.reelTargetProb[1]).toBeLessThanOrEqual(0.55);

    const magOnly = estimateProbabilities(L2, { side_left_0: 'magnet_orange' }, 2048);
    expect(magOnly.reelTargetProb[0] - bare.reelTargetProb[0]).toBeGreaterThanOrEqual(0.25);
    expect(magOnly.reelTargetProb[0]).toBeLessThanOrEqual(0.55);
    // Middle reel gets 35% side attenuation
    expect(magOnly.reelTargetProb[1]).toBeGreaterThan(bare.reelTargetProb[1] + 0.05);
    expect(magOnly.reelTargetProb[1]).toBeLessThan(magOnly.reelTargetProb[0]);
  });

  it('keeps estimateProbabilities(512) within TVD < 0.03 against 10,000-spin runSpin Monte Carlo', () => {
    const placement: PlacementMap = {
      bottom_1: 'wedge_yellow',
      side_left_0: 'magnet_orange',
    };
    const est = estimateProbabilities(L1, placement, 512);

    const N = 10000;
    const compiled = compileMachineLUT(L1, placement);
    const counts = [
      new Array<number>(SLOT_COUNT).fill(0),
      new Array<number>(SLOT_COUNT).fill(0),
      new Array<number>(SLOT_COUNT).fill(0),
    ];
    let clampedCount = 0;
    for (let i = 0; i < N; i++) {
      const res = runSpin(L1, placement, 100000 + i, false, compiled);
      if (res.clampedTick) clampedCount++;
      for (let r = 0; r < 3; r++) {
        counts[r][res.slots[r]]++;
      }
    }
    expect(clampedCount).toBe(0);

    for (let r = 0; r < 3; r++) {
      let l1Err = 0;
      for (let k = 0; k < SLOT_COUNT; k++) {
        l1Err += Math.abs(est.reelDist[r][k] - counts[r][k] / N);
      }
      const tvd = 0.5 * l1Err;
      expect(tvd).toBeLessThan(0.03);
    }
  });

  it('guarantees L1 guided placement achieves >= 95% 5-spin cumulative clear rate', () => {
    const guided: PlacementMap = {
      bottom_1: 'wedge_yellow',
      side_left_0: 'magnet_orange',
    };
    const compiled = compileMachineLUT(L1, guided);
    const runs = 1000;
    let wins = 0;
    for (let i = 0; i < runs; i++) {
      let dual = 0;
      let triple = 0;
      for (let s = 0; s < L1.maxSpins; s++) {
        const res = runSpin(L1, guided, 70000 + i * 17 + s, false, compiled);
        if (res.isDualZero) dual++;
        if (res.isTripleZero) triple++;
        if (isLevelComplete(L1, dual, triple)) {
          wins++;
          break;
        }
      }
    }
    expect(wins / runs).toBeGreaterThanOrEqual(0.95);
  });

  it('validates anchor placement rules and side capacity constraints', () => {
    expect(canPlaceModule('wedge_yellow', 'bottom_1', {})).toBe(true);
    expect(canPlaceModule('wedge_yellow', 'side_left_0', {})).toBe(false);
    expect(canPlaceModule('magnet_orange', 'side_left_0', {})).toBe(true);
    expect(canPlaceModule('magnet_orange', 'side_left_1', { side_left_0: 'magnet_orange' }, 1)).toBe(false);
    expect(canPlaceModule('magnet_orange', 'side_right_0', { side_left_0: 'magnet_orange' }, 1)).toBe(true);
    expect(TARGET_SLOT).toBe(0);
  });
});
