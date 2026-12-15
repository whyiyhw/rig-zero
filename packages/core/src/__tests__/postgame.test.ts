import { describe, expect, it } from 'vitest';
import { BASE_PART_IDS, UNLOCKABLE_PART_IDS, type ClashTarget, type PartId } from '../clashTypes';
import { decodeVsCode, isLegalBuildForRound } from '../codec';
import { dailySeed } from '../daily';
import {
  BOSS_GHOST,
  BOUNTY_GHOSTS,
  REGULAR_GHOSTS,
  chooseBounty,
  chooseChassis,
  createDraft,
  installOffer,
  resolveClash,
  rollConveyor,
  targetForRound,
  type DraftState,
} from '../draft';
import {
  OVERLOAD_FINAL_OC,
  OVERLOAD_FOE_OC,
  OVERLOAD_MAX,
  OVERLOAD_RULES,
  clampOverload,
  OVERLOAD_LOCKED_SLOT,
  overloadOpenSlots,
  overloadKeepsPick,
  overloadRuleOf,
  overloadRules,
  overloadTarget,
} from '../overload';
import { OVERCLOCK_MAX, ROUND_COUNT, snapOverclock } from '../parts';
import {
  EMPTY_META,
  SHARE_LOSS,
  SHARE_UNREACHED,
  SHARE_WIN,
  UNLOCK_RULES,
  draftOptionsFor,
  nextRunLevel,
  parseMeta,
  roundsCleared,
  settleMeta,
  shareGrid,
  type MetaProgress,
} from '../postgame';
import { replayRun } from '../runReplay';
import { SEED_GHOSTS } from '../seedGhosts';
import { runClashLean } from '../clash';
import { playLoggedRun } from './runLogFixture';

const ghostOf = (round: number): ClashTarget => targetForRound(round, false, null);
const ocOf = (t: ClashTarget): number => (t.kind === 'ghost' ? t.build.overclock : NaN);

