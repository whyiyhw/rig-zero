import { describe, expect, it } from 'vitest';
import {
  buildCampaignMachine,
  campaignChassisSlots,
  createInitialCampaignSave,
  playCampaignStage,
  STARTER_PARTS,
  type CampaignSave,
  type CampaignStage,
} from '../campaign';
import { CAMPAIGN_STAGES } from '../campaignLevels';
import type { ChassisId, Loadout, PartId, SlotId } from '../clashTypes';
import { LAB_BLUE_MAX, LAB_OVERCLOCKS } from '../lab';
import { PART_SPECS } from '../parts';

const BLUE_OVERCLOCKS = LAB_OVERCLOCKS.filter((oc) => oc <= LAB_BLUE_MAX + 1e-9);
// Fast scan detents across the blue band (`1.00, 1.15, 1.30, 1.40`), plus full sweep if needed
const FAST_BLUE_OCS = [1, 1.1, 1.25, 1.4];

/** Enumerates non-empty valid home-slot (plus 1 overflow slot) loadouts from `pool` on `chassis`. */
function enumerateLoadouts(chassis: ChassisId, pool: readonly PartId[], maxParts = 4): Loadout[] {
  const slots = campaignChassisSlots(chassis);
  const picks: Loadout[] = [];
  const cur: Partial<Record<SlotId, PartId>> = {};

  function place(idx: number, count: number): void {
    if (count > 0) picks.push({ ...cur });
    if (idx >= pool.length || count >= Math.min(maxParts, slots.length)) return;
    const part = pool[idx]!;
    place(idx + 1, count);
    const home = PART_SPECS[part].slot;
    const alt = home === 'back' ? 'ext_rear' : home === 'front' ? 'ext_front' : undefined;
    const targetSlot =
      !cur[home] && slots.includes(home)
        ? home
        : alt && !cur[alt] && slots.includes(alt)
          ? alt
          : slots.find((s) => !cur[s]);
    if (!targetSlot) return;
    cur[targetSlot] = part;
    place(idx + 1, count + 1);
    delete cur[targetSlot];
  }

  place(0, 0);
  return picks;
}

function countClearingBuilds(
  save: CampaignSave,
  stage: CampaignStage,
  chassisList: readonly ChassisId[],
  pool: readonly PartId[],
  useBestStars: boolean,
  cap = 2,
  overclocks: readonly number[] = FAST_BLUE_OCS,
  maxParts = 4,
): { count: number; sample?: { chassis: ChassisId; loadout: Loadout; overclock: number } } {
  let count = 0;
  let sample: { chassis: ChassisId; loadout: Loadout; overclock: number } | undefined;
  const seenLoadouts = new Set<string>();
  for (const chassis of chassisList) {
    const slots = campaignChassisSlots(chassis);
    const starOverrides = useBestStars ? {} : Object.fromEntries(slots.map((s) => [s, 1 as const]));
    const loadouts = enumerateLoadouts(chassis, pool, maxParts);
    for (const loadout of loadouts) {
      const key = `${chassis}:${JSON.stringify(loadout)}`;
      if (seenLoadouts.has(key)) continue;
      for (const overclock of overclocks) {
        const build = buildCampaignMachine(save, chassis, loadout, starOverrides, overclock);
        if (!build) continue;
        const { judgement } = playCampaignStage(stage, build);
        if (judgement.cleared) {
          seenLoadouts.add(key);
          count++;
          sample ??= { chassis, loadout, overclock };
          if (count >= cap) return { count, sample };
          break;
        }
      }
    }
  }
  return { count, sample };
}

/** Collects all distinct part sets reachable after clearing all prior garage stages along every 3-pick-1 branch. */
function reachableInventoriesBefore(stageIndex: number): PartId[][] {
  let branches: PartId[][] = [[...STARTER_PARTS]];
  for (let i = 0; i < stageIndex; i++) {
    const st = CAMPAIGN_STAGES[i]!;
    if (st.mode !== 'garage' || !st.salvagePool) continue;
    const nextMap = new Map<string, PartId[]>();
    for (const inv of branches) {
      for (const pick of st.salvagePool) {
        const next = inv.includes(pick) ? inv : [...inv, pick];
        const sorted = [...next].sort();
        nextMap.set(sorted.join(','), sorted);
      }
    }
    branches = [...nextMap.values()];
  }
  return branches;
}

