/**
 * "Targeted" difficulty (v0.4), deterministic half: the fair pool of a round, the ranking of its
 * candidates against the player's last launched build, and the closed intent labels.
 *
 * The clash fixtures below are measured on the fixed seeds (`counterSeeds`): the physics is
 * deterministic, so they only move when the physics or the seed ghosts do.
 */
import { describe, expect, it } from 'vitest';
import {
  AI_INTENT_KEYS,
  COUNTER_OC_CAP,
  COUNTER_POOL_MAX,
  COUNTER_SEEDS,
  LOCALES,
  MESSAGES,
  SEED_GHOSTS,
  clashHull,
  clashMargin,
  counterCandidates,
  counterIntent,
  counterIntentOptions,
  counterSeeds,
  isCounterRound,
  isDifficulty,
  isFairCounterBuild,
  leaningSynergy,
  overclockHabit,
  overloadTarget,
  rankCounters,
  scoreCounter,
  simCounterPick,
  sortCounterScores,
  encodeVsCode,
  ghostHeft,
  makeBuild,
  runClashLean,
  type CounterScore,
  type GhostRecord,
  type MachineBuild,
} from '../index';

const seeds = (round: number): GhostRecord[] => SEED_GHOSTS.filter((g) => g.round === round) as GhostRecord[];
const byName = (name: string): GhostRecord => SEED_GHOSTS.find((g) => g.name === name) as GhostRecord;
/** The round-1 starter: one rocket, knob untouched. */
const starter = (): MachineBuild => makeBuild({ back: 'rocket' }, { overclock: 1 });
/** Rockets, gas, a bomb: a blast build. */
const thermo = (): MachineBuild => makeBuild({ back: 'rocket', front: 'gas_canister', top: 'firework', core: 'bomb' }, { overclock: 1 });
const names = (list: readonly { ghost: GhostRecord }[]): string[] => list.map((s) => s.ghost.name);

describe('difficulty and targeted rounds', () => {
  it('knows the two difficulties and the rounds a targeted pick applies to', () => {
    expect(isDifficulty('normal')).toBe(true);
    expect(isDifficulty('targeted')).toBe(true);
    for (const bad of ['hard', '', null, undefined, 1, {}, 'NORMAL']) expect(isDifficulty(bad)).toBe(false);
    expect([1, 2, 3, 4, 5, 6].map(isCounterRound)).toEqual([false, true, true, true, true, false]);
    expect(isCounterRound(2.5)).toBe(false);
    expect(isCounterRound(NaN)).toBe(false);
  });
});

describe('isFairCounterBuild: no crushing machines', () => {
  it('keeps the on-ramp caps of R2/R3 (overclock, hull, stars) and adds a ceiling for R4/R5', () => {
    for (const round of [2, 3, 4, 5]) {
      expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: COUNTER_OC_CAP[round] }), round), `R${round} at the cap`).toBe(true);
      expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: COUNTER_OC_CAP[round] + 0.05 }), round), `R${round} over the cap`).toBe(false);
    }
    // R2/R3: no crawler, no starred parts (the same tame rule as the ghost feed).
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'anvil' }, { chassis: 'crawler', overclock: 1 }), 2)).toBe(false);
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'anvil' }, { chassis: 'crawler', overclock: 1 }), 4)).toBe(true);
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 2 }, overclock: 1 }), 3)).toBe(false);
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 2 }, overclock: 1 }), 4)).toBe(true);
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 3 }, overclock: 1 }), 5)).toBe(false);
    // The one seed that runs past the R5 ceiling.
    expect(byName('@CROWN_JULEP').overclock).toBeGreaterThan(COUNTER_OC_CAP[5]);
    expect(isFairCounterBuild(byName('@CROWN_JULEP'), 5)).toBe(false);
    // R1 is the wall and R6 the boss: nothing is a fair counter there.
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: 1 }), 1)).toBe(false);
    expect(isFairCounterBuild(makeBuild({ back: 'rocket', front: 'spring' }, { overclock: 1 }), 6)).toBe(false);
  });
});

