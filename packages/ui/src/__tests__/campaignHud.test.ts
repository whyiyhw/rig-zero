import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CAMPAIGN_STORAGE_KEY,
  claimSalvage,
  createInitialCampaignSave,
  nextCampaignStageId,
  PROTOTYPE_SOURCES,
  settleStageClear,
  stageMaxStars,
  type CampaignSave,
} from '@core/campaign';
import { CAMPAIGN_STAGES, campaignStageById } from '@core/campaignLevels';
import { PART_IDS, type PartId } from '@core/clashTypes';
import { LOCALES, MESSAGES } from '@core/i18n';
import { META_STORAGE_KEY } from '@core/postgame';
import { renderActions, renderUtilRow } from '../brawlerHud';
import { createCampaignStore, type CampaignStorageLike } from '../campaignStorage';
import { renderHubCollection, renderHubDock, renderHubGarage, renderHubGate, renderHubMap, renderHubProto, renderSalvageModal } from '../hubHud';
import { LAB_STORAGE_KEY } from '../labStorage';
import { renderBriefBoard, renderBriefStarPop, renderCampaignStageResult, stageBriefFromCampaign } from '../labHud';

function memoryStorage(initial: Record<string, string> = {}): CampaignStorageLike & { readonly map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

describe('campaignStorage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('memoryOnly (?test=1) never reads or writes global localStorage', () => {
    const getSpy = vi.fn(() => {
      throw new Error('localStorage must not be read in memoryOnly mode');
    });
    const setSpy = vi.fn(() => {
      throw new Error('localStorage must not be written in memoryOnly mode');
    });
    vi.stubGlobal('localStorage', { getItem: getSpy, setItem: setSpy });

    const store = createCampaignStore({ memoryOnly: true });
    expect(store.get().scrap).toBe(0);
    store.update((s) => ({ ...s, scrap: 5 }));
    expect(store.get().scrap).toBe(5);
    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('runs one-time legacy migration from rig0.meta.v1 and rig0.lab.v1 capped at +6 scrap without skipping stages', () => {
    const ls = memoryStorage({
      [META_STORAGE_KEY]: JSON.stringify({ v: 1, overload: 2, parts: [], clears: 1, dailyRuns: 0 }),
      [LAB_STORAGE_KEY]: JSON.stringify({
        v: 1,
        best: {
          'lab-01': [true, false, false],
          'lab-02': [true, false, false],
          'lab-03': [true, false, false],
          'lab-04': [true, false, false],
          'lab-05': [true, false, false],
          'lab-06': [true, false, false],
          'lab-07': [true, false, false],
          'lab-08': [true, false, false],
        },
        shots: [],
        sessions: 2,
      }),
    });

    const store = createCampaignStore({ storage: ls });
    const migrated = store.get();
    expect(migrated.legacyMetaUnlocked).toBe(true);
    expect(migrated.legacyLabMigrated).toBe(true);
    expect(migrated.scrap).toBe(6);
    expect(migrated.prototypes).toContain('rogue_clear');
    expect(migrated.prototypes).toContain('rogue_peak');
    expect(migrated.stages['1-1']).toBeUndefined();
    expect(ls.map.has(CAMPAIGN_STORAGE_KEY)).toBe(true);

    // Second store load keeps migrated save without re-gifting scrap
    const again = createCampaignStore({ storage: ls }).get();
    expect(again.scrap).toBe(6);
  });
});

