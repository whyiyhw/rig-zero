import { describe, expect, it } from 'vitest';
import {
  buildCampaignMachine,
  campaignChassisSlots,
  createInitialCampaignSave,
  judgeGateFinale,
  playCampaignStage,
  runGateFinale,
  STARTER_PARTS,
  type CampaignSave,
  type CampaignStage,
} from '../campaign';
import { CAMPAIGN_STAGES, GATE_STAGE } from '../campaignLevels';
import { BASE_PART_IDS, UNLOCKABLE_PART_IDS, type ChassisId, type Loadout, type PartId, type SlotId } from '../clashTypes';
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

/** Smallest overclock fallback that still counts as fair (5 detents = 0.25 of knob travel). */
const CONVEYOR_FAIR_BAND = 5;

/** Longest run of consecutive detents (0.05 step) inside an ascending list of clearing overclocks. */
function longestDetentRun(ocs: readonly number[]): number {
  let best = 0;
  let lo = 0;
  for (let i = 0; i < ocs.length; i++) {
    if (i > 0 && ocs[i]! - ocs[i - 1]! > 0.0501) lo = i;
    best = Math.max(best, i - lo + 1);
  }
  return best;
}

/**
 * Conveyor fairness, two properties: (1) the trial keeps >=2 distinct blue-zone pick paths, and
 * (2) a round-1 card pick can never dead-end it — each first pick has some second pick whose best
 * standard-chassis clearing band (any placement, full detent sweep) spans >= CONVEYOR_FAIR_BAND
 * detents. Property 2 is the human-facing guard the plain "solvable" check misses: a solver can
 * clear a stage on a single 1-detent miracle while every natural pick loses.
 */
function assertConveyorFair(stage: CampaignStage): void {
  const save = createInitialCampaignSave();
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
  for (const p1 of o1) {
    let bestBand = 0;
    for (const p2 of o2) {
      if (p1 === p2 || bestBand >= CONVEYOR_FAIR_BAND) continue;
      for (const loadout of enumerateLoadouts('standard', [p1, p2], 2)) {
        const clears = LAB_OVERCLOCKS.filter((oc) => {
          const build = buildCampaignMachine(save, 'standard', loadout, {}, oc, { allowUnownedParts: true });
          return build !== null && playCampaignStage(stage, build).judgement.cleared;
        });
        bestBand = Math.max(bestBand, longestDetentRun(clears));
        if (bestBand >= CONVEYOR_FAIR_BAND) break;
      }
    }
    expect(
      bestBand,
      `Conveyor trial ${stage.id}: first pick ${p1} dead-ends the trial (best fallback band ${bestBand} detents, want >=${CONVEYOR_FAIR_BAND})`,
    ).toBeGreaterThanOrEqual(CONVEYOR_FAIR_BAND);
  }
}