describe('counterCandidates: the fair pool of a round', () => {
  const byHeft = (round: number): string[] => seeds(round).map((g) => g.name).sort((a, b) => ghostHeft(byName(a)) - ghostHeft(byName(b)));
  it('keeps only the opponents filed under the round, so another round cannot leak in', () => {
    expect(counterCandidates(SEED_GHOSTS, 2, 0).map((g) => g.name)).toEqual(byHeft(2));
    expect(counterCandidates(SEED_GHOSTS, 3, 0).map((g) => g.name)).toEqual(byHeft(3));
    expect(counterCandidates(SEED_GHOSTS, 4, 0).map((g) => g.name)).toEqual(byHeft(4));
    // @CROWN_JULEP overclocks past the R5 ceiling.
    expect(counterCandidates(SEED_GHOSTS, 5, 0).map((g) => g.name)).not.toContain('@CROWN_JULEP');
    expect(counterCandidates(SEED_GHOSTS, 5, 0)).toHaveLength(3);
    expect(counterCandidates(SEED_GHOSTS, 1, 0)).toEqual([]);
    expect(counterCandidates(SEED_GHOSTS, 6, 0)).toEqual([]);
  });

  it('drops a record whose code is not a legal build of the round and keeps one code only once', () => {
    const poison = { ...byName('@POCKET_THUNDER'), round: 2 };
    expect(isFairCounterBuild(poison, 2)).toBe(false);
    const tampered = { ...byName('@DUCK_LORD'), vsCode: 'V2ZZZZZZZZZZZZZZZZ' };
    const pool = counterCandidates([...seeds(2), ...seeds(2), poison, tampered], 2, 0);
    expect(pool).toHaveLength(4);
    expect(new Set(pool.map((g) => g.vsCode)).size).toBe(4);
  });

  it('keeps the lighter half after an earlier loss (the mercy rule of normal play)', () => {
    const clean = counterCandidates(seeds(4), 4, 0);
    expect(clean).toHaveLength(5);
    const afterLoss = counterCandidates(seeds(4), 4, 1);
    expect(afterLoss).toHaveLength(3);
    // the lighter half of the clean pool, in heft order
    expect(names(afterLoss.map((ghost) => ({ ghost })))).toEqual(names(clean.slice(0, 3).map((ghost) => ({ ghost }))));
  });

  it('spreads at most COUNTER_POOL_MAX candidates from the lightest to the heaviest', () => {
    // Twelve fair R2 machines: as many seeds of different loadouts at four knob settings each.
    const pool: GhostRecord[] = ['@DUCK_LORD', '@SPRINGY_BOI', '@RUST_ROCKET'].flatMap((name) =>
      [1, 1.05, 1.1, 1.15].map((overclock) => {
        const g = byName(name);
        const build = makeBuild(g.loadout, { chassis: g.chassis, stars: g.stars, overclock });
        return { ...g, overclock, vsCode: encodeVsCode(build) };
      }),
    );
    expect(new Set(pool.map((g) => g.vsCode)).size).toBe(12);
    const picked = counterCandidates(pool, 2, 0);
    expect(picked).toHaveLength(COUNTER_POOL_MAX);
    const hefts = picked.map(ghostHeft);
    expect(hefts).toEqual([...hefts].sort((a, b) => a - b));
    const all = pool.map(ghostHeft).sort((a, b) => a - b);
    expect(hefts[0]).toBe(all[0]);
    expect(hefts[hefts.length - 1]).toBe(all[all.length - 1]);
  });
});

describe('counterSeeds and clashHull', () => {
  it('uses COUNTER_SEEDS fixed seeds per round, whatever the run', () => {
    for (const round of [2, 3, 4, 5]) {
      expect(counterSeeds(round)).toHaveLength(COUNTER_SEEDS);
      expect(counterSeeds(round)).toEqual(counterSeeds(round));
      expect(new Set(counterSeeds(round)).size).toBe(COUNTER_SEEDS);
    }
    expect(counterSeeds(2)).not.toEqual(counterSeeds(3));
  });

  it('reads the hull each side had left, and the margin as the opponent share minus the player share', () => {
    const wall = runClashLean({ player: starter(), target: { kind: 'wall' }, seed: 5 });
    expect(wall.snapshot.enemy).toBeNull();
    const h = clashHull(wall);
    expect(h.foe).toBe(0);
    expect(h.player).toBeCloseTo(wall.snapshot.player.hp / wall.snapshot.player.maxHp, 10);
    expect(clashMargin(wall)).toBeCloseTo(-h.player, 10);

    // The lone starter rocket gets knocked out by @SPRINGY_BOI on both fixed seeds.
    for (const seed of counterSeeds(2)) {
      const out = runClashLean({ player: starter(), target: { kind: 'ghost', name: '@SPRINGY_BOI', build: byName('@SPRINGY_BOI') }, seed });
      expect(out.result.winner).toBe('enemy');
      expect(clashMargin(out)).toBeGreaterThan(0);
    }
  });
});