describe('hubHud + stageBrief + brawlerHud menu', () => {
  it('renders GATE-0 lamps accurately as prototypes are recovered and unlocks rogue dock after 2-5 or legacy meta', () => {
    const fresh = createInitialCampaignSave();
    expect(renderHubGate('zh', fresh).match(/hub-lamp is-off/g) ?? []).toHaveLength(0);
    expect(renderHubMap('en', fresh, CAMPAIGN_STAGES, '1-1')).toContain('Launch 1-1');
    expect(renderHubDock('en', fresh)).toContain('Clear Zone 2 (2-5)');

    const s11 = campaignStageById('1-1')!;
    const after11 = claimSalvage(
      settleStageClear(fresh, s11, { cleared: true, tick: 180, mass: 20, parts: 2, stars: [true, true, false] }).save,
      s11,
      s11.salvagePool![0],
    );
    expect(renderHubGate('zh', after11).match(/hub-lamp is-off/g) ?? []).toHaveLength(1);
    expect(renderHubProto('en', after11)).toContain('Zero Main Frame');

    const withBoss25: CampaignSave = {
      ...after11,
      stages: { ...after11.stages, '2-5': { cleared: true, stars: [true, false, false], salvageClaimed: true } },
    };
    const dockEn = renderHubDock('en', withBoss25);
    expect(dockEn).toContain('data-act="rogue"');
    expect(dockEn).toContain('data-act="daily"');
  });

  it('renders Garage upgrades, deterministic ★1 blueprint welding, and Salvage 3-pick-1 modal', () => {
    const s11 = campaignStageById('1-1')!;
    const cleared11 = settleStageClear(createInitialCampaignSave(), s11, {
      cleared: true,
      tick: 180,
      mass: 20,
      parts: 2,
      stars: [true, true, true],
    }).save;
    const salvageHtml = renderSalvageModal('zh', cleared11, s11, s11.salvagePool!);
    for (const part of s11.salvagePool!) {
      expect(salvageHtml).toContain(`data-act="pickSalvage" data-arg="${part}"`);
    }

    const picked = claimSalvage(cleared11, s11, s11.salvagePool![0]);
    const garageHtml = renderHubGarage('zh', picked);
    expect(garageHtml).toContain(`data-act="upgrade" data-arg="rocket"`);
    expect(garageHtml).toContain(`data-act="weld" data-arg="${s11.salvagePool![1]}"`);
    expect(garageHtml).toContain(MESSAGES.zh.rarity.C);
    expect(garageHtml).not.toContain('<span class="hub-pill">C</span>');
  });

  it('brawlerHud places return-to-hub exclusively inside .pb-menu__panel when hasHub=true', () => {
    const withoutHub = renderUtilRow('en', 'prep', false, true, false, 'normal', false);
    const withHub = renderUtilRow('en', 'prep', false, true, false, 'normal', true);
    expect(withoutHub).not.toContain('data-act="hub"');
    expect(withHub).toContain('data-act="hub"');
    expect(renderActions('zh', 'normal', true)).toContain('data-act="hub"');
    expect(renderActions('zh', 'normal', false)).not.toContain('data-act="hub"');

    // Topbar outside menu panel retains identical 3 icon buttons (lang, mute, menu)
    const outsidePanel = withHub.split('<div class="pb-menu__panel"')[0]!;
    expect(outsidePanel).not.toContain('data-act="hub"');
  });

  it('supports StageBriefView + CampaignStageResult across oilFloor & boss stages with zero Chinese leak in en and zero forbidden terms', () => {
    const s25 = campaignStageById('2-5')!;
    const briefEn = stageBriefFromCampaign('en', s25, 6);
    expect(briefEn.trackMod).toBe('oilFloor');
    const boardHtml = renderBriefBoard('en', briefEn, [true, false, false], true);
    const popHtml = renderBriefStarPop('en', briefEn, [true, false, false], ['ok', 'pending']);
    const resultHtml = renderCampaignStageResult('en', {
      view: 'result',
      stage: s25,
      brief: briefEn,
      best: [true, true, false],
      shot: { judgement: { cleared: true, stars: [true, true, false], tick: 240, mass: 30, parts: 3 }, closest: 0 },
      prev: null,
      fail: null,
      timeline: [],
      overclock: 1.35,
      hasNext: false,
      advice: null,
      settlement: {
        scrapGained: 2,
        prototypeAdded: 'zone_2_boss',
        chassisAdded: null,
        phase1CertifiedNow: true,
        phase2CertifiedNow: false,
        unlockableAdded: null,
      },
    });

    const allEn = [
      boardHtml,
      popHtml,
      resultHtml,
      renderHubGate('en', createInitialCampaignSave()),
      renderHubMap('en', createInitialCampaignSave(), CAMPAIGN_STAGES, nextCampaignStageId(createInitialCampaignSave(), CAMPAIGN_STAGES) ?? ''),
      renderHubGarage('en', createInitialCampaignSave()),
      renderSalvageModal('en', createInitialCampaignSave(), campaignStageById('1-1')!, campaignStageById('1-1')!.salvagePool!),
    ].join('\n');

    expect(allEn).not.toMatch(/[\u4e00-\u9fff]/);
    expect(resultHtml).toContain('PHASE 1 PROVING PASS');
    // Phase 2 pass also renders in en, and the six-zone map is fully translated
    const passEn = renderCampaignStageResult('en', {
      view: 'result',
      stage: campaignStageById('6-5')!,
      brief: stageBriefFromCampaign('en', campaignStageById('6-5')!, 5),
      best: [true, true, true],
      shot: { judgement: { cleared: true, stars: [true, true, true], tick: 240, mass: 30, parts: 4 }, closest: 0 },
      prev: null,
      fail: null,
      timeline: [],
      overclock: 1.35,
      hasNext: false,
      advice: null,
      settlement: {
        scrapGained: 2,
        prototypeAdded: null,
        chassisAdded: null,
        phase1CertifiedNow: false,
        phase2CertifiedNow: true,
        unlockableAdded: 'party_horn',
      },
    });
    expect(passEn).toContain('ENDGAME PROVING PASS');
    expect(passEn).toContain('New part stored');
    expect(passEn).not.toMatch(/[\u4e00-\u9fff]/);
    const allStageNames = CAMPAIGN_STAGES.map((s) => MESSAGES.en.campaign.stages[s.id]?.name ?? '');
    expect(allStageNames.every((n) => n.length > 0)).toBe(true);
    expect(allStageNames.join(' ')).not.toMatch(/\d-\d/);

    const forbidden = /\b(bet|jackpot|casino|gambl\w*|wager|payout|poker chips?|coins?|gold|shop|buy|price|gacha)\b|赌|筹码|赔率|金币|钞票|购买|商店|抽卡|盲盒/i;
    for (const loc of LOCALES) {
      const text = JSON.stringify(MESSAGES[loc].campaign);
      expect(text).not.toMatch(forbidden);
    }
    expect(allEn).not.toMatch(forbidden);
  });

  it('renders Endless Overload 1-5 hub controls when gateBroken and full 27/27 + 30-stage mastery collection', () => {
    const fresh = createInitialCampaignSave();
    const broken: CampaignSave = {
      ...fresh,
      prototypes: [...PROTOTYPE_SOURCES.slice(0, 6)],
      gateBroken: true,
    };
    const brokenMapZh = renderHubMap('zh', broken, CAMPAIGN_STAGES, '1-1', 5, 3);
    expect(brokenMapZh).toContain('data-act="rogue" data-arg="3"');
    expect(brokenMapZh).not.toContain('data-act="play" data-arg="gate-0"');
    expect(brokenMapZh).toContain('data-role="overload-badge"');
    for (let l = 0; l <= 5; l++) {
      expect(brokenMapZh).toContain(`data-act="pickOverload" data-arg="${l}"`);
    }
    expect(brokenMapZh).toContain('data-role="hub-olrule"');
    expect(brokenMapZh).toContain('data-act="daily"');

    // Conveyor stages render 2 star slots; garage stages render 3 star slots
    expect(brokenMapZh).toMatch(/data-arg="1-4"[\s\S]*?<div class="hub-stagebtn__stars">☆☆<\/div>/);
    expect(brokenMapZh).toMatch(/data-arg="1-1"[\s\S]*?<div class="hub-stagebtn__stars">☆☆☆<\/div>/);

    // Mastered save lights up all 3 collection/full-star achievements in both zh and en
    const fullInventory: Partial<Record<PartId, { star: 3; copies: 0 }>> = {};
    for (const id of PART_IDS) fullInventory[id] = { star: 3, copies: 0 };
    const fullStages: Record<string, { cleared: true; stars: readonly [boolean, boolean, boolean]; salvageClaimed: true }> = {};
    for (const st of CAMPAIGN_STAGES) {
      const slots = stageMaxStars(st);
      fullStages[st.id] = { cleared: true, stars: [true, slots >= 2, slots >= 3], salvageClaimed: true };
    }
    const mastered: CampaignSave = { ...broken, inventory: fullInventory, stages: fullStages };
    const colZh = renderHubCollection('zh', mastered, CAMPAIGN_STAGES, false);
    expect(colZh).toContain('已入库 27/27');
    expect(colZh).toContain('★3 满星 27/27');
    expect(colZh).toContain('30 关满星 30/30');
    expect(colZh).toContain('总星 84/84');
    expect(colZh.match(/hub-ach is-done/g) ?? []).toHaveLength(3);

    const garageEn = renderHubGarage('en', mastered, CAMPAIGN_STAGES);
    const dockEn = renderHubDock('en', broken, 5, 4);
    expect(garageEn).toContain('Stored 27/27');
    expect(garageEn).toContain('★3 Max 27/27');
    expect(garageEn).toContain('Full-★ Stages 30/30');
    expect(dockEn).toContain('OVERLOAD 1–5');
    expect(garageEn + dockEn).not.toMatch(/[\u4e00-\u9fff]/);
  });
});
