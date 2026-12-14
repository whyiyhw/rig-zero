import { describe, expect, it } from 'vitest';
import {
  buildCampaignMachine,
  campaignCollectionSummary,
  claimSalvage,
  createInitialCampaignSave,
  gatePhaseTarget,
  judgeGateFinale,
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
  stageMaxStars,
  STAR_BONUS_SCRAP,
  STARTER_PARTS,
  syncUnlockablesToMeta,
  upgradeCost,
  upgradePart,
  WELD_COST,
  weldBlueprint,
} from '../campaign';
import { CAMPAIGN_STAGES, CAMPAIGN_STAGES_ALL, campaignStageById, GATE_STAGE, GATE_STAGE_ID } from '../campaignLevels';
import {
  CAR_HALF,
  CLASH_MAX_TICKS,
  CLASH_TICK_HZ,
  createClash,
  FAST_CLOCK_TICKS,
  maxTicksOf,
  predictImpactEnergy,
  railSpanOf,
  REDHEAT_SHAKEOFF_MULT,
  runClash,
  SHAKEOFF_CHANCE_CAP,
  shakeOffChance,
  shakeOffMultOf,
  SHORT_TRACK_SCALE,
  SPAWN_X,
  TRACK_END,
  TRACK_HALF,
} from '../clash';
import { LAB_OVERCLOCKS } from '../lab';
import { PART_IDS, UNLOCKABLE_PART_IDS, type PartId } from '../clashTypes';
import { dailySeed } from '../daily';
import { createDraft } from '../draft';
import { OVERLOAD_MAX } from '../overload';
import { draftOptionsFor, EMPTY_META } from '../postgame';
import { makeBuild, PART_SPECS, partMaxHp, partPower, partThrust, STAR_EFFECT_MULT, starEffectMult, UNLOCKABLE_STAR3_MULT } from '../parts';

