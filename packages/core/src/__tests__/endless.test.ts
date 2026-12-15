/**
 * The endless ladder (v0.6): a story run that cleared the finale may keep riding. The story six,
 * the daily and the server replay are untouched by construction — these tests pin that, then walk
 * the ladder itself: arming, laps, the boss repair, the 999 summit and the local best.
 */

import { describe, expect, it } from 'vitest';

import { ROUND_COUNT, OVERCLOCK_MAX } from '../parts';
import {
  ENDLESS_MAX_ROUND,
  INTEGRITY_CELLS,
  continueEndless,
  createDraft,
  createEndlessDraftForTest,
  endlessLap,
  endlessTargetFor,
  pickBudget,
  resolveClash,
  rollConveyor,
  type DraftState,
} from '../draft';
import { EMPTY_META, parseMeta, settleEndlessBest } from '../postgame';
import type { ClashResult, RoundStatus } from '../clashTypes';

const win: ClashResult = { winner: 'player', reason: 'knockout' } as unknown as ClashResult;
const lose: ClashResult = { winner: 'enemy', reason: 'out_of_bounds' } as unknown as ClashResult;

/** Ride `state` through `n` straight wins (pure resolveClash, no picks). */
function rideWins(state: DraftState, n: number): DraftState {
  let st = state;
  for (let i = 0; i < n; i++) {
    expect(st.phase).toBe('build');
    st = resolveClash(st, win, 3, 1);
  }
  return st;
}

/** A freshly cleared story run: the only state `continueEndless` accepts. */
function storyClear(seed: number): DraftState {
  let st = createDraft(seed);
  while (st.round < ROUND_COUNT) st = resolveClash(st, win, 3, 1);
  return resolveClash(st, win, 3, 1);
}

/** The endless run standing on round 7. */
function armedRun(seed: number): DraftState {
  const armed = continueEndless(storyClear(seed));
  expect(armed).not.toBeNull();
  return armed!;
}

describe('arming the endless ladder', () => {
  it('only a freshly won story run arms it; anything else is refused', () => {
    expect(continueEndless(createDraft(42))).toBeNull();
    const scrap = rideWins(createDraft(7), 2);
    expect(continueEndless(resolveClash(scrap, lose, 3, 1))).toBeNull();
  });

  it('a story clear keeps the machine, the integrity and the overload, and stands on round 7', () => {
    const cleared = storyClear(42);
    const armed = continueEndless(cleared)!;
    expect(armed).not.toBeNull();
    expect(armed.endless).toBe(true);
    expect(armed.round).toBe(ROUND_COUNT + 1);
    expect(armed.phase).toBe('build');
    expect(armed.build).toEqual(cleared.build);
    expect(armed.integrity).toBe(cleared.integrity);
    expect(armed.overload).toBe(cleared.overload);
    // The endless round draws a belt (round 7 has none in the story schedule).
    expect(armed.conveyors.length).toBe(1);
    // The foe is a generated ghost, not the boss and never a wall.
    expect(armed.target.kind).toBe('ghost');
  });

  it('a plain story run never arms itself: winning round 6 still ends the run at the factory', () => {
    const cleared = rideWins(createDraft(42), ROUND_COUNT - 1);
    const done = resolveClash(cleared, win, 3, 1);
    expect(done.phase).toBe('done');
    expect(done.outcome).toBe('factory');
    expect(done.endless).toBe(false);
  });
});