describe('ranking: the best counter to the player last build comes first', () => {
  it('puts the candidates the player loses to first and tells the wins apart by how close they were', () => {
    const ranked = rankCounters(counterCandidates(SEED_GHOSTS, 2, 0), starter(), 2);
    expect(ranked).toHaveLength(4);
    for (const s of ranked) {
      expect([0, 0.5, 1]).toContain(s.winRate);
      expect(s.margin).toBeGreaterThanOrEqual(-1);
      expect(s.margin).toBeLessThanOrEqual(1);
      expect(s.hullLeft).toBeGreaterThanOrEqual(0);
      expect(s.hullLeft).toBeLessThanOrEqual(1);
    }
    // The lone rocket only beats @RUST_ROCKET; every other R2 regular took both fixed seeds off it.
    expect(ranked[ranked.length - 1].ghost.name).toBe('@RUST_ROCKET');
    expect(ranked[ranked.length - 1].winRate).toBe(1);
    expect(ranked.slice(0, 3).every((s) => s.winRate === 0)).toBe(true);
    // Among equals the closest fight (highest margin) is the better counter.
    expect(ranked[0].margin).toBe(Math.max(...ranked.slice(0, 3).map((s) => s.margin)));
  });

  it('finds the machines that beat a lopsided build, and the closest fight when it beats everything', () => {
    // Measured on the fixed seeds: both heavy R5 crawlers take the two seeds off a four-part blast build.
    const r5 = rankCounters(counterCandidates(SEED_GHOSTS, 5, 0), thermo(), 5);
    expect(names(r5)).toEqual(['@BUCKET_O_BOLTS', '@SIR_CLANKS', '@WAVE_DAD']);
    expect(r5.map((s) => s.winRate)).toEqual([0, 0, 1]);
    expect(r5[0].margin).toBeGreaterThan(0.3); // @BUCKET_O_BOLTS crushes it; @SIR_CLANKS merely wins
    // One round earlier the same build beats the whole pool: the closest fights rank first, and a
    // tie on the margin goes to the lighter machine.
    const r4 = rankCounters(counterCandidates(SEED_GHOSTS, 4, 0), thermo(), 4);
    expect(r4.map((s) => s.winRate)).toEqual([1, 1, 1, 1, 1]);
    expect(names(r4)).toEqual(['@TURBO_GRANDMA', '@WEDGE_WEDNESDAY', '@SCREAM_BEAN', '@MAG_BARON', '@PICKLE_MECH']);
    expect(r4[2].margin).toBe(r4[3].margin);
    expect(r4[2].heft).toBeLessThan(r4[3].heft);
  });

  it('is deterministic and the same run to run (fixed seeds, no dependence on the run seed)', () => {
    const pool = counterCandidates(SEED_GHOSTS, 5, 0);
    const player = thermo();
    expect(names(rankCounters(pool, player, 5))).toEqual(names(rankCounters(pool, player, 5)));
    expect(names(rankCounters(pool, player, 5))).toEqual(names(rankCounters([...pool].reverse(), player, 5)));
    // always sorted: lowest player win rate, then the closest fight, then the lighter machine
    for (const round of [2, 3, 4, 5]) {
      const list = rankCounters(counterCandidates(SEED_GHOSTS, round, 0), thermo(), round);
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1];
        const b = list[i];
        const order = a.winRate - b.winRate || b.margin - a.margin || a.heft - b.heft || a.ghost.name.localeCompare(b.ghost.name);
        expect(order, `R${round}: ${a.ghost.name} before ${b.ghost.name}`).toBeLessThanOrEqual(0);
      }
    }
  });

  it('fields the candidate with the run overload (levels 1 and 4 add opponent overclock)', () => {
    const g = byName('@PICKLE_MECH');
    const player = thermo();
    const manual = (overclock: number) => {
      let wins = 0;
      let margin = 0;
      let hullLeft = 0;
      for (const seed of counterSeeds(4)) {
        const out = runClashLean({ player, target: { kind: 'ghost', name: g.name, build: { ...g, overclock } }, seed });
        if (out.result.winner === 'player') wins++;
        margin += clashMargin(out);
        hullLeft += clashHull(out).player;
      }
      return { winRate: wins / counterSeeds(4).length, margin: margin / counterSeeds(4).length, hullLeft: hullLeft / counterSeeds(4).length };
    };
    // no overload, level 1 (+0.15) and level 4 (+0.30): exactly the machine `overloadTarget` describes
    for (const level of [0, 1, 4]) {
      const hot = overloadTarget({ kind: 'ghost', name: g.name, build: g }, 4, level);
      expect(hot.kind === 'ghost' && hot.build.overclock).toBeCloseTo(g.overclock + (level >= 4 ? 0.3 : level * 0.15), 10);
      const score = scoreCounter(g, player, 4, level);
      const want = manual(g.overclock + (level >= 4 ? 0.3 : level * 0.15));
      expect(score.winRate).toBe(want.winRate);
      expect(score.margin).toBeCloseTo(want.margin, 12);
      expect(score.hullLeft).toBeCloseTo(want.hullLeft, 12);
    }
    // the player side is untouched: its knob is whatever the player launched with
    expect(player.overclock).toBe(1);
  });

  it('sorts by win rate, then margin, then heft, then name', () => {
    const score = (name: string, winRate: number, margin: number, heft: number): CounterScore => ({ ghost: byName(name), winRate, margin, hullLeft: 0.5, heft });
    const sorted = sortCounterScores([
      score('@DUCK_LORD', 1, -0.2, 300),
      score('@SPRINGY_BOI', 0.5, 0.1, 300),
      score('@WELD_HOG', 1, -0.5, 100),
      score('@QUACKEN', 1, -0.2, 200),
      score('@OIL_CAN_SAM', 0.5, 0.6, 400),
      score('@RUST_ROCKET', 0, -0.9, 900),
    ]);
    expect(names(sorted)).toEqual(['@RUST_ROCKET', '@OIL_CAN_SAM', '@SPRINGY_BOI', '@QUACKEN', '@DUCK_LORD', '@WELD_HOG']);
    // the input is left alone
    const same = sortCounterScores([score('@WELD_HOG', 1, -0.5, 300), score('@DUCK_LORD', 1, -0.5, 300)]);
    expect(names(same)).toEqual(['@DUCK_LORD', '@WELD_HOG']);
    expect(sortCounterScores([])).toEqual([]);
  });

  it('the sim pick is the top of the ranking, and nothing when the pool has nothing fair', () => {
    expect(simCounterPick(SEED_GHOSTS, thermo(), 5, 0)?.ghost.name).toBe('@BUCKET_O_BOLTS');
    expect(simCounterPick(SEED_GHOSTS, thermo(), 1, 0)).toBeNull();
    expect(simCounterPick([], thermo(), 4, 0)).toBeNull();
    for (const losses of [0, 1, 2]) {
      expect(simCounterPick(SEED_GHOSTS, thermo(), 4, losses)?.ghost.name).toBe(names(rankCounters(counterCandidates(seeds(4), 4, losses), thermo(), 4))[0]);
    }
  });
});

