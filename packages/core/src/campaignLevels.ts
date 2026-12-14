/**
 * RIG-0 Breakout Campaign stages & zone table:
 * - Phase 1 ships Zones 1-2 (10 bespoke stages: 3 garage + 1 conveyor trial + 1 zone boss per zone).
 * - Zones 3-6 metadata is declared for the unified hub preview (Phase 2).
 *
 * Every Zone 1-2 stage is verified by `campaign.balance.test.ts` (two-way solver bounds:
 * any ★1 salvage path clears every stage, and starter 4 parts at ★2 on standard chassis cannot
 * steamroll Zone 2).
 */
import type { CampaignStage, CampaignZoneSpec } from './campaign';
import { makeBuild } from './parts';

export const CAMPAIGN_ZONES: readonly CampaignZoneSpec[] = [
  { zone: 1, prototypeSource: 'zone_1_boss', availableInPhase1: true },
  { zone: 2, trackMod: 'oilFloor', prototypeSource: 'zone_2_boss', availableInPhase1: true },
  { zone: 3, trackMod: 'redHeat', prototypeSource: 'zone_3_boss', availableInPhase1: false },
  { zone: 4, trackMod: 'shortTrack', prototypeSource: 'zone_4_boss', availableInPhase1: false },
  { zone: 5, trackMod: 'fastClock', prototypeSource: 'zone_5_boss', availableInPhase1: false },
  { zone: 6, availableInPhase1: false },
];

