import { describe, expect, it } from 'vitest';
import {
  STAGE_CLEARED,
  dailyClashSeed,
  dailySeed,
  dateKeyUtc8,
  isDateKey,
  msUntilNextDay,
  percentBelow,
  previousDateKey,
  runScore,
  runStage,
} from '../daily';
import { WALL_TARGET, replayRun } from '../runReplay';
import { encodeVsCode } from '../codec';
import { BOSS_GHOST } from '../draft';
import { playLoggedRun } from './runLogFixture';

describe('daily calendar (UTC+8)', () => {
  it('rolls over at Beijing midnight, not UTC midnight', () => {
    expect(dateKeyUtc8(Date.UTC(2026, 11, 6, 15, 59, 59))).toBe('2026-12-06');
    expect(dateKeyUtc8(Date.UTC(2026, 11, 6, 16, 0, 0))).toBe('2026-12-07');
    expect(msUntilNextDay(Date.UTC(2026, 11, 6, 15, 0, 0))).toBe(60 * 60 * 1000);
    expect(msUntilNextDay(Date.UTC(2026, 11, 6, 16, 0, 0))).toBe(24 * 60 * 60 * 1000);
  });

  it('validates keys and steps back across month and year ends', () => {
    expect(isDateKey('2026-12-07')).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '26-12-07', '2026-12-7', '', null, 20261207]) expect(isDateKey(bad)).toBe(false);
    expect(previousDateKey('2027-01-01')).toBe('2026-12-31');
    expect(previousDateKey('2028-03-01')).toBe('2028-02-29');
  });

  it('seeds are deterministic, distinct per day / round / attempt, uint32', () => {
    expect(dailySeed('2026-12-07')).toBe(dailySeed('2026-12-07'));
    const seeds = new Set<number>();
    for (let d = 1; d <= 31; d++) seeds.add(dailySeed(`2026-12-${String(d).padStart(2, '0')}`));
    expect(seeds.size).toBe(31);
    const clash = new Set<number>();
    for (let r = 1; r <= 6; r++) for (let a = 0; a < 4; a++) clash.add(dailyClashSeed('2026-12-07', r, a));
    expect(clash.size).toBe(24);
    for (const s of [...seeds, ...clash]) {
      expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true);
    }
  });

  it('score orders by stage first, then J; percentile counts strictly below', () => {
    expect(runStage(4, false)).toBe(4);
    expect(runStage(6, true)).toBe(STAGE_CLEARED);
    expect(runScore(3, 9_000_000)).toBeLessThan(runScore(4, 0));
    expect(runScore(4, 100)).toBeLessThan(runScore(4, 101));
    const sorted = [runScore(2, 10), runScore(3, 5), runScore(3, 7), runScore(5, 1)];
    expect(percentBelow(sorted, runScore(3, 7))).toBe(50);
    expect(percentBelow(sorted, runScore(7, 0))).toBe(100);
    expect(percentBelow(sorted, runScore(1, 0))).toBe(0);
    expect(percentBelow([], runScore(1, 0))).toBe(100);
  });
});

describe('replayRun', () => {
  const day = '2026-12-07';

  it('recomputes J and the outcome from the log of a real run (daily and free)', () => {
    let cleared = 0;
    for (let s = 1; s <= 40; s++) {
      for (const mode of ['daily', 'free'] as const) {
        const run = playLoggedRun(s, mode, day);
        const r = replayRun(run.log, mode, day);
        expect(r.ok, `seed ${s} ${mode}: ${!r.ok ? r.reason : ''}`).toBe(true);
        if (!r.ok) continue;
        expect(r.totalJ).toBe(run.totalJ);
        expect(r.mismatches).toBe(0);
        expect(r.clashes).toBe(run.log.length);
        if (r.cleared) cleared++;
      }
    }
    expect(cleared).toBeGreaterThan(0);
  });

  it('a claimed win the replay disagrees with is a mismatch, J stays server-side', () => {
    const run = playLoggedRun(3, 'daily', day);
    const lossAt = run.log.findIndex((e) => !e.won);
    const flipAt = lossAt >= 0 ? lossAt : run.log.length - 1;
    const forged = run.log.map((e, i) => (i === flipAt ? { ...e, won: !e.won } : e));
    // Flipping changes the progression after it, so cut the log there.
    const r = replayRun(forged.slice(0, flipAt + 1), 'daily', day);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.mismatches).toBe(1);
  });

  it('rejects wrong daily seeds, bad progression, illegal builds and targets', () => {
    const run = playLoggedRun(5, 'daily', day);
    expect(replayRun([], 'daily', day)).toEqual({ ok: false, reason: 'empty' });
    expect(replayRun(Array(13).fill(run.log[0]), 'daily', day)).toEqual({ ok: false, reason: 'too_long' });
    expect(replayRun([{ ...run.log[0], seed: (run.log[0].seed ^ 1) >>> 0 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_seed' });
    expect(replayRun([{ ...run.log[0], round: 2 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_progression' });
    expect(replayRun([{ ...run.log[0], target: encodeVsCode(BOSS_GHOST.build) }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_target' });
    expect(replayRun([{ ...run.log[0], player: encodeVsCode(BOSS_GHOST.build) }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_player' });
    expect(replayRun([{ ...run.log[0], seed: -1 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_entry' });
    if (run.log.length > 1) {
      expect(replayRun([run.log[0], { ...run.log[1], target: WALL_TARGET }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_target' });
    }
    // Yesterday's seeds are not today's.
    expect(replayRun(run.log, 'daily', '2026-12-08')).toEqual({ ok: false, reason: 'bad_seed' });
  });

  it('replays a full run well inside the Workers CPU budget', () => {
    const runs = Array.from({ length: 20 }, (_, i) => playLoggedRun(100 + i, 'daily', day));
    const t0 = performance.now();
    for (const run of runs) replayRun(run.log, 'daily', day);
    const perRun = (performance.now() - t0) / runs.length;
    expect(perRun).toBeLessThan(10);
  });
});