describe('overload ladder', () => {
  it('has five levels, one readable rule each, cumulative', () => {
    expect(OVERLOAD_MAX).toBe(5);
    expect(OVERLOAD_RULES).toHaveLength(OVERLOAD_MAX);
    expect(overloadRuleOf(0)).toBeNull();
    for (let l = 1; l <= OVERLOAD_MAX; l++) {
      expect(overloadRuleOf(l)).toBe(OVERLOAD_RULES[l - 1]);
      expect(overloadRules(l)).toEqual(OVERLOAD_RULES.slice(0, l));
    }
    expect(clampOverload(-3)).toBe(0);
    expect(clampOverload(9)).toBe(OVERLOAD_MAX);
    expect(clampOverload(2.9)).toBe(2);
    expect(clampOverload(Number.NaN)).toBe(0);
    expect(clampOverload('3')).toBe(0);
  });

  it('only heats up the opponent knob: the wall stays a wall, parts and hull stay put', () => {
    expect(overloadTarget({ kind: 'wall' }, 1, 5)).toEqual({ kind: 'wall' });
    const r2 = ghostOf(2);
    expect(overloadTarget(r2, 2, 0)).toBe(r2);
    const l1 = overloadTarget(r2, 2, 1);
    expect(ocOf(l1)).toBeCloseTo(snapOverclock(ocOf(r2) + OVERLOAD_FOE_OC), 9);
    if (l1.kind === 'ghost' && r2.kind === 'ghost') {
      expect(l1.build.loadout).toEqual(r2.build.loadout);
      expect(l1.build.chassis).toBe(r2.build.chassis);
      expect(l1.build.stars).toEqual(r2.build.stars);
    }
    // round 6 gets the extra push from level 2, rounds 2-5 never do
    const boss = ghostOf(ROUND_COUNT);
    expect(ocOf(overloadTarget(boss, ROUND_COUNT, 2))).toBeCloseTo(snapOverclock(ocOf(boss) + OVERLOAD_FOE_OC + OVERLOAD_FINAL_OC), 9);
    expect(ocOf(overloadTarget(r2, 2, 2))).toBeCloseTo(ocOf(l1), 9);
    // level 4 adds the second +0.15; never past the dial's end
    expect(ocOf(overloadTarget(r2, 2, 4))).toBeCloseTo(snapOverclock(ocOf(r2) + 2 * OVERLOAD_FOE_OC), 9);
    const hot: ClashTarget = { kind: 'ghost', name: 'X', build: { ...BOSS_GHOST.build, overclock: 2.5 } };
    expect(ocOf(overloadTarget(hot, ROUND_COUNT, 5))).toBe(OVERCLOCK_MAX);
  });

  it('keeps every overloaded opponent a legal machine for its round, so free logs still replay', () => {
    const targets: [ClashTarget, number][] = [];
    for (const g of SEED_GHOSTS) targets.push([{ kind: 'ghost', name: g.name, build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock } }, g.round]);
    REGULAR_GHOSTS.forEach((g, i) => targets.push([{ kind: 'ghost', name: g.name, build: g.build }, i + 2]));
    BOUNTY_GHOSTS.forEach((g, i) => targets.push([{ kind: 'ghost', name: g.name, build: g.build }, i + 3]));
    targets.push([{ kind: 'ghost', name: BOSS_GHOST.name, build: BOSS_GHOST.build }, ROUND_COUNT]);
    for (const [t, round] of targets) {
      for (let l = 0; l <= OVERLOAD_MAX; l++) {
        const o = overloadTarget(t, round, l);
        if (o.kind !== 'ghost') continue;
        expect(isLegalBuildForRound({ build: o.build, version: 2 }, round), `${o.name} R${round} L${l}`).toBe(isLegalBuildForRound({ build: (t as { build: typeof o.build }).build, version: 2 }, round));
      }
    }
  });

  it('is applied by the draft itself: round targets, the bounty, the shut socket and round 5', () => {
    const plain = createDraft(7);
    const hot = createDraft(7, { overload: 5 });
    expect(hot.overload).toBe(5);
    expect(plain.overload).toBe(0);
    expect(hot.target).toEqual({ kind: 'wall' });
    // walk both to round 3 with the same picks and wins
    const win = { winner: 'player', reason: 'knockout' } as unknown as Parameters<typeof resolveClash>[1];
    const lose = { winner: 'enemy', reason: 'knockout' } as unknown as Parameters<typeof resolveClash>[1];
    const pickAll = (d: DraftState): DraftState => {
      let s = d;
      while (s.conveyors.length > 0) s = installOffer(s, s.conveyors[0][0].uid, null) ?? { ...s, conveyors: s.conveyors.slice(1) };
      return s;
    };
    let a = pickAll(plain);
    let b = pickAll(hot);
    a = resolveClash(a, win, 3);
    b = resolveClash(b, win, 3);
    expect(ocOf(b.target)).toBeCloseTo(snapOverclock(ocOf(a.target) + 2 * OVERLOAD_FOE_OC), 9);
    a = resolveClash(pickAll(a), win, 3);
    b = resolveClash(pickAll(b), win, 3);
    expect(b.round).toBe(3);
    const ab = chooseBounty(a, 'bounty')!;
    const bb = chooseBounty(b, 'bounty')!;
    expect(ocOf(bb.target)).toBeCloseTo(snapOverclock(ocOf(ab.target) + 2 * OVERLOAD_FOE_OC), 9);
    // level 3+: the top socket stays shut from the first round, through the refit and every later round
    expect(OVERLOAD_LOCKED_SLOT).toBe('top');
    expect(plain.unlockedSlots).toContain('top');
    expect(createDraft(7, { overload: 2 }).unlockedSlots).toContain('top');
    expect(hot.unlockedSlots).not.toContain('top');
    expect(createDraft(7, { overload: 3 }).unlockedSlots).toEqual(['front', 'core', 'back']);
    expect(b.unlockedSlots).not.toContain('top');
    expect(chooseChassis(b, 'crawler')?.unlockedSlots).not.toContain('top');
    expect(Object.keys(b.build.loadout)).not.toContain('top');
    expect(overloadOpenSlots(['front', 'top', 'core'], 2)).toEqual(['front', 'top', 'core']);
    expect(overloadOpenSlots(['front', 'top', 'core'], 3)).toEqual(['front', 'core']);
    // a drag onto the shut socket is refused
    const r3 = pickAll(createDraft(9, { overload: 3 }));
    expect(installOffer({ ...r3, conveyors: [rollConveyor(2, 9, 'regular')] }, rollConveyor(2, 9, 'regular')[0].uid, 'top')).toBeNull();
    // the repair bench keeps its re-roll at every level
    const br = resolveClash(pickAll(b), lose, 3);
    expect(br.reshufflesLeft).toBe(1);
    // round 5 hands out no part at level 5 only
    expect(overloadKeepsPick(5, 4)).toBe(true);
    expect(overloadKeepsPick(5, 5)).toBe(false);
    expect(overloadKeepsPick(4, 5)).toBe(true);
    let h5 = pickAll(hot);
    for (let r = 1; r < 5; r++) h5 = resolveClash(pickAll(h5), win, 3);
    expect(h5.round).toBe(5);
    expect(h5.conveyors).toHaveLength(0);
    expect(createDraft(7, { overload: 4 }).overload).toBe(4);
  });
});

