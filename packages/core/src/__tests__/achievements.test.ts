import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_IDS,
  COUNTED_ACHIEVEMENT_IDS,
  GARAGE_LIMIT,
  GARAGE_MAX_BYTES,
  PREVIEW_ACHIEVEMENT_IDS,
  achievementCounts,
  addToGarage,
  codexCounts,
  evaluateAchievements,
  isJevNemesisTag,
  makeGarageEntry,
  normalizeAchievements,
  normalizeCodex,
  normalizeGarage,
  normalizeGarageEntry,
  recordBuildInCodex,
  settleAchievements,
  EMPTY_CODEX,
  type ClashRecord,
  type RunSummary,
} from '../achievements';
import { encodeVsCode } from '../codec';
import { MESSAGES, LOCALES } from '../i18n';
import { PART_IDS } from '../clashTypes';
import { makeBuild } from '../parts';

const toybox = makeBuild({ front: 'spring', core: 'chrono_watch', top: 'duck_head' });
const juggernaut = makeBuild({ front: 'anvil', back: 'twin_turbo', top: 'mini_welder' });
const thermo = makeBuild({ back: 'rocket', core: 'bomb', ext_rear: 'firework' });
const trickster = makeBuild({ front: 'wedge', core: 'reflect_mirror', back: 'nitro_brake' });
const plain = makeBuild({ back: 'rocket', front: 'anvil' });

const clash = (over: Partial<ClashRecord> = {}): ClashRecord => ({
  round: 1,
  won: true,
  playerMass: 30,
  enemyMass: 30,
  overclock: 1,
  shakeoffs: 0,
  ...over,
});

const summary = (over: Partial<RunSummary> = {}): RunSummary => ({
  outcome: 'factory',
  integrityLeft: 1,
  finalBuild: plain,
  bountiesWon: 0,
  reachedLv3: false,
  clashes: [clash()],
  ...over,
});

describe('garage normalisation (12-slot FIFO)', () => {
  it('rebuilds an entry from validated fields only', () => {
    const e = makeGarageEntry({ build: toybox, shield: 2, at: 1_700_000_000_000, maxJoules: 812.6, totalJoules: 4100, serial: 'RIG0-ABC123' });
    expect(e).not.toBeNull();
    expect(e!.vsCode).toBe(encodeVsCode(toybox));
    expect(e!.vsCode).toHaveLength(18);
    expect(e!.chassis).toBe('standard');
    expect(e!.synergy).toBe('toybox');
    expect(e!.model).toBe('standard+spring+duck_head+chrono_watch');
    expect(e!.maxJoules).toBe(813);
    expect(e!.rounds).toBe('wwwwww');
  });

  it('drops garbage, legacy 6-char codes and foreign fields', () => {
    const good = makeGarageEntry({ build: toybox, shield: 1, at: 5 })!;
    const dirty = [
      null,
      42,
      'x',
      { v: 2, vsCode: good.vsCode },
      { v: 1, vsCode: 'V2AAAAAAAAAAAAAAAA' },
      { v: 1, vsCode: 'ABCDEF' },
      { ...good, photo: 'data:image/png;base64,AAAA', extra: 1 },
    ];
    const list = normalizeGarage(dirty);
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(Object.keys(good).sort());
    expect(JSON.stringify(list)).not.toContain('base64');
    expect(normalizeGarage('nope')).toEqual([]);
    expect(normalizeGarage({})).toEqual([]);
  });

  it('keeps the newest 12 and evicts the oldest first', () => {
    let list: ReturnType<typeof normalizeGarage> = [];
    const seen: string[] = [];
    for (let i = 0; i < 15; i++) {
      const b = makeBuild({ back: PART_IDS[i % 6], front: PART_IDS[6 + (i % 6)], core: PART_IDS[12 + Math.floor(i / 6)] });
      const e = makeGarageEntry({ build: b, shield: 2, at: i + 1 })!;
      seen.push(e.vsCode);
      list = addToGarage(list, e);
    }
    expect(new Set(seen).size).toBe(15);
    expect(list).toHaveLength(GARAGE_LIMIT);
    expect(list.map((e) => e.vsCode)).toEqual(seen.slice(-GARAGE_LIMIT));
    expect(JSON.stringify(list).length).toBeLessThan(GARAGE_MAX_BYTES);
  });

  it('a repeated machine keeps one row, moved to the newest end', () => {
    const a = makeGarageEntry({ build: toybox, shield: 1, at: 1 })!;
    const b = makeGarageEntry({ build: plain, shield: 1, at: 2 })!;
    const a2 = makeGarageEntry({ build: toybox, shield: 2, at: 3 })!;
    const list = addToGarage(addToGarage([a], b), a2);
    expect(list.map((e) => e.vsCode)).toEqual([b.vsCode, a2.vsCode]);
    expect(list[1].shield).toBe(2);
  });

  it('clamps shield and numbers, and survives non-finite input', () => {
    const e = normalizeGarageEntry({ v: 1, vsCode: encodeVsCode(plain), shield: 99, at: -5, maxJoules: Number.NaN, totalJoules: Infinity, serial: '<script>', rounds: 'zzzzzz' })!;
    expect(e.shield).toBe(2);
    expect(e.at).toBe(0);
    expect(e.maxJoules).toBe(0);
    expect(e.serial).toBe('');
    expect(e.rounds).toBe('wwwwww');
  });
});

