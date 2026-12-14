import { describe, expect, it } from 'vitest';
import {
  buildCampaignMachine,
  claimSalvage,
  createInitialCampaignSave,
  DAILY_CHALLENGE_SCRAP,
  DAILY_ROGUE_SCRAP_CAP,
  isGateReady,
  isRogueUnlocked,
  isStageUnlocked,
  migrateLegacySaves,
  parseCampaignSave,
  PROTOTYPE_SLOTS_TOTAL,
  PROTOTYPE_SOURCES,
  prototypeCount,
  prototypeSlotsView,
  settleRogueReward,
  settleStageClear,
  STAR_BONUS_SCRAP,
  STARTER_PARTS,
  syncUnlockablesToMeta,
  upgradeCost,
  upgradePart,
  WELD_COST,
  weldBlueprint,
} from '../campaign';
import { CAMPAIGN_STAGES, campaignStageById } from '../campaignLevels';
import { predictImpactEnergy, runClash } from '../clash';
import { UNLOCKABLE_PART_IDS } from '../clashTypes';
import { EMPTY_META } from '../postgame';
import { makeBuild, PART_SPECS, partMaxHp, partPower, partThrust, STAR_EFFECT_MULT, starEffectMult, UNLOCKABLE_STAR3_MULT } from '../parts';