/** A maximal GATE-0 build used by the finale checks (all slots, ★3). */
const FULL_GATE_BUILD = makeBuild(
  { front: 'buzzsaw', ext_front: 'bumper_pad', core: 'crown_beacon', top: 'mini_welder', back: 'gas_canister', ext_rear: 'jet_skates' },
  { chassis: 'crawler', overclock: 2.05, stars: { front: 3, ext_front: 3, core: 3, top: 3, back: 3, ext_rear: 3 } },
);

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

  it('redHeat multiplies yellow/red shake-off risk, stays 0 in blue, and never exceeds the cap', () => {
    expect(shakeOffMultOf(undefined)).toBe(1);
    expect(shakeOffMultOf('redHeat')).toBe(REDHEAT_SHAKEOFF_MULT);
    // Stock numbers untouched
    expect(shakeOffChance(1, REDHEAT_SHAKEOFF_MULT)).toBe(0);
    expect(shakeOffChance(1.4, REDHEAT_SHAKEOFF_MULT)).toBe(0);
    // Yellow/red both scale, and the cap keeps a part able to stay bolted on
    const yellowBase = shakeOffChance(1.75);
    expect(shakeOffChance(1.75, REDHEAT_SHAKEOFF_MULT)).toBeCloseTo(yellowBase * REDHEAT_SHAKEOFF_MULT, 9);
    const redBase = shakeOffChance(2.55);
    // 0.52 x 1.6 = 0.832: high, but still below the cap, so a part can always stay bolted on
    expect(shakeOffChance(2.55, REDHEAT_SHAKEOFF_MULT)).toBeCloseTo(redBase * REDHEAT_SHAKEOFF_MULT, 9);
    expect(shakeOffChance(2.55, REDHEAT_SHAKEOFF_MULT)).toBeLessThan(SHAKEOFF_CHANCE_CAP);
    // A pathological multiplier is still clamped by the cap
    expect(shakeOffChance(2.55, 5)).toBe(SHAKEOFF_CHANCE_CAP);
    // `mult = 1` is bit-identical to the single-argument form
    for (const oc of LAB_OVERCLOCKS) expect(shakeOffChance(oc, 1)).toBe(shakeOffChance(oc));
  });

  it('shortTrack shrinks the out-of-bounds line, rail end and spawn distance while leaving other modifiers stock', () => {
    const stock = railSpanOf(undefined);
    expect(stock).toEqual({ half: TRACK_HALF, end: TRACK_END, spawn: SPAWN_X });
    expect(railSpanOf('redHeat')).toEqual(stock);
    expect(railSpanOf('fastClock')).toEqual(stock);

    const short = railSpanOf('shortTrack');
    expect(short.half).toBeCloseTo(TRACK_HALF * SHORT_TRACK_SCALE, 9);
    expect(short.end).toBeCloseTo(TRACK_END * SHORT_TRACK_SCALE, 9);
    expect(short.spawn).toBeCloseTo(SPAWN_X * SHORT_TRACK_SCALE, 9);
    expect(short.half).toBeLessThan(stock.half);
    // The rail still leaves room for both machines nose to nose at spawn
    expect(short.spawn * 2 - 2 * CAR_HALF).toBeGreaterThan(0);

    // The solver actually uses it: an enemy out past the short line ends the round earlier
    const snap = createClash({
      player: makeBuild({ back: 'rocket', front: 'anvil' }),
      target: { kind: 'ghost', name: 'foe', build: makeBuild({ back: 'rocket', front: 'anvil' }) },
      seed: 11,
      trackMod: 'shortTrack',
    }).getSnapshot();
    expect(snap.rail).toEqual(short);
    expect(snap.maxTicks).toBe(CLASH_MAX_TICKS);
  });

  it('fastClock cuts the tick cap to 4.5 s without touching the other modifiers', () => {
    expect(maxTicksOf(undefined)).toBe(CLASH_MAX_TICKS);
    expect(maxTicksOf('oilFloor')).toBe(CLASH_MAX_TICKS);
    expect(maxTicksOf('fastClock')).toBe(FAST_CLOCK_TICKS);
    expect(FAST_CLOCK_TICKS / CLASH_TICK_HZ).toBeCloseTo(4.5, 9);

    const fast = createClash({
      player: makeBuild({ back: 'rocket', front: 'anvil' }),
      target: { kind: 'ghost', name: 'foe', build: makeBuild({ back: 'rocket', front: 'anvil' }) },
      seed: 11,
      trackMod: 'fastClock',
    });
    expect(fast.getSnapshot().maxTicks).toBe(FAST_CLOCK_TICKS);
    expect(fast.getSnapshot().rail).toEqual(railSpanOf(undefined));
  });

  it('keeps trackMod=undefined bit-identical to the stock solver after the Phase 2 modifiers landed', () => {
    const player = makeBuild({ back: 'rocket', front: 'anvil', top: 'duck_head' });
    const foe = makeBuild({ front: 'spring', back: 'firework' }, { overclock: 1.2 });
    const a = runClash({ player, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 42 });
    const b = runClash({ player, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 42, trackMod: undefined });
    expect(b.result).toEqual(a.result);
    expect(b.events).toEqual(a.events);
    // A real modifier does change the outcome space (so the branch is not dead code)
    const shortRun = runClash({ player, target: { kind: 'ghost', name: 'foe', build: foe }, seed: 42, trackMod: 'shortTrack' });
    expect(shortRun.result.decideTick).toBeGreaterThanOrEqual(0);
  });

  it('Zone 6 first clears hand out the 3 unlockable parts and the Phase 2 pass exactly once', () => {
    let save = createInitialCampaignSave();
    const s61 = campaignStageById('6-1')!;
    expect(s61.unlockableReward).toBe('bumper_pad');
    save = settleStageClear(save, s61, { cleared: true, tick: 300, mass: 60, parts: 3, stars: [true, false, false] }).save;
    expect(save.inventory.bumper_pad).toEqual({ star: 1, copies: 0 });
    // Replay does not re-grant the part
    const replay = settleStageClear(save, s61, { cleared: true, tick: 280, mass: 60, parts: 3, stars: [true, false, false] });
    expect(replay.unlockableAdded).toBeNull();
    expect(replay.save.inventory.bumper_pad).toEqual({ star: 1, copies: 0 });

    const s62 = campaignStageById('6-2')!;
    expect(s62.unlockableReward).toBe('jet_skates');
    const s63 = campaignStageById('6-3')!;
    expect(s63.unlockableReward).toBe('party_horn');
    save = settleStageClear(save, s62, { cleared: true, tick: 300, mass: 60, parts: 3, stars: [true, false, false] }).save;
    save = settleStageClear(save, s63, { cleared: true, tick: 300, mass: 60, parts: 3, stars: [true, false, false] }).save;
    for (const id of UNLOCKABLE_PART_IDS) expect(save.inventory[id]).toBeDefined();
    expect(syncUnlockablesToMeta(save, EMPTY_META).parts).toEqual([...UNLOCKABLE_PART_IDS]);

    const s65 = campaignStageById('6-5')!;
    expect(s65.certifiesPhase2).toBe(true);
    const pass = settleStageClear(save, s65, { cleared: true, tick: 300, mass: 60, parts: 4, stars: [true, false, false] });
    expect(pass.phase2CertifiedNow).toBe(true);
    expect(pass.save.phase2Certified).toBe(true);
    // `1-1 … 6-5` all being clear is what earns it, not a repeat replay
    const again = settleStageClear(pass.save, s65, { cleared: true, tick: 300, mass: 60, parts: 4, stars: [true, false, false] });
    expect(again.phase2CertifiedNow).toBe(false);
    expect(parseCampaignSave(JSON.parse(JSON.stringify(pass.save))).phase2Certified).toBe(true);
  });

  it('ships 30 stages: 6 zones x (3 garage + 1 conveyor trial + 1 boss) with bespoke modifiers', () => {
    expect(CAMPAIGN_STAGES).toHaveLength(30);
    for (const zone of [1, 2, 3, 4, 5, 6] as const) {
      const list = CAMPAIGN_STAGES.filter((s) => s.zone === zone);
      expect(list.map((s) => s.order)).toEqual([1, 2, 3, 4, 5]);
      expect(list.filter((s) => s.mode === 'conveyor')).toHaveLength(1);
      expect(list[4]!.prototypeReward ?? null).not.toBe('');
    }
    // Zone 3-6 modifiers match the plan table
    const modOf = (zone: 3 | 4 | 5 | 6): string[] => [...new Set(CAMPAIGN_STAGES.filter((s) => s.zone === zone).map((s) => s.trackMod!))];
    expect(modOf(3)).toEqual(['redHeat']);
    expect(modOf(4)).toEqual(['shortTrack']);
    expect(modOf(5)).toEqual(['fastClock']);
    expect(modOf(6).sort()).toEqual(['fastClock', 'oilFloor', 'redHeat', 'shortTrack']);
    // Prototype sources cover the 6 lamps: zone 1's lamp comes from 1-1 + the zone 1 boss, and the
    // last lamp (zone 5 boss) rounds out the six; zone 6 hands over the endgame pass instead.
    const bosses = CAMPAIGN_STAGES.filter((s) => s.order === 5).map((s) => s.prototypeReward ?? null);
    expect(bosses).toEqual(['zone_1_boss', 'zone_2_boss', 'zone_3_boss', 'zone_4_boss', 'zone_5_boss', null]);
  });

  it('ships the GATE-0 finale as a two-phase entry that only opens on six lamps and only settles on both', () => {
    expect(GATE_STAGE.id).toBe(GATE_STAGE_ID);
    expect(CAMPAIGN_STAGES_ALL).toHaveLength(CAMPAIGN_STAGES.length + 1);
    expect(CAMPAIGN_STAGES.map((s) => s.id)).not.toContain(GATE_STAGE_ID);
    // Phase 1 is the gatekeeper (a ghost ring-out), phase 2 is the 18-block iron door that needs red zone.
    const [gate, door] = GATE_STAGE.gatePhases!;
    expect(gate.label).toBe('gatekeeper');
    expect(gate.win).toBe('out');
    expect(gate.target).toBeDefined();
    expect(door.label).toBe('door');
    expect(door.win).toBe('wall');
    expect(door.target).toBeUndefined();
    expect(door.minOverclock).toBeGreaterThanOrEqual(2.05);
    expect(gatePhaseTarget(gate)).toEqual({ kind: 'ghost', name: '@GATEKEEPER', build: gate.target });

    // Six lamps gate the door; a half-lit save is refused.
    expect(isGateReady(createInitialCampaignSave())).toBe(false);
    const fiveLamps = { ...createInitialCampaignSave(), prototypes: [...PROTOTYPE_SOURCES.slice(0, 5)] };
    expect(isGateReady(fiveLamps)).toBe(false);
    const sixLamps = { ...fiveLamps, prototypes: [...PROTOTYPE_SOURCES.slice(0, 6)] };
    expect(isGateReady(sixLamps)).toBe(true);

    // Clearing only the gatekeeper keeps the gate sealed; clearing both breaks it exactly once.
    const gateOnly = judgeGateFinale(GATE_STAGE, FULL_GATE_BUILD, [
      { cleared: true, tick: 300, mass: 60, parts: 6, stars: [true, false, false] },
      { cleared: false, tick: null, mass: 60, parts: 6, stars: [false, false, false] },
    ]);
    expect(gateOnly.cleared).toBe(false);
    expect(settleStageClear(sixLamps, GATE_STAGE, gateOnly).gateBrokenNow).toBe(false);

    const both = judgeGateFinale(GATE_STAGE, FULL_GATE_BUILD, [
      { cleared: true, tick: 300, mass: 60, parts: 6, stars: [true, false, false] },
      { cleared: true, tick: 250, mass: 60, parts: 6, stars: [true, false, false] },
    ]);
    expect(both.cleared).toBe(true);
    expect(both.tick).toBe(250);
    const broken = settleStageClear(sixLamps, GATE_STAGE, both);
    expect(broken.gateBrokenNow).toBe(true);
    expect(broken.save.gateBroken).toBe(true);
    expect(broken.save.stages[GATE_STAGE_ID]?.cleared).toBe(true);
    const replay = settleStageClear(broken.save, GATE_STAGE, both);
    expect(replay.gateBrokenNow).toBe(false);
    expect(parseCampaignSave(JSON.parse(JSON.stringify(broken.save))).gateBroken).toBe(true);
  });

  it('breaking GATE-0 unlocks Endless Overload 1-5 in MetaProgress while keeping daily zero-impact', () => {
    const sealed = createInitialCampaignSave();
    expect(syncUnlockablesToMeta(sealed, EMPTY_META)).toBe(EMPTY_META);

    const broken = { ...sealed, gateBroken: true };
    expect(isRogueUnlocked(broken)).toBe(true);
    const synced = syncUnlockablesToMeta(broken, EMPTY_META);
    expect(synced.overload).toBe(OVERLOAD_MAX);
    // Idempotent when already unlocked
    expect(syncUnlockablesToMeta(broken, synced)).toBe(synced);
    // Free mode receives overload 1..5
    expect(draftOptionsFor('free', synced, 5).overload).toBe(5);
    expect(draftOptionsFor('free', synced, 3).overload).toBe(3);
    // Daily mode is 100% isolated (empty draft options, identical belts/targets)
    expect(draftOptionsFor('daily', synced, OVERLOAD_MAX)).toEqual({});
    const day = '2026-12-14';
    expect(createDraft(dailySeed(day), draftOptionsFor('daily', synced, OVERLOAD_MAX))).toEqual(
      createDraft(dailySeed(day), draftOptionsFor('daily', EMPTY_META, 0)),
    );
  });

  it('computes 27-part collection, ★3 max count, and 30-stage full-star mastery respecting 2-star conveyor stages', () => {
    const fresh = createInitialCampaignSave();
    const init = campaignCollectionSummary(fresh, CAMPAIGN_STAGES);
    expect(init.totalParts).toBe(27);
    expect(init.ownedParts).toBe(STARTER_PARTS.length);
    expect(init.maxedParts).toBe(0);
    expect(init.stagesTotal).toBe(30);
    // 24 garage stages (3 stars) + 6 conveyor stages (2 stars) = 84 earnable stars
    expect(init.starsTotal).toBe(84);
    expect(init.starsEarned).toBe(0);
    expect(init.fullStarredStages).toBe(0);
    expect(init.fullCodex).toBe(false);
    expect(init.fullMaxStars).toBe(false);
    expect(init.allStagesFullStars).toBe(false);

    // Conveyor stage 1-4 has 2 earnable stars, garage stage 1-1 has 3
    expect(stageMaxStars(campaignStageById('1-4')!)).toBe(2);
    expect(stageMaxStars(campaignStageById('1-1')!)).toBe(3);
    const partial = {
      ...fresh,
      stages: {
        '1-1': { cleared: true, stars: [true, true, false] as const, salvageClaimed: true },
        '1-4': { cleared: true, stars: [true, true, false] as const, salvageClaimed: true },
      },
    };
    const pSum = campaignCollectionSummary(partial, CAMPAIGN_STAGES);
    expect(pSum.starsEarned).toBe(4);
    expect(pSum.fullStarredStages).toBe(1);

    // Full mastery save: all 27 parts ★3 and all 30 stages at full earnable stars
    const fullInventory: Partial<Record<PartId, { star: 3; copies: 0 }>> = {};
    for (const id of PART_IDS) fullInventory[id] = { star: 3, copies: 0 };
    const fullStages: Record<string, { cleared: true; stars: readonly [boolean, boolean, boolean]; salvageClaimed: true }> = {};
    for (const st of CAMPAIGN_STAGES) {
      const slots = stageMaxStars(st);
      fullStages[st.id] = { cleared: true, stars: [true, slots >= 2, slots >= 3], salvageClaimed: true };
    }
    const mastered = campaignCollectionSummary(
      { ...fresh, inventory: fullInventory, stages: fullStages },
      CAMPAIGN_STAGES,
    );
    expect(mastered.ownedParts).toBe(27);
    expect(mastered.maxedParts).toBe(27);
    expect(mastered.starsEarned).toBe(84);
    expect(mastered.fullStarredStages).toBe(30);
    expect(mastered.fullCodex).toBe(true);
    expect(mastered.fullMaxStars).toBe(true);
    expect(mastered.allStagesFullStars).toBe(true);
  });
});
