/**
 * RIG-0 Breakout Campaign stages & zone table: 6 zones x 5 stages = 30 bespoke stages.
 * - Zones 1-2 (Phase 1): standard rail then `oilFloor`; unlock `crawler` on 2-1.
 * - Zones 3-6 (Phase 2): `redHeat` / `shortTrack` / `fastClock` then a rotating mix; unlock `feather`
 *   on 3-1 and hand out the unlockable parts across 6-1..6-3.
 * Every zone is 3 garage stages + 1 conveyor trial + 1 zone boss, and every stage is verified by
 * `campaign.balance.test.ts` (two-way solver bounds: the worst ★1 salvage branch still clears, and
 * starter 4 parts at ★2 on standard cannot carry a zone; each conveyor first pick keeps a
 * >=5-detent overclock fallback on standard so a round-1 card pick can never dead-end the trial).
 */
import type { CampaignStage, CampaignZoneSpec } from './campaign';
import { makeBuild } from './parts';

export const CAMPAIGN_ZONES: readonly CampaignZoneSpec[] = [
  { zone: 1, prototypeSource: 'zone_1_boss', available: true },
  { zone: 2, trackMod: 'oilFloor', prototypeSource: 'zone_2_boss', available: true },
  { zone: 3, trackMod: 'redHeat', prototypeSource: 'zone_3_boss', available: true },
  { zone: 4, trackMod: 'shortTrack', prototypeSource: 'zone_4_boss', available: true },
  { zone: 5, trackMod: 'fastClock', prototypeSource: 'zone_5_boss', available: true },
  { zone: 6, available: true },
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
    // Fairness contract: every first pick keeps a >=5-detent clearing fallback on standard
    // (wedge->rocket 25, twin_turbo->spring 11, inflatable_hammer->rocket 24). The old row dead-
    // ended buzzsaw and oil_sprayer outright; buzzsaw now rides as the round-2 showcase precision pick.
    conveyorOffers: [
      ['wedge', 'twin_turbo', 'inflatable_hammer'],
      ['rocket', 'spring', 'buzzsaw'],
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

  // ---- Zone 3: Arc Yard (redHeat, unlocks feather on 3-1, introduces magnet / scream_chicken / nitro_brake / reflect_mirror) ----
  {
    id: '3-1',
    zone: 3,
    order: 1,
    mode: 'garage',
    enemyName: '@ARC_HANDLER',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'magnet', top: 'mini_welder', back: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.2 },
    ),
    win: 'out',
    seed: 501,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 560 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['magnet', 'scream_chicken', 'nitro_brake'],
    firstClearScrap: 1,
    chassisReward: 'feather',
  },
  {
    id: '3-2',
    zone: 3,
    order: 2,
    mode: 'garage',
    enemyName: '@VOLT_SKATER',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'magnet', top: 'scream_chicken', back: 'gas_canister' },
      { chassis: 'crawler', overclock: 1.25 },
    ),
    win: 'out',
    seed: 502,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 520 },
      { kind: 'maxMass', kg: 55 },
    ],
    salvagePool: ['reflect_mirror', 'scream_chicken', 'nitro_brake'],
    firstClearScrap: 1,
  },
  {
    id: '3-3',
    zone: 3,
    order: 3,
    mode: 'garage',
    enemyName: '@SPARK_RIG',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'reflect_mirror', top: 'mini_welder', back: 'twin_turbo', ext_rear: 'magnet' },
      { chassis: 'crawler', overclock: 1.25 },
    ),
    win: 'out',
    seed: 503,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 600 },
      { kind: 'maxMass', kg: 80 },
    ],
    salvagePool: ['magnet', 'reflect_mirror', 'scream_chicken'],
    firstClearScrap: 1,
  },
  {
    id: '3-4',
    zone: 3,
    order: 4,
    mode: 'conveyor',
    enemyName: '@ARC_SPARKS',
    target: makeBuild({ front: 'wedge', core: 'magnet', top: 'duck_head', back: 'twin_turbo' }, { chassis: 'standard', overclock: 1.05 }),
    win: 'out',
    seed: 504,
    trackMod: 'redHeat',
    stars: [{ kind: 'maxTick', tick: 520 }],
    // Fairness contract: magnet's old row left it one red-zone detent from ever winning; pairing
    // it with gas_canister opens the full 32-detent band. reflect_mirror stays as the showcase.
    conveyorOffers: [
      ['magnet', 'wedge', 'rocket'],
      ['gas_canister', 'nitro_brake', 'reflect_mirror'],
    ],
    showcasePart: 'reflect_mirror',
    firstClearScrap: 2,
  },
  {
    id: '3-5',
    zone: 3,
    order: 5,
    mode: 'garage',
    enemyName: '@ARC_WARDEN',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'reflect_mirror', top: 'mini_welder', back: 'gas_canister', ext_rear: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 505,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 620 },
      { kind: 'maxMass', kg: 72 },
    ],
    salvagePool: ['magnet', 'reflect_mirror', 'scream_chicken'],
    firstClearScrap: 1,
    prototypeReward: 'zone_3_boss',
  },

  // ---- Zone 4: Magnet Bridge Gap (shortTrack, introduces microwave_core / toaster_eject / mag_thief / suction_grapple) ----
  {
    id: '4-1',
    zone: 4,
    order: 1,
    mode: 'garage',
    enemyName: '@RAIL_SPLICER',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'microwave_core', top: 'toaster_eject', back: 'gas_canister', ext_rear: 'mini_welder' },
      { chassis: 'crawler', overclock: 1.25 },
    ),
    win: 'out',
    seed: 601,
    trackMod: 'shortTrack',
    stars: [
      { kind: 'maxTick', tick: 500 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['microwave_core', 'toaster_eject', 'mag_thief'],
    firstClearScrap: 1,
  },
  {
    id: '4-2',
    zone: 4,
    order: 2,
    mode: 'garage',
    enemyName: '@CLAW_FITTER',
    target: makeBuild(
      { front: 'suction_grapple', ext_front: 'anvil', core: 'microwave_core', top: 'duck_head', back: 'gas_canister', ext_rear: 'mag_thief' },
      { chassis: 'crawler', overclock: 1.35 },
    ),
    win: 'out',
    seed: 602,
    trackMod: 'shortTrack',
    stars: [
      { kind: 'maxTick', tick: 520 },
      { kind: 'maxMass', kg: 80 },
    ],
    salvagePool: ['mag_thief', 'suction_grapple', 'microwave_core'],
    firstClearScrap: 1,
  },
  {
    id: '4-3',
    zone: 4,
    order: 3,
    mode: 'garage',
    enemyName: '@TOASTER_WARDEN',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'mag_thief', top: 'toaster_eject', back: 'gas_canister', ext_rear: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.35 },
    ),
    win: 'out',
    seed: 603,
    trackMod: 'shortTrack',
    stars: [
      { kind: 'maxTick', tick: 540 },
      { kind: 'maxMass', kg: 85 },
    ],
    salvagePool: ['suction_grapple', 'toaster_eject', 'mag_thief'],
    firstClearScrap: 1,
  },
  {
    id: '4-4',
    zone: 4,
    order: 4,
    mode: 'conveyor',
    enemyName: '@GAP_RUNNER',
    target: makeBuild(
      { front: 'anvil', core: 'microwave_core', top: 'toaster_eject', back: 'gas_canister' },
      { chassis: 'standard', overclock: 1.1 },
    ),
    win: 'out',
    seed: 604,
    trackMod: 'shortTrack',
    stars: [{ kind: 'maxTick', tick: 500 }],
    conveyorOffers: [
      ['microwave_core', 'rocket', 'wedge'],
      ['suction_grapple', 'toaster_eject', 'mag_thief'],
    ],
    showcasePart: 'suction_grapple',
    firstClearScrap: 2,
  },
  {
    id: '4-5',
    zone: 4,
    order: 5,
    mode: 'garage',
    enemyName: '@BRIDGE_TYRANT',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'mag_thief', top: 'toaster_eject', back: 'gas_canister', ext_rear: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 605,
    trackMod: 'shortTrack',
    stars: [
      { kind: 'maxTick', tick: 560 },
      { kind: 'maxMass', kg: 90 },
    ],
    salvagePool: ['suction_grapple', 'mag_thief', 'microwave_core'],
    firstClearScrap: 1,
    prototypeReward: 'zone_4_boss',
  },

  // ---- Zone 5: Scrap Presser (fastClock 4.5s, introduces warp_thruster / chrono_watch / crown_beacon / bomb) ----
  {
    id: '5-1',
    zone: 5,
    order: 1,
    mode: 'garage',
    enemyName: '@PRESS_FEEDER',
    target: makeBuild(
      { front: 'wedge', ext_front: 'anvil', core: 'bomb', top: 'mini_welder', back: 'warp_thruster' },
      { chassis: 'crawler', overclock: 1.35 },
    ),
    win: 'out',
    seed: 701,
    trackMod: 'fastClock',
    stars: [
      { kind: 'maxTick', tick: 420 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['warp_thruster', 'chrono_watch', 'crown_beacon'],
    firstClearScrap: 1,
  },
  {
    id: '5-2',
    zone: 5,
    order: 2,
    mode: 'garage',
    enemyName: '@TIMER_CLAMP',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'chrono_watch', top: 'mini_welder', back: 'gas_canister' },
      { chassis: 'crawler', overclock: 1.2 },
    ),
    win: 'out',
    seed: 702,
    trackMod: 'fastClock',
    stars: [
      { kind: 'maxTick', tick: 420 },
      { kind: 'maxMass', kg: 82 },
    ],
    salvagePool: ['chrono_watch', 'bomb', 'warp_thruster'],
    firstClearScrap: 1,
  },
  {
    id: '5-3',
    zone: 5,
    order: 3,
    mode: 'garage',
    enemyName: '@CROWN_HAMMER',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'crown_beacon', top: 'scream_chicken', back: 'gas_canister', ext_rear: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 703,
    trackMod: 'fastClock',
    stars: [
      { kind: 'maxTick', tick: 440 },
      { kind: 'maxMass', kg: 88 },
    ],
    salvagePool: ['crown_beacon', 'bomb', 'chrono_watch'],
    firstClearScrap: 1,
  },
  {
    id: '5-4',
    zone: 5,
    order: 4,
    mode: 'conveyor',
    enemyName: '@PRESS_SCOUT',
    target: makeBuild(
      { front: 'anvil', core: 'crown_beacon', top: 'duck_head', back: 'rocket' },
      { chassis: 'standard', overclock: 1 },
    ),
    win: 'out',
    seed: 704,
    trackMod: 'fastClock',
    stars: [{ kind: 'maxTick', tick: 440 }],
    // Fairness contract: the old row dead-ended warp_thruster and wedge on standard. Each first
    // pick now keeps a wide fallback (warp_thruster->gas_canister 9, rocket->chrono_watch 5,
    // wedge->gas_canister 9, all inside the blue zone) while crown_beacon stays as the showcase.
    conveyorOffers: [
      ['warp_thruster', 'rocket', 'wedge'],
      ['gas_canister', 'chrono_watch', 'crown_beacon'],
    ],
    showcasePart: 'crown_beacon',
    firstClearScrap: 2,
  },
  {
    id: '5-5',
    zone: 5,
    order: 5,
    mode: 'garage',
    enemyName: '@PRESS_OVERLORD',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'crown_beacon', top: 'mini_welder', back: 'gas_canister', ext_rear: 'twin_turbo' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 705,
    trackMod: 'fastClock',
    stars: [
      { kind: 'maxTick', tick: 460 },
      { kind: 'maxMass', kg: 92 },
    ],
    salvagePool: ['crown_beacon', 'warp_thruster', 'bomb'],
    firstClearScrap: 1,
    prototypeReward: 'zone_5_boss',
  },

  // ---- Zone 6: Gate Lockdown Line (rotating modifiers, awards the 3 unlockable parts) ----
  {
    id: '6-1',
    zone: 6,
    order: 1,
    mode: 'garage',
    enemyName: '@LOCK_PICKET',
    target: makeBuild(
      { front: 'bumper_pad', ext_front: 'anvil', core: 'magnet', top: 'duck_head', back: 'gas_canister' },
      { chassis: 'crawler', overclock: 1.2 },
    ),
    win: 'out',
    seed: 801,
    trackMod: 'oilFloor',
    stars: [
      { kind: 'maxTick', tick: 540 },
      { kind: 'maxParts', n: 4 },
    ],
    salvagePool: ['bumper_pad', 'jet_skates', 'party_horn'],
    firstClearScrap: 1,
    unlockableReward: 'bumper_pad',
  },
  {
    id: '6-2',
    zone: 6,
    order: 2,
    mode: 'garage',
    enemyName: '@HEAT_PICKET',
    target: makeBuild(
      { front: 'buzzsaw', ext_front: 'anvil', core: 'crown_beacon', top: 'mini_welder', back: 'jet_skates' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 802,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 520 },
      { kind: 'maxMass', kg: 86 },
    ],
    salvagePool: ['jet_skates', 'bumper_pad', 'party_horn'],
    firstClearScrap: 1,
    unlockableReward: 'jet_skates',
  },
  {
    id: '6-3',
    zone: 6,
    order: 3,
    mode: 'garage',
    enemyName: '@BRIDGE_PICKET',
    target: makeBuild(
      { front: 'bumper_pad', ext_front: 'anvil', core: 'mag_thief', top: 'party_horn', back: 'gas_canister', ext_rear: 'jet_skates' },
      { chassis: 'crawler', overclock: 1.3 },
    ),
    win: 'out',
    seed: 803,
    trackMod: 'shortTrack',
    stars: [
      { kind: 'maxTick', tick: 540 },
      { kind: 'maxMass', kg: 90 },
    ],
    salvagePool: ['party_horn', 'bumper_pad', 'jet_skates'],
    firstClearScrap: 1,
    unlockableReward: 'party_horn',
  },
  {
    id: '6-4',
    zone: 6,
    order: 4,
    mode: 'conveyor',
    enemyName: '@CLOCK_PICKET',
    target: makeBuild(
      { front: 'bumper_pad', core: 'crown_beacon', top: 'duck_head', back: 'warp_thruster' },
      { chassis: 'standard', overclock: 1 },
    ),
    win: 'out',
    seed: 804,
    trackMod: 'fastClock',
    stars: [{ kind: 'maxTick', tick: 400 }],
    conveyorOffers: [
      ['bumper_pad', 'rocket', 'wedge'],
      ['jet_skates', 'party_horn', 'crown_beacon'],
    ],
    showcasePart: 'party_horn',
    firstClearScrap: 2,
  },
  {
    id: '6-5',
    zone: 6,
    order: 5,
    mode: 'garage',
    enemyName: '@GATE_CAPTAIN',
    target: makeBuild(
      { front: 'bumper_pad', ext_front: 'anvil', core: 'crown_beacon', top: 'party_horn', back: 'warp_thruster', ext_rear: 'jet_skates' },
      { chassis: 'crawler', overclock: 1.35 },
    ),
    win: 'out',
    seed: 805,
    trackMod: 'redHeat',
    stars: [
      { kind: 'maxTick', tick: 520 },
      { kind: 'maxMass', kg: 95 },
    ],
    salvagePool: ['party_horn', 'jet_skates', 'bumper_pad'],
    firstClearScrap: 1,
    certifiesPhase2: true,
  },
];