export const CAMPAIGN_STAGES: readonly CampaignStage[] = [
  // ---- Zone 1: Rusty Proving Lot (standard rail, introduces firework / inflatable_hammer / wedge / gas_canister) ----
  {
    id: '1-1',
    zone: 1,
    order: 1,
    mode: 'garage',
    enemyName: '@YARD_DUCK',
    target: makeBuild({ back: 'firework', top: 'inflatable_hammer' }),
    win: 'out',
    seed: 301,
    stars: [
      { kind: 'maxParts', n: 2 },
      { kind: 'maxTick', tick: 420 },
    ],
    salvagePool: ['firework', 'inflatable_hammer', 'wedge'],
    firstClearScrap: 2,
    prototypeReward: 'stage_1_1',
  },
  {
    id: '1-2',
    zone: 1,
    order: 2,
    mode: 'garage',
    enemyName: '@SCOOP_HAULER',
    target: makeBuild({ front: 'wedge', back: 'firework', top: 'duck_head' }, { chassis: 'crawler', overclock: 1.05 }),
    win: 'out',
    seed: 302,
    stars: [
      { kind: 'maxTick', tick: 420 },
      { kind: 'maxMass', kg: 48 },
    ],
    salvagePool: ['wedge', 'firework', 'inflatable_hammer'],
    firstClearScrap: 1,
  },
  {
    id: '1-3',
    zone: 1,
    order: 3,
    mode: 'garage',
    enemyName: '@GAS_PRESSURE',
    target: makeBuild({ front: 'wedge', back: 'gas_canister', top: 'duck_head' }, { chassis: 'standard', overclock: 1.0 }),
    win: 'out',
    seed: 303,
    stars: [
      { kind: 'maxTick', tick: 460 },
      { kind: 'maxParts', n: 3 },
    ],
    salvagePool: ['gas_canister', 'wedge', 'inflatable_hammer'],
    firstClearScrap: 1,
  },
  {
    id: '1-4',
    zone: 1,
    order: 4,
    mode: 'conveyor',
    enemyName: '@BELT_SCOUT',
    target: makeBuild({ front: 'wedge', back: 'rocket', top: 'duck_head' }, { chassis: 'crawler', overclock: 1.05 }),
    win: 'out',
    seed: 304,
    stars: [{ kind: 'maxTick', tick: 480 }],
    conveyorOffers: [
      ['wedge', 'anvil', 'spring'],
      ['gas_canister', 'rocket', 'firework'],
    ],
    showcasePart: 'gas_canister',
    firstClearScrap: 2,
  },
  {
    id: '1-5',
    zone: 1,
    order: 5,
    mode: 'garage',
    enemyName: '@FOREMAN_BULL',
    target: makeBuild(
      { front: 'anvil', back: 'gas_canister', top: 'duck_head' },
      { chassis: 'standard', overclock: 1.0 },
    ),
    win: 'out',
    seed: 305,
    stars: [
      { kind: 'maxTick', tick: 520 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['gas_canister', 'wedge', 'firework'],
    firstClearScrap: 1,
    prototypeReward: 'zone_1_boss',
  },

  // ---- Zone 2: Oil Slick Ramp (oilFloor, unlocks crawler on 2-1, introduces twin_turbo / oil_sprayer / mini_welder / buzzsaw) ----
  {
    id: '2-1',
    zone: 2,
    order: 1,
    mode: 'garage',
    enemyName: '@SLICK_DRIFTER',
    target: makeBuild({ front: 'anvil', back: 'gas_canister', top: 'mini_welder' }, { chassis: 'standard', overclock: 1.15 }),
    win: 'out',
    seed: 401,
    trackMod: 'oilFloor',
    stars: [
      { kind: 'maxTick', tick: 560 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['twin_turbo', 'oil_sprayer', 'mini_welder'],
    firstClearScrap: 1,
    chassisReward: 'crawler',
  },
  {
    id: '2-2',
    zone: 2,
    order: 2,
    mode: 'garage',
    enemyName: '@CRAWLER_OILER',
    target: makeBuild(
      { front: 'oil_sprayer', back: 'gas_canister', top: 'mini_welder', ext_front: 'anvil' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 402,
    trackMod: 'oilFloor',
    stars: [
      { kind: 'maxTick', tick: 540 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['oil_sprayer', 'mini_welder', 'twin_turbo'],
    firstClearScrap: 1,
  },
  {
    id: '2-3',
    zone: 2,
    order: 3,
    mode: 'garage',
    enemyName: '@TURBO_RIPPER',
    target: makeBuild(
      { front: 'buzzsaw', back: 'twin_turbo', top: 'duck_head', ext_rear: 'rocket' },
      { chassis: 'crawler', overclock: 1.2 },
    ),
    win: 'out',
    seed: 403,
    trackMod: 'oilFloor',
    stars: [
      { kind: 'maxTick', tick: 560 },
      { kind: 'maxMass', kg: 75 },
    ],
    salvagePool: ['buzzsaw', 'twin_turbo', 'oil_sprayer'],
    firstClearScrap: 1,
  },
  {
    id: '2-4',
    zone: 2,
    order: 4,
    mode: 'conveyor',
    enemyName: '@SLICK_TESTER',
    target: makeBuild({ front: 'anvil', back: 'twin_turbo', top: 'mini_welder' }, { chassis: 'standard', overclock: 1.1 }),
    win: 'out',
    seed: 404,
    trackMod: 'oilFloor',
    stars: [{ kind: 'maxTick', tick: 540 }],
    conveyorOffers: [
      ['buzzsaw', 'oil_sprayer', 'wedge'],
      ['rocket', 'gas_canister', 'twin_turbo'],
    ],
    showcasePart: 'buzzsaw',
    firstClearScrap: 2,
  },
  {
    id: '2-5',
    zone: 2,
    order: 5,
    mode: 'garage',
    enemyName: '@ORE_KING',
    target: makeBuild(
      { front: 'buzzsaw', back: 'gas_canister', top: 'mini_welder', ext_front: 'oil_sprayer' },
      { chassis: 'crawler', overclock: 1.1 },
    ),
    win: 'out',
    seed: 405,
    trackMod: 'oilFloor',
    stars: [
      { kind: 'maxTick', tick: 560 },
      { kind: 'maxMass', kg: 74 },
    ],
    salvagePool: ['buzzsaw', 'mini_welder', 'oil_sprayer'],
    firstClearScrap: 1,
    prototypeReward: 'zone_2_boss',
    certifiesPhase1: true,
  },
];

export function campaignStageById(id: string): CampaignStage | undefined {
  return CAMPAIGN_STAGES.find((s) => s.id === id);
}