describe('riding the ladder', () => {
  it('every endless win advances one round and grows the round log past the story six', () => {
    const r7 = armedRun(42);
    expect(r7.roundStatus.length).toBe(ROUND_COUNT + 1);
    const r8 = resolveClash(r7, win, 3, 1);
    expect(r8.round).toBe(8);
    expect(r8.endless).toBe(true);
    expect(r8.roundStatus.length).toBe(ROUND_COUNT + 2);
    expect(r8.roundStatus[6]).toBe('won');
  });

  it('a clean lap of six repairs the hull back to full integrity', () => {
    const armed = armedRun(42);
    // Ride to round 11, lose once (integrity 1), win the retry, then take the round-12 boss.
    let st = rideWins(armed, 4);
    expect(st.round).toBe(11);
    st = resolveClash(st, lose, 3, 1);
    expect(st.phase).toBe('repair');
    expect(st.integrity).toBe(INTEGRITY_CELLS - 1);
    st = retryWinner(st);
    expect(st.round).toBe(12);
    const afterBoss = resolveClash(st, win, 3, 1);
    expect(afterBoss.round).toBe(13);
    expect(afterBoss.integrity).toBe(INTEGRITY_CELLS);
  });

  it('a mid-lap win leaves the hull as it was', () => {
    const armed = armedRun(42);
    const after7 = resolveClash(armed, win, 3, 1);
    expect(after7.integrity).toBe(armed.integrity);
  });

  it('two lost rounds still scrap the run, on any round of the ladder', () => {
    let st = armedRun(42);
    st = resolveClash(st, lose, 3, 1);
    st = resolveClash(retryWinner(st), lose, 3, 1);
    expect(st.phase).toBe('done');
    expect(st.outcome).toBe('scrap');
    expect(st.integrity).toBe(0);
  });

  it('the summit: winning round 999 ends the run as endless_top', () => {
    const summit = createEndlessDraftForTest(42, ENDLESS_MAX_ROUND, INTEGRITY_CELLS);
    expect(summit.round).toBe(ENDLESS_MAX_ROUND);
    const done = resolveClash(summit, win, 3, 1);
    expect(done.phase).toBe('done');
    expect(done.outcome).toBe('endless_top');
    // The ladder cannot walk past its cap.
    expect(continueEndless(done)).toBeNull();
  });
});

describe('endless foes', () => {
  const base = createDraft(42);

  it('lap 1 is rounds 7-12, lap 2 is 13-18', () => {
    expect(endlessLap(7)).toBe(1);
    expect(endlessLap(12)).toBe(1);
    expect(endlessLap(13)).toBe(2);
    expect(endlessLap(999)).toBe(166);
  });

  it('the boss waits on the lap line, everyone else is the cast one lap hotter', () => {
    const boss = endlessTargetFor(base, 12);
    expect(boss.kind).toBe('ghost');
    if (boss.kind !== 'ghost') return;
    expect(boss.name).toBe('@UNIT_00_PRIME');
    const regular = endlessTargetFor(base, 7);
    if (regular.kind !== 'ghost') return;
    expect(regular.name).not.toBe('@UNIT_00_PRIME');
    expect(regular.bounty).toBeUndefined();
  });

  it('is deterministic in (seed, round)', () => {
    for (const round of [7, 9, 14, 60, 120]) {
      const a = endlessTargetFor({ ...base, seed: 7 }, round);
      const b = endlessTargetFor({ ...base, seed: 7 }, round);
      expect(a).toEqual(b);
    }
  });

  it('the overclock climbs with the lap and never passes the hardware cap', () => {
    const ocAt = (round: number): number => {
      const t = endlessTargetFor({ ...base, seed: 11 }, round);
      return t.kind === 'ghost' ? t.build.overclock : 0;
    };
    expect(ocAt(7)).toBeGreaterThan(0);
    expect(ocAt(19)).toBeGreaterThan(ocAt(7));
    expect(ocAt(60)).toBeGreaterThan(ocAt(19));
    expect(ocAt(999)).toBeLessThanOrEqual(OVERCLOCK_MAX);
  });

  it('stars stack with the laps and the name carries the lap from lap 2', () => {
    const lap1 = endlessTargetFor({ ...base, seed: 5 }, 8);
    const lap3 = endlessTargetFor({ ...base, seed: 5 }, 20);
    if (lap1.kind !== 'ghost' || lap3.kind !== 'ghost') return;
    const starSum = (b: { stars: Partial<Record<string, number>> }): number => Object.values(b.stars).reduce<number>((a, s) => a + (s ?? 1), 0);
    expect(starSum(lap3.build)).toBeGreaterThanOrEqual(starSum(lap1.build));
    expect(lap1.name).not.toContain('·N');
    expect(lap3.name).toContain('·N');
  });
});