describe('out-of-run parts on the belts', () => {
  it('never shows an unlockable part without the unlock, and keeps the old belts exactly', () => {
    for (let seed = 1; seed <= 400; seed++) {
      for (let round = 2; round <= 5; round++) {
        for (const tier of ['regular', 'bounty', 'repair'] as const) {
          const belt = rollConveyor(round, seed, tier);
          for (const o of belt) expect(BASE_PART_IDS.includes(o.part), `${o.part}`).toBe(true);
        }
      }
    }
    // the pool order is the pre-unlock table order, so a known belt is unchanged
    expect(rollConveyor(2, 42, 'regular')).toEqual(rollConveyor(2, 42, 'regular', []));
  });

  it('shows unlocked parts on free-play belts once they are unlocked', () => {
    const seen = new Set<PartId>();
    for (let seed = 1; seed <= 300; seed++) {
      for (let round = 2; round <= 5; round++) for (const o of rollConveyor(round, seed, 'regular', [...UNLOCKABLE_PART_IDS])) seen.add(o.part);
    }
    for (const id of UNLOCKABLE_PART_IDS) expect(seen.has(id), id).toBe(true);
    // garbage in the unlock list is dropped
    expect(rollConveyor(3, 5, 'regular', ['nope' as PartId])).toEqual(rollConveyor(3, 5, 'regular'));
    expect(createDraft(3, { extraParts: ['party_horn', 'bogus' as PartId, 'party_horn'] }).extraParts).toEqual(['party_horn']);
  });
});

describe('meta progress', () => {
  const run = (mode: 'free' | 'daily', overload: number, cleared: boolean) => ({ mode, overload, cleared });

  it('first clear: overload 1 and the bumper; a scrap unlocks nothing', () => {
    expect(settleMeta(EMPTY_META, run('free', 0, false))).toEqual({ progress: EMPTY_META, newParts: [], newOverload: null });
    const first = settleMeta(EMPTY_META, run('free', 0, true));
    expect(first.newOverload).toBe(1);
    expect(first.newParts).toEqual(['bumper_pad']);
    expect(first.progress).toEqual({ v: 1, overload: 1, parts: ['bumper_pad'], clears: 1, dailyRuns: 0, endlessBest: 0 });
    // clearing the same level again unlocks nothing new
    const again = settleMeta(first.progress, run('free', 0, true));
    expect(again.newOverload).toBeNull();
    expect(again.newParts).toEqual([]);
    expect(again.progress.clears).toBe(2);
  });

  it('a level-2 clear opens level 3 and the jet skates; the ladder stops at the top', () => {
    const p: MetaProgress = { v: 1, overload: 2, parts: ['bumper_pad'], clears: 3, dailyRuns: 0, endlessBest: 0 };
    const s = settleMeta(p, run('free', 2, true));
    expect(s.newOverload).toBe(3);
    expect(s.newParts).toEqual(['jet_skates']);
    const top = settleMeta({ ...p, overload: OVERLOAD_MAX }, run('free', OVERLOAD_MAX, true));
    expect(top.newOverload).toBeNull();
    expect(top.progress.overload).toBe(OVERLOAD_MAX);
    expect(UNLOCK_RULES.jet_skates).toEqual({ kind: 'overloadClear', level: 2 });
  });

  it('a finished daily (any result) unlocks the party horn, and never moves the ladder', () => {
    const s = settleMeta(EMPTY_META, run('daily', 4, true));
    expect(s.newParts).toEqual(['party_horn']);
    expect(s.newOverload).toBeNull();
    expect(s.progress).toEqual({ v: 1, overload: 0, parts: ['party_horn'], clears: 0, dailyRuns: 1, endlessBest: 0 });
    expect(settleMeta(EMPTY_META, run('daily', 0, false)).newParts).toEqual(['party_horn']);
  });

  it('parses anything from storage into a safe progress', () => {
    expect(parseMeta(null)).toEqual(EMPTY_META);
    expect(parseMeta({ v: 2, overload: 3 })).toEqual(EMPTY_META);
    expect(parseMeta({ v: 1, overload: 99, parts: ['jet_skates', 'rocket', 'x', 'bumper_pad'], clears: -4, dailyRuns: 2.7 })).toEqual({
      v: 1,
      overload: OVERLOAD_MAX,
      parts: ['bumper_pad', 'jet_skates'],
      clears: 0,
      dailyRuns: 2,
      endlessBest: 0,
    });
  });

  it('play-again level: next after a clear (if unlocked), same after a scrap', () => {
    const p: MetaProgress = { ...EMPTY_META, overload: 3 };
    expect(nextRunLevel(p, 2, true)).toBe(3);
    expect(nextRunLevel(p, 3, true)).toBe(3);
    expect(nextRunLevel(p, 2, false)).toBe(2);
    expect(nextRunLevel(EMPTY_META, 4, false)).toBe(0);
  });
});