describe('codex lighting', () => {
  it('lights used parts and gilds Lv.3 ones', () => {
    const b = makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 3 } });
    const p = recordBuildInCodex(EMPTY_CODEX, b);
    expect(p.usedPartIds).toEqual(['rocket', 'anvil']);
    expect(p.goldStarPartIds).toEqual(['anvil']);
    expect(codexCounts(p)).toEqual({ used: 2, gold: 1, total: 24 });
    const q = recordBuildInCodex(p, makeBuild({ back: 'rocket', top: 'duck_head' }));
    expect(q.usedPartIds).toEqual(['rocket', 'anvil', 'duck_head']);
    expect(q.goldStarPartIds).toEqual(['anvil']);
  });

  it('normalises dirty payloads down to known ids', () => {
    expect(normalizeCodex(null)).toEqual(EMPTY_CODEX);
    expect(normalizeCodex({ v: 9 })).toEqual(EMPTY_CODEX);
    const p = normalizeCodex({ v: 1, usedPartIds: ['rocket', 'rocket', 'bogus', 7], goldStarPartIds: ['anvil'] });
    expect(p.usedPartIds).toEqual(['rocket', 'anvil']);
    expect(p.goldStarPartIds).toEqual(['anvil']);
  });
});

describe('10 industrial QC badges', () => {
  it('lists 10 ids; the v0.2 preview stays out of the 9/9 count', () => {
    expect(ACHIEVEMENT_IDS).toHaveLength(10);
    expect(COUNTED_ACHIEVEMENT_IDS).toHaveLength(9);
    expect(PREVIEW_ACHIEVEMENT_IDS).toEqual(['anti_predict_master']);
    expect(achievementCounts([...ACHIEVEMENT_IDS])).toEqual({ done: 9, total: 9 });
    expect(achievementCounts(['anti_predict_master'])).toEqual({ done: 0, total: 9 });
  });

  it('david_stone: win while >= 15 kg lighter', () => {
    expect(evaluateAchievements(summary({ clashes: [clash({ playerMass: 40, enemyMass: 55 })] }))).toContain('david_stone');
    expect(evaluateAchievements(summary({ clashes: [clash({ playerMass: 40, enemyMass: 54.9 })] }))).not.toContain('david_stone');
    expect(evaluateAchievements(summary({ clashes: [clash({ playerMass: 40, enemyMass: 80, won: false })] }))).not.toContain('david_stone');
    expect(evaluateAchievements(summary({ clashes: [clash({ playerMass: 10, enemyMass: null })] }))).not.toContain('david_stone');
  });

  it('supercritical_miracle: red zone, zero shake-off, won', () => {
    expect(evaluateAchievements(summary({ clashes: [clash({ overclock: 2.05 })] }))).toContain('supercritical_miracle');
    expect(evaluateAchievements(summary({ clashes: [clash({ overclock: 2.55 })] }))).toContain('supercritical_miracle');
    expect(evaluateAchievements(summary({ clashes: [clash({ overclock: 2.0 })] }))).not.toContain('supercritical_miracle');
    expect(evaluateAchievements(summary({ clashes: [clash({ overclock: 2.3, shakeoffs: 1 })] }))).not.toContain('supercritical_miracle');
    expect(evaluateAchievements(summary({ clashes: [clash({ overclock: 2.3, won: false })] }))).not.toContain('supercritical_miracle');
  });

  it('flawless_factory: both integrity cells, factory outcome only', () => {
    expect(evaluateAchievements(summary({ integrityLeft: 2 }))).toContain('flawless_factory');
    expect(evaluateAchievements(summary({ integrityLeft: 1 }))).not.toContain('flawless_factory');
    expect(evaluateAchievements(summary({ integrityLeft: 2, outcome: 'scrap' }))).not.toContain('flawless_factory');
  });

  it('star_craftsman and bounty_hunter', () => {
    expect(evaluateAchievements(summary({ reachedLv3: true }))).toContain('star_craftsman');
    expect(evaluateAchievements(summary())).not.toContain('star_craftsman');
    expect(evaluateAchievements(summary({ bountiesWon: 2 }))).toContain('bounty_hunter');
    expect(evaluateAchievements(summary({ bountiesWon: 1 }))).not.toContain('bounty_hunter');
  });

  it('four masters need 3 distinct synergy parts and a cleared run', () => {
    const cases = [
      ['master_trickster', trickster],
      ['master_juggernaut', juggernaut],
      ['master_thermo', thermo],
      ['master_toybox', toybox],
    ] as const;
    for (const [id, build] of cases) {
      expect(evaluateAchievements(summary({ finalBuild: build }))).toContain(id);
      expect(evaluateAchievements(summary({ finalBuild: build, outcome: 'scrap' }))).not.toContain(id);
    }
    expect(evaluateAchievements(summary({ finalBuild: plain }))).toEqual([]);
    expect(evaluateAchievements(summary({ finalBuild: makeBuild({ front: 'spring', top: 'duck_head' }) }))).toEqual([]);
  });

  it('anti_predict_master follows summary.defeatedJevNemesis only', () => {
    expect(evaluateAchievements(summary({ defeatedJevNemesis: true }))).toContain('anti_predict_master');
    expect(evaluateAchievements(summary({ defeatedJevNemesis: false }))).not.toContain('anti_predict_master');
    expect(evaluateAchievements(summary())).not.toContain('anti_predict_master');
    expect(isJevNemesisTag({ provider: 'jev', mode: 'nemesis' })).toBe(true);
    expect(isJevNemesisTag({ provider: 'jev', mode: 'matchmaker' })).toBe(false);
    expect(isJevNemesisTag({ provider: 'other', mode: 'nemesis' })).toBe(false);
    expect(isJevNemesisTag(undefined)).toBe(false);
  });

  it('settle reports only fresh badges and the set only grows', () => {
    const s = summary({ integrityLeft: 2, reachedLv3: true });
    const first = settleAchievements([], s);
    expect(first.fresh).toEqual(['flawless_factory', 'star_craftsman']);
    const again = settleAchievements(first.owned, s);
    expect(again.fresh).toEqual([]);
    expect(again.owned).toEqual(first.owned);
    expect(settleAchievements(first.owned, summary()).owned).toEqual(first.owned);
  });

  it('normalises dirty badge payloads', () => {
    expect(normalizeAchievements(null)).toEqual([]);
    expect(normalizeAchievements(['bounty_hunter', 'bogus', 3, 'bounty_hunter'])).toEqual(['bounty_hunter']);
    expect(normalizeAchievements({ ids: ['david_stone'] })).toEqual(['david_stone']);
  });

  it('every badge, toast and garage string exists in both languages', () => {
    for (const locale of LOCALES) {
      const M = MESSAGES[locale];
      for (const id of ACHIEVEMENT_IDS) {
        expect(M.achievements[id].name.length).toBeGreaterThan(0);
        expect(M.achievements[id].desc.length).toBeGreaterThan(0);
      }
      expect(M.garage.toastTitle.length).toBeGreaterThan(0);
      expect(M.codex.unlogged.length).toBeGreaterThan(0);
    }
  });
});