describe('intent labels (closed set, derived from the player own build)', () => {
  it('names the family a build leans on hardest, alphabetically on a tie, null when empty', () => {
    expect(leaningSynergy(thermo())).toBe('thermo');
    expect(leaningSynergy(makeBuild({ back: 'rocket', front: 'anvil', top: 'magnet' }, { chassis: 'crawler' }))).toBe('juggernaut');
    // one blast part against one heavy part: the family that sorts first wins the tie
    expect(leaningSynergy(makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1 }))).toBe('juggernaut');
    expect(leaningSynergy(makeBuild({ back: 'firework', front: 'wedge' }, { overclock: 1 }))).toBe('thermo');
    expect(leaningSynergy(starter())).toBe('thermo');
    // stars and the knob do not enter: parts only (rocket + spring is a tie, thermo sorts first)
    expect(leaningSynergy(makeBuild({ back: 'rocket', front: 'spring' }, { stars: { front: 3 }, overclock: 2 }))).toBe('thermo');
    expect(leaningSynergy(makeBuild({ back: 'rocket', front: 'spring', top: 'duck_head' }, { overclock: 1 }))).toBe('toybox');
    expect(leaningSynergy(makeBuild({}, { chassis: 'feather' }))).toBeNull();
  });

  it('reads the knob habit the same way in both places', () => {
    expect([1, 1.05, 1.1, 1.55, 1.6, 2].map(overclockHabit)).toEqual(['none', 'none', 'low', 'low', 'high', 'high']);
  });

  it('only offers Jev labels that describe this build, and always the fair rival', () => {
    const expectOptions = (build: MachineBuild): void => {
      const options = counterIntentOptions(build);
      expect(options[options.length - 1]).toBe('balanced_rival');
      expect(new Set(options).size).toBe(options.length);
      for (const k of options) expect(AI_INTENT_KEYS).toContain(k);
      // never a label for a family the build does not lean on
      const lean = leaningSynergy(build);
      for (const [family, key] of [['juggernaut', 'anti_heavy'], ['trickster', 'anti_trickster'], ['thermo', 'anti_thermo'], ['toybox', 'anti_toybox']] as const) {
        expect(options.includes(key), `${family} label for a ${lean} build`).toBe(lean === family);
      }
      expect(options.includes('anti_overclock')).toBe(overclockHabit(build.overclock) !== 'none');
    };
    expectOptions(thermo());
    expectOptions(makeBuild({ back: 'rocket', front: 'anvil', top: 'magnet' }, { chassis: 'crawler', overclock: 1.6 }));
    expectOptions(makeBuild({ back: 'rocket', front: 'spring', top: 'duck_head' }, { stars: { front: 2 } }));
    expectOptions(makeBuild({ back: 'rocket' }, { overclock: 1.05 }));
    expectOptions(starter());
    expect(counterIntentOptions(makeBuild({}, { chassis: 'feather' }))).toEqual(['balanced_rival']);
  });

  it('labels the sim pick: a hot knob first, then the main family, else the fair rival', () => {
    expect(counterIntent(makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1.6 }))).toBe('anti_overclock');
    expect(counterIntent(makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1 }))).toBe('anti_heavy');
    // a warm knob is a habit Jev may be offered, but the family names the sim pick
    expect(overclockHabit(1.1)).toBe('low');
    expect(counterIntent(makeBuild({ back: 'rocket' }, { overclock: 1.1 }))).toBe('anti_thermo');
    expect(counterIntent(makeBuild({ back: 'rocket', front: 'firework', core: 'bomb' }, { overclock: 1 }))).toBe('anti_thermo');
    expect(counterIntent(makeBuild({ back: 'rocket', front: 'spring', top: 'duck_head' }, { overclock: 1 }))).toBe('anti_toybox');
    expect(counterIntent(makeBuild({ back: 'rocket', front: 'wedge', top: 'oil_sprayer' }, { overclock: 1 }))).toBe('anti_trickster');
    expect(counterIntent(makeBuild({}, { chassis: 'feather' }))).toBe('balanced_rival');
    for (const k of [counterIntent(thermo()), counterIntent(makeBuild({}, { chassis: 'feather' }))]) expect(AI_INTENT_KEYS).toContain(k);
    // the sim label is always one Jev may have chosen too
    for (const build of [thermo(), starter(), makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1.6 })]) {
      expect(counterIntentOptions(build)).toContain(counterIntent(build));
    }
  });
});

describe('targeted difficulty in the dictionary', () => {
  it('every intent key has a line in every language, for the badge and for the targeted notice', () => {
    for (const locale of LOCALES) {
      const D = MESSAGES[locale].difficulty;
      for (const key of AI_INTENT_KEYS) {
        expect(D.intent[key], `${locale} difficulty.intent.${key}`).toBeTruthy();
        expect(MESSAGES[locale].ai[key], `${locale} ai.${key}`).toBeTruthy();
      }
      for (const text of [D.label, D.normal, D.targeted, D.normalNote, D.targetedNote, D.fromNextRound, D.byJev, D.bySim]) {
        expect(text.trim(), `${locale}: ${text}`).not.toBe('');
        expect(text).not.toMatch(/[{}]/);
      }
      expect(D.menuItem).toMatch(/\{mode\}/);
      expect(D.arrived).toMatch(/\{intent\}/);
      expect(D.byJev).not.toBe(D.bySim);
    }
  });
});