describe('the daily challenge ignores overload and unlocks', () => {
  const rich: MetaProgress = { v: 1, overload: OVERLOAD_MAX, parts: [...UNLOCKABLE_PART_IDS], clears: 9, dailyRuns: 3, endlessBest: 0 };

  it('daily draft options are empty whatever the progress, free play takes level and parts', () => {
    expect(draftOptionsFor('daily', rich, 5)).toEqual({});
    expect(draftOptionsFor('free', rich, 3)).toEqual({ overload: 3, extraParts: [...UNLOCKABLE_PART_IDS] });
    // a level above what is unlocked is never granted
    expect(draftOptionsFor('free', { ...rich, overload: 1 }, 4).overload).toBe(1);
    const day = '2026-12-07';
    const daily = createDraft(dailySeed(day), draftOptionsFor('daily', rich, 5));
    expect(daily).toEqual(createDraft(dailySeed(day)));
    expect(daily.overload).toBe(0);
    expect(daily.extraParts).toEqual([]);
  });

  it('a daily played by a fully unlocked player (the entry\'s own options) still verifies on the server', () => {
    // Exactly what the entry does for a daily: draftOptionsFor('daily', <full progress>, <top level>).
    const options = draftOptionsFor('daily', rich, OVERLOAD_MAX);
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = playLoggedRun(seed, 'daily', '2026-12-07', { repairSwap: true, overclock: 1.3, draft: options });
      expect(r.final.overload).toBe(0);
      expect(r.final.extraParts).toEqual([]);
      const replay = replayRun(r.log, 'daily', '2026-12-07');
      expect(replay.ok, `seed ${seed}`).toBe(true);
      if (replay.ok) expect(replay.mismatches).toBe(0);
    }
  });

  it('control: a daily drafted with the free-play options (level + unlocks) is rejected by the replay', () => {
    // Proves the check above is not vacuous: had the daily kept the unlocks or the shut socket, the
    // server would refuse the log.
    const leaky = draftOptionsFor('free', rich, OVERLOAD_MAX);
    let rejected = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = playLoggedRun(seed, 'daily', '2026-12-07', { repairSwap: true, overclock: 1.3, draft: leaky });
      expect(r.final.overload).toBe(OVERLOAD_MAX);
      const replay = replayRun(r.log, 'daily', '2026-12-07');
      if (!replay.ok) rejected++;
    }
    expect(rejected).toBeGreaterThan(0);
  });

  it('an overloaded free run with unlocked parts replays with no mismatch', () => {
    let checked = 0;
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const r = playLoggedRun(seed, 'free', '2026-12-07', { repairSwap: true, overclock: 1.4, draft: draftOptionsFor('free', rich, 5) });
      const replay = replayRun(r.log, 'free', '2026-12-07');
      expect(replay.ok, `seed ${seed}`).toBe(true);
      if (replay.ok) expect(replay.mismatches).toBe(0);
      for (const e of r.log) if (e.target !== 'WALL') expect(decodeVsCode(e.target)).not.toBeNull();
      checked += r.log.length;
    }
    expect(checked).toBeGreaterThan(10);
    // sanity: the replayed clash is the one the client ran
    const r = playLoggedRun(21, 'free', '2026-12-07', { draft: { overload: 5 } });
    const last = r.log[r.log.length - 1];
    const t = decodeVsCode(last.target);
    if (t) expect(runClashLean({ player: decodeVsCode(last.player)!.build, target: { kind: 'ghost', name: 'R', build: t.build }, seed: last.seed }).result.winner === 'player').toBe(last.won);
  });
});

describe('daily share grid', () => {
  it('one group per round, retries in order, unreached rounds blank', () => {
    const clashes = [
      { round: 1, won: true },
      { round: 2, won: true },
      { round: 3, won: false },
      { round: 3, won: true },
      { round: 4, won: false },
      { round: 4, won: false },
    ];
    expect(shareGrid(clashes)).toBe([SHARE_WIN, SHARE_WIN, SHARE_LOSS + SHARE_WIN, SHARE_LOSS + SHARE_LOSS, SHARE_UNREACHED, SHARE_UNREACHED].join(' '));
    expect(roundsCleared(clashes)).toBe(3);
    expect(shareGrid([])).toBe(Array(6).fill(SHARE_UNREACHED).join(' '));
  });
});