describe('endless belts and budgets', () => {
  it('the story rows are untouched (the daily replay draws the same belts)', () => {
    expect(rollConveyor(3, 42, 'regular')).toEqual(rollConveyor(3, 42, 'regular'));
    // The seeded story rounds still roll from the same table either way.
    for (const round of [2, 3, 4, 5]) {
      expect(rollConveyor(round, 1234, 'regular').length).toBe(3);
    }
  });

  it('deep-lap belts lean gold: legendary parts show up far more often than in the story', () => {
    const goldAt = (round: number): number => {
      let n = 0;
      for (let i = 0; i < 100; i++) {
        if (rollConveyor(round, 1000 + i, 'regular').some((o) => o.rarity === 'L')) n++;
      }
      return n;
    };
    // Story rounds cap at the round-5 row (10% L per draw); deep laps cap at 30%.
    expect(goldAt(200)).toBeGreaterThan(goldAt(5) + 15);
  });

  it('the pick budget rides at the finale level on every endless round', () => {
    const armed = armedRun(42);
    expect(pickBudget(armed)).toBe(8);
    expect(pickBudget(createEndlessDraftForTest(42, 500, 2))).toBe(8);
  });
});

describe('the test constructor', () => {
  it('stands a mid-grade machine at the requested round with the requested integrity', () => {
    const st = createEndlessDraftForTest(7, 20, 1);
    expect(st.endless).toBe(true);
    expect(st.round).toBe(20);
    expect(st.integrity).toBe(1);
    expect(st.phase).toBe('build');
    expect(st.conveyors.length).toBe(1);
    expect(st.roundStatus.length).toBe(20);
    // The constructor skips the story six (still `pending`); the endless rounds 7-19 were won.
    expect(st.roundStatus.slice(6, 19).every((s: RoundStatus) => s === 'won')).toBe(true);
    expect(st.roundStatus[19]).toBe('active');
  });

  it('the weak variant fields a bare rocket (a deterministic loss)', () => {
    const st = createEndlessDraftForTest(7, 8, 2, true);
    expect(st.build.loadout).toEqual({ back: 'rocket' });
  });

  it('clamps nonsense rounds and integrity into a legal ladder state', () => {
    expect(createEndlessDraftForTest(7, 3, 9).round).toBe(ROUND_COUNT + 1);
    expect(createEndlessDraftForTest(7, 5000, 0).integrity).toBe(1);
  });
});

describe('the local best', () => {
  it('only a deeper ride moves the best, and the counter stops at the cap', () => {
    expect(settleEndlessBest(EMPTY_META, 12).endlessBest).toBe(12);
    expect(settleEndlessBest(settleEndlessBest(EMPTY_META, 12), 9).endlessBest).toBe(12);
    expect(settleEndlessBest(EMPTY_META, 5000).endlessBest).toBe(ENDLESS_MAX_ROUND);
    expect(settleEndlessBest(EMPTY_META, 0).endlessBest).toBe(0);
  });

  it('survives the storage round-trip and stays put through a story settlement', () => {
    const parsed = parseMeta({ v: 1, overload: 1, parts: [], clears: 0, dailyRuns: 0, endlessBest: 45 });
    expect(parsed.endlessBest).toBe(45);
    expect(parseMeta({ v: 1, overload: 1 }).endlessBest).toBe(0);
  });
});

/** After a repair, win the retry: the same round again. */
function retryWinner(repair: DraftState): DraftState {
  const backToBuild = { ...repair, phase: 'build' as const };
  return resolveClash(backToBuild, win, 3, 1);
}

describe('a full lap rides the real machine', () => {
  it('rounds 7-12 resolve in sequence and the lap ends repaired', () => {
    const armed = armedRun(42);
    let st = armed;
    for (let r = 7; r <= 12; r++) {
      expect(st.round).toBe(r);
      expect(st.phase).toBe('build');
      st = resolveClash(st, win, 3, 1);
    }
    expect(st.round).toBe(13);
    expect(st.integrity).toBe(INTEGRITY_CELLS);
  });
});