describe('campaign save, salvage, blueprint weld & deterministic upgrades', () => {
  it('starts with 4 ★1 starter parts and standard chassis, safely parses bad storage', () => {
    const init = createInitialCampaignSave();
    expect(Object.keys(init.inventory).sort()).toEqual([...STARTER_PARTS].sort());
    expect(init.chassis).toEqual(['standard']);
    expect(init.scrap).toBe(0);
    expect(prototypeCount(init)).toBe(0);
    expect(isRogueUnlocked(init)).toBe(false);
    expect(isStageUnlocked(init, '1-1', CAMPAIGN_STAGES)).toBe(true);
    expect(isStageUnlocked(init, '1-2', CAMPAIGN_STAGES)).toBe(false);

    expect(parseCampaignSave(null)).toEqual(init);
    expect(parseCampaignSave({ v: 99 })).toEqual(init);
    const partial = parseCampaignSave({
      v: 1,
      inventory: { rocket: { star: 2, copies: 1 }, bogus: { star: 3, copies: 5 } },
      seenBlueprints: ['wedge', 'rocket', 'nope'],
      chassis: ['crawler'],
      scrap: 7.9,
      stages: { '1-1': { cleared: true, stars: [true, true, false], salvageClaimed: true } },
      prototypes: ['stage_1_1', 'stage_1_1', 'bogus'],
    });
    expect(partial.inventory.rocket).toEqual({ star: 2, copies: 1 });
    expect(partial.inventory.anvil).toEqual({ star: 1, copies: 0 });
    expect((partial.inventory as Record<string, unknown>).bogus).toBeUndefined();
    expect(partial.seenBlueprints).toEqual(['wedge']); // owned rocket filtered out
    expect(partial.chassis).toEqual(['standard', 'crawler']);
    expect(partial.scrap).toBe(7);
    expect(partial.prototypes).toEqual(['stage_1_1']);
  });

  it('1-1 first clear lights Lamp 1, grants salvage choice + blueprints + scrap, and is idempotent', () => {
    let save = createInitialCampaignSave();
    const s11 = campaignStageById('1-1')!;
    const settled = settleStageClear(save, s11, {
      cleared: true,
      tick: 240,
      mass: 44,
      parts: 2,
      stars: [true, true, true],
    });
    expect(settled.needsSalvage).toBe(true);
    expect(settled.prototypeAdded).toBe('stage_1_1');
    expect(settled.scrapGained).toBe(2 * STAR_BONUS_SCRAP);
    save = settled.save;
    expect(prototypeCount(save)).toBe(1);
    expect(isStageUnlocked(save, '1-2', CAMPAIGN_STAGES)).toBe(true);

    // Salvage 3-pick-1: choose firework; wedge & inflatable_hammer enter seenBlueprints + +2 scrap
    save = claimSalvage(save, s11, 'firework');
    expect(save.inventory.firework).toEqual({ star: 1, copies: 0 });
    expect(save.seenBlueprints).toEqual(['inflatable_hammer', 'wedge']);
    expect(save.scrap).toBe(2 * STAR_BONUS_SCRAP + s11.firstClearScrap);

    // Idempotent repeat claim & replay clear does not duplicate salvage or prototype
    const again = claimSalvage(save, s11, 'wedge');
    expect(again).toEqual(save);
    const replay = settleStageClear(save, s11, {
      cleared: true,
      tick: 200,
      mass: 44,
      parts: 2,
      stars: [true, true, true],
    });
    expect(replay.needsSalvage).toBe(false);
    expect(replay.scrapGained).toBe(0);
    expect(replay.prototypeAdded).toBeNull();
  });

  it('welds seen blueprints deterministically and upgrades ★1 -> ★2 -> ★3 (copies first, scrap fallback, mix)', () => {
    let save = createInitialCampaignSave();
    save = {
      ...save,
      seenBlueprints: ['wedge', 'buzzsaw'],
      scrap: 10,
      inventory: {
        ...save.inventory,
        rocket: { star: 1, copies: 1 },
        anvil: { star: 2, copies: 1 },
      },
    };
    expect(WELD_COST.R).toBe(3);
    save = weldBlueprint(save, 'wedge');
    expect(save.inventory.wedge).toEqual({ star: 1, copies: 0 });
    expect(save.seenBlueprints).toEqual(['buzzsaw']);
    expect(save.scrap).toBe(7);

    // rocket ★1 -> ★2 uses its 1 copy (0 scrap)
    expect(upgradeCost(save, 'rocket')).toEqual({ nextStar: 2, copiesUsed: 1, scrapUsed: 0, affordable: true });
    save = upgradePart(save, 'rocket');
    expect(save.inventory.rocket).toEqual({ star: 2, copies: 0 });
    expect(save.scrap).toBe(7);

    // anvil ★2 -> ★3 uses 1 copy + 2 scrap
    expect(upgradeCost(save, 'anvil')).toEqual({ nextStar: 3, copiesUsed: 1, scrapUsed: 2, affordable: true });
    save = upgradePart(save, 'anvil');
    expect(save.inventory.anvil).toEqual({ star: 3, copies: 0 });
    expect(save.scrap).toBe(5);
    expect(upgradeCost(save, 'anvil')).toBeNull();
  });

  it('allows stepping down mounted star level so ★2/★3 upgrades never penalize mass/core goals', () => {
    let save = createInitialCampaignSave();
    save = {
      ...save,
      inventory: { ...save.inventory, rocket: { star: 3, copies: 0 }, anvil: { star: 2, copies: 0 } },
    };
    const full = buildCampaignMachine(save, 'standard', { back: 'rocket', front: 'anvil' });
    expect(full?.stars).toEqual({ back: 3, front: 2 });

    const stepped = buildCampaignMachine(save, 'standard', { back: 'rocket', front: 'anvil' }, { back: 1, front: 1 });
    expect(stepped?.stars).toEqual({});

    // Cannot spoof higher star than owned (back stays at owned ★3, front clamps to owned ★2)
    const clamped = buildCampaignMachine(save, 'standard', { back: 'rocket', front: 'anvil' }, { front: 3 });
    expect(clamped?.stars).toEqual({ back: 3, front: 2 });
  });

  it('caps prototype slots at 6 across all 8 sources and enforces rogue/daily scrap limits', () => {
    let save = createInitialCampaignSave();
    // Free rogue daily cap = 4
    const r1 = settleRogueReward(save, { mode: 'free', roundsWon: 6, cleared: true, overload: 1, dayKey: '2026-12-14' });
    expect(r1.scrapGained).toBe(DAILY_ROGUE_SCRAP_CAP);
    expect(r1.prototypesAdded).toEqual(['rogue_clear', 'rogue_peak']);
    save = r1.save;

    // Second free rogue same day gives 0 scrap
    const r2 = settleRogueReward(save, { mode: 'free', roundsWon: 6, cleared: true, overload: 2, dayKey: '2026-12-14' });
    expect(r2.scrapGained).toBe(0);

    // Next UTC+8 day resets daily rogue cap
    const r3 = settleRogueReward(r2.save, { mode: 'free', roundsWon: 2, cleared: false, overload: 0, dayKey: '2026-12-15' });
    expect(r3.scrapGained).toBe(1);

    // Daily challenge grants +2 once per day
    const d1 = settleRogueReward(r3.save, { mode: 'daily', roundsWon: 4, cleared: false, overload: 0, dayKey: '2026-12-14' });
    expect(d1.scrapGained).toBe(DAILY_CHALLENGE_SCRAP);
    const d2 = settleRogueReward(d1.save, { mode: 'daily', roundsWon: 6, cleared: true, overload: 0, dayKey: '2026-12-14' });
    expect(d2.scrapGained).toBe(0);

    // 8 sources -> 6 slots max
    const fullSave = { ...d2.save, prototypes: [...PROTOTYPE_SOURCES] };
    expect(prototypeCount(fullSave)).toBe(PROTOTYPE_SLOTS_TOTAL);
    expect(isGateReady(fullSave)).toBe(true);
    expect(prototypeSlotsView(fullSave)).toHaveLength(PROTOTYPE_SLOTS_TOTAL);
    expect(prototypeSlotsView(fullSave).every((s) => s.filled)).toBe(true);
  });

  it('migrates legacy meta & lab saves read-only without skipping campaign stages or salvage', () => {
    const base = createInitialCampaignSave();
    const migrated = migrateLegacySaves(
      base,
      { v: 1, best: { 'lab-01': [true, true, false], 'lab-02': [true, false, false], 'lab-03': [false, false, false] } },
      { v: 1, overload: 2, parts: ['bumper_pad'], clears: 1, dailyRuns: 1 },
    );
    expect(migrated.legacyMetaUnlocked).toBe(true);
    expect(isRogueUnlocked(migrated)).toBe(true);
    expect(migrated.prototypes).toEqual(['rogue_clear', 'rogue_peak']);
    expect(migrated.scrap).toBe(2);
    expect(migrated.stages).toEqual({});

    const synced = syncUnlockablesToMeta(
      { ...migrated, inventory: { ...migrated.inventory, party_horn: { star: 1, copies: 0 } } },
      EMPTY_META,
    );
    expect(synced.parts).toContain('party_horn');
  });

  it('gives the 3 unlockable parts real 1.55x Lv.3 scaling without changing starEffectMult(3)', () => {
    expect(starEffectMult(3)).toBeCloseTo(STAR_EFFECT_MULT, 9);
    for (const id of UNLOCKABLE_PART_IDS) {
      expect(partMaxHp(id, 3)).toBeGreaterThan(partMaxHp(id, 2));
      const base = id === 'jet_skates' ? partThrust(id, 2) : partPower(id, 2);
      const lv3 = id === 'jet_skates' ? partThrust(id, 3) : partPower(id, 3);
      expect(lv3 / base).toBeCloseTo(UNLOCKABLE_STAR3_MULT / STAR_EFFECT_MULT, 9);
    }
  });

  it('oilFloor slows non-crawler grip while keeping crawler steady, matches predictImpactEnergy, and leaves trackMod=undefined bit-identical', () => {
    const stdCar = makeBuild({ front: 'anvil', back: 'rocket' }, { chassis: 'standard' });
    const crawlerCar = makeBuild({ front: 'anvil', back: 'rocket' }, { chassis: 'crawler' });
    const foe = makeBuild({ front: 'spring', back: 'firework' }, { chassis: 'standard' });

    const baselineA = runClash({ player: stdCar, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 77 });
    const baselineB = runClash({ player: stdCar, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 77, trackMod: undefined });
    expect(baselineB.result).toEqual(baselineA.result);
    expect(baselineB.events).toEqual(baselineA.events);

    const wallTarget = { kind: 'wall' as const };
    const dryStdWall = predictImpactEnergy(stdCar, wallTarget);
    const oilStdWall = predictImpactEnergy(stdCar, wallTarget, 'oilFloor');
    expect(oilStdWall).toBeLessThan(dryStdWall * 0.72);

    const dryCrawlWall = predictImpactEnergy(crawlerCar, wallTarget);
    const oilCrawlWall = predictImpactEnergy(crawlerCar, wallTarget, 'oilFloor');
    expect(oilCrawlWall).toBeCloseTo(dryCrawlWall, 9);

    const oilStdE = predictImpactEnergy(stdCar, { kind: 'ghost', name: 'foe', build: foe }, 'oilFloor');

    // Live clash first hit energy * power matches predictImpactEnergy(..., 'oilFloor')
    const oilRun = runClash({ player: stdCar, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 77, trackMod: 'oilFloor' });
    const firstHit = oilRun.events.find((e) => e.type === 'hit');
    const predPow = (firstHit && firstHit.type === 'hit' ? firstHit.energy : 0) * (1 + (PART_SPECS.anvil.power - 1));
    expect(firstHit && firstHit.type === 'hit').toBe(true);
    expect(oilStdE).toBeCloseTo((firstHit as Extract<typeof firstHit, { type: 'hit' }>).energy * 2, 6);
    void predPow;
  });
});