/**
 * GATE-0 finale (Phase 3): one entry, two clashes with the same machine — knock the gatekeeper
 * clean off the rail, then ride the red zone into the 18-block iron door. Neither number is tuned
 * by a salvage roll: the gate opens on the six lamps only, and the door itself demands a true
 * red-zone launch so "拉满红区撞穿闸门" is something the player performs, not a cutscene.
 */
export const GATE_STAGE_ID = 'gate-0';

/**
 * Recorded as cleared once BOTH phases clear; it is not part of the 30-stage map, so it never
 * shows up as a zone tile — the hub opens it on six dark lamps.
 */
export const GATE_STAGE: CampaignStage = {
  id: GATE_STAGE_ID,
  zone: 6,
  order: 5,
  mode: 'garage',
  enemyName: '@GATE_0',
  target: makeBuild(
    { front: 'bumper_pad', ext_front: 'anvil', core: 'crown_beacon', top: 'party_horn', back: 'gas_canister', ext_rear: 'jet_skates' },
    { chassis: 'crawler', overclock: 1.15, stars: { front: 3, ext_front: 3, core: 3, top: 3, back: 3, ext_rear: 3 } },
  ),
  win: 'out',
  seed: 901,
  trackMod: 'redHeat',
  stars: [
    { kind: 'maxTick', tick: 520 },
    { kind: 'maxMass', kg: 150 },
  ],
  firstClearScrap: 0,
  gatePhases: [
    {
      // Stock rail on purpose: the finale asks for ONE red-zone launch, so phase 1 must not get
      // *harder* just because the player cranked the knob up for the door.
      label: 'gatekeeper',
      enemyName: '@GATEKEEPER',
      win: 'out',
      seed: 901,
      target: makeBuild(
        { front: 'bumper_pad', ext_front: 'anvil', core: 'crown_beacon', top: 'party_horn', back: 'gas_canister', ext_rear: 'jet_skates' },
        { chassis: 'crawler', overclock: 1.15, stars: { front: 3, ext_front: 3, core: 3, top: 3, back: 3, ext_rear: 3 } },
      ),
    },
    {
      label: 'door',
      enemyName: '@IRON_DOOR',
      win: 'wall',
      seed: 902,
      minOverclock: 2.05,
    },
  ],
};

const ALL_STAGES: readonly CampaignStage[] = [...CAMPAIGN_STAGES, GATE_STAGE];

/** Every stage in the game, including the GATE-0 finale entry (it is not part of the 30-stage map). */
export const CAMPAIGN_STAGES_ALL: readonly CampaignStage[] = ALL_STAGES;

export function campaignStageById(id: string): CampaignStage | undefined {
  return CAMPAIGN_STAGES_ALL.find((s) => s.id === id);
}