describe('campaign Zone 1-2 two-way solver balance gates', () => {
  it('lower bound (anti-softlock): every garage stage clears at pure ★1 along ALL 3-pick-1 salvage branches', () => {
    const baseSave = createInitialCampaignSave();
    for (let i = 0; i < CAMPAIGN_STAGES.length; i++) {
      const stage = CAMPAIGN_STAGES[i]!;
      if (stage.mode !== 'garage') continue;
      const unlockedChassis: ChassisId[] =
        i > CAMPAIGN_STAGES.findIndex((s) => s.id === '2-1') ? ['crawler', 'standard'] : ['standard'];
      const branches = reachableInventoriesBefore(i);
      for (const branchParts of branches) {
        let save: CampaignSave = { ...baseSave, chassis: unlockedChassis };
        for (const p of branchParts) {
          save = { ...save, inventory: { ...save.inventory, [p]: { star: 1, copies: 0 } } };
        }
        const needCount = stage.order === 5 || stage.id === '2-1' ? 1 : 2;
        const maxParts = unlockedChassis[0] === 'crawler' ? 5 : 4;
        let res = countClearingBuilds(save, stage, unlockedChassis, branchParts, false, needCount, FAST_BLUE_OCS, maxParts);
        if (res.count < needCount) {
          res = countClearingBuilds(save, stage, unlockedChassis, branchParts, false, needCount, BLUE_OVERCLOCKS, maxParts);
        }
        expect(
          res.count,
          `Stage ${stage.id} softlocked for pure-★1 branch [${branchParts.join(',')}] on [${unlockedChassis.join(',')}]`,
        ).toBeGreaterThanOrEqual(needCount);
      }
    }
  });

  it('conveyor trials (1-4, 2-4): each has at least 2 distinct clearing pick paths', () => {
    const save = createInitialCampaignSave();
    for (const stage of CAMPAIGN_STAGES.filter((s) => s.mode === 'conveyor')) {
      const [o1, o2] = stage.conveyorOffers!;
      let clearPaths = 0;
      for (const p1 of o1) {
        for (const p2 of o2) {
          if (p1 === p2) continue;
          const slots = campaignChassisSlots('standard');
          const clean: Loadout = {};
          clean[slots.includes(PART_SPECS[p1].slot) ? PART_SPECS[p1].slot : slots[0]!] = p1;
          const secondPref = PART_SPECS[p2].slot;
          const secondSlot = slots.includes(secondPref) && !clean[secondPref] ? secondPref : slots.find((s) => !clean[s])!;
          clean[secondSlot] = p2;
          const cleared = BLUE_OVERCLOCKS.some((oc) => {
            const build = buildCampaignMachine(save, 'standard', clean, {}, oc, { allowUnownedParts: true })!;
            return playCampaignStage(stage, build).judgement.cleared;
          });
          if (cleared) clearPaths++;
        }
      }
      expect(clearPaths, `Conveyor trial ${stage.id} needs >=2 winning pick combinations`).toBeGreaterThanOrEqual(2);
    }
  });

  it('upper bound (anti-steamroll): starter 4 parts at ★2 on standard chassis can clear at most 1 Zone 2 garage stage', () => {
    let save = createInitialCampaignSave();
    for (const p of STARTER_PARTS) {
      save = { ...save, inventory: { ...save.inventory, [p]: { star: 2, copies: 0 } } };
    }
    const z2Garage = CAMPAIGN_STAGES.filter((s) => s.zone === 2 && s.mode === 'garage');
    const clearedIds: string[] = [];
    for (const stage of z2Garage) {
      const res = countClearingBuilds(save, stage, ['standard'], STARTER_PARTS, true, 1, BLUE_OVERCLOCKS);
      if (res.count > 0) clearedIds.push(`${stage.id}(${JSON.stringify(res.sample)})`);
    }
    expect(clearedIds.length, `Starter-4 ★2 standard steamrolled Zone 2: ${clearedIds.join(', ')}`).toBeLessThanOrEqual(1);
  });

  it('every bonus star on Zones 1-2 is reachable with unlocked Zone 1-2 parts', () => {
    let save = createInitialCampaignSave();
    save = { ...save, chassis: ['standard', 'crawler'] };
    const fullZ2Pool: PartId[] = [
      ...STARTER_PARTS,
      'firework',
      'inflatable_hammer',
      'wedge',
      'gas_canister',
      'twin_turbo',
      'oil_sprayer',
      'mini_welder',
      'buzzsaw',
    ];
    for (const p of fullZ2Pool) {
      save = { ...save, inventory: { ...save.inventory, [p]: { star: 1, copies: 0 } } };
    }
    for (const stage of CAMPAIGN_STAGES) {
      if (stage.mode === 'conveyor') {
        const [o1, o2] = stage.conveyorOffers!;
        for (let idx = 0; idx < stage.stars.length; idx++) {
          let hit = false;
          for (const p1 of o1) {
            for (const p2 of o2) {
              if (p1 === p2) continue;
              const slots = campaignChassisSlots('standard');
              const clean: Loadout = {};
              clean[slots.includes(PART_SPECS[p1].slot) ? PART_SPECS[p1].slot : slots[0]!] = p1;
              const secondPref = PART_SPECS[p2].slot;
              const secondSlot = slots.includes(secondPref) && !clean[secondPref] ? secondPref : slots.find((s) => !clean[s])!;
              clean[secondSlot] = p2;
              for (const oc of FAST_BLUE_OCS) {
                const build = buildCampaignMachine(save, 'standard', clean, {}, oc, { allowUnownedParts: true })!;
                if (playCampaignStage(stage, build).judgement.stars[idx + 1]) {
                  hit = true;
                  break;
                }
              }
              if (hit) break;
            }
            if (hit) break;
          }
          expect(hit, `Conveyor stage ${stage.id} star ${idx + 2} unreachable`).toBe(true);
        }
        continue;
      }
      const chassisPool: ChassisId[] = stage.zone === 2 && stage.order > 1 ? ['crawler', 'standard'] : ['standard'];
      for (let idx = 0; idx < stage.stars.length; idx++) {
        let hit = false;
        for (const ch of chassisPool) {
          const loadouts = enumerateLoadouts(ch, fullZ2Pool, ch === 'crawler' ? 5 : 4);
          for (const lo of loadouts) {
            for (const oc of BLUE_OVERCLOCKS) {
              const build = buildCampaignMachine(save, ch, lo, {}, oc)!;
              if (playCampaignStage(stage, build).judgement.stars[idx + 1]) {
                hit = true;
                break;
              }
            }
            if (hit) break;
          }
          if (hit) break;
        }
        expect(hit, `Stage ${stage.id} star ${idx + 2} unreachable`).toBe(true);
      }
    }
  });

  it('core boss (2-5) never suffers upgrade punishment when owned parts upgrade to ★2/★3', () => {
    const boss25 = CAMPAIGN_STAGES.find((s) => s.id === '2-5')!;
    let save = createInitialCampaignSave();
    save = { ...save, chassis: ['standard', 'crawler'] };
    const pool: PartId[] = [...STARTER_PARTS, 'firework', 'wedge', 'gas_canister', 'twin_turbo', 'buzzsaw', 'mini_welder'];
    for (const p of pool) {
      save = { ...save, inventory: { ...save.inventory, [p]: { star: 3, copies: 0 } } };
    }
    const res = countClearingBuilds(save, boss25, ['standard', 'crawler'], pool, true, 1, FAST_BLUE_OCS, 4);
    expect(res.count, 'Stage 2-5 has zero clears when parts are upgraded to ★3').toBeGreaterThanOrEqual(1);
  });
});
