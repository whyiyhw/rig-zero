import { describe, expect, it } from 'vitest';
import {
  STAGE_CLEARED,
  WALL_TARGET,
  dailyTarget,
  dailyTargetCode,
  isDailyDayOpen,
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
import { MAX_LOG_CLASHES, replayRun, type ClashLogEntry } from '../runReplay';
import { decodeVsCode, encodeVsCode, isLegalBuildForRound } from '../codec';
import { BOSS_GHOST, BOUNTY_GHOSTS, INTEGRITY_CELLS, rollConveyor } from '../draft';
import { SEED_GHOSTS } from '../seedGhosts';
import { ROUND_COUNT } from '../parts';
import { PART_IDS } from '../clashTypes';
import { dailySeed as seedOfDay } from '../daily';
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

describe('daily opponents and grace', () => {
  const day = '2026-12-07';
  it('round 1 wall, rounds 2-5 a seed ghost of that round, round 6 the boss; bounty only 3-5', () => {
    expect(dailyTarget(day, 1)).toEqual({ kind: 'wall' });
    expect(dailyTargetCode(day, 1)).toBe(WALL_TARGET);
    for (let r = 2; r <= 5; r++) {
      const t = dailyTarget(day, r);
      expect(t.kind).toBe('ghost');
      if (t.kind !== 'ghost') continue;
      expect(SEED_GHOSTS.some((g) => g.round === r && g.name === t.name)).toBe(true);
      expect(dailyTargetCode(day, r)).toBe(dailyTargetCode(day, r));
    }
    expect(dailyTargetCode(day, 6)).toBe(encodeVsCode(BOSS_GHOST.build));
    expect(dailyTargetCode(day, 6, true)).toBe(encodeVsCode(BOSS_GHOST.build));
    expect(dailyTargetCode(day, 2, true)).toBe(dailyTargetCode(day, 2));
    for (let r = 3; r <= 5; r++) {
      expect(BOUNTY_GHOSTS.some((g) => encodeVsCode(g.build) === dailyTargetCode(day, r, true))).toBe(true);
    }
    // The pick changes from day to day.
    const names = new Set(Array.from({ length: 10 }, (_, i) => (dailyTarget(`2026-12-${String(i + 10)}`, 4) as { name: string }).name));
    expect(names.size).toBeGreaterThan(1);
  });

  it('yesterday is open only for two hours after UTC+8 midnight', () => {
    const midnight = Date.UTC(2026, 11, 6, 16, 0, 0); // 2026-12-07 00:00 UTC+8
    expect(isDailyDayOpen('2026-12-07', midnight + 1)).toBe(true);
    expect(isDailyDayOpen('2026-12-06', midnight + 119 * 60 * 1000)).toBe(true);
    expect(isDailyDayOpen('2026-12-06', midnight + 121 * 60 * 1000)).toBe(false);
    expect(isDailyDayOpen('2026-12-05', midnight + 60 * 1000)).toBe(false);
    expect(isDailyDayOpen('2026-12-08', midnight + 60 * 1000)).toBe(false);
  });
});

describe('replayRun', () => {
  const day = '2026-12-07';
  const variants = [{}, { bounty: true }, { repairSwap: true }, { chassis: 'crawler' as const }, { chassis: 'feather' as const, overclock: 1.4 }, { overclock: 2 }, { bounty: true, repairSwap: true, overclock: 1.6 }, { repick: true }, { repick: true, repairSwap: true, bounty: true }, { repick: true, repickFirstOnly: true, bounty: true }, { swapOutPick: true, repick: true, bounty: true }, { swapOutPick: true, repick: true }];

  it('accepts real runs in every draft path; stage and J (won clashes only) come from the replay', () => {
    let cleared = 0;
    let withLoss = 0;
    for (let s = 1; s <= 25; s++) {
      for (const opt of variants) {
        for (const mode of ['daily', 'free'] as const) {
          const run = playLoggedRun(s, mode, day, opt);
          const r = replayRun(run.log, mode, day);
          expect(r.ok, `seed ${s} ${mode} ${JSON.stringify(opt)}: ${!r.ok ? r.reason : ''}`).toBe(true);
          if (!r.ok) continue;
          expect(r.totalJ).toBe(run.wonJ);
          expect(r.mismatches).toBe(0);
          expect(r.clashes).toBe(run.log.length);
          expect(r.cleared).toBe(run.final.outcome === 'factory');
          if (r.cleared) cleared++;
          if (r.losses > 0) {
            withLoss++;
            expect(r.totalJ).toBeLessThan(run.totalJ);
          }
        }
      }
    }
    expect(cleared).toBeGreaterThan(0);
    expect(withLoss).toBeGreaterThan(0);
  });

  it('a bounty round lost, one pick swapped out on the bench and the other re-picked, is accepted', () => {
    // The case the replay once rejected: start + re-roll part (in the first pick's place) + a fresh second pick.
    let hit = 0;
    for (let s = 1; s <= 120 && hit < 3; s++) {
      for (const opt of [{ swapOutPick: true, repick: true, bounty: true }, { swapOutPick: true, repick: true, bounty: true, overclock: 1.6 }]) {
        const run = playLoggedRun(s, 'daily', day, opt);
        const lossAt = run.log.findIndex((e) => !e.won);
        if (lossAt < 0 || lossAt + 1 >= run.log.length) continue;
        const parts = (code: string): number => Object.keys(decodeVsCode(code)!.build.loadout).length;
        // only bounty rounds (two belts) with both picks taken in round: kit grew by 2 over the start
        const lost = run.log[lossAt];
        const prevRoundEnd = run.log.slice(0, lossAt).reverse().find((e) => e.won && e.round === lost.round - 1);
        if (!prevRoundEnd || parts(lost.player) - parts(prevRoundEnd.player) !== 2) continue;
        if (run.log[lossAt + 1].player === lost.player) continue;
        const r = replayRun(run.log, 'daily', day);
        expect(r.ok, `seed ${s}: ${!r.ok ? r.reason : ''}`).toBe(true);
        hit++;
      }
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('a re-pick after a loss really happens in the fixture (so the case above covers it)', () => {
    let repicked = 0;
    for (let s = 1; s <= 25; s++) {
      const plain = playLoggedRun(s, 'daily', day);
      const again = playLoggedRun(s, 'daily', day, { repick: true });
      const lossAt = plain.log.findIndex((e) => !e.won);
      if (lossAt < 0 || lossAt + 1 >= again.log.length) continue;
      if (again.log[lossAt + 1].player !== again.log[lossAt].player) repicked++;
    }
    expect(repicked).toBeGreaterThan(0);
  });

  it('a false win claim is a mismatch: stage stays where the replay lost and the log is cut there', () => {
    let checked = 0;
    for (let s = 1; s <= 60 && checked < 5; s++) {
      const run = playLoggedRun(s, 'daily', day);
      const lossAt = run.log.findIndex((e) => !e.won);
      if (lossAt < 0 || lossAt + 1 >= run.log.length) continue;
      const lie = run.log[lossAt];
      // Claim the win, then keep going as if the next round had opened.
      const after = lie.round < ROUND_COUNT ? [{ ...lie, round: lie.round + 1 }] : [];
      const forged: ClashLogEntry[] = [...run.log.slice(0, lossAt), { ...lie, won: true }, ...after];
      const r = replayRun(forged, 'daily', day);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.mismatches).toBe(1);
      expect(r.clashes).toBe(lossAt + 1);
      expect(r.reached).toBe(lie.round);
      expect(r.cleared).toBe(false);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('losses follow the integrity rule: nothing after the last cell, never more than MAX_LOG_CLASHES', () => {
    expect(MAX_LOG_CLASHES).toBe(ROUND_COUNT + INTEGRITY_CELLS - 1);
    let checked = 0;
    for (let s = 1; s <= 80 && checked < 3; s++) {
      const run = playLoggedRun(s, 'daily', day);
      if (run.final.outcome !== 'scrap' || run.log.length >= MAX_LOG_CLASHES) continue;
      const last = run.log[run.log.length - 1];
      const farmed = [...run.log, { ...last, seed: dailyClashSeedFor(last.round, INTEGRITY_CELLS) }];
      expect(replayRun(farmed, 'daily', day)).toEqual({ ok: false, reason: 'bad_progression' });
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    const full = playLoggedRun(4, 'daily', day).log;
    expect(replayRun(Array(MAX_LOG_CLASHES + 1).fill(full[0]), 'daily', day)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('daily: forged opponents and seeds are rejected', () => {
    const run = playLoggedRun(5, 'daily', day);
    const r2 = run.log.findIndex((e) => e.round === 2);
    expect(r2).toBeGreaterThan(0);
    const easy = SEED_GHOSTS.find((g) => g.round === 2 && g.vsCode !== run.log[r2].target)!;
    expect(isLegalBuildForRound(decodeVsCode(easy.vsCode), 2)).toBe(true);
    const forged = run.log.slice(0, r2 + 1).map((e, i) => (i === r2 ? { ...e, target: easy.vsCode } : e));
    expect(replayRun(forged, 'daily', day)).toEqual({ ok: false, reason: 'illegal_target' });
    // Same log accepted as a free run (any legal opponent), never ranked.
    expect(replayRun(forged, 'free', day).ok).toBe(true);
    expect(replayRun([{ ...run.log[0], seed: (run.log[0].seed ^ 1) >>> 0 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_seed' });
    // Another day's log: its seeds (and opponents) are not today's.
    expect(replayRun(run.log, 'daily', '2026-12-08').ok).toBe(false);
  });

  it('daily: a build that the day\'s belts cannot produce is rejected (parts and stars)', () => {
    const run = playLoggedRun(6, 'daily', day);
    const at = run.log.findIndex((e) => e.round >= 3);
    expect(at).toBeGreaterThan(0);
    const entry = run.log[at];
    const build = decodeVsCode(entry.player)!.build;
    const belt = new Set(rollConveyor(entry.round, seedOfDay(day) >>> 0, 'regular').map((o) => o.part));
    const owned = new Set(Object.values(build.loadout));
    let tried = 0;
    for (const part of PART_IDS) {
      if (belt.has(part) || owned.has(part)) continue;
      const slot = Object.keys(build.loadout)[0] as keyof typeof build.loadout;
      const fake = { ...build, loadout: { ...build.loadout, [slot]: part }, stars: { ...build.stars, [slot]: 1 as const } };
      if (!isLegalBuildForRound({ build: fake, version: 2 }, entry.round)) continue;
      const forged = [...run.log.slice(0, at), { ...entry, player: encodeVsCode(fake) }];
      expect(replayRun(forged, 'daily', day)).toEqual({ ok: false, reason: 'bad_draft' });
      tried++;
      break;
    }
    expect(tried).toBe(1);
    // A star nobody paid for.
    const slot = (Object.keys(build.loadout) as (keyof typeof build.loadout)[]).find((k) => (build.stars[k] ?? 1) < 3)!;
    const starred = { ...build, stars: { ...build.stars, [slot]: ((build.stars[slot] ?? 1) + 1) as 2 | 3 } };
    if (isLegalBuildForRound({ build: starred, version: 2 }, entry.round)) {
      expect(replayRun([...run.log.slice(0, at), { ...entry, player: encodeVsCode(starred) }], 'daily', day)).toEqual({ ok: false, reason: 'bad_draft' });
    }
  });

  it('rejects malformed logs', () => {
    const run = playLoggedRun(5, 'daily', day);
    expect(replayRun([], 'daily', day)).toEqual({ ok: false, reason: 'empty' });
    expect(replayRun([{ ...run.log[0], round: 2 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_progression' });
    expect(replayRun([{ ...run.log[0], target: encodeVsCode(BOSS_GHOST.build) }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_target' });
    expect(replayRun([{ ...run.log[0], player: encodeVsCode(BOSS_GHOST.build) }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_player' });
    expect(replayRun([{ ...run.log[0], seed: -1 }], 'daily', day)).toEqual({ ok: false, reason: 'bad_entry' });
    if (run.log.length > 1) {
      expect(replayRun([run.log[0], { ...run.log[1], target: WALL_TARGET }], 'daily', day)).toEqual({ ok: false, reason: 'illegal_target' });
    }
  });

  it('replays and draft-checks a full run well inside the Workers CPU budget', () => {
    const runs = Array.from({ length: 20 }, (_, i) => playLoggedRun(100 + i, 'daily', day, { bounty: true, repairSwap: true }));
    const t0 = performance.now();
    for (const run of runs) replayRun(run.log, 'daily', day);
    const perRun = (performance.now() - t0) / runs.length;
    expect(perRun).toBeLessThan(10);
  });

  function dailyClashSeedFor(round: number, attempt: number): number {
    return dailyClashSeed(day, round, attempt);
  }
});