describe('campaign Zone 1-2 two-way solver balance gates', () => {
  it('lower bound (anti-softlock): every garage stage clears at pure ★1 along ALL 3-pick-1 salvage branches', () => {
    const baseSave = createInitialCampaignSave();
    for (let i = 0; i < CAMPAIGN_STAGES.length; i++) {
      const stage = CAMPAIGN_STAGES[i]!;
      if (stage.zone > 2 || stage.mode !== 'garage') continue;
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

  it('conveyor trials (1-4, 2-4): >=2 blue pick paths and every first pick keeps a wide fallback', () => {
    for (const stage of CAMPAIGN_STAGES.filter((s) => s.zone <= 2 && s.mode === 'conveyor')) {
      assertConveyorFair(stage);
    }
  }, 300_000);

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
      if (stage.zone > 2) continue;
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

/**
 * Lazily walks every exact-`maxParts` loadout of `chassis` assembled from `pool`, home slot first then
 * the overflow slot. A generator keeps the blast radius small: the caller stops at the first answers it needs.
 */
function* exactFillLoadouts(chassis: ChassisId, pool: readonly PartId[], maxParts: number): Generator<Loadout> {
  const slots = campaignChassisSlots(chassis);
  const want = Math.min(maxParts, slots.length);
  function* walk(start: number, picked: PartId[]): Generator<Loadout> {
    if (picked.length === want) {
      const cur: Partial<Record<SlotId, PartId>> = {};
      for (const part of picked) {
        const home = PART_SPECS[part].slot;
        const alt = home === 'back' ? 'ext_rear' : home === 'front' ? 'ext_front' : undefined;
        const target =
          !cur[home] && slots.includes(home)
            ? home
            : alt && !cur[alt] && slots.includes(alt)
              ? alt
              : slots.find((s) => !cur[s]);
        if (!target) return;
        cur[target] = part;
      }
      yield { ...cur };
      return;
    }
    for (let i = start; i < pool.length; i++) yield* walk(i + 1, [...picked, pool[i]!]);
  }
  yield* walk(0, []);
}

/** Chassis unlocked by the time the player stands at stage index `idx` (its own reward excluded). */
function chassisUnlockedBefore(idx: number): ChassisId[] {
  const out: ChassisId[] = ['standard'];
  for (let i = 0; i < idx; i++) {
    const reward = CAMPAIGN_STAGES[i]!.chassisReward;
    if (reward && !out.includes(reward)) out.push(reward);
  }
  return out;
}

/**
 * Worst-case 3-pick-1 branch: every earlier garage stage takes its LAST salvage option and never
 * welds a blueprint, plus every unlockable reward already handed out. All ★1.
 */
function worstBranchKit(idx: number): PartId[] {
  const pool: PartId[] = [...STARTER_PARTS];
  for (let i = 0; i < idx; i++) {
    const st = CAMPAIGN_STAGES[i]!;
    if (st.mode === 'garage' && st.salvagePool) {
      const pick = st.salvagePool[st.salvagePool.length - 1]!;
      if (!pool.includes(pick)) pool.push(pick);
    }
    const reward = st.unlockableReward;
    if (reward && !pool.includes(reward)) pool.push(reward);
  }
  return pool;
}

describe('campaign Zone 3-6 two-way solver balance gates', () => {
  const ALL_UNLOCKABLE: PartId[] = [...UNLOCKABLE_PART_IDS];

  it('lower bound (anti-softlock): worst ★1 salvage branch clears every Zone 3-6 garage stage', () => {
    const baseSave = createInitialCampaignSave();
    for (let i = 0; i < CAMPAIGN_STAGES.length; i++) {
      const stage = CAMPAIGN_STAGES[i]!;
      if (stage.zone < 3 || stage.mode !== 'garage') continue;
      const kit = worstBranchKit(i);
      const chassisPool = chassisUnlockedBefore(i);
      let save: CampaignSave = { ...baseSave, chassis: chassisPool, inventory: {} };
      for (const p of kit) save = { ...save, inventory: { ...save.inventory, [p]: { star: 1, copies: 0 } } };

      // Bosses may demand every slot; regular stages must leave the player at least two answers.
      const need = stage.order === 5 ? 1 : 2;
      let clears = 0;
      outer: for (const ch of chassisPool) {
        const maxParts = ch === 'crawler' ? 5 : 4;
        for (const lo of exactFillLoadouts(ch, kit, maxParts)) {
          for (const oc of BLUE_OVERCLOCKS) {
            const build = buildCampaignMachine(save, ch, lo, {}, oc);
            if (!build) continue;
            if (playCampaignStage(stage, build).judgement.cleared) {
              clears++;
              if (clears >= need) break outer;
              break;
            }
          }
        }
      }
      expect(clears, `Stage ${stage.id} softlocked on the worst ★1 kit [${kit.join(',')}]`).toBeGreaterThanOrEqual(need);
    }
  });

  it('upper bound (anti-steamroll): starter 4 parts at ★2 on standard cannot clear Zone 3-6', () => {
    let save = createInitialCampaignSave();
    for (const p of STARTER_PARTS) save = { ...save, inventory: { ...save.inventory, [p]: { star: 2, copies: 0 } } };
    const cleared: string[] = [];
    for (const stage of CAMPAIGN_STAGES) {
      if (stage.zone < 3 || stage.mode !== 'garage') continue;
      const res = countClearingBuilds(save, stage, ['standard'], STARTER_PARTS, true, 1, BLUE_OVERCLOCKS);
      if (res.count > 0) cleared.push(stage.id);
    }
    // Zone 3-6 is 16 garage stages; a ★2 starter set is allowed to sneak through a couple of the
    // lightest openers, but it must never carry the zone (that is the upgrade path's job).
    expect(cleared.length, `Starter-4 ★2 steamrolled Zone 3-6: ${cleared.join(', ')}`).toBeLessThanOrEqual(3);
  });

  it('conveyor trials (3-4/4-4/5-4/6-4): >=2 blue pick paths and every first pick keeps a wide fallback', () => {
    for (const stage of CAMPAIGN_STAGES.filter((s) => s.zone >= 3 && s.mode === 'conveyor')) {
      assertConveyorFair(stage);
    }
  }, 300_000);

  it('every bonus star on Zones 3-6 is reachable with the parts the zone hands out', () => {
    // Generous kit: anything the player can own by that stage at ★1 (either 3-pick-1 branch).
    let save = createInitialCampaignSave();
    save = { ...save, chassis: ['standard', 'crawler', 'feather'] };
    const allPool: PartId[] = [...BASE_PART_IDS, ...ALL_UNLOCKABLE];
    for (const p of allPool) save = { ...save, inventory: { ...save.inventory, [p]: { star: 1, copies: 0 } } };
    for (const stage of CAMPAIGN_STAGES) {
      if (stage.zone < 3) continue;
      for (let idx = 0; idx < stage.stars.length; idx++) {
        let hit = false;
        if (stage.mode === 'conveyor') {
          const [o1, o2] = stage.conveyorOffers!;
          for (const p1 of o1) {
            for (const p2 of o2) {
              if (p1 === p2 || hit) continue;
              const slots = campaignChassisSlots('standard');
              const clean: Loadout = {};
              clean[slots.includes(PART_SPECS[p1].slot) ? PART_SPECS[p1].slot : slots[0]!] = p1;
              const secondPref = PART_SPECS[p2].slot;
              const secondSlot = slots.includes(secondPref) && !clean[secondPref] ? secondPref : slots.find((s) => !clean[s])!;
              clean[secondSlot] = p2;
              hit ||= BLUE_OVERCLOCKS.some((oc) => {
                const build = buildCampaignMachine(save, 'standard', clean, {}, oc, { allowUnownedParts: true })!;
                return playCampaignStage(stage, build).judgement.stars[idx + 1];
              });
            }
            if (hit) break;
          }
        } else {
          const chassisPool: ChassisId[] = ['standard', 'crawler', 'feather'];
          for (const ch of chassisPool) {
            for (const lo of exactFillLoadouts(ch, allPool, ch === 'crawler' ? 5 : 4)) {
              for (const oc of BLUE_OVERCLOCKS) {
                const build = buildCampaignMachine(save, ch, lo, {}, oc);
                if (!build) continue;
                if (playCampaignStage(stage, build).judgement.stars[idx + 1]) {
                  hit = true;
                  break;
                }
              }
              if (hit) break;
            }
            if (hit) break;
          }
        }
        expect(hit, `Stage ${stage.id} star ${idx + 2} unreachable`).toBe(true);
      }
    }
  }, 120_000);
});

describe('GATE-0 finale balance gate', () => {
  /** The bruiser every six-zone player can field: all six slots, ★3. */
  const MAX_KIT: Loadout = {
    front: 'buzzsaw',
    ext_front: 'bumper_pad',
    core: 'crown_beacon',
    top: 'mini_welder',
    back: 'gas_canister',
    ext_rear: 'jet_skates',
  };

  function saveWith(parts: readonly PartId[], star: 1 | 2 | 3, chassis: ChassisId[]): CampaignSave {
    const inventory: Record<string, { star: 1 | 2 | 3; copies: 0 }> = {};
    for (const part of parts) inventory[part] = { star, copies: 0 };
    return { ...createInitialCampaignSave(), chassis, inventory };
  }

  it('a fully upgraded build breaks the gate at the red-zone detents', () => {
    const maxSave = saveWith([...BASE_PART_IDS, ...UNLOCKABLE_PART_IDS], 3, ['standard', 'crawler', 'feather']);
    for (const overclock of [2.05, 2.15]) {
      const build = buildCampaignMachine(maxSave, 'crawler', MAX_KIT, {}, overclock)!;
      const finale = runGateFinale(GATE_STAGE, build);
      const verdict = judgeGateFinale(GATE_STAGE, build, finale.phases);
      expect(verdict.cleared, `maxed build must break GATE-0 at ×${overclock}`).toBe(true);
    }
  }, 180_000);

  it('the starter set cannot carry the finale, and the door refuses a blue-zone launch', () => {
    const starterSave = saveWith(STARTER_PARTS, 2, ['standard']);
    const starterKit: Loadout = { front: 'anvil', top: 'spring', back: 'rocket', core: 'duck_head' };
    for (const overclock of [2.05, 2.15]) {
      const build = buildCampaignMachine(starterSave, 'standard', starterKit, {}, overclock)!;
      const finale = runGateFinale(GATE_STAGE, build);
      expect(judgeGateFinale(GATE_STAGE, build, finale.phases).cleared, `starter ★2 must not break GATE-0 at ×${overclock}`).toBe(false);
    }
    // Even a maxed machine is refused by the door below the red zone — that promise is the whole point.
    const maxSave = saveWith([...BASE_PART_IDS, ...UNLOCKABLE_PART_IDS], 3, ['standard', 'crawler', 'feather']);
    const blue = buildCampaignMachine(maxSave, 'crawler', MAX_KIT, {}, LAB_BLUE_MAX)!;
    expect(runGateFinale(GATE_STAGE, blue).phases[1].cleared, 'door must refuse a sub-red-zone launch').toBe(false);
  }, 180_000);
});
